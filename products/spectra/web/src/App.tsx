import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useSpectra } from "./state/session";
import { useWorkflow } from "./state/workflow";
import { Brand, Loading, RolePill, SpectraMark } from "./components/ui";
import { Icon } from "./components/Icon";
import { ConfirmDialog, SearchPalette, type PaletteLink } from "./components/workflow";
import { NewRunModalProvider, useNewRunModal } from "./components/NewRunModal";
import { LandingPage } from "./pages/Landing";
import { LoginPage } from "./pages/Login";
import { OverviewPage } from "./pages/Overview";
import { SuitesPage, SuiteDetailPage } from "./pages/Suites";
import { TargetsPage, TargetEditorPage } from "./pages/Targets";
import { RunsPage, RunDetailPage } from "./pages/Runs";
import { BaselinesPage } from "./pages/Baselines";
import { SettingsPage } from "./pages/Settings";
import { ServersPage } from "./pages/Servers";
import { DirectPage, DirectResultsPage, DirectConnectionPage } from "./pages/Direct";
import { ProfilesPage, ProfileDetailPage } from "./pages/workflows/Profiles";
import { PlansPage, PlanDetailPage } from "./pages/workflows/Plans";
import { LibraryPage } from "./pages/workflows/Library";
import { TriagePage, RegressionDetailPage } from "./pages/workflows/Triage";
import { CapturesPage } from "./pages/workflows/Captures";
import { ConnectionsPage } from "./pages/workflows/Connections";
import { EnvironmentsPage } from "./pages/workflows/Environments";

interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function useSearchShortcut(open: boolean, setOpen: (next: boolean) => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);
}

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
  const { activeWorkspace } = useSpectra();
  if (!activeWorkspace) return <Navigate to="/login" replace />;
  return (
    <NewRunModalProvider>
      <ManagedShellContent />
    </NewRunModalProvider>
  );
}

function ManagedShellContent() {
  const { account, workspaces, activeWorkspace, selectWorkspace, logout } = useSpectra();
  const { canRun, dirty, setDirty } = useWorkflow();
  const { openNewRun } = useNewRunModal();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const [pendingWorkspace, setPendingWorkspace] = useState<string | null>(null);
  useSearchShortcut(searchOpen, setSearchOpen);
  if (!activeWorkspace) return <Navigate to="/login" replace />;

  const navGroups: NavGroup[] = [
    {
      label: "Evaluate",
      items: [
        { to: "/overview", label: "Overview", icon: "House" },
        { to: "/runs", label: "Runs", icon: "Play" },
        { to: "/baselines", label: "Baselines", icon: "Archive" },
        { to: "/triage", label: "Regressions & triage", icon: "GitBranch" },
      ],
    },
    {
      label: "Author",
      items: [
        { to: "/suites", label: "Suites", icon: "Layers" },
        { to: "/profiles", label: "Agent profiles", icon: "Bot" },
        { to: "/plans", label: "Regression plans", icon: "FlaskConical" },
        { to: "/library", label: "Library", icon: "Library" },
      ],
    },
    {
      label: "Infrastructure",
      items: [
        { to: "/targets", label: "Targets", icon: "Crosshair" },
        { to: "/environments", label: "Environments", icon: "Box" },
        { to: "/connections", label: "Connections & runners", icon: "Plug" },
        { to: "/captures", label: "Captures & evidence", icon: "ShieldCheck" },
        { to: "/servers", label: "Self-hosted servers", icon: "Globe" },
        { to: "/settings", label: "Settings", icon: "Settings" },
      ],
    },
  ];
  const paletteLinks: PaletteLink[] = navGroups.flatMap((group) =>
    group.items.map((item) => ({ to: item.to, label: item.label, group: group.label })),
  );

  const guardedNavigate = (to: string) => {
    if (dirty) setPendingNav(to);
    else navigate(to);
  };

  const signOut = () => {
    setDirty(false);
    void logout().then(() => navigate("/login"));
  };

  return (
    <div className={`app-shell ${navOpen ? "nav-open" : ""}`}>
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
              const nextId = event.target.value;
              if (dirty) {
                setPendingWorkspace(nextId);
                return;
              }
              selectWorkspace(nextId);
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
            <span className="muted small">{activeWorkspace.kind === "personal" ? "Personal" : "Team"}</span>
          </div>
        </div>
        <button type="button" className="search-trigger" onClick={() => setSearchOpen(true)}>
          <Icon name="Search" />
          <span>Search</span>
          <kbd>⌘K</kbd>
        </button>
        <nav className="sidebar-nav" aria-label="Spectra workspace">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={(event) => {
                    if (dirty) {
                      event.preventDefault();
                      setNavOpen(false);
                      setPendingNav(item.to);
                      return;
                    }
                    setNavOpen(false);
                  }}
                  className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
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
            className="btn btn-ghost btn-small sign-out"
            onClick={() => {
              if (dirty) setPendingNav("__logout__");
              else signOut();
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <button type="button" className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />
      <main className="main">
        <div className="console-topbar">
          <button type="button" className="btn btn-small nav-toggle" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
            <Icon name="Menu" />
          </button>
          <div className="managed-banner">
            <span className="dot-live" aria-hidden="true" /> Managed workspace · {activeWorkspace.name}
          </div>
          <span className="spacer" />
          <button type="button" className="btn btn-small btn-ghost topbar-icon" aria-label="Refresh workspace" onClick={() => navigate(0)}>
            <Icon name="RefreshCw" />
          </button>
          <button
            type="button"
            className="btn btn-small btn-primary"
            onClick={() => openNewRun()}
            disabled={!canRun}
            title={canRun ? "Start a new run" : `Your ${activeWorkspace.role} role cannot start runs`}
          >
            <Icon name="Plus" />
            New run
          </button>
        </div>
        <div className="main-inner" key={`${activeWorkspace.id}-${activeWorkspace.role}`}>
          <Outlet />
        </div>
      </main>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} base="" links={paletteLinks} />
      {pendingNav ? (
        <ConfirmDialog
          title="Discard unsaved edits?"
          confirmLabel="Discard and leave"
          danger
          onCancel={() => setPendingNav(null)}
          onConfirm={() => {
            const to = pendingNav;
            setPendingNav(null);
            if (to === "/login" || to === "__logout__") {
              signOut();
              return;
            }
            setDirty(false);
            navigate(to);
          }}
        >
          You have unsaved changes in an editor. Leaving this page will discard them.
        </ConfirmDialog>
      ) : null}
      {pendingWorkspace ? (
        <ConfirmDialog
          title="Discard unsaved edits and switch workspace?"
          confirmLabel="Discard and switch"
          danger
          onCancel={() => setPendingWorkspace(null)}
          onConfirm={() => {
            const nextId = pendingWorkspace;
            setPendingWorkspace(null);
            setDirty(false);
            selectWorkspace(nextId);
            navigate("/overview");
          }}
        >
          Switching workspace reloads workflow data and discards unsaved editor changes.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function DirectShell() {
  const { activeDirect, activeDirectToken, disconnectDirect, directTokenVersion } = useSpectra();
  const { dirty, setDirty } = useWorkflow();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  useSearchShortcut(searchOpen, setSearchOpen);
  void directTokenVersion;
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  const navGroups: NavGroup[] = [
    {
      label: "Evaluate",
      items: [
        { to: "/direct", label: "Workspace", icon: "House", end: true },
        { to: "/direct/results", label: "Results & compare", icon: "GitCompare" },
        { to: "/direct/baselines", label: "Baselines", icon: "Archive" },
        { to: "/direct/triage", label: "Regressions & triage", icon: "GitBranch" },
      ],
    },
    {
      label: "Author",
      items: [
        { to: "/direct/suites", label: "Suites", icon: "Layers" },
        { to: "/direct/profiles", label: "Agent profiles", icon: "Bot" },
        { to: "/direct/plans", label: "Regression plans", icon: "FlaskConical" },
        { to: "/direct/library", label: "Library", icon: "Library" },
      ],
    },
    {
      label: "Infrastructure",
      items: [
        { to: "/direct/targets", label: "Targets", icon: "Crosshair" },
        { to: "/direct/environments", label: "Environments", icon: "Box" },
        { to: "/direct/connections", label: "Connections", icon: "Plug" },
        { to: "/direct/captures", label: "Capture review", icon: "ShieldCheck" },
        { to: "/direct/connection", label: "Connection details", icon: "Settings" },
        { to: "/servers", label: "Switch server", icon: "Globe" },
      ],
    },
  ];
  const paletteLinks: PaletteLink[] = navGroups.flatMap((group) =>
    group.items.map((item) => ({ to: item.to, label: item.label, group: group.label })),
  );

  return (
    <div className={`app-shell direct-shell ${navOpen ? "nav-open" : ""}`}>
      <aside className="sidebar">
        <Link to="/direct" className="sidebar-brand">
          <Brand />
        </Link>
        <div className="workspace-block direct-workspace">
          <span className="direct-chip">Direct connection</span>
          <strong className="direct-name">{activeDirect.name}</strong>
          <code className="direct-url">{activeDirect.baseUrl}</code>
          <span className="muted small">{activeDirect.workspaceName}</span>
        </div>
        <button type="button" className="search-trigger" onClick={() => setSearchOpen(true)}>
          <Icon name="Search" />
          <span>Search</span>
          <kbd>⌘K</kbd>
        </button>
        <nav className="sidebar-nav" aria-label="Self-hosted server">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={(event) => {
                    if (dirty) {
                      event.preventDefault();
                      setNavOpen(false);
                      setPendingNav(item.to);
                      return;
                    }
                    setNavOpen(false);
                  }}
                  className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p className="small muted sidebar-note">Workspace data stays on your server.</p>
          <button
            type="button"
            className="btn btn-small sign-out"
            onClick={() => {
              if (dirty) setPendingNav("__disconnect__");
              else {
                disconnectDirect();
                navigate("/servers");
              }
            }}
          >
            Disconnect
          </button>
        </div>
      </aside>
      <button type="button" className="nav-scrim" aria-label="Close navigation" onClick={() => setNavOpen(false)} />
      <main className="main">
        <div className="console-topbar">
          <button type="button" className="btn btn-small nav-toggle" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
            <Icon name="Menu" />
          </button>
          <div className="managed-banner direct-banner">
            <span className="dot-direct" aria-hidden="true" /> Direct · {activeDirect.baseUrl} · API {activeDirect.apiVersion}
          </div>
          <span className="spacer" />
          <button type="button" className="btn btn-small btn-ghost topbar-icon" aria-label="Refresh workspace" onClick={() => navigate(0)}>
            <Icon name="RefreshCw" />
          </button>
        </div>
        <div className="main-inner" key={`${activeDirect.id}-${directTokenVersion}`}>
          <Outlet />
        </div>
      </main>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} base="/direct" links={paletteLinks} />
      {pendingNav ? (
        <ConfirmDialog
          title="Discard unsaved edits?"
          confirmLabel="Discard and continue"
          danger
          onCancel={() => setPendingNav(null)}
          onConfirm={() => {
            const to = pendingNav;
            setPendingNav(null);
            setDirty(false);
            if (to === "__disconnect__") {
              disconnectDirect();
              navigate("/servers");
            } else {
              navigate(to);
            }
          }}
        >
          You have unsaved changes in an editor. Continuing will discard them.
        </ConfirmDialog>
      ) : null}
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
        <Route path="/profiles" element={<ProfilesPage />} />
        <Route path="/profiles/:profileId" element={<ProfileDetailPage />} />
        <Route path="/plans" element={<PlansPage />} />
        <Route path="/plans/:planId" element={<PlanDetailPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/triage" element={<TriagePage />} />
        <Route path="/triage/:regressionId" element={<RegressionDetailPage />} />
        <Route path="/captures" element={<CapturesPage />} />
        <Route path="/connections" element={<ConnectionsPage />} />
        <Route path="/environments" element={<EnvironmentsPage />} />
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
        <Route path="/direct/baselines" element={<BaselinesPage />} />
        <Route path="/direct/suites" element={<SuitesPage />} />
        <Route path="/direct/suites/:suiteId" element={<SuiteDetailPage />} />
        <Route path="/direct/targets" element={<TargetsPage />} />
        <Route path="/direct/targets/new" element={<TargetEditorPage />} />
        <Route path="/direct/targets/:targetId" element={<TargetEditorPage />} />
        <Route path="/direct/profiles" element={<ProfilesPage />} />
        <Route path="/direct/profiles/:profileId" element={<ProfileDetailPage />} />
        <Route path="/direct/plans" element={<PlansPage />} />
        <Route path="/direct/plans/:planId" element={<PlanDetailPage />} />
        <Route path="/direct/library" element={<LibraryPage />} />
        <Route path="/direct/triage" element={<TriagePage />} />
        <Route path="/direct/triage/:regressionId" element={<RegressionDetailPage />} />
        <Route path="/direct/captures" element={<CapturesPage />} />
        <Route path="/direct/connections" element={<ConnectionsPage />} />
        <Route path="/direct/environments" element={<EnvironmentsPage />} />
        <Route path="/direct/connection" element={<DirectConnectionPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
