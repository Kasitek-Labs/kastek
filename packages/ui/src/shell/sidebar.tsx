import * as React from "react";
import { CatalogIcon, ChevronDownIcon, LabIcon, SettingsNavIcon } from "./icons.js";
import type { ProductConfig } from "./nav.js";

import { cn } from "../utils.js";

export function SidebarContent({
  product,
  brand,
  sidebarLeading,
  activeHref,
  unreadCount = 0,
  productSwitcher,
  accountButton,
  onNavigateItem,
  onNavigate,
  onOpenLab,
  pathname,
  mobile = false,
}: {
  product: ProductConfig;
  brand?: React.ReactNode;
  sidebarLeading?: React.ReactNode;
  /** Href of the active nav item, computed by the caller from the current pathname. */
  activeHref?: string | null;
  unreadCount?: number;
  productSwitcher?: React.ReactNode;
  accountButton?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
  onNavigate?: () => void;
  onOpenLab?: () => void;
  pathname: string;
  mobile?: boolean;
}) {
  const [collapsedGroups, setCollapsedGroups] = React.useState<Record<string, boolean>>({});

  const isCatalog = pathname === product.catalogHref;
  const isSettings =
    pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`);
  const hasSettingsInNav = product.navGroups.some((group) =>
    group.items.some((item) => item.href === product.settingsHref),
  );

  function navClick(href: string) {
    return (event: React.MouseEvent) => {
      onNavigate?.();
      if (onNavigateItem) {
        event.preventDefault();
        onNavigateItem(href);
      }
    };
  }

  return (
    <aside className={cn("lab-sidebar", mobile && "lab-sidebar-mobile")}>
      <div className="lab-sidebar-head">
        {brand ?? (
          <a href={product.homeHref} onClick={navClick(product.homeHref)} className="lab-brand">
            <img src="/logo.svg" alt="" className="lab-brand-mark" />
            <span className="lab-brand-name">{product.name}</span>
          </a>
        )}
        {productSwitcher ? <div className="ml-auto">{productSwitcher}</div> : null}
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
                  <ChevronDownIcon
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
                      const active = activeHref === item.href;
                      const badge = item.badgeKey === "inbox" ? unreadCount : 0;
                      return (
                        <a
                          key={item.href}
                          href={item.href}
                          onClick={navClick(item.href)}
                          aria-current={active ? "page" : undefined}
                          className={cn("lab-nav-item", active && "is-active")}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span>{item.name}</span>
                          {badge > 0 ? (
                            <span className="lab-nav-badge">{badge > 99 ? "99+" : badge}</span>
                          ) : null}
                        </a>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </nav>

        <div className="lab-sidebar-footer">
          {onOpenLab ? (
            <button
              type="button"
              className="lab-sidebar-footer-link lab-lab-link w-full text-left"
              onClick={onOpenLab}
            >
              <LabIcon className="size-4 shrink-0" />
              Lab
            </button>
          ) : null}
          <a
            href={product.catalogHref}
            onClick={navClick(product.catalogHref)}
            className={cn("lab-sidebar-footer-link", isCatalog && "is-active")}
          >
            <CatalogIcon className="size-4 shrink-0" />
            Catalog
          </a>
          {!hasSettingsInNav ? (
            <a
              href={product.settingsHref}
              onClick={navClick(product.settingsHref)}
              className={cn("lab-sidebar-footer-link", isSettings && "is-active")}
            >
              <SettingsNavIcon className="size-4 shrink-0" />
              Settings
            </a>
          ) : null}
          {accountButton}
        </div>
      </div>
    </aside>
  );
}
