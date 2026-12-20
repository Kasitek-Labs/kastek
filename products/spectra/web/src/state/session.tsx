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
  currentDevIdentity,
  errorMessage,
  managedApi,
  setDevIdentity,
  type DevIdentity,
  type SessionResponse,
} from "../lib/managed";
import {
  clearAllDirectTokens,
  clearDirectToken,
  getActiveDirectId,
  getDirectToken,
  loadDirectConnections,
  removeDirectConnection,
  setActiveDirectId,
  setDirectToken,
  testDirectConnection,
  upsertDirectConnection,
  type StorageLike,
} from "../lib/direct";
import type { DirectConnection } from "../lib/types";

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
  authMode: "development" | "ory";
  unauthenticated: boolean;
  account: SessionResponse["account"] | null;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  epoch: number;
  selectWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string) => Promise<Workspace>;
  refreshSession: () => Promise<void>;
  loginWithDevIdentity: (identity: DevIdentity) => Promise<void>;
  logout: () => Promise<void>;
  clearSessionLocal: () => void;

  directConnections: DirectConnection[];
  activeDirect: DirectConnection | null;
  activeDirectToken: string | null;
  directTokenVersion: number;
  directRevoked: boolean;
  connectDirect: (input: { name?: string; baseUrl: string; token: string }) => Promise<DirectConnection>;
  reconnectDirect: (connection: DirectConnection, token: string) => Promise<DirectConnection>;
  disconnectDirect: () => void;
  forgetDirect: (connectionId: string) => void;
  revokeDirect: () => void;
  openDirect: (connectionId: string, token: string) => Promise<DirectConnection>;
}

const SpectraContext = createContext<SpectraContextValue | null>(null);

export function SpectraProvider({ children }: { children: ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"development" | "ory">("ory");
  const [unauthenticated, setUnauthenticated] = useState(true);
  const [account, setAccount] = useState<SessionResponse["account"] | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);

  const [directConnections, setDirectConnections] = useState<DirectConnection[]>(() => loadDirectConnections());
  const [activeDirectId, setActiveDirectIdState] = useState<string | null>(() => getActiveDirectId());
  const [directTokenVersion, setDirectTokenVersion] = useState(0);
  const [directRevoked, setDirectRevoked] = useState(false);

  const storage = (): StorageLike | null => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };

  const loadSession = useCallback(async (mode: "development" | "ory") => {
    if (mode === "development" && !currentDevIdentity()) {
      setAccount(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setUnauthenticated(true);
      setBooting(false);
      return;
    }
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
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAccount(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnauthenticated(true);
      } else {
        setBootError(errorMessage(error));
      }
    } finally {
      setBooting(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    await loadSession(authMode);
  }, [authMode, loadSession]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const config = await managedApi.authConfig();
        if (cancelled) return;
        const mode = config.mode === "development" ? "development" : "ory";
        setAuthMode(mode);
        await loadSession(mode);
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

  // A direct token never survives a reload: drop a stale active pointer but keep saved metadata.
  useEffect(() => {
    if (activeDirectId && !getDirectToken(activeDirectId)) {
      setActiveDirectId(null, storage());
      setActiveDirectIdState(null);
    }
    // Run once on boot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId((previous) => {
      if (previous === workspaceId) return previous;
      if (account) writeSavedWorkspace(account.id, workspaceId);
      setEpoch((value) => value + 1);
      return workspaceId;
    });
  }, [account]);

  const createWorkspace = useCallback(async (name: string) => {
    const { workspace } = await managedApi.createWorkspace(name);
    setWorkspaces((current) => [...current, workspace]);
    selectWorkspace(workspace.id);
    return workspace;
  }, [selectWorkspace]);

  const loginWithDevIdentity = useCallback(async (identity: DevIdentity) => {
    setDevIdentity(identity);
    setBooting(true);
    await loadSession("development");
  }, [loadSession]);

  const clearSessionLocal = useCallback(() => {
    setAccount(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setUnauthenticated(true);
    clearAllDirectTokens();
    setDirectTokenVersion((value) => value + 1);
    setActiveDirectId(null, storage());
    setActiveDirectIdState(null);
    setEpoch((value) => value + 1);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (authMode === "ory") await managedApi.logout();
    } catch {
      // Even if the network call fails, clear local state.
    }
    if (authMode === "development") setDevIdentity(null);
    clearSessionLocal();
  }, [authMode, clearSessionLocal]);

  const activeDirect = useMemo(
    () => directConnections.find((connection) => connection.id === activeDirectId) ?? null,
    [directConnections, activeDirectId],
  );
  const activeDirectToken = activeDirectId ? getDirectToken(activeDirectId) : null;

  const connectDirect = useCallback(async (input: { name?: string; baseUrl: string; token: string }) => {
    const result = await testDirectConnection(input);
    const previousId = getActiveDirectId(storage());
    if (previousId && previousId !== result.connection.id) clearDirectToken(previousId);
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    setDirectToken(result.connection.id, result.token);
    setActiveDirectId(result.connection.id, storage());
    setActiveDirectIdState(result.connection.id);
    setDirectRevoked(false);
    setDirectTokenVersion((value) => value + 1);
    return result.connection;
  }, []);

  const reconnectDirect = useCallback(async (connection: DirectConnection, token: string) => {
    const result = await testDirectConnection({ name: connection.name, baseUrl: connection.baseUrl, token });
    const previousId = getActiveDirectId(storage());
    if (previousId && previousId !== result.connection.id) clearDirectToken(previousId);
    // Keep the same server-scoped cache id (normalized base URL).
    const next = upsertDirectConnection(result.connection, storage());
    setDirectConnections(next);
    setDirectToken(result.connection.id, result.token);
    setActiveDirectId(result.connection.id, storage());
    setActiveDirectIdState(result.connection.id);
    setDirectRevoked(false);
    setDirectTokenVersion((value) => value + 1);
    return result.connection;
  }, []);

  const openDirect = useCallback(async (connectionId: string, token: string) => {
    const existing = loadDirectConnections(storage()).find((item) => item.id === connectionId);
    if (!existing) throw new Error("Saved connection not found");
    return await reconnectDirect(existing, token);
  }, [reconnectDirect]);

  const disconnectDirect = useCallback(() => {
    const id = activeDirectId;
    if (id) clearDirectToken(id);
    setActiveDirectId(null, storage());
    setActiveDirectIdState(null);
    setDirectRevoked(false);
    setDirectTokenVersion((value) => value + 1);
  }, [activeDirectId]);

  const forgetDirect = useCallback((connectionId: string) => {
    clearDirectToken(connectionId);
    const next = removeDirectConnection(connectionId, storage());
    setDirectConnections(next);
    if (activeDirectId === connectionId) {
      setActiveDirectId(null, storage());
      setActiveDirectIdState(null);
    }
    setDirectTokenVersion((value) => value + 1);
  }, [activeDirectId]);

  const revokeDirect = useCallback(() => {
    if (activeDirectId) clearDirectToken(activeDirectId);
    setActiveDirectId(null, storage());
    setActiveDirectIdState(null);
    setDirectRevoked(true);
    setDirectTokenVersion((value) => value + 1);
  }, [activeDirectId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId],
  );

  const value: SpectraContextValue = {
    booting,
    bootError,
    authMode,
    unauthenticated,
    account,
    workspaces,
    activeWorkspace,
    epoch,
    selectWorkspace,
    createWorkspace,
    refreshSession,
    loginWithDevIdentity,
    logout,
    clearSessionLocal,
    directConnections,
    activeDirect,
    activeDirectToken,
    directTokenVersion,
    directRevoked,
    connectDirect,
    reconnectDirect,
    disconnectDirect,
    forgetDirect,
    revokeDirect,
    openDirect,
  };

  return <SpectraContext.Provider value={value}>{children}</SpectraContext.Provider>;
}

export function useSpectra(): SpectraContextValue {
  const context = useContext(SpectraContext);
  if (!context) throw new Error("useSpectra must be used inside SpectraProvider");
  return context;
}
