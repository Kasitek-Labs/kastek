import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useSpectra } from "./state/session";
import { Brand, Loading, RolePill, SpectraMark } from "./components/ui";
import { LandingPage } from "./pages/Landing";
import { LoginPage } from "./pages/Login";
import { OverviewPage } from "./pages/Overview";
import { SuitesPage, SuiteDetailPage } from "./pages/Suites";
import { TargetsPage, TargetEditorPage } from "./pages/Targets";
import { RunsPage, RunDetailPage } from "./pages/Runs";
import { BaselinesPage } from "./pages/Baselines";
import { SettingsPage } from "./pages/Settings";
import { ServersPage } from "./pages/Servers";
import { DirectPage, DirectResultsPage, DirectBaselinesPage, DirectConnectionPage } from "./pages/Direct";

function useDirectMode(): boolean {
  const { activeDirect, activeDirectToken, directTokenVersion } = useSpectra();
  void directTokenVersion;
  return Boolean(activeDirect && activeDirectToken);
}

function BootScreen() {
  return (
    <div className="boot-screen">
      <SpectraMark size={44} />
      <Loading label="Starting Spectra…" />
    </div>
  );
}

function ManagedShell() {
  const { account, workspaces, activeWorkspace, selectWorkspace, logout } = useSpectra();
  const navigate = useNavigate();
  if (!activeWorkspace) return <Navigate to="/login" replace />;

  const navItems = [
    { to: "/overview", label: "Overview" },
    { to: "/suites", label: "Suites" },
    { to: "/targets", label: "Targets" },
    { to: "/runs", label: "Runs" },
    { to: "/baselines", label: "Baselines" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/overview" className="sidebar-brand">
          <Brand />
        </Link>
        <div className="workspace-block">
          <label className="workspace-label" htmlFor="workspace-switcher">
            Workspace
          </label>
          <select
            id="workspace-switcher"
            aria-label="Switch workspace"
            value={activeWorkspace.id}
            onChange={(event) => {
              selectWorkspace(event.target.value);
              navigate("/overview");
            }}
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
          <div className="workspace-meta">
            <RolePill role={activeWorkspace.role} />
            <span className="muted small">{activeWorkspace.kind === "personal" ? "Personal workspace" : "Team workspace"}</span>
          </div>
        </div>
        <nav className="sidebar-nav" aria-label="Spectra workspace">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              {item.label}
            </NavLink>
          ))}
          <div className="nav-divider" />
          <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            Settings
          </NavLink>
          <NavLink to="/servers" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            Self-hosted servers
          </NavLink>
        </nav>
        <div className="sidebar-foot">
          <div className="account-chip">
            <span className="avatar-dot" aria-hidden="true">
              {(account?.displayName ?? account?.email ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{account?.displayName}</strong>
              <small>{account?.email}</small>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">
        <div className="managed-banner">
          <span className="dot-live" aria-hidden="true" /> Managed workspace · {activeWorkspace.name}
        </div>
        <div className="main-inner" key={`${activeWorkspace.id}-${activeWorkspace.role}`}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function DirectShell() {
  const { activeDirect, activeDirectToken, disconnectDirect, directTokenVersion } = useSpectra();
  const navigate = useNavigate();
  void directTokenVersion;
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  const navItems = [
    { to: "/direct", label: "Workspace", end: true },
    { to: "/direct/results", label: "Results & compare" },
    { to: "/direct/baselines", label: "Baselines" },
    { to: "/direct/connection", label: "Connection" },
  ];
  return (
    <div className="app-shell direct-shell">
      <aside className="sidebar">
        <Link to="/direct" className="sidebar-brand">
          <Brand />
        </Link>
        <div className="workspace-block">
          <span className="direct-chip">Direct connection</span>
          <strong className="direct-name">{activeDirect.name}</strong>
          <code className="direct-url">{activeDirect.baseUrl}</code>
          <span className="muted small">{activeDirect.workspaceName}</span>
        </div>
        <nav className="sidebar-nav" aria-label="Self-hosted server">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p className="small muted sidebar-note">
            Browser talks only to your server. Hosted storage receives no workspace content in direct mode.
          </p>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              disconnectDirect();
              navigate("/servers");
            }}
          >
            Disconnect
          </button>
        </div>
      </aside>
      <main className="main">
        <div className="managed-banner direct-banner">
          <span className="dot-direct" aria-hidden="true" /> Direct · {activeDirect.baseUrl} · API {activeDirect.apiVersion}
        </div>
        <div className="main-inner" key={`${activeDirect.id}-${directTokenVersion}`}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function AuthenticatedRoute({ children, direct }: { children: ReactNode; direct?: boolean }) {
  const { unauthenticated, activeWorkspace, directRevoked } = useSpectra();
  const directMode = useDirectMode();
  if (!direct && unauthenticated) return <Navigate to="/login" replace />;
  if (!direct && directMode) return <Navigate to="/direct" replace />;
  if (!direct && !activeWorkspace) return <Navigate to="/login" replace />;
  if (direct && !directMode) return <Navigate to={directRevoked ? "/servers?revoked=1" : "/servers"} replace />;
  return <>{children}</>;
}

function HomeRedirect() {
  const { unauthenticated } = useSpectra();
  const directMode = useDirectMode();
  if (directMode) return <Navigate to="/direct" replace />;
  if (!unauthenticated) return <Navigate to="/overview" replace />;
  return <LandingPage />;
}

function NotFound() {
  const location = useLocation();
  return (
    <div className="auth-page">
      <div className="auth-card">
        <SpectraMark size={40} />
        <h1>Page not found</h1>
        <p className="muted">
          Nothing lives at <code>{location.pathname}</code>.
        </p>
        <Link className="btn btn-primary" to="/">
          Back to Spectra
        </Link>
      </div>
    </div>
  );
}

export function App() {
  const { booting } = useSpectra();
  if (booting) return <BootScreen />;
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/servers" element={<ServersPage />} />
      <Route
        element={
          <AuthenticatedRoute>
            <ManagedShell />
          </AuthenticatedRoute>
        }
      >
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/suites" element={<SuitesPage />} />
        <Route path="/suites/:suiteId" element={<SuiteDetailPage />} />
        <Route path="/targets" element={<TargetsPage />} />
        <Route path="/targets/new" element={<TargetEditorPage />} />
        <Route path="/targets/:targetId" element={<TargetEditorPage />} />
        <Route path="/runs" element={<RunsPage />} />
        <Route path="/runs/:runId" element={<RunDetailPage />} />
        <Route path="/baselines" element={<BaselinesPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route
        element={
          <AuthenticatedRoute direct>
            <DirectShell />
          </AuthenticatedRoute>
        }
      >
        <Route path="/direct" element={<DirectPage />} />
        <Route path="/direct/results" element={<DirectResultsPage />} />
        <Route path="/direct/baselines" element={<DirectBaselinesPage />} />
        <Route path="/direct/connection" element={<DirectConnectionPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
