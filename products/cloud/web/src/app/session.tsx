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
import { useLocation } from "react-router-dom";
import type { CloudAccount, CloudWorkspace } from "@kasitek-labs/contracts";
import { ConfirmationProvider } from "@kasitek-labs/ui/confirmation-provider";
import {
  DEFAULT_SHARED_APPEARANCE,
  getSystemPrefersDark,
  normalizeSharedAppearance,
  readSharedDesignStorage,
  resolveSharedDesignStoragePrefix,
  resolveSharedTheme,
  sharedDesignStorageKeys,
  type SharedDesignAppearance,
  type SharedDesignStorageOptions,
  type SharedDesignTheme,
  type SharedResolvedTheme,
} from "@kasitek-labs/ui/design-appearance";
import {
  SharedDesignProvider,
  useSharedDesignContext,
} from "@kasitek-labs/ui/design-provider";
import { Toaster } from "@kasitek-labs/ui/sonner";
import { CloudApiError, cloudApi, errorMessage } from "./api";
import { clearAllDirectCredentials } from "./nexusTransport";
import { CLOUD_SESSION_EXPIRED_EVENT } from "@/nexus-ui/api";

export { CLOUD_SESSION_EXPIRED_EVENT };

export type ThemeMode = "light" | "dark";

export type NexusSurface = "public" | "console";

export const NEXUS_APPEARANCE_STORAGE_NAMESPACE = "nexus";
export const NEXUS_APPEARANCE_STORAGE_PREFIX = resolveSharedDesignStoragePrefix({
  storageNamespace: NEXUS_APPEARANCE_STORAGE_NAMESPACE,
});
export const NEXUS_APPEARANCE_STORAGE_KEYS = sharedDesignStorageKeys(
  NEXUS_APPEARANCE_STORAGE_PREFIX,
);
export const NEXUS_APPEARANCE_STORAGE_OPTIONS: SharedDesignStorageOptions =
  Object.freeze({
    persist: true,
    storageNamespace: NEXUS_APPEARANCE_STORAGE_NAMESPACE,
  });

export const NEXUS_DEFAULT_APPEARANCE: Readonly<SharedDesignAppearance> =
  Object.freeze(
    normalizeSharedAppearance({
      ...DEFAULT_SHARED_APPEARANCE,
      theme: "system",
      accent: "nexus",
    }),
  );

const LEGACY_THEME_KEY = "kasitek-cloud:theme";
const PUBLIC_SURFACE_PATHS = new Set(["/", "/pricing", "/get-started", "/login"]);

export function isNexusPublicSurfacePath(pathname: string): boolean {
  return PUBLIC_SURFACE_PATHS.has(pathname);
}

export function cloudLoginPath(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Keeps document-level surface/theme attributes in sync before and during render. */
export function applyNexusDocumentSurface(
  surface: NexusSurface,
  theme: SharedResolvedTheme,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.surface = surface;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function migrateLegacyTheme(storage: Storage | null): void {
  if (!storage) return;
  try {
    const sharedTheme = storage.getItem(NEXUS_APPEARANCE_STORAGE_KEYS.theme);
    const legacy = storage.getItem(LEGACY_THEME_KEY);
    if (!sharedTheme && (legacy === "light" || legacy === "dark")) {
      storage.setItem(NEXUS_APPEARANCE_STORAGE_KEYS.theme, legacy);
    }
    if (legacy !== null) storage.removeItem(LEGACY_THEME_KEY);
  } catch {
    // Storage may be unavailable in private contexts.
  }
}

export function readNexusAppearance(
  storage?: Storage | null,
): SharedDesignAppearance {
  const persisted = readSharedDesignStorage({
    ...NEXUS_APPEARANCE_STORAGE_OPTIONS,
    ...(storage !== undefined ? { storage } : {}),
  });
  return normalizeSharedAppearance(
    { ...NEXUS_DEFAULT_APPEARANCE, ...persisted },
    NEXUS_DEFAULT_APPEARANCE,
  );
}

export function bootstrapNexusAppearance(storage?: Storage | null): {
  surface: NexusSurface;
  preference: SharedDesignTheme;
  theme: SharedResolvedTheme;
  appearance: SharedDesignAppearance;
} {
  const resolvedStorage = storage !== undefined ? storage : defaultStorage();
  migrateLegacyTheme(resolvedStorage);
  const pathname =
    typeof window === "undefined" ? "/" : window.location.pathname;
  const surface: NexusSurface = isNexusPublicSurfacePath(pathname)
    ? "public"
    : "console";
  const appearance = readNexusAppearance(resolvedStorage);
  const theme: SharedResolvedTheme =
    surface === "public"
      ? "light"
      : resolveSharedTheme(appearance.theme, getSystemPrefersDark());
  applyNexusDocumentSurface(surface, theme);
  return { surface, preference: appearance.theme, theme, appearance };
}

function NexusDocumentSurface({
  surface,
  children,
}: {
  surface: NexusSurface;
  children: ReactNode;
}) {
  const shared = useSharedDesignContext();
  const theme: SharedResolvedTheme =
    surface === "public" ? "light" : (shared?.resolvedTheme ?? "light");

  useEffect(() => {
    applyNexusDocumentSurface(surface, theme);
  }, [surface, theme]);

  return (
    <ConfirmationProvider>
      {children}
      <Toaster />
    </ConfirmationProvider>
  );
}

/**
 * Single design-system root for Nexus.
 *
 * One SharedDesignProvider owns console appearance state, persistence and the
 * provider-owned portal root. Nexus defaults to the system theme with the
 * shared nexus accent; persisted preferences are read synchronously before
 * first paint. Public landing/auth routes stay an approved light scoped
 * surface without remounting the provider.
 */
export function NexusDesignFoundation({ children }: { children: ReactNode }) {
  const location = useLocation();
  const surface: NexusSurface = isNexusPublicSurfacePath(location.pathname)
    ? "public"
    : "console";
  const className = useMemo(
    () =>
      surface === "public"
        ? "nexus-public-surface"
        : "nexus-console-root",
    [surface],
  );

  return (
    <SharedDesignProvider
      defaultValue={NEXUS_DEFAULT_APPEARANCE}
      persist
      storageNamespace={NEXUS_APPEARANCE_STORAGE_NAMESPACE}
      className={className}
    >
      <NexusDocumentSurface surface={surface}>
        {children}
      </NexusDocumentSurface>
    </SharedDesignProvider>
  );
}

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
  logout: () => Promise<void>;
}

const CloudContext = createContext<CloudContextValue | null>(null);
const WORKSPACE_KEY = "kasitek-cloud:workspace";

function fallbackTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function CloudProvider({ children }: { children: ReactNode }) {
  const shared = useSharedDesignContext();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [workspaces, setWorkspaces] = useState<CloudWorkspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [localTheme, setLocalTheme] = useState<ThemeMode>(fallbackTheme);
  const accountIdRef = useRef<string | null>(null);
  const cloudSessionRevalidateRef = useRef<Promise<void> | null>(null);

  const theme: ThemeMode = shared?.resolvedTheme ?? localTheme;
  const setTheme = useCallback(
    (next: ThemeMode) => {
      if (shared) shared.updateAppearance({ theme: next });
      else setLocalTheme(next);
    },
    [shared],
  );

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
        const next = stored && session.workspaces.some((workspace) => workspace.id === stored)
          ? stored
          : session.workspaces[0]?.id ?? null;
        if (current && next && current !== next) clearAllDirectCredentials();
        return next;
      });
    } catch (cause) {
      if (cause instanceof CloudApiError && cause.status === 401) {
        // Cloud sign-in expiry must not purge paired host access or DPoP keys:
        // completing sign-in restores the same workspace connection without re-pairing.
        // Remember the previous identity so signing in as a different account
        // still invalidates its cached access on the next successful load.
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
    if (typeof window === "undefined") return;
    const handleCloudSessionExpired = () => {
      // Re-check the actual Cloud session before routing to sign-in. A valid
      // session keeps the current UI mounted, avoiding a false redirect loop.
      if (cloudSessionRevalidateRef.current) return;
      const pending = load().finally(() => {
        if (cloudSessionRevalidateRef.current === pending) cloudSessionRevalidateRef.current = null;
      });
      cloudSessionRevalidateRef.current = pending;
    };
    window.addEventListener(CLOUD_SESSION_EXPIRED_EVENT, handleCloudSessionExpired);
    return () => window.removeEventListener(CLOUD_SESSION_EXPIRED_EVENT, handleCloudSessionExpired);
  }, [load]);

  useEffect(() => {
    if (activeWorkspaceId) window.localStorage.setItem(WORKSPACE_KEY, activeWorkspaceId);
  }, [activeWorkspaceId]);

  const selectWorkspace = useCallback((workspaceId: string) => {
    clearAllDirectCredentials();
    setActiveWorkspaceId(workspaceId);
    setRefreshVersion((value) => value + 1);
  }, []);

  const createWorkspace = useCallback(async (name: string) => {
    const { workspace } = await cloudApi.createWorkspace(name);
    clearAllDirectCredentials();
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
      setTheme,
      logout,
    };
  }, [account, activeWorkspaceId, createWorkspace, error, loading, logout, refresh, refreshVersion, selectWorkspace, setTheme, theme, unauthenticated, workspaces]);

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
