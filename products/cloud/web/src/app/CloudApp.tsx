import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  LayoutDashboard,
  Plug,
  Rocket,
  Server,
  Settings,
} from "lucide-react";
import type { CloudHost } from "@kasitek-labs/contracts";
import {
  AppShell,
  Button,
  CommandPalette,
  KasiTekMark,
  type ShellCommandEntry,
  type ShellIcon,
  type ShellServerContext,
} from "@kasitek/agents-ui";
import { cloudApi } from "./api";
import { CloudLanding } from "./CloudLanding";
import {
  buildCloudNavGroups,
  buildCloudServerContext,
  openHostTarget,
  pickOverviewHost,
} from "./nav";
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

export function CloudApp() {
  const {
    loading,
    error,
    account,
    workspaces,
    activeWorkspace,
    selectWorkspace,
    refresh,
    refreshVersion,
    theme,
    setTheme,
  } = useCloud();
  const [hosts, setHosts] = useState<CloudHost[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const workspaceMatch = WORKSPACE_PATH.exec(location.pathname);
  const inWorkspace = Boolean(workspaceMatch);

  useEffect(() => {
    if (location.pathname === "/" || !activeWorkspace) return;
    let cancelled = false;
    cloudApi
      .listHosts(activeWorkspace.id)
      .then((result) => {
        if (!cancelled) setHosts(result.hosts);
      })
      .catch(() => {
        if (!cancelled) setHosts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWorkspace, location.pathname, refreshVersion]);

  useEffect(() => {
    if (inWorkspace || location.pathname === "/") return;
    const titles: Record<string, string> = {
      "/overview": "Overview",
      "/deployments": "Deployments",
      "/usage": "Usage",
      "/settings": "Settings",
      "/settings/connections": "Connections",
      "/settings/connections/connect": "Connect Agent Server",
    };
    const title =
      titles[location.pathname] ??
      (location.pathname.startsWith("/settings/connections/") ? "Connection" : "KasiTek Cloud");
    document.title = `${title} — KasiTek Cloud`;
  }, [location.pathname, inWorkspace]);

  const paletteEntries = useMemo<ShellCommandEntry[]>(() => {
    const pages: Array<{ label: string; hint: string; icon: ShellIcon; to: string }> = [
      { label: "Overview", hint: "Cloud", icon: LayoutDashboard, to: "/overview" },
      { label: "Deployments", hint: "Cloud", icon: Rocket, to: "/deployments" },
      { label: "Usage", hint: "Cloud", icon: BarChart3, to: "/usage" },
      { label: "Connections", hint: "Settings", icon: Server, to: "/settings/connections" },
      { label: "Connect Agent Server", hint: "Settings", icon: Plug, to: "/settings/connections/connect" },
      { label: "Settings", hint: "Cloud", icon: Settings, to: "/settings" },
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

  if (location.pathname === "/") {
    return <CloudLanding />;
  }

  if (loading && !account) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">
              <KasiTekMark />
            </span>
            <span className="auth-brand-copy">
              <strong>KasiTek</strong>
              <span>Cloud</span>
            </span>
          </div>
          <div className="auth-heading">
            <h1>Loading workspace</h1>
            <p>Connecting to KasiTek Cloud…</p>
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
              <KasiTekMark />
            </span>
            <span className="auth-brand-copy">
              <strong>KasiTek</strong>
              <span>Cloud</span>
            </span>
          </div>
          <div className="auth-heading">
            <h1>KasiTek Cloud</h1>
            <p>{error}</p>
          </div>
          <div className="callout callout-warning" style={{ marginTop: 16 }}>
            <AlertTriangle size={16} />
            <div>
              <strong>Cloud API unavailable</strong>
              <div className="muted">Start the control plane with `pnpm dev:cloud-api` and retry.</div>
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

  if (inWorkspace && workspaceMatch?.[1]) {
    return <HostWorkspacePage hostId={decodeURIComponent(workspaceMatch[1])} hosts={hosts} />;
  }

  const displayName = account?.displayName || account?.email || "Workspace owner";

  const navGroups = buildCloudNavGroups(location.pathname, (to) => navigate(to));
  const overviewHost = location.pathname === "/overview" ? pickOverviewHost(hosts) : null;
  const server: ShellServerContext = buildCloudServerContext({
    workspace: activeWorkspace,
    workspaces,
    hosts,
    activeHost: overviewHost,
    cloudScope: !overviewHost,
    onSelectWorkspace: selectWorkspace,
    onSelectCloud: () => navigate("/overview"),
    onSelectHost: (host) => openHostTarget(host, navigate),
    onConnect: () => navigate("/settings/connections/connect"),
  });
  const headerActions =
    location.pathname === "/overview" && overviewHost ? (
      <Link
        to={`/settings/connections/${overviewHost.id}/workspace/overview`}
        className="btn btn-primary btn-sm"
        aria-label="Open workspace" title="Open workspace"
      >
        <span className="cloud-open-label">Open workspace</span>
        <ArrowUpRight size={14} />
      </Link>
    ) : undefined;
  return (
    <AppShell
      brand={{ name: "KasiTek", product: "Cloud", onSelect: () => navigate("/overview") }}
      navGroups={navGroups}
      server={server}
      account={{
        name: displayName,
        detail: account?.email,
        title: account?.email,
        onSelect: () => navigate("/settings"),
      }}
      theme={theme}
      onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
      headerActions={headerActions}
      onSearch={() => setPaletteOpen(true)}
      searchLabel="Search Cloud…"
      navLabel="Cloud navigation"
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
      <Routes>
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/connections" element={<HostsPage />} />
        <Route path="/settings/connections/connect" element={<ConnectHostPage />} />
        <Route path="/settings/connections/:hostId" element={<HostDetailPage />} />
        <Route path="/settings/connections/:hostId/workspace/*" element={<HostWorkspacePage hosts={hosts} />} />
        <Route path="/deployments" element={<DeploymentsPage />} />
        <Route path="/usage" element={<UsagePage />} />
        <Route path="/hosts" element={<Navigate to="/settings/connections" replace />} />
        <Route path="/hosts/connect" element={<Navigate to="/settings/connections/connect" replace />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </AppShell>
  );
}
