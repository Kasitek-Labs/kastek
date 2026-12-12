import * as React from "react";
import { ChevronDown } from "@/shared/icons";
import { Link, useLocation } from "react-router";

import { cn } from "@kasitek-labs/ui/utils";

import { getActiveNavItem, type ProductConfig } from "@/shared/products";
import { CatalogIcon, LabIcon, SettingsNavIcon } from "@/shared/icons";
import { useDemoStore } from "@/shared/store/demo-store";
import { ProductSwitcher } from "@/shared/shell/product-switcher";
import { SidebarAccountButton } from "@/shared/shell/account-menu";

export function SidebarContent({
  product,
  brand,
  sidebarLeading,
  onNavigate,
  mobile = false,
}: {
  product: ProductConfig;
  brand?: React.ReactNode;
  sidebarLeading?: React.ReactNode;
  onNavigate?: () => void;
  mobile?: boolean;
}) {
  const { pathname } = useLocation();
  const { unreadCount } = useDemoStore();
  const activeItem = getActiveNavItem(product, pathname);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Record<string, boolean>>({});

  const isCatalog = pathname === product.catalogHref;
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
          <button
            type="button"
            className="lab-sidebar-footer-link lab-lab-link w-full text-left"
            onClick={() => window.dispatchEvent(new Event("kasitek:open-lab"))}
          >
            <LabIcon className="size-4 shrink-0" />
            Lab
          </button>
          <Link
            to={product.catalogHref}
            onClick={onNavigate}
            className={cn("lab-sidebar-footer-link", isCatalog && "is-active")}
          >
            <CatalogIcon className="size-4 shrink-0" />
            Catalog
          </Link>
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
