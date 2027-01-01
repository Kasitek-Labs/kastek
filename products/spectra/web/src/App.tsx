import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { BrandLockup, BrandMark } from "@kasitek-labs/ui/brand";
import { Button } from "@kasitek-labs/ui/button";
import { Icon, type IconName } from "@kasitek-labs/ui/icons";
import { AccountMenu, WorkspaceSwitcher, type AccountMenuItem } from "@kasitek-labs/ui/shell";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@kasitek-labs/ui/sheet";
import { Sidebar, type SidebarSection } from "@kasitek-labs/ui/sidebar";
import { useSpectra } from "./state/session";
import { useWorkflow } from "./state/workflow";
import { Loading } from "./components/ui";
import { ConfirmDialog, SearchPalette, type PaletteLink } from "./components/workflow";
import { NewRunModalProvider, useNewRunModal } from "./components/NewRunModal";
import { LandingPage } from "./pages/Landing";
import { LoginPage } from "./pages/Login";
import { OverviewPage } from "./pages/Overview";
import { SuitesPage, SuiteDetailPage } from "./pages/Suites";
import { TargetsPage, TargetEditorPage } from "./pages/Targets";
import { RunsPage, RunDetailPage } from "./pages/Runs";
import { TrialDetailPage } from "./pages/TrialDetail";
import { BaselinesPage } from "./pages/Baselines";
import { ChatPage } from "./pages/Chat";
import { SettingsPage } from "./pages/Settings";
import { ServersEmbeddedContext, ServersPage } from "./pages/Servers";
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
  icon: IconName;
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

// Matches the legacy 940px shell breakpoint so desktop navigation and the
// mobile Sheet never mount duplicate focusable sidebars.
function useMobileNavigation(): boolean {
  const [mobile, setMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 940px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 940px)");
    const onChange = () => setMobile(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

function activeNavId(pathname: string, groups: NavGroup[]): string | undefined {
  const matched = groups
    .flatMap((group) => group.items)
    .filter((item) => (item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)))
    .sort((left, right) => right.to.length - left.to.length);
  return matched[0]?.to;
}

function ShellSidebar({
  brandTo,
  navigationLabel,
  workspaceBlock,
  navGroups,
  activeId,
  footer,
  onNavigate,
  onSearch,
  sidebarClassName,
}: {
  brandTo: string;
  navigationLabel: string;
  workspaceBlock: ReactNode;
  navGroups: NavGroup[];
  activeId?: string;
  footer: ReactNode;
  onNavigate: (to: string) => void;
  onSearch: () => void;
  sidebarClassName: string;
}) {
  const sections: SidebarSection[] = navGroups.map((group) => ({
    id: group.label,
    label: group.label,
    items: group.items.map((item) => ({
      id: item.to,
      label: item.label,
      href: item.to,
      icon: <Icon name={item.icon} className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />,
    })),
  }));

  return (
    <div
      onClickCapture={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const anchor = (event.target as Element | null)?.closest?.("a[href]");
        if (!anchor || !event.currentTarget.contains(anchor)) return;
        const href = anchor.getAttribute("href");
        if (!href || !href.startsWith("/") || anchor.getAttribute("target") === "_blank") return;
        event.preventDefault();
        event.stopPropagation();
        onNavigate(href);
      }}
    >
      <Sidebar
        className={sidebarClassName}
        label="Sidebar"
        navigationLabel={navigationLabel}
        header={
          <Link to={brandTo} className="sidebar-brand">
            <BrandLockup
              product="spectra"
              size={24}
              byline="by KasiTek"
              className="brand"
              markClassName="spectra-mark"
              nameClassName="brand-name"
              bylineClassName="brand-by"
            />
          </Link>
        }
        search={
          <div className="sidebar-search-slot">
            {workspaceBlock}
            <Button type="button" variant="ghost" className="search-trigger" onClick={onSearch}>
              <Icon name="Search" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
              <span>Search</span>
              <kbd>⌘K</kbd>
            </Button>
          </div>
        }
        sections={sections}
        activeId={activeId}
        footer={footer}
      />
    </div>
  );
}

function BootScreen() {
  return (
    <div className="boot-screen">
      <BrandMark product="spectra" size={44} decorative className="spectra-mark" />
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
  const location = useLocation();
  const isMobile = useMobileNavigation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const [pendingWorkspace, setPendingWorkspace] = useState<string | null>(null);
  useSearchShortcut(searchOpen, setSearchOpen);
  useEffect(() => {
    if (!isMobile) setNavOpen(false);
  }, [isMobile]);
  if (!activeWorkspace) return <Navigate to="/login" replace />;

  const navGroups: NavGroup[] = [
    {
      label: "Evaluate",
      items: [
        { to: "/overview", label: "Overview", icon: "House" },
        { to: "/chat", label: "Chat", icon: "MessageSquare" },
        { to: "/runs", label: "Jobs", icon: "Play" },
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
        { to: "/connections", label: "Connections", icon: "Plug" },
        { to: "/captures", label: "Captures & evidence", icon: "ShieldCheck" },
        { to: "/servers", label: "Servers", icon: "Globe" },
        { to: "/settings", label: "Settings", icon: "Settings" },
      ],
    },
  ];
  const paletteLinks: PaletteLink[] = navGroups.flatMap((group) =>
    group.items.map((item) => ({ to: item.to, label: item.label, group: group.label })),
  );
  const activeId = activeNavId(location.pathname, navGroups);

  const guardedNavigate = (to: string) => {
    if (isMobile) setNavOpen(false);
    if (dirty) setPendingNav(to);
    else navigate(to);
  };

  const signOut = () => {
    setDirty(false);
    void logout().then(() => navigate("/login"));
  };

  const workspaceBlock = (
    <WorkspaceSwitcher
      className="sidebar-workspace-switcher"
      label="Switch workspace"
      value={activeWorkspace.id}
      workspaces={workspaces.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        description: `${workspace.role} · ${workspace.kind === "personal" ? "Personal" : "Team"}`,
      }))}
      onChange={(nextId) => {
        if (isMobile) setNavOpen(false);
        if (dirty) {
          setPendingWorkspace(nextId);
          return;
        }
        selectWorkspace(nextId);
        navigate("/overview");
      }}
    />
  );

  const consoleUrl = (import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za").replace(/\/+$/, "");
  const consoleBillingHref = (() => {
    const params = new URLSearchParams();
    if (activeWorkspace?.id) params.set("org", activeWorkspace.id);
    if (typeof window !== "undefined") params.set("return", window.location.href);
    const query = params.toString();
    return `${consoleUrl}/${query ? `?${query}` : ""}#subscriptions`;
  })();
  const accountItems: AccountMenuItem[] = [
    { id: "account", label: "Account", icon: <Icon name="UserRound" size={16} strokeWidth={1.7} aria-hidden="true" /> },
    { id: "workspace", label: "Workspace", icon: <Icon name="Settings" size={16} strokeWidth={1.7} aria-hidden="true" /> },
    { id: "members", label: "Members", icon: <Icon name="Users" size={16} strokeWidth={1.7} aria-hidden="true" /> },
    { id: "appearance", label: "Appearance", icon: <Icon name="Palette" size={16} strokeWidth={1.7} aria-hidden="true" /> },
    { id: "billing", label: "Billing & plan", icon: <Icon name="Wallet" size={16} strokeWidth={1.7} aria-hidden="true" /> },
    {
      id: "sign-out",
      label: "Sign out",
      icon: <Icon name="LogOut" size={16} strokeWidth={1.7} aria-hidden="true" />,
      separatorBefore: true,
      tone: "danger",
    },
  ];

  const sidebarFooter = (
    <AccountMenu
      triggerVariant="detailed"
      align="start"
      user={{
        name: account?.displayName || account?.email || "Account",
        email: account?.displayName ? account?.email : undefined,
      }}
      items={accountItems}
      onAction={(id) => {
        switch (id) {
          case "account":
            guardedNavigate("/settings?tab=account");
            return;
          case "workspace":
            guardedNavigate("/settings?tab=workspace");
            return;
          case "members":
            guardedNavigate("/settings?tab=members");
            return;
          case "appearance":
            guardedNavigate("/settings?tab=appearance");
            return;
          case "billing":
            if (isMobile) setNavOpen(false);
            window.open(consoleBillingHref, "_blank", "noopener,noreferrer");
            return;
          case "sign-out":
            if (isMobile) setNavOpen(false);
            if (dirty) setPendingNav("__logout__");
            else signOut();
            return;
        }
      }}
    />
  );

  const openSearch = () => {
    if (isMobile) setNavOpen(false);
    setSearchOpen(true);
  };

  return (
    <div className="app-shell">
      {!isMobile ? (
        <ShellSidebar
          brandTo="/overview"
          navigationLabel="Spectra workspace"
          workspaceBlock={workspaceBlock}
          navGroups={navGroups}
          activeId={activeId}
          footer={sidebarFooter}
          onNavigate={guardedNavigate}
          onSearch={openSearch}
          sidebarClassName="sidebar w-full"
        />
      ) : null}
      {isMobile ? (
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetContent
            side="left"
            className="w-80 max-w-[88vw] p-0"
            onPointerDownOutside={(event) => {
              if ((event.target as Element | null)?.closest?.(".kt-menu")) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if ((event.target as Element | null)?.closest?.(".kt-menu")) event.preventDefault();
            }}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Navigation</SheetTitle>
              <SheetDescription>Spectra workspace navigation</SheetDescription>
            </SheetHeader>
            <ShellSidebar
              brandTo="/overview"
              navigationLabel="Spectra workspace"
              workspaceBlock={workspaceBlock}
              navGroups={navGroups}
              activeId={activeId}
              footer={sidebarFooter}
              onNavigate={guardedNavigate}
              onSearch={openSearch}
              sidebarClassName="mobile-sidebar w-full border-0"
            />
          </SheetContent>
        </Sheet>
      ) : null}
      <main className="main">
        <div className="console-topbar">
          {isMobile ? (
            <Button type="button" variant="ghost" size="icon-sm" className="nav-toggle" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
              <Icon name="Menu" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
            </Button>
          ) : null}
          <div className="managed-banner">
            <span className="dot-live" aria-hidden="true" /><span className="managed-banner-label">Managed workspace · {activeWorkspace.name}</span>
          </div>
          <span className="spacer" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="topbar-icon"
            aria-label="Refresh workspace"
            onClick={() => navigate(0)}
          >
            <Icon name="RefreshCw" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => openNewRun()}
            disabled={!canRun}
            title={canRun ? "Start a new job" : `Your ${activeWorkspace.role} role cannot start jobs`}
          >
            <Icon name="Plus" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
            New job
          </Button>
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
  const location = useLocation();
  const isMobile = useMobileNavigation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  useSearchShortcut(searchOpen, setSearchOpen);
  useEffect(() => {
    if (!isMobile) setNavOpen(false);
  }, [isMobile]);
  void directTokenVersion;
  if (!activeDirect || !activeDirectToken) return <Navigate to="/servers" replace />;
  const navGroups: NavGroup[] = [
    {
      label: "Evaluate",
      items: [
        { to: "/direct", label: "Workspace", icon: "House", end: true },
        { to: "/direct/chat", label: "Chat", icon: "MessageSquare" },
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
  const activeId = activeNavId(location.pathname, navGroups);

  const guardedNavigate = (to: string) => {
    if (isMobile) setNavOpen(false);
    if (dirty) setPendingNav(to);
    else navigate(to);
  };

  const disconnect = () => {
    disconnectDirect();
    navigate("/servers");
  };

  const workspaceBlock = (
    <div className="workspace-block direct-workspace">
      <span className="direct-chip">Direct connection</span>
      <strong className="direct-name">{activeDirect.name}</strong>
      <code className="direct-url">{activeDirect.baseUrl}</code>
      <span className="muted small">{activeDirect.workspaceName}</span>
    </div>
  );

  const sidebarFooter = (
    <>
      <p className="small muted sidebar-note">Workspace data stays on your server.</p>
      <Button
        type="button"
        size="sm"
        className="direct-disconnect"
        onClick={() => {
          if (isMobile) setNavOpen(false);
          if (dirty) setPendingNav("__disconnect__");
          else disconnect();
        }}
      >
        Disconnect
      </Button>
    </>
  );

  const openSearch = () => {
    if (isMobile) setNavOpen(false);
    setSearchOpen(true);
  };

  return (
    <div className="app-shell direct-shell">
      {!isMobile ? (
        <ShellSidebar
          brandTo="/direct"
          navigationLabel="Self-hosted server"
          workspaceBlock={workspaceBlock}
          navGroups={navGroups}
          activeId={activeId}
          footer={sidebarFooter}
          onNavigate={guardedNavigate}
          onSearch={openSearch}
          sidebarClassName="sidebar w-full"
        />
      ) : null}
      {isMobile ? (
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetContent side="left" className="w-80 max-w-[88vw] p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Navigation</SheetTitle>
              <SheetDescription>Self-hosted server navigation</SheetDescription>
            </SheetHeader>
            <ShellSidebar
              brandTo="/direct"
              navigationLabel="Self-hosted server"
              workspaceBlock={workspaceBlock}
              navGroups={navGroups}
              activeId={activeId}
              footer={sidebarFooter}
              onNavigate={guardedNavigate}
              onSearch={openSearch}
              sidebarClassName="mobile-sidebar w-full border-0"
            />
          </SheetContent>
        </Sheet>
      ) : null}
      <main className="main">
        <div className="console-topbar">
          {isMobile ? (
            <Button type="button" variant="ghost" size="icon-sm" className="nav-toggle" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
              <Icon name="Menu" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
            </Button>
          ) : null}
          <div className="managed-banner direct-banner">
            <span className="dot-direct" aria-hidden="true" /> Direct · {activeDirect.baseUrl} · API {activeDirect.apiVersion}
          </div>
          <span className="spacer" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="topbar-icon"
            aria-label="Refresh workspace"
            onClick={() => navigate(0)}
          >
            <Icon name="RefreshCw" className="icon" size={17} strokeWidth={1.7} aria-hidden="true" />
          </Button>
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

function ServersLayout() {
  const { unauthenticated, activeWorkspace } = useSpectra();
  const directMode = useDirectMode();
  if (directMode) {
    return (
      <ServersEmbeddedContext.Provider value={true}>
        <AuthenticatedRoute direct>
          <DirectShell />
        </AuthenticatedRoute>
      </ServersEmbeddedContext.Provider>
    );
  }
  if (!unauthenticated && activeWorkspace) {
    return (
      <ServersEmbeddedContext.Provider value={true}>
        <ManagedShell />
      </ServersEmbeddedContext.Provider>
    );
  }
  return <Outlet />;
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
        <BrandMark product="spectra" size={40} decorative className="spectra-mark" />
        <h1>Page not found</h1>
        <p className="muted">
          Nothing lives at <code>{location.pathname}</code>.
        </p>
        <Button asChild>
          <Link to="/">Back to Spectra</Link>
        </Button>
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
      <Route path="/servers" element={<ServersLayout />}>
        <Route index element={<ServersPage />} />
      </Route>
      <Route
        element={
          <AuthenticatedRoute>
            <ManagedShell />
          </AuthenticatedRoute>
        }
      >
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/suites" element={<SuitesPage />} />
        <Route path="/suites/:suiteId" element={<SuiteDetailPage />} />
        <Route path="/targets" element={<TargetsPage />} />
        <Route path="/targets/new" element={<TargetEditorPage />} />
        <Route path="/targets/:targetId" element={<TargetEditorPage />} />
        <Route path="/runs" element={<RunsPage />} />
        <Route path="/runs/:runId" element={<RunDetailPage />} />
        <Route path="/runs/:runId/tasks/:trialId" element={<TrialDetailPage />} />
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
        <Route path="/direct/chat" element={<ChatPage />} />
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
