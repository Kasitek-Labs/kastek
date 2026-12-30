import { useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  LayoutDashboard,
  Plug,
  Rocket,
  Server,
  Settings,
} from "@kasitek-labs/ui/icons";
import type { CloudHost } from "@kasitek-labs/contracts";
import {
  AppShell,
  Button,
  CommandPalette,
  type ShellCommandEntry,
  type ShellIcon,
  type ShellServerContext,
} from "@/nexus-ui";
import { cloudApi } from "./api";
import { ProductSwitcher } from "./ProductSwitcher";
import { CloudLanding } from "./CloudLanding";
import { NexusGetStarted, NexusLogin } from "./NexusAuth";
import {
  NexusMark,
  buildCloudServerContext,
  openHostTarget,
  pickOverviewHost,
} from "./nav";
import { nexusNavigation } from "./navigation";
import { useCloud } from "./session";
import { OverviewPage } from "../features/OverviewPage";
import { HostsPage } from "../features/HostsPage";
import { ConnectHostPage } from "../features/ConnectHostPage";
import { HostDetailPage } from "../features/HostDetailPage";
import { HostWorkspacePage } from "../features/HostWorkspacePage";
import { DeploymentsPage } from "../features/DeploymentsPage";
import { UsagePage } from "../features/UsagePage";
import { SettingsPage } from "../features/SettingsPage";

const WORKSPACE_PATH = /^\/settings\/connections\/([^/]+)\/workspace(?:\/.*)?$/;
const AUTH_PATHS = new Set(["/", "/pricing", "/get-started", "/login"]);

export function CloudApp() {
  const {
    loading,
    error,
    unauthenticated,
    account,
    workspaces,
    activeWorkspace,
    selectWorkspace,
    refresh,
    refreshVersion,
    theme,
    setTheme,
    logout,
  } = useCloud();
  const [loadedHosts, setHosts] = useState<CloudHost[]>([]);
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const hosts = useMemo(() => loadedHosts.filter(h => h.workspaceId === activeWorkspace?.id), [loadedHosts, activeWorkspace?.id]);
  const workspaceMatch = WORKSPACE_PATH.exec(location.pathname);
  const inWorkspace = Boolean(workspaceMatch);

  useEffect(() => {
    if (AUTH_PATHS.has(location.pathname) || !activeWorkspace) return;
    let cancelled = false;
    cloudApi
      .listHosts(activeWorkspace.id)
      .then((result) => {
        if (!cancelled) setHosts(result.hosts);
      })
      .catch(() => {
        if (!cancelled) setHosts([]);
      });
    cloudApi
      .getSelection(activeWorkspace.id)
      .then((result) => {
        if (!cancelled) setSelectedHostId(result.hostId);
      })
      .catch(() => {
        if (!cancelled) setSelectedHostId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, location.pathname, refreshVersion]);

  useEffect(() => {
    if (inWorkspace || AUTH_PATHS.has(location.pathname)) return;
    const titles: Record<string, string> = {
      "/overview": "Overview",
      "/deployments": "Deployments",
      "/usage": "Usage",
      "/settings": "Settings",
      "/settings/connections": "Connections",
      "/settings/connections/connect": "Connect Agent Server",
      "/settings/connections/new": "Connect Agent Server",
    };
    const title =
      titles[location.pathname] ??
      (location.pathname.startsWith("/settings/connections/") ? "Connection" : "Nexus");
    document.title = `${title} — Nexus`;
  }, [location.pathname, inWorkspace]);

  const paletteEntries = useMemo<ShellCommandEntry[]>(() => {
    const pages: Array<{ label: string; hint: string; icon: ShellIcon; to: string }> = [
      { label: "Overview", hint: "Nexus", icon: LayoutDashboard, to: "/overview" },
      { label: "Deployments", hint: "Nexus", icon: Rocket, to: "/deployments" },
      { label: "Billing & usage", hint: "Workspace", icon: BarChart3, to: "/usage" },
      { label: "Connections", hint: "Settings", icon: Server, to: "/settings/connections" },
      { label: "Connect Agent Server", hint: "Settings", icon: Plug, to: "/settings/connections/connect" },
      { label: "Settings", hint: "Nexus", icon: Settings, to: "/settings" },
    ];
    return [
      ...pages.map((page) => ({
        id: `page-${page.to}`,
        label: page.label,
        hint: page.hint,
        kind: "page",
        icon: page.icon,
        onSelect: () => navigate(page.to),
      })),
      ...hosts.map((host) => ({
        id: `host-${host.id}`,
        label: host.name,
        hint: host.endpointUrl ? "Open workspace" : "Connection details",
        kind: "server",
        icon: Server as ShellIcon,
        onSelect: () => openHostTarget(host, navigate),
      })),
    ];
  }, [hosts, navigate]);

  if (location.pathname === "/get-started") {
    return <NexusGetStarted />;
  }

  if (location.pathname === "/login") {
    return <NexusLogin />;
  }

  if (location.pathname === "/" || location.pathname === "/pricing") {
    return <CloudLanding pricing={location.pathname === "/pricing"} />;
  }

  if (loading && !account) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">
              <NexusMark />
            </span>
            <span className="auth-brand-copy">
              <strong>Nexus</strong>
              <span>AI Agents Platform</span>
            </span>
          </div>
          <div className="auth-heading">
            <h1>Loading workspace</h1>
            <p>Connecting to Nexus…</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !account) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">
              <NexusMark />
            </span>
            <span className="auth-brand-copy">
              <strong>Nexus</strong>
              <span>AI Agents Platform</span>
            </span>
          </div>
          <div className="auth-heading">
            <h1>Nexus</h1>
            <p>{error}</p>
          </div>
          <div className="callout callout-warning" style={{ marginTop: 16 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Nexus API unavailable</strong>
            </div>
          </div>
          <div style={{ marginTop: 16 }}>
            <Button variant="primary" onClick={() => void refresh()}>
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (unauthenticated && !account) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }

  if (inWorkspace && workspaceMatch?.[1]) {
    return <HostWorkspacePage key={`${activeWorkspace?.id}:${workspaceMatch[1]}`} hostId={decodeURIComponent(workspaceMatch[1])} hosts={hosts} />;
  }

  const displayName = account?.displayName || account?.email || "Workspace owner";

  const selected = hosts.find(h => h.id === selectedHostId && h.endpointUrl) ?? pickOverviewHost(hosts);
  const navGroups = nexusNavigation(location.pathname, navigate, selected ? {
    path: "", go: next => navigate(`/settings/connections/${selected.id}/workspace${next}`),
  } : undefined);
  const server: ShellServerContext = buildCloudServerContext({
    workspace: activeWorkspace,
    workspaces,
    hosts,
    activeHost: selected,
    onSelectWorkspace: selectWorkspace,
    onSelectHost: (host) => openHostTarget(host, navigate),
    onConnect: () => navigate("/settings/connections/connect"),
    onManageConnections: () => navigate("/settings/connections"),
  });
  return (
    <AppShell
      brand={{ name: "Nexus", product: "AI Agents Platform", mark: <NexusMark size={20} />, onSelect: () => navigate("/overview") }}
      navGroups={navGroups}
      server={server}
      account={{
        name: displayName,
        detail: account?.email,
        title: account?.email,
        onAccount: () => navigate("/settings?section=account"),
        onSelect: () => navigate("/settings"),
        onAppearance: () => navigate("/settings?section=appearance"),
        onBilling: () => navigate("/usage"),
      }}
      theme={theme}
      onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
      onSignOut={() => void logout()}
      productSwitcher={<ProductSwitcher />}
      onSearch={() => setPaletteOpen(true)}
      searchLabel="Search Nexus…"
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
      <Routes key={activeWorkspace?.id}>
        <Route path="/overview" element={<OverviewPage selectedHostId={selectedHostId} />} />
        <Route path="/settings" element={<SettingsPage serverId={selected?.id} />} />
        <Route path="/settings/connections" element={<HostsPage />} />
        <Route path="/settings/connections/connect" element={<ConnectHostPage />} />
        <Route path="/settings/connections/new" element={<ConnectHostPage />} />
        <Route path="/settings/connections/:hostId" element={<HostDetailPage />} />
        <Route path="/settings/connections/:hostId/workspace/*" element={<HostWorkspacePage hosts={hosts} />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/usage" element={<UsagePage serverId={selected?.id} />} />
        <Route path="/hosts" element={<Navigate to="/settings/connections" replace />} />
        <Route path="/hosts/connect" element={<Navigate to="/settings/connections/connect" replace />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </AppShell>
  );
}
