import { nexusNavigation, serverTarget } from "@/app/navigation";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  Bot,
  Plus,
  Server,
} from "@kasitek-labs/ui/icons";
import type { CloudHost } from "@kasitek-labs/contracts";
import {
  AppShell,
  Button,
  CommandPalette,
  EmptyState,
  workspaceRouteTitle,
  type ShellCommandEntry,
  type ShellIcon,
  type ShellNavGroup,
  type ShellServerContext,
} from "@/nexus-ui";
import {
  CLOUD_SESSION_EXPIRED_EVENT,
  dispatchCloudSessionExpired,
  setNexusTransport,
} from "@/nexus-ui/api";
import { useAgentsUi } from "@/nexus-ui/context";
import { AgentsRouteView } from "@/nexus-ui/routes";
import {
  AgentsUiRuntimeProvider,
  CLOUD_SESSION_AUTH_NOTICE,
  isCloudSessionExpiredNotice,
} from "@/nexus-ui/store";
import { CloudApiError, cloudApi, errorMessage } from "@/app/api";
import { NexusMark, buildCloudServerContext, openHostTarget } from "@/app/nav";
import {
  clearDirectCredential,
  createNexusTransport,
} from "@/app/nexusTransport";
import type { CloudHostView } from "@/app/pairingTypes";
import { ProductSwitcher } from "@/app/ProductSwitcher";
import { PlatformInferenceBridge } from "@/app/platformInference";
import { cloudLoginPath, useCloud } from "@/app/session";
import { hostStatusTone } from "./common";

const basePathFor = (hostId: string) => `/settings/connections/${hostId}/workspace`;

function currentBrowserPath(fallback = "/"): string {
  if (typeof window === "undefined") return fallback;
  return `${window.location.pathname}${window.location.search}`;
}

export function HostWorkspacePage({ hostId: hostIdProp, hosts = [] }: { hostId?: string; hosts?: CloudHost[] }) {
  const { activeWorkspace } = useCloud();
  const params = useParams<{ hostId?: string }>();
  const navigate = useNavigate();
  const hostId = hostIdProp ?? params.hostId;
  const [host, setHost] = useState<CloudHost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cloudSessionExpired, setCloudSessionExpired] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncRouteLocation = () => {
      // Workspace routes update history directly; sync the app router so the
      // Cloud sign-in redirect preserves the exact workspace path.
      if (typeof PopStateEvent === "function") window.dispatchEvent(new PopStateEvent("popstate"));
    };
    window.addEventListener(CLOUD_SESSION_EXPIRED_EVENT, syncRouteLocation);
    return () => window.removeEventListener(CLOUD_SESSION_EXPIRED_EVENT, syncRouteLocation);
  }, []);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    let cancelled = false;
    setError(null);
    setCloudSessionExpired(false);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => {
        if (!cancelled) setHost(result.host);
      })
      .catch((cause) => {
        if (cancelled) return;
        if (cause instanceof CloudApiError && cause.status === 401) {
          setCloudSessionExpired(true);
          dispatchCloudSessionExpired({
            status: cause.status,
            code: cause.code,
            message: cause.message,
          });
          return;
        }
        setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace?.id, hostId, attempt]);

  // Persist the selected connection for this account and device so a reload
  // resumes the last server instead of guessing from list order.
  useEffect(() => {
    if (!activeWorkspace || !host) return;
    cloudApi.setSelection(activeWorkspace.id, host.id).catch(() => undefined);
  }, [activeWorkspace?.id, host?.id]);

  const pairedHost = host as CloudHostView | null;
  const directPairingActive =
    host?.routingMode === "direct" && pairedHost?.pairingStatus === "active";

  const transport = useMemo(() => {
    if (!activeWorkspace || !host || !host.endpointUrl) return null;
    if (host.routingMode === "direct" && !directPairingActive) return null;
    return createNexusTransport({
      workspaceId: activeWorkspace.id,
      hostId: host.id,
      endpointUrl: host.endpointUrl,
      routingMode: host.routingMode,
    });
  }, [activeWorkspace, directPairingActive, host]);

  useLayoutEffect(() => {
    if (transport) setNexusTransport(transport);
    return () => {
      if (transport) setNexusTransport(null);
    };
  }, [transport]);

  if (cloudSessionExpired) {
    return (
      <WorkspaceFallback host={host} hostId={hostId ?? ""} hosts={hosts}>
        <div className="card card-pad cloud-credential-prompt">
          <h1 className="page-title">Sign in to Nexus</h1>
          <div role="alert">{CLOUD_SESSION_AUTH_NOTICE}</div>
          <div className="row">
            <Button variant="primary" asChild>
              <Link to={cloudLoginPath(currentBrowserPath())}>Sign in</Link>
            </Button>
            <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </Button>
          </div>
        </div>
      </WorkspaceFallback>
    );
  }

  if (error) {
    return (
      <WorkspaceFallback host={null} hostId={hostId ?? ""} hosts={hosts}>
        <div className="callout callout-danger">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      </WorkspaceFallback>
    );
  }

  if (!host || !activeWorkspace) {
    return (
      <WorkspaceFallback host={null} hostId={hostId ?? ""} hosts={hosts}>
        <WorkspaceSkeleton title="Connecting to Agent Server" />
      </WorkspaceFallback>
    );
  }

  if (!host.endpointUrl) {
    return (
      <WorkspaceFallback host={host} hostId={host.id} hosts={hosts}>
        <div className="card">
          <EmptyState
            icon={<Bot size={22} />}
            title="Workspace not ready"
            description="No endpoint yet."
            action={
              <Button variant="primary" onClick={() => setAttempt((value) => value + 1)}>
                Check again
              </Button>
            }
          />
        </div>
      </WorkspaceFallback>
    );
  }

  if (host.routingMode === "direct" && !directPairingActive) {
    return (
      <WorkspaceFallback host={host} hostId={host.id} hosts={hosts}>
        <div className="card card-pad cloud-credential-prompt">
          <h1 className="page-title">Re-pair {host.name}</h1>
          <span className="cell-sub mono">{host.endpointUrl}</span>
          <Button variant="primary" asChild>
            <Link
              to={`/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl)}&name=${encodeURIComponent(host.name)}`}
            >
              Re-pair server
            </Link>
          </Button>
        </div>
      </WorkspaceFallback>
    );
  }

  if (!transport) {
    return (
      <WorkspaceFallback host={host} hostId={host.id} hosts={hosts}>
        <WorkspaceSkeleton title="Connecting to Agent Server" />
      </WorkspaceFallback>
    );
  }

  return (
    <PlatformInferenceBridge host={host}>
      <AgentsUiRuntimeProvider
        key={`${host.id}:${attempt}`}
        mode="live"
        authMode="host"
        routeMode="history"
        basePath={basePathFor(host.id)}
        initialRoute="/overview"
      >
        <HostWorkspaceBody
          host={host}
          hosts={hosts}
          onRetry={() => setAttempt((value) => value + 1)}
          onReauthorise={
            host.routingMode === "direct"
              ? () => {
                  if (activeWorkspace) clearDirectCredential(activeWorkspace.id, host.id);
                  navigate(`/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl ?? "")}&name=${encodeURIComponent(host.name)}`);
                }
              : undefined
          }
        />
      </AgentsUiRuntimeProvider>
    </PlatformInferenceBridge>
  );
}

function WorkspaceSkeleton({ title }: { title: string }) {
  return (
    <div className="ov-page" aria-busy="true">
      <div className="ov-title-row">
        <div className="ov-title-main">
          <h1 className="ov-title">{title}</h1>
        </div>
      </div>
      <div className="ov-kpis" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="ov-kpi cloud-skeleton-card">
            <span className="cloud-skeleton-line is-short" />
            <span className="cloud-skeleton-line is-value" />
            <span className="cloud-skeleton-line is-half" />
          </div>
        ))}
      </div>
      <div className="cloud-skeleton-panel" aria-hidden="true">
        <span className="cloud-skeleton-line is-short" />
        <span className="cloud-skeleton-line is-wide" />
        <span className="cloud-skeleton-line is-wide" />
      </div>
    </div>
  );
}

function WorkspaceFallback({
  host: loadedHost,
  hostId,
  hosts,
  children,
}: {
  host: CloudHost | null;
  hostId: string;
  hosts: CloudHost[];
  children: React.ReactNode;
}) {
  const cloud = useCloud();
  const navigate = useNavigate();
  const location = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const host = loadedHost ?? hosts.find(item => item.id === hostId) ?? null;
  const basePath = basePathFor(hostId);
  const path = location.pathname.startsWith(`${basePath}/`)
    ? location.pathname.slice(basePath.length)
    : "/overview";
  const displayName = cloud.account?.displayName || cloud.account?.email || "Workspace owner";

  const navGroups: ShellNavGroup[] = nexusNavigation("", navigate, host?.endpointUrl ? {
    path,
    go: (next) => navigate(`${basePath}${next}`),
  } : undefined);
  const server = buildHostServerContext({
    host,
    path,
    hosts,
    workspace: cloud.activeWorkspace,
    workspaces: cloud.workspaces,
    onSelectWorkspace: (workspaceId) => {
      cloud.selectWorkspace(workspaceId);
      navigate("/settings/connections");
    },
    onNavigate: navigate,
  });
  const paletteEntries = buildWorkspacePalette(navGroups, hosts, navigate);

  return (
    <AppShell
      brand={{ name: "Nexus", product: "AI Agents Platform", mark: <NexusMark size={20} />, onSelect: () => navigate("/overview") }}
      navGroups={navGroups}
      server={server}
      account={{
        name: displayName,
        detail: cloud.account?.email,
        title: cloud.account?.email,
        onAccount: () => navigate("/settings?section=account"),
        onSelect: () => navigate("/settings"),
        onAppearance: () => navigate("/settings?section=appearance"),
        onBilling: () => navigate("/usage"),
      }}
      theme={cloud.theme}
      onToggleTheme={() => cloud.setTheme(cloud.theme === "dark" ? "light" : "dark")}
      onSignOut={() => void cloud.logout()}
      productSwitcher={<ProductSwitcher />}
      onSearch={() => setPaletteOpen(true)}
      searchLabel="Search workspace…"
      navLabel="Agent Server navigation"
      overlay={
        paletteOpen ? (
          <CommandPalette
            entries={paletteEntries}
            onClose={() => setPaletteOpen(false)}
            placeholder="Jump to a page or server…"
          />
        ) : null
      }
    >
      {children}
    </AppShell>
  );
}

function buildHostServerContext({
  host,
  path,
  hosts,
  workspace,
  workspaces,
  onSelectWorkspace,
  onNavigate,
}: {
  host: CloudHost | null;
  path: string;
  hosts: CloudHost[];
  workspace: ReturnType<typeof useCloud>["activeWorkspace"];
  workspaces: ReturnType<typeof useCloud>["workspaces"];
  onSelectWorkspace: (workspaceId: string) => void;
  onNavigate: (to: string) => void;
}): ShellServerContext {
  return buildCloudServerContext({
    workspace, workspaces, hosts, activeHost: host, onSelectWorkspace,
    onSelectHost: item => item.endpointUrl ? onNavigate(serverTarget(item.id, path)) : openHostTarget(item, onNavigate),
    onConnect: () => onNavigate("/settings/connections/connect"),
    onManageConnections: () => onNavigate("/settings/connections"),
  });
}

function buildWorkspacePalette(
  navGroups: ShellNavGroup[],
  hosts: CloudHost[],
  navigate: (to: string) => void,
): ShellCommandEntry[] {
  const entries: ShellCommandEntry[] = [];
  for (const group of navGroups) {
    for (const item of group.items) {
      entries.push({
        id: `nav-${group.id ?? group.label}-${item.id}`,
        label: item.label,
        hint: group.label,
        kind: "page",
        icon: item.icon,
        onSelect: item.onSelect,
      });
    }
  }
  for (const host of hosts) {
    entries.push({
      id: `host-${host.id}`,
      label: host.name,
      hint: host.endpointUrl ? "Open workspace" : "Connection details",
      kind: "server",
      icon: Server as ShellIcon,
      onSelect: () => openHostTarget(host, navigate),
    });
  }
  return entries;
}

function HostWorkspaceBody({
  host,
  hosts,
  onRetry,
  onReauthorise,
}: {
  host: CloudHost;
  hosts: CloudHost[];
  onRetry: () => void;
  onReauthorise?: () => void;
}) {
  const cloud = useCloud();
  const reactLocation = useLocation();
  const reactNavigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const {
    route,
    navigate,
    connectionState,
    loadError,
    authNotice,
    session,
    approvals,
    permissions,
  } = useAgentsUi();

  const path = (route.split("?")[0] ?? "/overview").replace(/\/+$/, "") || "/overview";
  const basePath = basePathFor(host.id);
  const cloudSessionExpired = isCloudSessionExpiredNotice(authNotice);
  const returnTo = currentBrowserPath(`${reactLocation.pathname}${reactLocation.search}`);

  useEffect(() => {
    document.title = `${workspaceRouteTitle(route)} · ${host.name} — Nexus`;
  }, [host.name, route]);

  const pendingApprovals = approvals.filter((approval) => approval.status === "pending").length;

  const navGroups = useMemo<ShellNavGroup[]>(
    () =>
      nexusNavigation("", reactNavigate, {
        path,
        go: (next) => navigate(next),
        pendingApprovals,
      }),
    [navigate, path, pendingApprovals, reactNavigate],
  );

  const server = useMemo<ShellServerContext>(
    () =>
      buildHostServerContext({
        host,
        path,
        hosts,
        workspace: cloud.activeWorkspace,
        workspaces: cloud.workspaces,
        onSelectWorkspace: (workspaceId) => {
          cloud.selectWorkspace(workspaceId);
          reactNavigate("/settings/connections");
        },
        onNavigate: reactNavigate,
      }),
    [cloud, host, hosts, reactNavigate, path],
  );

  const paletteEntries = useMemo(() => {
    const entries: ShellCommandEntry[] = [];
    for (const group of navGroups) {
      for (const item of group.items) {
        entries.push({
          id: `nav-${group.id ?? group.label}-${item.id}`,
          label: item.label,
          hint: group.label,
          kind: "page",
          icon: item.icon,
          onSelect: item.onSelect,
        });
      }
    }
    for (const item of hosts) {
      entries.push({
        id: `host-${item.id}`,
        label: item.name,
        hint: item.endpointUrl ? "Open workspace" : "Connection details",
        kind: "server",
        icon: Server as ShellIcon,
        onSelect: () => item.endpointUrl ? reactNavigate(serverTarget(item.id, path)) : openHostTarget(item, reactNavigate),
      });
    }
    return entries;
  }, [hosts, navGroups, reactNavigate, path]);

  const displayName = cloud.account?.displayName || cloud.account?.email || "Workspace owner";

  return (
    <AppShell
      brand={{ name: "Nexus", product: "AI Agents Platform", mark: <NexusMark size={20} />, onSelect: () => reactNavigate("/overview") }}
      navGroups={navGroups}
      server={server}
      account={{
        name: displayName,
        detail: cloud.account?.email,
        title: cloud.account?.email,
        onAccount: () => reactNavigate("/settings?section=account"),
        onSelect: () => reactNavigate("/settings"),
        onAppearance: () => reactNavigate("/settings?section=appearance"),
        onBilling: () => reactNavigate("/usage"),
      }}
      theme={cloud.theme}
      onToggleTheme={() => cloud.setTheme(cloud.theme === "dark" ? "light" : "dark")}
      onSignOut={() => void cloud.logout()}
      productSwitcher={<ProductSwitcher />}
      headerActions={
        connectionState === "authenticated" ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="icon-btn"
              onClick={() => navigate("/approvals")}
              aria-label={pendingApprovals > 0 ? `Approvals · ${pendingApprovals} pending` : "Approvals"}
              title={
                pendingApprovals > 0
                  ? `${pendingApprovals} approval${pendingApprovals === 1 ? "" : "s"} pending`
                  : "Approvals"
              }
            >
              <Bell size={15} />
            </Button>
            {permissions.author || session?.role === "admin" ? (
              <Button variant="primary" onClick={() => navigate("/agents?new=1")}>
                <Plus size={15} />
                New agent
              </Button>
            ) : null}
          </>
        ) : undefined
      }
      onSearch={() => setPaletteOpen(true)}
      searchLabel="Search workspace…"
      navLabel="Agent Server navigation"
      overlay={
        paletteOpen ? (
          <CommandPalette
            entries={paletteEntries}
            onClose={() => setPaletteOpen(false)}
            placeholder="Jump to a page or server…"
          />
        ) : null
      }
    >
      {connectionState === "loading" ? (
        <WorkspaceSkeleton title="Connecting to Agent Server" />
      ) : connectionState === "offline" ? (
        <div className="cloud-stack">
          <div className="ov-title-row">
            <div className="ov-title-main">
              <h1 className="ov-title">{host.name}</h1>
            </div>
          </div>
          <div className="card card-pad">
            <div className="callout callout-danger" style={{ marginBottom: 14 }}>
              <AlertTriangle size={16} />
              <div>
                <strong>Agent Server unavailable</strong>
                <div>{loadError ?? "Could not authenticate against this Agent Server."}</div>
              </div>
            </div>
            <div className="row">
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
              {onReauthorise ? (
                <Button variant="secondary" onClick={onReauthorise}>
                  Re-pair server
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : connectionState === "unauthenticated" ? (
        <div className="cloud-stack">
          <div className="ov-title-row">
            <div className="ov-title-main">
              <h1 className="ov-title">{host.name}</h1>
            </div>
          </div>
          <div className="card card-pad">
            {cloudSessionExpired ? (
              <>
                <div className="callout callout-danger" role="alert" style={{ marginBottom: 14 }}>
                  <AlertTriangle size={16} />
                  <div>
                    <strong>Nexus session expired</strong>
                    <div>{authNotice || CLOUD_SESSION_AUTH_NOTICE}</div>
                  </div>
                </div>
                <div className="row">
                  <Button variant="primary" asChild>
                    <Link to={cloudLoginPath(returnTo)}>Sign in</Link>
                  </Button>
                  <Button variant="secondary" onClick={onRetry}>
                    Try again
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="callout callout-danger" role="alert" style={{ marginBottom: 14 }}>
                  <AlertTriangle size={16} />
                  <div>
                    <strong>Session expired or credential revoked</strong>
                    <div>
                      {authNotice || "The Agent Server rejected this session. Sign in again or re-pair the server."}
                    </div>
                  </div>
                </div>
                <div className="row">
                  <Button variant="primary" onClick={onRetry}>
                    Try again
                  </Button>
                  {onReauthorise ? (
                    <Button variant="secondary" onClick={onReauthorise}>
                      Re-pair server
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => reactNavigate(`/settings/connections/${host.id}`)}
                    >
                      Manage connection
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <AgentsRouteView route={route} />
      )}
    </AppShell>
  );
}

// Keep workspace base helper referenced for consumers reading route prefixes.
export { basePathFor };
