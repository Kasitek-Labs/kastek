import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Building2,
  CalendarDays,
  ChevronRight,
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
  CreditCard,
  UserRound,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "@kasitek-labs/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { AppSwitcher, buildKasitekAppLinks } from "@kasitek-labs/ui/app-switcher";
import { AppShell } from "@kasitek-labs/ui/shell/app-shell";
import type { ShellCommand } from "@kasitek-labs/ui/shell/command-palette";
import type { ProductConfig } from "@kasitek-labs/ui/shell/nav";
import "@kasitek-labs/ui/shell.css";
import { NotificationBell } from "@/components/notification-bell";
import { setTheme, useAppearance, resolveTheme } from "@/lib/appearance";
import { useAuth } from "@/lib/auth";
import { useTenantContext } from "@/lib/tenant-context-provider";
import { useAgencyContext } from "@/lib/agency-context-provider";
import {
  AGENCY_BUSINESSES_CHANGED,
  getAgencyWorkspaceSlug,
  openAgencyWorkspace,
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
  ["/content", "Content", CalendarDays, "content"],
  ["/campaigns", "Campaigns", Megaphone, "campaigns"],
  ["/work", "Work", ListChecks, "work"],
  ["/assets", "Assets", FolderOpen, "work"],
  ["/approvals", "Approvals", ClipboardCheck, "approvals"],
  ["/reports", "Reports", BarChart3, "reports"],
  ["/leads", "Leads", Users, "leads"],
  ["/billing", "Billing", CreditCard, "billing"],
  ["/settings", "Settings", Settings, "settings"],
] as const;

/**
 * Agency shell composed on the shared @kasitek-labs/ui AppShell
 * (Plan 02 whole-frontend extraction). Tenant/agency context, branding,
 * business switching, route access, and sign-out stay Agency-owned and
 * are injected through slots; layout, navigation, topbar, and command
 * palette are the shared shell.
 */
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
  const navigate = useNavigate();
  const appearance = useAppearance();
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
  const items = agencyMode
    ? [
        ...(agencyEngagement
          ? [
              { path: "/app", name: "Overview", icon: LayoutDashboard },
              { path: "/app/content", name: "Content", icon: CalendarDays },
            ]
          : []),
        { path: "/clients", name: "Clients", icon: Building2 },
        { path: "/app/members", name: "Members", icon: Users },
      ]
    : client
      ? [
          { path: "/client", name: "Overview", icon: LayoutDashboard },
          { path: "/client/content", name: "Content", icon: CalendarDays },
          { path: "/client/work", name: "Work", icon: ListChecks },
          { path: "/client/reports", name: "Reports", icon: BarChart3 },
          { path: "/client/leads", name: "Leads", icon: Users },
          { path: "/client/account", name: "Account", icon: UserRound },
        ]
      : workspaceItems
          .filter(
            ([, , , key]) =>
              (engagementEnabled || !["brief", "content", "campaigns", "work", "approvals", "reports"].includes(key)) &&
              (key === "billing" || features[key]) &&
              hasAnyTenantRole(user?.roles, [...TENANT_ROUTE_ACCESS[key]]),
          )
          .map(([path, name, icon]) => ({ path, name, icon }));
  const title =
    agencyMode && location.pathname.startsWith("/clients/")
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
  const activeItem = [...items]
    .reverse()
    .find((item) =>
      item.path === "/" || item.path === "/client"
        ? location.pathname === item.path
        : location.pathname.startsWith(item.path),
    );
  const appLinks = buildKasitekAppLinks({
    current: "agency",
    growthUrl:
      import.meta.env.VITE_GROWTH_APP_URL ??
      (import.meta.env.DEV ? "http://localhost:3000/workspace" : undefined),
  });
  const brand = agencyMode ? agencyContext.displayName : brandName;
  const brandLogo = agencyMode ? agencyContext.logoUrl : logoUrl;
  const accountName = agency?.identity.displayName?.trim() || agency?.identity.email || "Account";
  const darkTheme = resolveTheme(appearance.theme) === "dark";
  async function signOut() {
    try {
      await logout();
    } catch {
      setError("Could not sign out. Please try again.");
    }
  }

  const product: ProductConfig = {
    id: mode,
    name: brand,
    tagline: "",
    basePath: "",
    homeHref: agencyMode ? "/app" : client ? "/client" : "/",
    homeLabel: "Overview",
    settingsHref: agencyMode ? "/app/settings" : client ? "/client/account" : "/settings",
    catalogHref: "",
    navGroups: [
      {
        label: agencyMode ? "" : client ? "Customer portal" : "Workspace",
        items: items.map((item) => ({ name: item.name, href: item.path, icon: item.icon })),
      },
    ],
  };

  const commands: ShellCommand[] = [
    ...items.map((item) => ({
      id: item.path,
      label: item.name,
      description: `Go to ${item.name}`,
      group: agencyMode ? "Agency" : client ? "Customer portal" : "Workspace",
      icon: item.icon,
      run: () => navigate(item.path),
    })),
    {
      id: "theme",
      label: "Toggle theme",
      description: "Switch between light and dark",
      group: "Actions",
      icon: darkTheme ? Sun : Moon,
      run: () => setTheme(darkTheme ? "light" : "dark"),
    },
  ];

  const accountDropdown = (side: "top" | "bottom") => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-11 w-full gap-2.5 px-2 text-left"
          aria-label="Account menu"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full border border-input text-[11px] font-semibold" aria-hidden="true">
            {initials(accountName)}
          </span>
          <span className="min-w-0 flex-1 truncate">{accountName}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={side} className="w-52">
        <DropdownMenuItem asChild>
          <NavLink to={agencyMode ? "/app/settings" : client ? "/client/account" : "/settings"}>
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
  );

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3"
      >
        Skip to content
      </a>
      <AppShell
        product={product}
        brand={
          <NavLink to={product.homeHref} className="lab-brand" aria-label={`${brand} home`}>
            <span className="lab-brand-mark grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-primary text-xs text-primary-foreground" aria-hidden="true">
              {brandLogo ? (
                <img src={brandLogo} alt="" className="size-full object-contain" />
              ) : agencyMode ? initials(brand) : (
                <Building2 className="size-4" />
              )}
            </span>
            <span className="lab-brand-name">{brand}</span>
          </NavLink>
        }
        sidebarLeading={
          agencyMode ? undefined : businesses.length > 0 ? (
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
                className="w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.slug}>
                    {b.displayName}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <div className="truncate px-2 text-xs text-muted-foreground">
              {agency?.identity.email || user?.email || clientUser?.email}
            </div>
          )
        }
        pathname={location.pathname}
        sectionLabel={title}
        activeHref={activeItem?.path ?? null}
        theme={darkTheme ? "dark" : "light"}
        onToggleTheme={() => setTheme(darkTheme ? "light" : "dark")}
        onNavigateItem={(href) => navigate(href)}
        commands={commands}
        productSwitcher={<AppSwitcher current="agency" apps={appLinks} />}
        accountButton={accountDropdown("top")}
        notifications={!agencyMode && !client ? <NotificationBell /> : undefined}
        account={accountDropdown("bottom")}
        contentTop={
          error ? (
            <p role="alert" className="px-7 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : undefined
        }
        mainId="main-content"
      >
        {children}
      </AppShell>
    </>
  );
}
