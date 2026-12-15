import "./growth-workspace.css";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  Cable,
  CalendarCheck,
  Code2,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Download,
  FileText,
  Grid2x2,
  HelpCircle,
  Inbox,
  LayoutGrid,
  LockKeyhole,
  Menu,
  PhoneCall,
  Moon,
  Search,
  Send,
  Settings,
  Sun,
  Sparkles,
  UserRound,
  Users,
} from "@/components/ui/interface-icons";

import { AccountMenuItems } from "@/components/auth/account-menu-items";
import { Link, useNavigate, useRevalidator } from "react-router";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useLocation } from "react-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  useWhatsappInboxUnreadCount,
  WhatsappRealtimeProvider,
} from "@/components/dashboard/whatsapp-realtime-provider";
import PushNotificationReminder from "@/components/dashboard/notifications/push-notification-reminder";
import { NotificationPopover } from "@/components/dashboard/notifications/notification-popover";
import { OrgMenu } from "@kasitek-labs/ui/shell/org-menu";
import type { BillingSummary, CapabilityKey } from "@/lib/billing";
import type { Org } from "@/lib/orgs";
import type { ProductTourStatus } from "@/lib/product-tour";
import { ProductTour } from "@/components/dashboard/product-tour";
import { AppSwitcher, buildKasitekAppLinks } from "@kasitek-labs/ui/app-switcher";
import { toast } from "sonner";
import { Topbar } from "@kasitek-labs/ui/shell/topbar";
import { AppShell } from "@kasitek-labs/ui/shell/app-shell";
import type { ShellCommand } from "@kasitek-labs/ui/shell/command-palette";
import type { ProductConfig } from "@kasitek-labs/ui/shell/nav";
import "@kasitek-labs/ui/shell.css";
import {
  applyTheme,
  resolveStoredTheme,
  serverThemeSnapshot,
  subscribeToThemeChange,
} from "@/lib/theme";
import { useAppearance } from "@/lib/appearance";
import { VANTAGE_LIST_ITEM_VARIANTS, VANTAGE_SELECTION_SPRING } from "@/lib/motion";

type NavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  featureKey?: CapabilityKey;
};

type NavigationGroup = {
  label: string;
  items: NavItem[];
};

const SIDEBAR_COLLAPSE_KEY = "kasitek-sidebar-collapsed";

function growthAppLinks() {
  return buildKasitekAppLinks({
    current: "growth",
    agencyUrl:
      import.meta.env.VITE_AGENCY_APP_URL ??
      (import.meta.env.DEV ? "http://localhost:3010/" : undefined),
  });
}

function tourTarget(href: string) {
  return ({
    "/workspace": "overview",
    "/inbox": "inbox",
    "/connections": "connections",
    "/developers": "developers",
    "/content": "content",
    "/bookings": "bookings",
    "/campaigns": "campaigns",
    "/workspace/team": "team",
    "/workspace/settings": "workspace-settings",
  } as Record<string, string | undefined>)[href];
}

const navigationGroups: NavigationGroup[] = [
  {
    label: "Home",
    items: [{ name: "Overview", href: "/workspace", icon: LayoutGrid }],
  },
  {
    label: "Customer",
    items: [
      { name: "Inbox", href: "/inbox", icon: Inbox },
      { name: "Calls", href: "/calls", icon: PhoneCall },
      { name: "Contacts", href: "/contacts", icon: Users },
      { name: "Bookings", href: "/bookings", icon: CalendarCheck },
    ],
  },
  {
    label: "Content",
    items: [
      { name: "Posts", href: "/content", icon: Sparkles, featureKey: "feature.content.manage" },
      { name: "Analytics", href: "/content/analytics", icon: Grid2x2, featureKey: "feature.analytics.view" },
    ],
  },
  {
    label: "Campaigns",
    items: [
      { name: "Campaigns", href: "/campaigns", icon: Send },
      { name: "Templates", href: "/templates", icon: FileText },
    ],
  },
  {
    label: "Manage",
    items: [
      { name: "Developers", href: "/developers", icon: Code2 },
      { name: "Connections", href: "/connections", icon: Cable },
    ],
  },
];

function getActiveNavItem(pathname: string) {
  return navigationGroups
    .flatMap((group) => group.items)
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((left, right) => right.href.length - left.href.length);
}

function isItemActive(pathname: string, href: string) {
  return getActiveNavItem(pathname)[0]?.href === href;
}

function getSectionLabel(pathname: string) {
  return getActiveNavItem(pathname)[0]?.name ?? "Home";
}

function PwaUpdateBanner({
  visible,
}: {
  visible: boolean;
}) {
  if (!visible) return null;

  return (
    <div className="mx-auto max-w-[1440px] px-5 pt-5 lg:px-6 lg:pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card p-3.5 text-foreground">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Update available</p>
          <p className="mt-1 text-sm text-muted-foreground">
            A newer version of the app is ready. Refresh now to load the latest changes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("kasitek:apply-pwa-update"));
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 text-[13px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          <Download className="h-4 w-4" />
          Update now
        </button>
      </div>
    </div>
  );
}


function GrowthWorkspaceInner({
  children,
  user,
  orgs,
  activeOrgId,
  billingSummary,
  productTourStatus,
  hasPwaUpdate,
  theme,
  onToggleTheme,
  sectionLabel,
  pathname,
  accountMenu,
}: {
  children: React.ReactNode;
  user?: { id?: string; name?: string | null; email?: string | null; image?: string | null };
  orgs: Org[];
  activeOrgId: string | null;
  billingSummary: BillingSummary | null;
  productTourStatus: ProductTourStatus | null;
  hasPwaUpdate: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  sectionLabel: string;
  pathname: string;
  accountMenu: React.ReactNode;
}) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const liveInboxUnreadCount = useWhatsappInboxUnreadCount();
  const activeOrg = orgs.find((o) => o.id === activeOrgId) ?? orgs[0];
  const orgInitials = (name: string) =>
    name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

  async function switchOrganization(orgId: string) {
    if (orgId === activeOrgId) return;
    window.dispatchEvent(new Event("kasitek:business-changing"));
    try {
      const response = await fetch("/api/orgs/set-active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId }),
      });
      if (!response.ok) throw new Error("Business switch failed");
      revalidator.revalidate();
    } catch {
      window.dispatchEvent(new Event("kasitek:business-change-failed"));
      toast.error("Unable to switch business");
    }
  }
  const accountName = user?.name || "Account";
  const accountInitials = accountName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  const product: ProductConfig = {
    id: "growth",
    name: "Growth",
    tagline: "Marketing and customer workspace",
    basePath: "",
    homeHref: "/workspace",
    homeLabel: "Overview",
    settingsHref: "/workspace/settings",
    catalogHref: "",
    navGroups: navigationGroups.map((group) => ({
      label: group.label,
      items: group.items.map((item) => {
        const feature = item.featureKey
          ? billingSummary?.features?.find((candidate) => candidate.key === item.featureKey)
          : null;
        const locked = Boolean(item.featureKey && feature && !feature.enabled);
        return {
          name: item.name,
          href: item.href,
          icon: item.icon,
          badgeKey: item.href === "/inbox" ? ("inbox" as const) : undefined,
          locked,
          lockedHref: locked ? "/upgrade" : undefined,
          tourId: tourTarget(item.href),
        };
      }),
    })),
  };

  const commands: ShellCommand[] = [
    ...product.navGroups.flatMap((group) =>
      group.items.map((item) => ({
        id: item.href,
        label: item.name,
        description: `Go to ${item.name}`,
        group: group.label,
        icon: item.icon,
        run: () => navigate(item.locked ? item.lockedHref ?? item.href : item.href),
      })),
    ),
    {
      id: "theme",
      label: "Toggle theme",
      description: "Switch between light and dark",
      group: "Actions",
      icon: theme === "dark" ? Sun : Moon,
      run: onToggleTheme,
    },
  ];

  return (
    <>
      <div className={cn("dashboard-theme", pathname === "/inbox" && "h-dvh overflow-hidden")}>
        <AppShell
          product={product}
          brand={orgs.length ? (
            <div data-tour="workspace-switcher">
              <OrgMenu
                organizations={orgs.map((org) => ({
                  id: org.id,
                  name: org.name,
                  initials: orgInitials(org.name),
                  logo: org.logo,
                }))}
                activeOrganizationId={activeOrg?.id ?? ""}
                activeOrganizationName={activeOrg?.name ?? "Workspace"}
                mark={
                  <Avatar className="size-6 shrink-0 rounded-md border border-border">
                    {activeOrg?.logo ? (
                      <AvatarImage src={activeOrg.logo} alt={activeOrg.name} />
                    ) : null}
                    <AvatarFallback className="rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
                      {activeOrg ? orgInitials(activeOrg.name) : "KT"}
                    </AvatarFallback>
                  </Avatar>
                }
                onSelectOrganization={(org) => void switchOrganization(org.id)}
                onManage={() => navigate("/workspace/team")}
                onCreate={() => navigate("/workspace/team/new")}
              />
            </div>
          ) : (
            <Link to="/workspace" className="lab-brand">
              <img src="/logo.png" alt="KasiTek" width={32} height={32} className="lab-brand-mark" />
              <span className="lab-brand-name">Growth</span>
            </Link>
          )}
          pathname={pathname}
          sectionLabel={sectionLabel}
          activeHref={getActiveNavItem(pathname)[0]?.href ?? null}
          unreadCount={liveInboxUnreadCount}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onNavigateItem={(href) => navigate(href)}
          commands={commands}
          productSwitcher={<AppSwitcher current="growth" apps={growthAppLinks()} />}
          accountButton={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Workspace account" className="lab-sidebar-account">
                  <Avatar className="size-8 shrink-0">
                    {user?.image ? <AvatarImage src={user.image} alt={accountName} /> : null}
                    <AvatarFallback className="text-xs">{accountInitials}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{accountName}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{user?.email}</span>
                  </span>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuItem asChild><Link to="/workspace/settings?section=profile">Profile</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/workspace/team">Team</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <AccountMenuItems />
              </DropdownMenuContent>
            </DropdownMenu>
          }
          notifications={<NotificationPopover />}
          account={accountMenu}
          contentTop={
            <>
              <PwaUpdateBanner visible={hasPwaUpdate} />
              <PushNotificationReminder />
            </>
          }
        >
          <div className={cn("v-route-enter min-w-0 flex-1", pathname === "/inbox" && "flex min-h-0 flex-col")}>
            {children}
          </div>
        </AppShell>
      </div>
      <ProductTour status={productTourStatus} />
    </>
  );
}

function WorkspaceShell({
  children,
  user,
  inboxUnreadCount = 0,
  orgs = [],
  activeOrgId = null,
  billingSummary = null,
  productTourStatus = null,
}: {
  children: React.ReactNode;
  user?: { id?: string; name?: string | null; email?: string | null; image?: string | null };
  inboxUnreadCount?: number;
  orgs?: Org[];
  activeOrgId?: string | null;
  billingSummary?: BillingSummary | null;
  productTourStatus?: ProductTourStatus | null;
}) {
  const [hasPwaUpdate, setHasPwaUpdate] = useState(false);
  const appearance = useAppearance();
  const { pathname } = useLocation();
  const sectionLabel = getSectionLabel(pathname);
  const theme = useSyncExternalStore(subscribeToThemeChange, resolveStoredTheme, serverThemeSnapshot);
  const toggleTheme = useCallback(() => applyTheme(theme === "dark" ? "light" : "dark"), [theme]);
  const accountName = user?.name ?? "Account";
  const accountInitials = accountName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "KT";
  const accountMenu = (
    <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Account" data-tour="profile" className="rounded-full">
              <Avatar className="size-8 ring-1 ring-line">
                {user?.image ? <AvatarImage src={user.image} alt={accountName} /> : null}
                <AvatarFallback className="bg-surface-2 text-[11px] font-medium text-ink-2">{accountInitials}</AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <div className="flex items-center gap-2 px-2 py-2">
              <Avatar className="h-8 w-8 shrink-0 ring-1 ring-line">
                {user?.image ? <AvatarImage src={user.image} alt={accountName} /> : null}
                <AvatarFallback className="bg-surface-2 text-[10px] font-medium text-ink-2">{accountInitials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-ink-1">{accountName}</p>
                <p className="truncate text-[11px] text-ink-3">{user?.email ?? ""}</p>
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to="/workspace/settings?section=profile"><UserRound className="mr-2 size-4" />Profile</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/workspace/team"><Users className="mr-2 size-4" />Team</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/workspace/settings"><Settings className="mr-2 size-4" />Settings</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/upgrade"><Sparkles className="mr-2 size-4" />Upgrade</Link></DropdownMenuItem>
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                window.dispatchEvent(new CustomEvent("kasitek:restart-product-tour"));
              }}
            >
              <HelpCircle className="mr-2 size-4" />Take a tour
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <AccountMenuItems />
          </DropdownMenuContent>
        </DropdownMenu>
  );
  useEffect(() => {
    const onPwaUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<{ waiting?: boolean }>;
      setHasPwaUpdate(Boolean(customEvent.detail?.waiting));
    };

    window.addEventListener("kasitek:pwa-update", onPwaUpdate as EventListener);

    return () => {
      window.removeEventListener("kasitek:pwa-update", onPwaUpdate as EventListener);
    };
  }, []);

  return (
    <MotionConfig reducedMotion={appearance.interface.reduceMotion ? "always" : "user"}>
      <WhatsappRealtimeProvider key={activeOrgId ?? "no-org"} initialInboxUnreadCount={inboxUnreadCount}>
        <GrowthWorkspaceInner
          user={user}
          orgs={orgs}
          activeOrgId={activeOrgId}
          billingSummary={billingSummary}
          productTourStatus={productTourStatus}
          hasPwaUpdate={hasPwaUpdate}
          theme={theme}
          onToggleTheme={toggleTheme}
          sectionLabel={sectionLabel}
          pathname={pathname}
          accountMenu={accountMenu}
        >
          {children}
        </GrowthWorkspaceInner>
      </WhatsappRealtimeProvider>
    </MotionConfig>
  );
}

export function LayoutShell(props: React.ComponentProps<typeof WorkspaceShell>) {
  return <WorkspaceShell {...props} />;
}
