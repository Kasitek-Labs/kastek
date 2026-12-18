import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Rocket,
  Settings,
  Sun,
} from "lucide-react";
import { Avatar, Button, cx } from "@kasitek/agents-ui";
import { useCloud } from "./session";
import { OverviewPage } from "../features/OverviewPage";
import { HostsPage } from "../features/HostsPage";
import { ConnectHostPage } from "../features/ConnectHostPage";
import { HostDetailPage } from "../features/HostDetailPage";
import { HostWorkspacePage } from "../features/HostWorkspacePage";
import { DeploymentsPage } from "../features/DeploymentsPage";
import { UsagePage } from "../features/UsagePage";
import { SettingsPage } from "../features/SettingsPage";

const navItems = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/deployments", label: "Deployments", icon: Rocket, end: false },
  { to: "/usage", label: "Usage", icon: BarChart3, end: false },
];

export function CloudApp() {
  const {
    loading,
    error,
    account,
    workspaces,
    activeWorkspace,
    selectWorkspace,
    refresh,
    theme,
    setTheme,
  } = useCloud();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const titles: Record<string, string> = {
      "/": "Overview",
      "/deployments": "Deployments",
      "/usage": "Usage",
      "/settings": "Settings",
      "/settings/connections": "Connections",
      "/settings/connections/connect": "Connect Agent Server",
    };
    const title = location.pathname.endsWith("/workspace")
      ? "Workspace"
      : location.pathname.startsWith("/settings/connections/")
        ? "Connection"
        : (titles[location.pathname] ?? "KasiTek Cloud");
    document.title = `${title} — KasiTek Cloud`;
  }, [location.pathname]);

  if (loading && !account) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-heading">
            <h1>KasiTek Cloud</h1>
            <p>Loading workspace…</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !account) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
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

  const displayName = account?.displayName || account?.email || "Workspace owner";

  return (
    <div className={cx("console-shell", sidebarCollapsed && "sidebar-collapsed")}>
      {mobileNavOpen ? (
        <div className="sidebar-backdrop" role="presentation" onClick={() => setMobileNavOpen(false)} />
      ) : null}
      <aside className={cx("sidebar", mobileNavOpen && "mobile-open")} aria-label="Cloud navigation">
        <div className="sidebar-head">
          <div className="brand-row">
            <div className="brand">
              <span className="brand-mark" aria-hidden="true">
                K
              </span>
              <span className="brand-text">KasiTek Cloud</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSidebarCollapsed((current) => !current)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          </div>
          <div className="workspace-switcher">
            <span className="workspace-avatar" aria-hidden="true">
              KC
            </span>
            <span className="ws-copy" style={{ minWidth: 0, flex: 1 }}>
              <select
                className="cloud-workspace-select"
                aria-label="Workspace"
                value={activeWorkspace?.id ?? ""}
                onChange={(event) => selectWorkspace(event.target.value)}
              >
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
              <span className="ws-sub">
                {activeWorkspace ? `${activeWorkspace.role} · ${activeWorkspace.slug}` : "No workspace"}
              </span>
            </span>
          </div>
        </div>
        <nav className="sidebar-scroll" aria-label="Primary">
          <div className="nav-section">
            <span className="nav-label">Workspace</span>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => cx("nav-item", isActive && "active")}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
          <div className="nav-section">
            <span className="nav-label">Account</span>
            <NavLink to="/settings" className={({ isActive }) => cx("nav-item", isActive && "active")}>
              <Settings size={16} aria-hidden="true" />
              <span>Settings</span>
            </NavLink>
          </div>
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className="account-chip"
            style={{ border: 0, background: "transparent", width: "100%", textAlign: "left" }}
            title={account?.email}
            onClick={() => navigate("/settings")}
          >
            <Avatar name={displayName} />
            <span className="account-copy" style={{ minWidth: 0 }}>
              <span className="account-name">{displayName}</span>
              <span className="account-role">{account?.email}</span>
            </span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={19} />
          </button>
          <div className="topbar-spacer" />
          <div className="topbar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => void refresh()}
              aria-label="Refresh workspace data"
              title="Refresh workspace data"
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>
        <main className="page">
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/connections" element={<HostsPage />} />
            <Route path="/settings/connections/connect" element={<ConnectHostPage />} />
            <Route path="/settings/connections/:hostId" element={<HostDetailPage />} />
            <Route path="/settings/connections/:hostId/workspace" element={<HostWorkspacePage />} />
            <Route path="/deployments" element={<DeploymentsPage />} />
            <Route path="/usage" element={<UsagePage />} />
            <Route path="/hosts" element={<Navigate to="/settings/connections" replace />} />
            <Route path="/hosts/connect" element={<Navigate to="/settings/connections/connect" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
