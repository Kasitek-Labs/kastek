import * as React from "react";
import { ChevronDown } from "@/shared/icons";
import { Link, useLocation, useNavigate } from "react-router";

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { Sidebar as DesignSidebar } from "@kasitek-labs/ui/sidebar";
import { cn } from "@kasitek-labs/ui/utils";

import { getActiveNavItem, type ProductConfig } from "@/shared/products";
import { SettingsNavIcon } from "@/shared/icons";
import { useDemoStore } from "@/shared/store/demo-store";
import { ProductSwitcher } from "@/shared/shell/product-switcher";
import { SidebarAccountButton } from "@/shared/shell/account-menu";

type SidebarContentProps = {
  product: ProductConfig;
  brand?: React.ReactNode;
  sidebarLeading?: React.ReactNode;
  workspaceId?: string;
  onNavigate?: () => void;
  mobile?: boolean;
};

const SIDEBAR_GROUPS_STORAGE_PREFIX = "kasitek-lab:sidebar-groups:v1";

type SidebarGroupPreferences = {
  collapsed: Record<string, boolean>;
  path?: string;
};

type SidebarGroupState = SidebarGroupPreferences & { key: string };

function sidebarStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeCollapsed(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const collapsed: Record<string, boolean> = {};
  for (const [groupId, flag] of Object.entries(value)) {
    if (typeof flag === "boolean") collapsed[groupId] = flag;
  }
  return collapsed;
}

function readSidebarGroupPreferences(key: string): SidebarGroupPreferences {
  const storage = sidebarStorage();
  if (!storage) return { collapsed: {} };
  try {
    const raw = storage.getItem(key);
    if (!raw) return { collapsed: {} };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { collapsed: {} };
    }
    const record = parsed as Record<string, unknown>;
    if ("collapsed" in record) {
      return {
        collapsed: sanitizeCollapsed(record.collapsed),
        path: typeof record.path === "string" ? record.path : undefined,
      };
    }
    // Older/simple snapshots may store the group map directly.
    return { collapsed: sanitizeCollapsed(record) };
  } catch {
    return { collapsed: {} };
  }
}

function writeSidebarGroupPreferences(key: string, preferences: SidebarGroupPreferences) {
  const storage = sidebarStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(preferences));
  } catch {
    // Storage can be unavailable or full; keep the in-memory state.
  }
}

function initialState(storageKey: string, pathname: string): SidebarGroupState {
  const stored = readSidebarGroupPreferences(storageKey);
  return {
    key: storageKey,
    collapsed: stored.collapsed,
    path: stored.path ?? pathname,
  };
}

function expandActiveGroup(
  state: SidebarGroupState,
  pathname: string,
  activeGroupId: string | undefined,
): SidebarGroupState {
  if (state.path === pathname) return state;
  const collapsed =
    activeGroupId && state.collapsed[activeGroupId]
      ? { ...state.collapsed, [activeGroupId]: false }
      : state.collapsed;
  return { ...state, collapsed, path: pathname };
}

function useSidebarGroups(
  product: ProductConfig,
  pathname: string,
  activeHref: string | undefined,
  workspaceId?: string,
) {
  const { activeOrg } = useDemoStore();
  const scope = workspaceId ?? activeOrg.id;
  const storageKey = `${SIDEBAR_GROUPS_STORAGE_PREFIX}:${product.id}:${scope}`;
  const activeGroupId = product.navGroups.find((group) =>
    group.items.some((item) => item.href === activeHref),
  )?.id;
  const [state, setState] = React.useState<SidebarGroupState>(() =>
    initialState(storageKey, pathname),
  );

  const base = state.key === storageKey ? state : initialState(storageKey, pathname);
  const current = expandActiveGroup(base, pathname, activeGroupId);

  React.useEffect(() => {
    setState((previous) => {
      const previousBase =
        previous.key === storageKey ? previous : initialState(storageKey, pathname);
      const next = expandActiveGroup(previousBase, pathname, activeGroupId);
      if (next === previous) return previous;
      if (previousBase.path !== pathname) {
        writeSidebarGroupPreferences(storageKey, {
          collapsed: next.collapsed,
          path: next.path,
        });
      }
      return next;
    });
  }, [activeGroupId, pathname, storageKey]);

  const toggleGroup = React.useCallback(
    (groupId: string) => {
      setState((previous) => {
        const previousBase =
          previous.key === storageKey ? previous : initialState(storageKey, pathname);
        const collapsed = {
          ...previousBase.collapsed,
          [groupId]: !previousBase.collapsed[groupId],
        };
        writeSidebarGroupPreferences(storageKey, { collapsed, path: pathname });
        return { key: storageKey, collapsed, path: pathname };
      });
    },
    [pathname, storageKey],
  );

  return { collapsedGroups: current.collapsed, toggleGroup };
}

export function SidebarContent(props: SidebarContentProps) {
  const kit = useDesignPilotKit();
  if (kit) return <PilotSidebarContent {...props} />;
  return <LegacySidebarContent {...props} />;
}

function LegacySidebarContent({
  product,
  brand,
  sidebarLeading,
  workspaceId,
  onNavigate,
  mobile = false,
}: SidebarContentProps) {
  const { pathname } = useLocation();
  const { unreadCount } = useDemoStore();
  const activeItem = getActiveNavItem(product, pathname);
  const { collapsedGroups, toggleGroup } = useSidebarGroups(
    product,
    pathname,
    activeItem?.href,
    workspaceId,
  );
  const idPrefix = React.useId().replace(/[^a-zA-Z0-9_-]/g, "") || "sidebar";

  const isSettings = pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`);
  const hasSettingsInNav = product.navGroups.some((group) =>
    group.items.some((item) => item.href === product.settingsHref),
  );

  return (
    <aside className={cn("lab-sidebar", mobile && "lab-sidebar-mobile")}>
      <div className="lab-sidebar-head">
        {brand ?? (
          <Link to={product.homeHref} onClick={onNavigate} className="lab-brand">
            <img src="/logo.svg" alt="" className="lab-brand-mark" />
            <span className="lab-brand-name">{product.name}</span>
          </Link>
        )}
        <ProductSwitcher current={product} className="ml-auto" />
      </div>

      <div className="lab-sidebar-body">
        {sidebarLeading ? <div className="lab-sidebar-leading">{sidebarLeading}</div> : null}
        <nav className="lab-nav" aria-label="Workspace">
          {product.navGroups.map((group) => {
            const isCollapsed = Boolean(collapsedGroups[group.id]);
            const listId = `${idPrefix}-group-${group.id}-list`;
            const toggleId = `${idPrefix}-group-${group.id}-toggle`;
            return (
              <section
                key={group.id}
                className="lab-nav-group"
                data-group-id={group.id}
                data-collapsed={isCollapsed ? "true" : "false"}
              >
                <button
                  type="button"
                  id={toggleId}
                  onClick={() => toggleGroup(group.id)}
                  className="lab-nav-label w-full"
                  aria-expanded={!isCollapsed}
                  aria-controls={listId}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "size-3 transition-transform duration-150",
                      isCollapsed && "-rotate-90",
                    )}
                  />
                </button>
                <div id={listId} className="space-y-0.5" hidden={isCollapsed}>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeItem?.href === item.href;
                    const badge = item.badgeKey === "inbox" ? unreadCount : 0;
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn("lab-nav-item", active && "is-active")}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span>{item.name}</span>
                        {badge > 0 ? (
                          <span className="lab-nav-badge">{badge > 99 ? "99+" : badge}</span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </nav>

        <div className="lab-sidebar-footer">
          {!hasSettingsInNav ? (
            <Link
              to={product.settingsHref}
              onClick={onNavigate}
              className={cn("lab-sidebar-footer-link", isSettings && "is-active")}
            >
              <SettingsNavIcon className="size-4 shrink-0" />
              Settings
            </Link>
          ) : null}
          <SidebarAccountButton />
        </div>
      </div>
    </aside>
  );
}

function PilotSidebarContent({
  product,
  brand,
  sidebarLeading,
  workspaceId,
  onNavigate,
}: SidebarContentProps) {
  const { pathname } = useLocation();
  const { unreadCount } = useDemoStore();
  const navigate = useNavigate();
  const activeItem = getActiveNavItem(product, pathname);
  const [collapsed, setCollapsed] = React.useState(false);
  const { collapsedGroups, toggleGroup } = useSidebarGroups(
    product,
    pathname,
    activeItem?.href,
    workspaceId,
  );

  const isSettings = pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`);
  const hasSettingsInNav = product.navGroups.some((group) =>
    group.items.some((item) => item.href === product.settingsHref),
  );

  const sections = product.navGroups.map((group) => ({
    id: group.id,
    label: group.label,
    collapsible: true,
    collapsed: Boolean(collapsedGroups[group.id]),
    onToggle: () => toggleGroup(group.id),
    items: group.items.map((item) => {
      const Icon = item.icon;
      const badge = item.badgeKey === "inbox" ? unreadCount : 0;
      return {
        id: item.href,
        label: item.name,
        icon: <Icon className="size-4 shrink-0" />,
        badge: badge > 0 ? (badge > 99 ? "99+" : badge) : undefined,
        href: item.href,
      };
    }),
  }));

  // The shared Sidebar renders plain anchors for its route table; route normal
  // clicks through React Router while leaving modified clicks to the browser.
  const handleClick = React.useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || !event.currentTarget.contains(anchor)) return;
      if (anchor.target || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/")) return;
      event.preventDefault();
      onNavigate?.();
      navigate(href);
    },
    [navigate, onNavigate],
  );

  const header = (
    <div className="lab-pilot-sidebar-head">
      {brand ?? (
        <Link to={product.homeHref} onClick={onNavigate} className="lab-brand">
          <img src="/logo.svg" alt="" className="lab-brand-mark" />
          <span className="lab-brand-name">{product.name}</span>
        </Link>
      )}
      <ProductSwitcher current={product} className="lab-pilot-product-switcher" />
    </div>
  );

  const search = sidebarLeading ? (
    <div className="lab-pilot-sidebar-leading">{sidebarLeading}</div>
  ) : undefined;

  const footer = (
    <>
      {!hasSettingsInNav ? (
        <Link
          to={product.settingsHref}
          onClick={onNavigate}
          aria-current={isSettings ? "page" : undefined}
          title={collapsed ? "Settings" : undefined}
          className="kt-nav-item lab-pilot-footer-link"
        >
          <span className="kt-nav-icon" aria-hidden="true">
            <SettingsNavIcon className="size-4 shrink-0" />
          </span>
          <span className="kt-nav-text">Settings</span>
        </Link>
      ) : null}
      <SidebarAccountButton />
    </>
  );

  return (
    <DesignSidebar
      header={header}
      search={search}
      sections={sections}
      activeId={activeItem?.href}
      footer={footer}
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      label="Sidebar"
      navigationLabel="Workspace"
      className="lab-pilot-sidebar"
      onClick={handleClick}
    />
  );
}
