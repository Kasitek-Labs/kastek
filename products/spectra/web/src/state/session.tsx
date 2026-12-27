import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ApiError,
  errorMessage,
  managedApi,
  type SessionResponse,
} from "../lib/managed";
import {
  DirectError,
  claimDirectServerEnrollment,
  clearAllDirectTokens,
  clearDirectToken,
  getActiveDirectId,
  getDirectPermissions,
  getDirectToken,
  loadDirectConnections,
  pairDirectConnection,
  purgeLegacyConsoleCredentials,
  purgeOrphanedBrowserKeys,
  reconnectDirectConnection,
  removeDirectConnection,
  revokeDirectPairing,
  rotateDirectBrowserKey,
  setActiveDirectId,
  upsertDirectConnection,
  type StorageLike,
} from "../lib/direct";
import { deleteDpopKey } from "../lib/dpop";
import type { DirectConnection, PairingPermission } from "../lib/types";

type Workspace = SessionResponse["workspaces"][number];

const WORKSPACE_KEY_PREFIX = "spectra.workspace.v1.";

function readSavedWorkspace(accountId: string): string | null {
  try {
    return globalThis.localStorage?.getItem(`${WORKSPACE_KEY_PREFIX}${accountId}`) ?? null;
  } catch {
    return null;
  }
}

function writeSavedWorkspace(accountId: string, workspaceId: string): void {
  try {
    globalThis.localStorage?.setItem(`${WORKSPACE_KEY_PREFIX}${accountId}`, workspaceId);
  } catch {
    // Storage may be unavailable.
  }
}

export interface SpectraContextValue {
  booting: boolean;
  bootError: string | null;
  unauthenticated: boolean;
  account: SessionResponse["account"] | null;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  epoch: number;
  selectWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string) => Promise<Workspace>;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  clearSessionLocal: () => void;

  directConnections: DirectConnection[];
  activeDirect: DirectConnection | null;
  activeDirectToken: string | null;
  activeDirectPermissions: string[];
  directTokenVersion: number;
  directRevoked: boolean;
  directNotice: { tone: "success" | "warning" | "error"; text: string } | null;
  connectDirect: (input: { name?: string; baseUrl: string; code: string }) => Promise<DirectConnection>;
  connectEnrollment: (input: {
    enrollmentId: string;
    name?: string;
    permissions?: PairingPermission[];
    expectedServerUrl?: string | null;
  }) => Promise<DirectConnection>;
  reconnectDirect: (connection: DirectConnection) => Promise<DirectConnection>;
  disconnectDirect: () => void;
  forgetDirect: (connectionId: string) => void;
  revokeDirect: () => void;
  revokePairing: (connectionId: string) => Promise<{ serverRevoked: boolean; spectraRevoked: boolean; errors: string[] }>;
  rotateBrowserKey: (connectionId: string) => Promise<DirectConnection>;
  openDirect: (connectionId: string) => Promise<DirectConnection>;
}

const SpectraContext = createContext<SpectraContextValue | null>(null);

export function SpectraProvider({ children }: { children: ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(true);
  const [account, setAccount] = useState<SessionResponse["account"] | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);

  const [directConnections, setDirectConnections] = useState<DirectConnection[]>(() => loadDirectConnections());
  const [activeDirectId, setActiveDirectIdState] = useState<string | null>(() => getActiveDirectId());
  const [directTokenVersion, setDirectTokenVersion] = useState(0);
  const [directRevoked, setDirectRevoked] = useState(false);
  const [directNotice, setDirectNotice] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);

  const storage = (): StorageLike | null => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };

  const restoreDirectSession = useCallback(async () => {
    const activeId = getActiveDirectId(storage());
    const connections = loadDirectConnections(storage());
    setDirectConnections(connections);
    if (!activeId) {
      setActiveDirectIdState(null);
      return;
    }
    const connection = connections.find((item) => item.id === activeId);
    if (!connection) {
      setActiveDirectId(null, storage());
      setActiveDirectIdState(null);
      return;
    }
    try {
      const result = await reconnectDirectConnection(connection);
      const next = upsertDirectConnection(result.connection, storage());
      setDirectConnections(next);
      setActiveDirectId(result.connection.id, storage());
      setActiveDirectIdState(result.connection.id);
      setDirectRevoked(false);
      setDirectTokenVersion((value) => value + 1);
    } catch (error) {
      clearDirectToken(activeId);
      if (error instanceof DirectError && error.code === "revoked") {
        setDirectConnections(loadDirectConnections(storage()));
        setActiveDirectId(null, storage());
        setActiveDirectIdState(null);
        setDirectRevoked(true);
      } else {
        // Keep saved pairing metadata for an explicit reconnect once signed in. Transient
        // network failures retain the active pointer so a later reload can recover offline.
        const transient = error instanceof DirectError && ["network", "local_network_denied"].includes(error.code);
        if (!transient) setActiveDirectId(null, storage());
        setActiveDirectIdState(null);
      }
      setDirectTokenVersion((value) => value + 1);
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const session = await managedApi.session();
      setAccount(session.account);
      setWorkspaces(session.workspaces);
      const saved = readSavedWorkspace(session.account.id);
      const nextId =
        session.workspaces.find((workspace) => workspace.id === saved)?.id ??
        session.workspaces[0]?.id ??
        null;
      setActiveWorkspaceId((previous) => {
        if (previous && previous !== nextId) setEpoch((value) => value + 1);
        return nextId;
      });
      setUnauthenticated(false);
      setBootError(null);
      await restoreDirectSession();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAccount(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnauthenticated(true);
        clearAllDirectTokens();
        setDirectConnections(loadDirectConnections(storage()));
        setActiveDirectIdState(null);
        setDirectTokenVersion((value) => value + 1);
      } else {
        setBootError(errorMessage(error));
      }
    } finally {
      setBooting(false);
    }
  }, [restoreDirectSession]);

  const refreshSession = useCallback(async () => {
    await loadSession();
  }, [loadSession]);

  useEffect(() => {
    let cancelled = false;
    purgeLegacyConsoleCredentials();
    (async () => {
      try {
        await loadSession();
        if (cancelled) return;
        const connections = loadDirectConnections(storage());
        void purgeOrphanedBrowserKeys(connections);
      } catch (error) {
        if (cancelled) return;
        setBootError(errorMessage(error));
        setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadSession]);

  const clearDirectMemory = useCallback((clearActivePointer: boolean) => {
    const id = activeDirectId ?? getActiveDirectId(storage());
    if (id) clearDirectToken(id);
    clearAllDirectTokens();
    if (clearActivePointer) setActiveDirectId(null, storage());
    setDirectConnections(loadDirectConnections(storage()));
    setActiveDirectIdState(null);
    setDirectTokenVersion((value) => value + 1);
  }, [activeDirectId]);

  const selectWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId((previous) => {
      if (previous === workspaceId) return previous;
      if (account) writeSavedWorkspace(account.id, workspaceId);
      clearDirectMemory(true);
      setDirectRevoked(false);
      setEpoch((value) => value + 1);
      return workspaceId;
    });
  }, [account, clearDirectMemory]);

  const createWorkspace = useCallback(async (name: string) => {
    const { workspace } = await managedApi.createWorkspace(name);
    setWorkspaces((current) => [...current, workspace]);
    selectWorkspace(workspace.id);
    return workspace;
  }, [selectWorkspace]);

  const clearSessionLocal = useCallback(() => {
    setAccount(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setUnauthenticated(true);
    clearDirectMemory(true);
    setDirectRevoked(false);
    setDirectNotice(null);
    setEpoch((value) => value + 1);
  }, [clearDirectMemory]);

  const logout = useCallback(async () => {
    try {
      await managedApi.logout();
    } catch {
      // Even if the network call fails, clear local state.
    }
    clearSessionLocal();
  }, [clearSessionLocal]);

  const activeDirect = useMemo(
    () => directConnections.find((connection) => connection.id === activeDirectId) ?? null,
    [directConnections, activeDirectId],
  );
  const activeDirectToken = activeDirectId ? getDirectToken(activeDirectId) : null;
  const activeDirectPermissions = useMemo(() => {
    void directTokenVersion;
    return activeDirectId ? getDirectPermissions(activeDirectId) ?? [] : [];
  }, [activeDirectId, directTokenVersion]);

  const connectDirect = useCallback(async (input: { name?: string; baseUrl: string; code: string }) => {
    const workspace = workspaces.find((item) => item.id === activeWorkspaceId);
    if (!workspace) throw new DirectError("invalid_workspace", "Sign in to a Spectra workspace before pairing a server");
    const result = await pairDirectConnection({ ...input, workspaceId: workspace.id });
    const previousId = getActiveDirectId(storage());
    if (previousId && previousId !== result.connection.id) clearDirectToken(previousId);
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    setActiveDirectId(result.connection.id, storage());
    setActiveDirectIdState(result.connection.id);
    setDirectRevoked(false);
    setDirectNotice(null);
    setDirectTokenVersion((value) => value + 1);
    return result.connection;
  }, [activeWorkspaceId, workspaces]);

  const connectEnrollment = useCallback(async (input: {
    enrollmentId: string;
    name?: string;
    permissions?: PairingPermission[];
    expectedServerUrl?: string | null;
  }) => {
    const workspace = workspaces.find((item) => item.id === activeWorkspaceId);
    if (!workspace) throw new DirectError("invalid_workspace", "Sign in to a Spectra workspace before connecting a server");
    const result = await claimDirectServerEnrollment({ ...input, workspaceId: workspace.id });
    const previousId = getActiveDirectId(storage());
    if (previousId && previousId !== result.connection.id) clearDirectToken(previousId);
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    setActiveDirectId(result.connection.id, storage());
    setActiveDirectIdState(result.connection.id);
    setDirectRevoked(false);
    setDirectNotice(null);
    setDirectTokenVersion((value) => value + 1);
    return result.connection;
  }, [activeWorkspaceId, workspaces]);

  const reconnectDirect = useCallback(async (connection: DirectConnection) => {
    const result = await reconnectDirectConnection(connection);
    const previousId = getActiveDirectId(storage());
    if (previousId && previousId !== result.connection.id) clearDirectToken(previousId);
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    setActiveDirectId(result.connection.id, storage());
    setActiveDirectIdState(result.connection.id);
    setDirectRevoked(false);
    setDirectNotice(null);
    setDirectTokenVersion((value) => value + 1);
    return result.connection;
  }, []);

  const openDirect = useCallback(async (connectionId: string) => {
    const existing = loadDirectConnections(storage()).find((item) => item.id === connectionId);
    if (!existing) throw new DirectError("not_found", "Saved pairing not found");
    return await reconnectDirect(existing);
  }, [reconnectDirect]);

  const disconnectDirect = useCallback(() => {
    clearDirectMemory(true);
    setDirectRevoked(false);
  }, [clearDirectMemory]);

  const forgetDirect = useCallback((connectionId: string) => {
    clearDirectToken(connectionId);
    void deleteDpopKey(connectionId);
    const next = removeDirectConnection(connectionId, storage());
    setDirectConnections(next);
    if (activeDirectId === connectionId) {
      setActiveDirectId(null, storage());
      setActiveDirectIdState(null);
    }
    setDirectTokenVersion((value) => value + 1);
  }, [activeDirectId]);

  const revokeDirect = useCallback(() => {
    clearDirectMemory(true);
    setDirectRevoked(true);
  }, [clearDirectMemory]);

  const revokePairing = useCallback(async (connectionId: string) => {
    const connection = loadDirectConnections(storage()).find((item) => item.id === connectionId);
    if (!connection) throw new DirectError("not_found", "Saved pairing not found");
    const result = await revokeDirectPairing(connection);
    clearDirectToken(connectionId);
    if (activeDirectId === connectionId) {
      setActiveDirectId(null, storage());
      setActiveDirectIdState(null);
    }
    setDirectConnections(loadDirectConnections(storage()));
    setDirectRevoked(false);
    setDirectNotice(
      result.serverRevoked && result.spectraRevoked
        ? { tone: "success", text: "Pairing revoked on both sides." }
        : { tone: "warning", text: result.errors[0] ?? "Pairing was removed from this browser but one endpoint did not confirm revocation." },
    );
    setDirectTokenVersion((value) => value + 1);
    return result;
  }, [activeDirectId]);

  const rotateBrowserKey = useCallback(async (connectionId: string) => {
    const connection = loadDirectConnections(storage()).find((item) => item.id === connectionId);
    if (!connection) throw new DirectError("not_found", "Saved pairing not found");
    const result = await rotateDirectBrowserKey(connection);
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    if (activeDirectId === result.connection.id) {
      setActiveDirectIdState(result.connection.id);
    }
    return result.connection;
  }, [activeDirectId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId],
  );

  const value: SpectraContextValue = {
    booting,
    bootError,
    unauthenticated,
    account,
    workspaces,
    activeWorkspace,
    epoch,
    selectWorkspace,
    createWorkspace,
    refreshSession,
    logout,
    clearSessionLocal,
    directConnections,
    activeDirect,
    activeDirectToken,
    activeDirectPermissions,
    directTokenVersion,
    directRevoked,
    directNotice,
    connectDirect,
    connectEnrollment,
    reconnectDirect,
    disconnectDirect,
    forgetDirect,
    revokeDirect,
    revokePairing,
    rotateBrowserKey,
    openDirect,
  };

  return <SpectraContext.Provider value={value}>{children}</SpectraContext.Provider>;
}

export function useSpectra(): SpectraContextValue {
  const context = useContext(SpectraContext);
  if (!context) throw new Error("useSpectra must be used inside SpectraProvider");
  return context;
}
