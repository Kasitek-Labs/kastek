import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  Sun,
  Settings,
  LogOut,
  LayoutDashboard,
  Users,
  FileText,
  BarChart3,
  ListChecks,
  FolderOpen,
  Megaphone,
  MessageSquare,
  CreditCard,
  UserRound,
  ClipboardCheck,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@kasitek-labs/ui/dialog";
import { Button } from "@kasitek-labs/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { AppSwitcher, buildKasitekAppLinks } from "@kasitek-labs/ui/app-switcher";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/notification-bell";
import { setTheme, useAppearance, resolveTheme } from "@/lib/appearance";
import { useAuth } from "@/lib/auth";
import { useTenantContext } from "@/lib/tenant-context-provider";
import { useAgencyContext } from "@/lib/agency-context-provider";
import {
  AGENCY_BUSINESSES_CHANGED,
  getAgencyWorkspaceSlug,
  openAgencyWorkspace,
  setWorkspaceMode,
  tenantFetch,
} from "@/lib/api";
import { TENANT_ROUTE_ACCESS, hasAnyTenantRole } from "@/lib/tenant-access";

type Business = { id: string; slug: string; displayName: string };

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1
    ? words.slice(0, 2).map((word) => [...word][0])
    : [...words[0]].slice(0, 2);
  return letters.join("").toUpperCase();
}

const workspaceItems = [
  ["/", "Overview", LayoutDashboard, "dashboard"],
  ["/brief", "Business profile", FileText, "brief"],
  ["/campaigns", "Campaigns", Megaphone, "campaigns"],
  ["/work", "Work", ListChecks, "work"],
  ["/assets", "Assets", FolderOpen, "work"],
  ["/approvals", "Approvals", ClipboardCheck, "approvals"],
  ["/clients", "Customers", Building2, "clients"],
  ["/reports", "Reports", BarChart3, "reports"],
  ["/leads", "Leads", Users, "leads"],
  ["/billing", "Billing", CreditCard, "billing"],
  ["/settings", "Settings", Settings, "settings"],
] as const;
export function AgencyShell({
  children,
  mode = "workspace",
}: {
  children: ReactNode;
  mode?: "agency" | "workspace" | "client";
}) {
  const { user, clientUser, agency, logout } = useAuth();
  const { brandName, logoUrl, features, context, engagementEnabled } = useTenantContext();
  const agencyContext = useAgencyContext();
  const agencyEngagement = agencyContext.context.features.engagement;
  const location = useLocation();
  const appearance = useAppearance();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("kasitek-agency-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [error, setError] = useState("");
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    if (mode !== "agency" && agency) {
      let active = true;
      let request = 0;
      const refresh = () => {
        const currentRequest = ++request;
        void tenantFetch<{ businesses: Business[] }>("/api/agency/businesses")
          .then((list) => {
            if (active && currentRequest === request) setBusinesses(list.businesses);
          })
          .catch(() => {});
      };
      refresh();
      window.addEventListener(AGENCY_BUSINESSES_CHANGED, refresh);
      return () => {
        active = false;
        window.removeEventListener(AGENCY_BUSINESSES_CHANGED, refresh);
      };
    }
  }, [agency, mode, location.pathname]);
  const agencyMode = mode === "agency";
  const client = mode === "client";
  useEffect(() => {
    document.getElementById("main-content")?.scrollTo({ top: 0 });
  }, [location.pathname]);
  const items = agencyMode
    ? [
        ...(agencyEngagement
          ? [{ path: "/app", name: "Overview", icon: LayoutDashboard }]
          : []),
        { path: "/app/businesses", name: "Clients", icon: Building2 },
        { path: "/app/members", name: "Members", icon: Users },
      ]
    : client
      ? [
          { path: "/client", name: "Overview", icon: LayoutDashboard },
          { path: "/client/work", name: "Work", icon: ListChecks },
          { path: "/client/reports", name: "Reports", icon: BarChart3 },
          { path: "/client/leads", name: "Leads", icon: Users },
          {
            path: "/client/conversations",
            name: "Conversations",
            icon: MessageSquare,
          },
          { path: "/client/account", name: "Account", icon: UserRound },
        ]
      : workspaceItems
          .filter(
            ([, , , key]) =>
              (engagementEnabled || !["brief", "campaigns", "work", "approvals", "reports"].includes(key)) &&
              (key === "billing" || features[key]) &&
              hasAnyTenantRole(user?.roles, [...TENANT_ROUTE_ACCESS[key]]),
          )
          .map(([path, name, icon]) => ({ path, name, icon }));
  if (!agencyMode && !client && agency)
    items.unshift({
      path: "/app/businesses",
      name: "My clients",
      icon: Building2,
    });
  const title =
    agencyMode && location.pathname.startsWith("/app/businesses/")
      ? "Client"
      : agencyMode && location.pathname === "/app"
        ? "Overview"
        : [...items]
          .reverse()
          .find((item) =>
            item.path === "/" || item.path === "/client"
              ? location.pathname === item.path
              : location.pathname.startsWith(item.path),
          )?.name || (agencyMode ? "Client settings" : "Workspace");
  const appLinks = buildKasitekAppLinks({
    current: "agency",
    growthUrl:
      import.meta.env.VITE_GROWTH_APP_URL ??
      (import.meta.env.DEV ? "http://localhost:3000/workspace" : undefined),
    agentsUrl:
      import.meta.env.VITE_AGENTS_APP_URL ??
      (import.meta.env.DEV ? "http://localhost:3100/app/overview" : undefined),
  });
  const brand = agencyMode ? agencyContext.displayName : brandName;
  const brandLogo = agencyMode ? agencyContext.logoUrl : logoUrl;
  const accountName = agency?.identity.displayName?.trim() || agency?.identity.email || "Account";
  const darkTheme = resolveTheme(appearance.theme) === "dark";
  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(
        "kasitek-agency-sidebar-collapsed",
        next ? "1" : "0",
      );
    } catch {}
  }
  async function signOut() {
    try {
      await logout();
    } catch {
      setError("Could not sign out. Please try again.");
    }
  }
  const sidebar = (compact: boolean) => (
    <>
      <NavLink
        to={agencyMode ? "/app" : "/"}
        className={cn(
          "flex h-16 shrink-0 items-center gap-3 px-5 font-semibold tracking-tight",
          !agencyMode && "border-b border-border",
          compact && "justify-center px-2",
        )}
        onClick={() => setMobileOpen(false)}
        aria-label={`${brand} home`}
      >
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-primary text-xs text-primary-foreground" aria-hidden="true">
          {brandLogo ? (
            <img src={brandLogo} alt="" className="size-full object-contain" />
          ) : agencyMode ? initials(brand) : (
            <Building2 className="size-4" />
          )}
        </span>
        {!compact && <span className="truncate">{brand}</span>}
      </NavLink>
      <nav
        aria-label={agencyMode ? "Agency navigation" : "Workspace navigation"}
        className="flex-1 space-y-5 overflow-y-auto px-3 py-5"
      >
        <section>
          {!compact && !agencyMode && (
            <h2 className="px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">
              {client ? "Customer portal" : "Workspace"}
            </h2>
          )}
          <div className="space-y-1">
            {items.map((item) => (
              item.path === "/app/businesses" && !agencyMode ? (
                <a
                  key={item.path}
                  href="/app/businesses"
                  onClick={() => {
                    setWorkspaceMode(false);
                    setMobileOpen(false);
                  }}
                  className="group relative flex h-10 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <item.icon className="size-[18px] shrink-0" />
                  {!compact && item.name}
                </a>
              ) : (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === "/" || item.path === "/client"}
                onClick={() => setMobileOpen(false)}
                aria-label={compact ? item.name : undefined}
                title={compact ? item.name : undefined}
                className={({ isActive }) =>
                  cn(
                    "group relative flex h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
                    appearance.density === "compact" && "md:h-9",
                    compact && "justify-center px-0",
                    isActive || (agencyMode && item.path === "/app/businesses" && location.pathname === "/onboarding")
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )
                }
              >
                <item.icon className="size-[18px] shrink-0 group-aria-[current=page]:text-ring" />
                {!compact && item.name}
              </NavLink>
              )
            ))}
          </div>
        </section>
      </nav>
      {agencyMode ? (
        <div className="shrink-0 bg-sidebar p-3">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className={cn("h-11 w-full gap-2.5 px-2 text-left", compact ? "justify-center" : "justify-start")}
                aria-label="Account menu"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full border border-input text-[11px] font-semibold" aria-hidden="true">
                  {initials(accountName)}
                </span>
                {!compact && (
                  <>
                    <span className="min-w-0 flex-1 truncate">{accountName}</span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-52">
              <DropdownMenuItem asChild>
                <NavLink to="/app/settings" onClick={() => setMobileOpen(false)}>
                  <Settings />
                  Settings
                </NavLink>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme(darkTheme ? "light" : "dark")}>
                {darkTheme ? <Sun /> : <Moon />}
                {darkTheme ? "Light mode" : "Dark mode"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : <div className="shrink-0 border-t border-border bg-sidebar p-3">
        {!compact && (
          <div className="mb-3 truncate px-2 text-xs text-muted-foreground">
            {agency?.identity.email || user?.email || clientUser?.email}
          </div>
        )}
        <Button
          variant="ghost"
          className="w-full text-muted-foreground"
          size="sm"
          onClick={toggleCollapsed}
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
        >
          {compact ? (
            <ChevronRight />
          ) : (
            <>
              <ChevronLeft />
              Collapse sidebar
            </>
          )}
        </Button>
      </div>}
    </>
  );
  return (
    <div className="dashboard-theme h-dvh overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3"
      >
        Skip to content
      </a>
      <div className="flex h-full min-h-0">
        <aside
          className={cn(
            "hidden h-full shrink-0 flex-col overflow-hidden border-r border-border bg-sidebar transition-[width] md:flex",
            agencyMode ? "w-56" : collapsed ? "w-[68px]" : "w-[264px]",
          )}
        >
          {sidebar(!agencyMode && collapsed)}
        </aside>
        <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
            className="inset-y-0 left-0 flex h-dvh max-h-dvh w-[264px] max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-sidebar p-0 sm:max-w-[264px]"
          >
            <DialogTitle className="sr-only">Workspace navigation</DialogTitle>
            <DialogDescription className="sr-only">
              Navigate your Agency workspace.
            </DialogDescription>
            {sidebar(false)}
          </DialogContent>
        </Dialog>
        <div className="flex h-full min-w-0 flex-1 flex-col">
        {agencyMode ? (
          <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-border bg-background px-3 md:hidden">
            <Button ref={trigger} variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu />
            </Button>
            <span className="truncate text-sm font-semibold">{brand}</span>
          </header>
        ) : <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              ref={trigger}
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu />
            </Button>
            {businesses.length > 0 ? (
              <>
                <label htmlFor="active-business" className="sr-only">
                  Client
                </label>
                <select
                  id="active-business"
                  value={context.workspace?.slug || getAgencyWorkspaceSlug() || ""}
                  disabled={switching}
                  onChange={(event) => {
                    setSwitching(true);
                    openAgencyWorkspace(event.target.value);
                  }}
                  className="min-w-0 max-w-40 rounded-md border border-border bg-background px-2 py-1 text-sm sm:max-w-56"
                >
                  {businesses.map((b) => (
                    <option key={b.id} value={b.slug}>
                      {b.displayName}
                    </option>
                  ))}
                </select>
                <span className="hidden text-border sm:block">/</span>
              </>
            ) : null}
            <span className="truncate text-sm font-medium">{title}</span>
          </div>
          <div className="flex items-center gap-2">
            {!agencyMode && !client ? <NotificationBell /> : null}
            <AppSwitcher current="agency" apps={appLinks} />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle theme"
              onClick={() =>
                setTheme(
                  resolveTheme(appearance.theme) === "dark" ? "light" : "dark",
                )
              }
            >
              {resolveTheme(appearance.theme) === "dark" ? <Sun /> : <Moon />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={() => void signOut()}
            >
              <LogOut />
            </Button>
          </div>
        </header>}
        {error && (
          <p role="alert" className="px-7 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <main id="main-content" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
        </div>
      </div>
    </div>
  );
}
