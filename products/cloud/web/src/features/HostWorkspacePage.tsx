import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  House,
  Plus,
  Rocket,
  Server,
  Settings,
} from "lucide-react";
import type { CloudHost } from "@kasitek-labs/contracts";
import {
  AppShell,
  Button,
  CommandPalette,
  EmptyState,
  ShellOptionRow,
  buildWorkspaceNavGroups,
  workspaceRouteTitle,
  type ShellCommandEntry,
  type ShellIcon,
  type ShellNavGroup,
  type ShellServerContext,
} from "@kasitek/agents-ui";
import { configureAgentsUiApi } from "@kasitek/agents-ui/api";
import { useAgentsUi } from "@kasitek/agents-ui/context";
import { AgentsRouteView } from "@kasitek/agents-ui/routes";
import { AgentsUiRuntimeProvider } from "@kasitek/agents-ui/store";
import { cloudApi, errorMessage } from "@/app/api";
import { NexusMark, hostDescription, openHostTarget } from "@/app/nav";
import { useCloud } from "@/app/session";
import { hostStatusTone } from "./common";

const basePathFor = (hostId: string) => `/settings/connections/${hostId}/workspace`;

export function HostWorkspacePage({ hostId: hostIdProp, hosts = [] }: { hostId?: string; hosts?: CloudHost[] }) {
  const { activeWorkspace, account } = useCloud();
  const params = useParams<{ hostId?: string }>();
  const hostId = hostIdProp ?? params.hostId;
  const [host, setHost] = useState<CloudHost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!activeWorkspace || !hostId) return;
    let cancelled = false;
    setError(null);
    cloudApi
      .getHost(activeWorkspace.id, hostId)
      .then((result) => {
        if (!cancelled) setHost(result.host);
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, hostId, attempt]);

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
            description="This managed deployment has no endpoint yet. Open the workspace once provisioning completes."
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

  const apiBase = `/api/v1/workspaces/${encodeURIComponent(activeWorkspace.id)}/hosts/${encodeURIComponent(host.id)}/server`;
  configureAgentsUiApi({
    apiBase,
    uiBase: `${apiBase}/ui`,
    credentials: "same-origin",
    fetchImpl: (input, init) => {
      const headers = new Headers(init?.headers);
      if (account?.email) headers.set("x-cloud-account-email", account.email);
      if (account?.displayName) headers.set("x-cloud-account-name", account.displayName);
      return fetch(input, { ...init, headers, credentials: "include" });
    },
  });

  return (
    <AgentsUiRuntimeProvider
      key={`${host.id}:${attempt}`}
      mode="live"
      authMode="host"
      routeMode="history"
      basePath={basePathFor(host.id)}
      initialRoute="/overview"
      themeKey="kasitek-cloud:theme"
    >
      <HostWorkspaceBody host={host} hosts={hosts} onRetry={() => setAttempt((value) => value + 1)} />
    </AgentsUiRuntimeProvider>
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
  host,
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
  const basePath = basePathFor(hostId);
  const path = location.pathname.startsWith(`${basePath}/`)
    ? location.pathname.slice(basePath.length)
    : "/overview";
  const displayName = cloud.account?.displayName || cloud.account?.email || "Workspace owner";

  const navGroups: ShellNavGroup[] = buildHostNavGroups({
    host,
    path,
    navigateHost: (next) => navigate(`${basePath}${next}`),
    navigateCloud: navigate,
  });
  const server = buildHostServerContext({
    host,
    hostId,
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
        onSelect: () => navigate("/settings"),
      }}
      theme={cloud.theme}
      onToggleTheme={() => cloud.setTheme(cloud.theme === "dark" ? "light" : "dark")}
      onSearch={() => setPaletteOpen(true)}
      searchLabel="Search workspace…"
      navLabel="Workspace navigation"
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

function buildHostNavGroups({
  host,
  path,
  navigateHost,
  navigateCloud,
  pendingApprovals,
}: {
  host: CloudHost | null;
  path: string;
  navigateHost: (next: string) => void;
  navigateCloud: (to: string) => void;
  pendingApprovals?: number;
}): ShellNavGroup[] {
  const workspaceGroups = buildWorkspaceNavGroups(path, navigateHost, { pendingApprovals }).map(
    (group, index) =>
      index === 0
        ? { ...group, id: "agent-server", label: "Agent Server" }
        : { ...group, id: group.id ?? `group-${index}` },
  );
  const hostLabel = host?.name ?? "Agent Server";
  return [
    ...workspaceGroups,
    {
      id: "cloud",
      label: "Nexus",
      collapsible: false,
      items: [
        {
          id: "cloud-overview",
          label: "Nexus overview",
          icon: House,
          active: false,
          title: `${hostLabel} · Nexus overview`,
          onSelect: () => navigateCloud("/overview"),
        },
        {
          id: "cloud-deployments",
          label: "Deployments",
          icon: Rocket,
          active: false,
          title: "Nexus deployments",
          onSelect: () => navigateCloud("/deployments"),
        },
        {
          id: "cloud-usage",
          label: "Nexus usage",
          icon: BarChart3,
          active: false,
          title: "Nexus usage",
          onSelect: () => navigateCloud("/usage"),
        },
        {
          id: "cloud-settings",
          label: "Nexus settings",
          icon: Settings,
          active: false,
          title: "Nexus settings",
          onSelect: () => navigateCloud("/settings"),
        },
      ],
    },
  ];
}

function buildHostServerContext({
  host,
  hostId,
  hosts,
  workspace,
  workspaces,
  onSelectWorkspace,
  onNavigate,
}: {
  host: CloudHost | null;
  hostId: string;
  hosts: CloudHost[];
  workspace: ReturnType<typeof useCloud>["activeWorkspace"];
  workspaces: ReturnType<typeof useCloud>["workspaces"];
  onSelectWorkspace: (workspaceId: string) => void;
  onNavigate: (to: string) => void;
}): ShellServerContext {
  const options = [
    {
      id: "cloud",
      label: "Nexus overview",
      description: "Workspace summary",
      icon: <NexusMark size={14} />,
      active: false,
      onSelect: () => onNavigate("/overview"),
    },
    ...hosts.map((item) => ({
      id: item.id,
      label: item.name,
      description: item.endpointUrl ?? hostDescription(item),
      icon: <Server size={14} />,
      tone: hostStatusTone(item.status),
      active: item.id === hostId,
      onSelect: () => openHostTarget(item, onNavigate),
    })),
  ];

  return {
    icon: <Server size={13} />,
    label: host?.name ?? "Agent Server",
    meta: host?.endpointUrl?.replace(/^https?:\/\//, ""),
    tone: host ? hostStatusTone(host.status) : "neutral",
    optionsLabel: "Agent Servers",
    options,
    children: (
      <>
        {workspaces.length > 0 ? (
          <ShellOptionRow label="Workspace">
            <select
              className="cloud-shell-select"
              aria-label="Workspace"
              value={workspace?.id ?? ""}
              onChange={(event) => onSelectWorkspace(event.target.value)}
            >
              {workspaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </ShellOptionRow>
        ) : null}
        {workspace ? (
          <div className="cloud-shell-context">
            <span className="cloud-shell-context-role">{workspace.role}</span>
            <span className="mono">{workspace.slug}</span>
          </div>
        ) : null}
        {hostId ? (
          <div className="cloud-shell-context">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate(`/settings/connections/${hostId}`)}
            >
              Connection details
            </button>
          </div>
        ) : null}
      </>
    ),
  };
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
}: {
  host: CloudHost;
  hosts: CloudHost[];
  onRetry: () => void;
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
    session,
    toast,
    dismissToast,
    approvals,
    permissions,
  } = useAgentsUi();

  const path = (route.split("?")[0] ?? "/overview").replace(/\/+$/, "") || "/overview";
  const basePath = basePathFor(host.id);

  useEffect(() => {
    document.title = `${workspaceRouteTitle(route)} · ${host.name} — Nexus`;
  }, [host.name, route]);

  const pendingApprovals = approvals.filter((approval) => approval.status === "pending").length;

  const navGroups = useMemo<ShellNavGroup[]>(
    () =>
      buildHostNavGroups({
        host,
        path,
        navigateHost: (next) => navigate(next),
        navigateCloud: reactNavigate,
        pendingApprovals,
      }),
    [host, navigate, path, pendingApprovals, reactNavigate],
  );

  const server = useMemo<ShellServerContext>(
    () =>
      buildHostServerContext({
        host,
        hostId: host.id,
        hosts,
        workspace: cloud.activeWorkspace,
        workspaces: cloud.workspaces,
        onSelectWorkspace: (workspaceId) => {
          cloud.selectWorkspace(workspaceId);
          reactNavigate("/settings/connections");
        },
        onNavigate: reactNavigate,
      }),
    [cloud, host, hosts, reactNavigate],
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
        onSelect: () => openHostTarget(item, reactNavigate),
      });
    }
    return entries;
  }, [hosts, navGroups, reactNavigate]);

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
        onSelect: () => reactNavigate("/settings"),
      }}
      theme={cloud.theme}
      onToggleTheme={() => cloud.setTheme(cloud.theme === "dark" ? "light" : "dark")}
      headerActions={
        connectionState === "authenticated" ? (
          <>
            <button
              type="button"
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
            </button>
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
      navLabel="Workspace navigation"
      toast={toast ? { message: toast.message, tone: toast.tone } : null}
      onDismissToast={dismissToast}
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
            <Button variant="primary" onClick={onRetry}>
              Retry
            </Button>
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
