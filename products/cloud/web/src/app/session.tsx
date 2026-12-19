import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CloudAccount, CloudWorkspace } from "@kasitek-labs/contracts";
import { CloudApiError, cloudApi, errorMessage, type CloudAuthConfig } from "./api";
import { clearAllDirectCredentials } from "./nexusTransport";

export type ThemeMode = "light" | "dark";

interface CloudContextValue {
  loading: boolean;
  error: string | null;
  unauthenticated: boolean;
  account: CloudAccount | null;
  workspaces: CloudWorkspace[];
  activeWorkspace: CloudWorkspace | null;
  selectWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string) => Promise<CloudWorkspace>;
  refresh: () => Promise<void>;
  refreshVersion: number;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  authConfig: CloudAuthConfig | null;
  logout: () => Promise<void>;
}

const CloudContext = createContext<CloudContextValue | null>(null);
const THEME_KEY = "kasitek-cloud:theme";
const WORKSPACE_KEY = "kasitek-cloud:workspace";

function initialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  const stored = window.localStorage.getItem(THEME_KEY);
  if (stored === "dark" || stored === "light") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function CloudProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [workspaces, setWorkspaces] = useState<CloudWorkspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);
  const [authConfig, setAuthConfig] = useState<CloudAuthConfig | null>(null);
  const accountIdRef = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    cloudApi
      .authConfig()
      .then((config) => setAuthConfig(config))
      .catch(() => setAuthConfig(null));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const session = await cloudApi.session();
      const nextAccountId = session.account.id;
      if (accountIdRef.current && accountIdRef.current !== nextAccountId) {
        clearAllDirectCredentials();
      }
      accountIdRef.current = nextAccountId;
      setAccount(session.account);
      setWorkspaces(session.workspaces);
      setUnauthenticated(false);
      setActiveWorkspaceId((current) => {
        const stored = current ?? window.localStorage.getItem(WORKSPACE_KEY);
        if (stored && session.workspaces.some((workspace) => workspace.id === stored)) return stored;
        return session.workspaces[0]?.id ?? null;
      });
    } catch (cause) {
      if (cause instanceof CloudApiError && cause.status === 401) {
        accountIdRef.current = null;
        clearAllDirectCredentials();
        setAccount(null);
        setWorkspaces([]);
        setActiveWorkspaceId(null);
        setUnauthenticated(true);
        setError(null);
        return;
      }
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (activeWorkspaceId) window.localStorage.setItem(WORKSPACE_KEY, activeWorkspaceId);
  }, [activeWorkspaceId]);

  const selectWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    setRefreshVersion((value) => value + 1);
  }, []);

  const createWorkspace = useCallback(async (name: string) => {
    const { workspace } = await cloudApi.createWorkspace(name);
    setWorkspaces((current) => [...current, workspace]);
    setActiveWorkspaceId(workspace.id);
    setRefreshVersion((value) => value + 1);
    return workspace;
  }, []);

  const refresh = useCallback(async () => {
    await load();
    setRefreshVersion((value) => value + 1);
  }, [load]);

  const logout = useCallback(async () => {
    try {
      await cloudApi.logout();
    } catch {
      // Local state is cleared even if the session is already gone.
    }
    accountIdRef.current = null;
    clearAllDirectCredentials();
    setAccount(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setUnauthenticated(true);
    setError(null);
    setRefreshVersion((value) => value + 1);
  }, []);

  const value = useMemo<CloudContextValue>(() => {
    const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? workspaces[0] ?? null;
    return {
      loading,
      error,
      unauthenticated,
      account,
      workspaces,
      activeWorkspace,
      selectWorkspace,
      createWorkspace,
      refresh,
      refreshVersion,
      theme,
      setTheme: setThemeState,
      authConfig,
      logout,
    };
  }, [account, activeWorkspaceId, authConfig, createWorkspace, error, loading, logout, refresh, refreshVersion, selectWorkspace, theme, unauthenticated, workspaces]);

  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}

export function useCloud(): CloudContextValue {
  const context = useContext(CloudContext);
  if (!context) throw new Error("useCloud must be used inside CloudProvider");
  return context;
}

export function useActiveWorkspace(): CloudWorkspace {
  const { activeWorkspace } = useCloud();
  if (!activeWorkspace) throw new Error("No active workspace");
  return activeWorkspace;
}
