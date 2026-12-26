import * as React from "react";
import { ChevronDown } from "@/shared/icons";
import { Link, useLocation, useNavigate } from "react-router";

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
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
  onNavigate?: () => void;
  mobile?: boolean;
};

type PilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

export function SidebarContent(props: SidebarContentProps) {
  const kit = useDesignPilotKit();
  if (kit) return <PilotSidebarContent {...props} kit={kit} />;
  return <LegacySidebarContent {...props} />;
}

function LegacySidebarContent({
  product,
  brand,
  sidebarLeading,
  onNavigate,
  mobile = false,
}: SidebarContentProps) {
  const { pathname } = useLocation();
  const { unreadCount } = useDemoStore();
  const activeItem = getActiveNavItem(product, pathname);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Record<string, boolean>>({});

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
            const isCollapsed = Boolean(collapsedGroups[group.label]);
            return (
              <section key={group.label} className="lab-nav-group">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((current) => ({
                      ...current,
                      [group.label]: !current[group.label],
                    }))
                  }
                  className="lab-nav-label w-full"
                  aria-expanded={!isCollapsed}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "size-3 transition-transform duration-150",
                      isCollapsed && "-rotate-90",
                    )}
                  />
                </button>
                {!isCollapsed ? (
                  <div className="space-y-0.5">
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
                ) : null}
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
  onNavigate,
  kit,
}: SidebarContentProps & { kit: PilotKit }) {
  const { pathname } = useLocation();
  const { unreadCount } = useDemoStore();
  const navigate = useNavigate();
  const activeItem = getActiveNavItem(product, pathname);
  const [collapsed, setCollapsed] = React.useState(false);

  const isSettings = pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`);
  const hasSettingsInNav = product.navGroups.some((group) =>
    group.items.some((item) => item.href === product.settingsHref),
  );

  const sections = product.navGroups.map((group) => ({
    label: group.label,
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
    <kit.Sidebar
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
