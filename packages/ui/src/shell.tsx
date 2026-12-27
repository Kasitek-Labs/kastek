"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  PiArrowClockwise,
  PiBell,
  PiCaretDown,
  PiCheck,
  PiCheckCircle,
  PiCopy,
  PiEye,
  PiEyeSlash,
  PiList,
  PiTrash,
  PiWarning,
  PiWarningCircle,
  PiX,
} from "react-icons/pi";
import type {
  AccountMenuProps,
  ApiKeyFieldProps,
  AppShellProps,
  ContextMenuProps,
  KeyboardShortcutOptions,
  KeyboardShortcutSpec,
  NotificationCentreProps,
  NotificationItem,
  OfflineStateProps,
  ProductSwitcherProps,
  ServerSwitcherProps,
  SettingsLayoutProps,
  WorkspaceSwitcherProps,
} from "@kasitek/design/shell";

import { Button } from "./button.js";
import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export type {
  AccountMenuItem,
  AccountUser,
  ApiKeyFieldProps,
  AppShellProps,
  ContextMenuItem,
  ContextMenuProps,
  KeyboardShortcutOptions,
  KeyboardShortcutSpec,
  NotificationCentreProps,
  NotificationItem,
  OfflineStateProps,
  OfflineStateStatus,
  ProductOption,
  ProductSwitcherProps,
  ServerOption,
  ServerStatus,
  ServerSwitcherProps,
  SettingsLayoutProps,
  SettingsTab,
  WorkspaceOption,
  WorkspaceSwitcherProps,
} from "@kasitek/design/shell";

/* --------------------------------------------------------------------------
   Shared fallback helpers
   -------------------------------------------------------------------------- */

export interface SharedShellContextValue {
  narrow: boolean;
  closeMobile: (restoreFocus?: boolean, origin?: HTMLElement | null) => void;
}

export const SharedShellContext =
  React.createContext<SharedShellContextValue | null>(null);

function sanitizeId(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "") || "kt";
}

function joinClasses(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

function useControllable<T>(
  controlled: T | undefined,
  initial: T,
  onChange?: (value: T) => void,
): [T, (value: T) => void] {
  const [inner, setInner] = React.useState(initial);
  const value = controlled === undefined ? inner : controlled;
  const update = (next: T) => {
    if (controlled === undefined) setInner(next);
    onChange?.(next);
  };
  return [value, update];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function itemInitial(name: string) {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function maskApiKey(value: string) {
  if (!value) return "";
  if (value.length <= 4) return "•".repeat(Math.max(4, value.length));
  const tail = value.slice(-4);
  const hidden = Math.max(4, Math.min(16, value.length - 4));
  return "•".repeat(hidden) + tail;
}

function useIsomorphicLayoutEffect(
  effect: React.EffectCallback,
  deps?: React.DependencyList,
) {
  const useLayout =
    typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
  useLayout(effect, deps);
}

function menuItems(menu: HTMLElement | null) {
  return menu
    ? Array.from(
        menu.querySelectorAll<HTMLElement>("[data-kt-menu-item]:not(:disabled)"),
      )
    : [];
}

function FallbackMenuSurface({
  id,
  label,
  open,
  onClose,
  triggerRef,
  align = "start",
  focusRef,
  className,
  children,
}: {
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  align?: "start" | "end";
  focusRef?: React.RefObject<"first" | "last">;
  className?: string;
  children: (close: (returnFocus?: boolean) => void) => React.ReactNode;
}) {
  const menuRef = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<{
    left: number;
    top: number;
  } | null>(null);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  const returnFocusRef = React.useRef(() => {});

  useIsomorphicLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!menu || !trigger) return;
    const place = () => {
      if (!menu || !trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = menu.offsetWidth;
      const height = menu.offsetHeight;
      const viewportWidth =
        document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight;
      const margin = 8;
      let left = align === "end" ? rect.right - width : rect.left;
      left = Math.max(margin, Math.min(left, viewportWidth - width - margin));
      const below = rect.bottom + 6;
      const above = rect.top - height - 6;
      const fitsBelow = below + height <= viewportHeight - margin;
      let top = fitsBelow || below < margin ? below : above;
      top = Math.max(margin, Math.min(top, viewportHeight - height - margin));
      setPosition({ left: Math.round(left), top: Math.round(top) });
    };
    place();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => place())
        : null;
    observer?.observe(menu);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [align, open, triggerRef]);

  React.useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = menuItems(menu);
    const target =
      focusRef?.current === "last" ? items[items.length - 1] : items[0];
    (target ?? menu).focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menu.contains(target) || triggerRef.current?.contains(target)) return;
      closeRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      returnFocusRef.current();
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [focusRef, open, triggerRef]);

  if (!open || typeof document === "undefined") return null;

  const close = (returnFocus = true) => {
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
    closeRef.current();
  };
  returnFocusRef.current = () => {
    triggerRef.current?.focus({ preventScroll: true });
  };

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      close(true);
      return;
    }
    const items = menuItems(event.currentTarget);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") {
      next = index < 0 ? 0 : (index + 1) % items.length;
    } else if (event.key === "ArrowUp") {
      next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = items.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  return createPortal(
    <div
      ref={menuRef}
      id={id}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      data-slot="menu"
      className={cn("kt-menu", className)}
      style={{
        position: "fixed",
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        zIndex: 1000,
        visibility: position ? "visible" : "hidden",
      }}
      onKeyDown={onMenuKeyDown}
    >
      {children(close)}
    </div>,
    document.body,
  );
}

/* --------------------------------------------------------------------------
   AppShell
   -------------------------------------------------------------------------- */

export function AppShell({
  sidebar,
  header,
  children,
  mobileOpen,
  onMobileOpenChange,
  layout = "auto",
  frame = "contained",
  contentClassName,
  mainProps,
  skipLink = true,
  className,
  ...rest
}: AppShellProps) {
  const kit = useDesignPilotKit();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);
  const sidebarRef = React.useRef<HTMLDivElement>(null);
  const mainRef = React.useRef<HTMLElement>(null);
  const sidebarId = React.useId();
  const mainUid = React.useId();
  const mainId = mainProps?.id ?? `kt-main-${sanitizeId(mainUid)}`;
  const skipEnabled = skipLink !== false;
  const skipLabel =
    typeof skipLink === "string"
      ? skipLink
      : typeof skipLink === "object" && skipLink
        ? (skipLink.label ?? "Skip to main content")
        : "Skip to main content";
  const skipTarget =
    typeof skipLink === "object" && skipLink ? skipLink.targetId : undefined;
  const [measuredNarrow, setMeasuredNarrow] = React.useState(layout === "narrow");

  useIsomorphicLayoutEffect(() => {
    if (layout !== "auto") return;
    const root = rootRef.current;
    if (!root) return;
    const update = () => {
      if (!root) return;
      const width = root.clientWidth;
      setMeasuredNarrow(width > 0 && width < 460);
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, [layout]);

  const narrow =
    layout === "narrow" ? true : layout === "wide" ? false : measuredNarrow;
  const [innerOpen, setInnerOpen] = React.useState(false);
  const open = narrow && (mobileOpen ?? innerOpen);
  const openRef = React.useRef(open);
  openRef.current = open;
  const controlledOpenRef = React.useRef(mobileOpen);
  controlledOpenRef.current = mobileOpen;
  const onChangeRef = React.useRef(onMobileOpenChange);
  onChangeRef.current = onMobileOpenChange;
  const innerSetterRef = React.useRef(setInnerOpen);
  innerSetterRef.current = setInnerOpen;

  const closeMobile = React.useCallback(
    (restoreFocus = true, origin?: HTMLElement | null) => {
      if (restoreFocus) {
        const root =
          origin?.closest?.(".kt-app, .kt-app-shell") ??
          rootRef.current ??
          null;
        const trigger =
          root?.querySelector<HTMLElement>(
            ".kt-app-menu, .kt-app-shell-menu",
          ) ?? menuButtonRef.current;
        trigger?.focus({ preventScroll: true });
      }
      if (controlledOpenRef.current === undefined && openRef.current) {
        innerSetterRef.current(false);
      }
      if (
        controlledOpenRef.current !== undefined ||
        onChangeRef.current
      ) {
        onChangeRef.current?.(false);
      }
    },
    [],
  );
  const closeMobileRef = React.useRef(closeMobile);
  closeMobileRef.current = closeMobile;

  React.useEffect(() => {
    if (narrow) return;
    if (innerOpen) setInnerOpen(false);
    if (mobileOpen) onMobileOpenChange?.(false);
  }, [narrow, mobileOpen, innerOpen, onMobileOpenChange]);

  React.useEffect(() => {
    if (!narrow || !open) return;
    const root = rootRef.current;
    const wrapper =
      sidebarRef.current ??
      root?.querySelector<HTMLElement>(".kt-app-sidebar, .kt-app-shell-sidebar") ??
      null;
    if (!wrapper) return;
    const focusableSelector =
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const focusable = () =>
      Array.from(wrapper.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.getClientRects().length > 0,
      );
    const first = focusable()[0];
    (first ?? wrapper).focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const target = event.target;
        if (
          target instanceof Element &&
          target !== document.body &&
          !wrapper.contains(target)
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeMobileRef.current(true);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active !== wrapper &&
        !wrapper.contains(active)
      ) {
        return;
      }
      if (
        event.shiftKey &&
        (active === firstItem || !wrapper.contains(active))
      ) {
        event.preventDefault();
        lastItem.focus();
      } else if (
        !event.shiftKey &&
        (active === lastItem || !wrapper.contains(active))
      ) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [narrow, open]);

  const context = React.useMemo<SharedShellContextValue>(
    () => ({
      narrow,
      closeMobile: (restoreFocus = true, origin) =>
        closeMobileRef.current(restoreFocus, origin),
    }),
    [narrow],
  );

  const onSkipClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const target =
      (skipTarget && typeof document !== "undefined"
        ? document.getElementById(skipTarget)
        : null) ??
      mainRef.current ??
      rootRef.current?.querySelector<HTMLElement>("main") ??
      null;
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start" });
  };

  const handleMobileOpenChange = (next: boolean) => {
    if (mobileOpen === undefined) setInnerOpen(next);
    onMobileOpenChange?.(next);
  };

  if (kit) {
    const appShellProps = {
      sidebar,
      header,
      mobileOpen: open,
      onMobileOpenChange: handleMobileOpenChange,
      layout,
      frame,
      contentClassName,
      mainProps,
      skipLink,
      className,
      "data-slot": "app-shell",
      ...rest,
      ref: rootRef,
    } as AppShellProps;
    return (
      <SharedShellContext.Provider value={context}>
        <kit.AppShell {...appShellProps}>{children}</kit.AppShell>
      </SharedShellContext.Provider>
    );
  }

  const toggleDrawer = () => {
    if (open) closeMobile(false);
    else if (mobileOpen === undefined) {
      setInnerOpen(true);
      onMobileOpenChange?.(true);
    } else {
      onMobileOpenChange?.(true);
    }
  };

  return (
    <SharedShellContext.Provider value={context}>
      <div
        {...rest}
        ref={rootRef}
        className={cn("kt-app", className)}
        data-slot="app-shell"
        data-kt-layout={narrow ? "narrow" : "wide"}
        data-kt-drawer={open ? "open" : "closed"}
        data-kt-frame={frame}
      >
        {skipEnabled ? (
          <a className="kt-skip-link" href={`#${skipTarget ?? mainId}`} onClick={onSkipClick}>
            {skipLabel}
          </a>
        ) : null}
        <div
          ref={sidebarRef}
          id={sidebarId}
          className="kt-app-sidebar kt-app-shell-sidebar"
          data-slot="app-shell-sidebar"
          tabIndex={-1}
        >
          {sidebar}
        </div>
        {narrow && open ? (
          <div
            className="kt-app-scrim"
            aria-hidden="true"
            onClick={() => closeMobile(true)}
          />
        ) : null}
        <div className="kt-app-main">
          {header !== undefined || narrow ? (
            <header className="kt-app-header" data-slot="app-shell-header">
              {narrow ? (
                <button
                  ref={menuButtonRef}
                  type="button"
                  className="kt-btn kt-ghost kt-icon kt-app-menu"
                  aria-label={open ? "Close navigation" : "Open navigation"}
                  title={open ? "Close navigation" : "Open navigation"}
                  aria-expanded={open}
                  aria-controls={sidebarId}
                  onClick={toggleDrawer}
                >
                  {open ? <PiX aria-hidden="true" /> : <PiList aria-hidden="true" />}
                </button>
              ) : null}
              {header !== undefined ? (
                <div className="kt-app-header-content">{header}</div>
              ) : null}
            </header>
          ) : null}
          <main
            {...mainProps}
            ref={mainRef}
            id={mainId}
            tabIndex={skipEnabled ? (mainProps?.tabIndex ?? -1) : mainProps?.tabIndex}
            className={cn("kt-app-content", contentClassName, mainProps?.className)}
          >
            {children}
          </main>
        </div>
      </div>
    </SharedShellContext.Provider>
  );
}

/* --------------------------------------------------------------------------
   Switchers and account menu
   -------------------------------------------------------------------------- */

function WorkspaceSwitcherFallback({
  workspaces,
  value,
  onChange,
  open: openProp,
  onOpenChange,
  label = "Switch workspace",
  menuLabel = "Workspaces",
  createLabel = "New workspace",
  onCreate,
  align = "start",
  disabled = false,
  className,
  ...rest
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const focusRef = React.useRef<"first" | "last">("first");
  const menuId = React.useId();
  const current =
    workspaces.find((workspace) => workspace.id === value) ?? workspaces[0];
  const name = current?.name ?? "No workspace";
  const unavailable = disabled || (!workspaces.length && !onCreate);
  return (
    <div
      {...rest}
      className={cn("kt-switcher-wrap", className)}
      data-slot="workspace-switcher"
    >
      <button
        ref={triggerRef}
        type="button"
        className="kt-switcher kt-workspace-trigger"
        disabled={unavailable}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${name}`}
        title={`${label}: ${name}`}
        onClick={() => {
          focusRef.current = "first";
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            focusRef.current = event.key === "ArrowUp" ? "last" : "first";
            setOpen(true);
          }
        }}
      >
        <span className="kt-switcher-mark" aria-hidden="true">
          {current?.icon ?? (
            <span className="kt-initial">{itemInitial(name)}</span>
          )}
        </span>
        <span className="kt-switcher-name">{name}</span>
        <PiCaretDown className="kt-switcher-chevron" aria-hidden="true" />
      </button>
      <FallbackMenuSurface
        id={menuId}
        label={menuLabel}
        open={open}
        onClose={() => {
          focusRef.current = "first";
          setOpen(false);
        }}
        triggerRef={triggerRef}
        align={align}
        focusRef={focusRef}
      >
        {(close) => (
          <>
            <div className="kt-menu-label" role="presentation">
              {menuLabel}
            </div>
            {workspaces.map((workspace) => {
              const selected = workspace.id === value;
              return (
                <button
                  key={workspace.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  onClick={() => {
                    close(true);
                    if (!selected) onChange(workspace.id);
                  }}
                >
                  <span className="kt-menu-icon" aria-hidden="true">
                    {workspace.icon ?? (
                      <span className="kt-initial">
                        {itemInitial(workspace.name)}
                      </span>
                    )}
                  </span>
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{workspace.name}</span>
                    {workspace.description ? (
                      <span className="kt-menu-desc">{workspace.description}</span>
                    ) : null}
                  </span>
                  {selected ? <PiCheck className="kt-menu-check" aria-hidden="true" /> : null}
                </button>
              );
            })}
            {!workspaces.length && !onCreate ? (
              <div className="kt-menu-empty" role="presentation">
                No workspaces available
              </div>
            ) : null}
            {onCreate ? (
              <>
                <div className="kt-menu-separator" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  onClick={() => {
                    close(true);
                    onCreate();
                  }}
                >
                  <span className="kt-menu-icon" aria-hidden="true">
                    +
                  </span>
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{createLabel}</span>
                  </span>
                </button>
              </>
            ) : null}
          </>
        )}
      </FallbackMenuSurface>
    </div>
  );
}

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.WorkspaceSwitcher {...props} data-slot="workspace-switcher" />;
  }
  return <WorkspaceSwitcherFallback {...props} />;
}

function ProductSwitcherFallback({
  products,
  value,
  onChange,
  open: openProp,
  onOpenChange,
  label = "Switch product",
  menuLabel = "Products",
  align = "start",
  iconOnly = false,
  disabled = false,
  className,
  ...rest
}: ProductSwitcherProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const focusRef = React.useRef<"first" | "last">("first");
  const menuId = React.useId();
  const active = products.find((product) => product.id === value);
  return (
    <div
      {...rest}
      className={cn("kt-switcher-wrap", iconOnly && "kt-switcher-wrap-icon", className)}
      data-slot="product-switcher"
    >
      <button
        ref={triggerRef}
        type="button"
        className={
          iconOnly
            ? "kt-btn kt-ghost kt-icon kt-product-icon-trigger"
            : "kt-switcher kt-product-trigger"
        }
        disabled={disabled || !products.length}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={
          iconOnly ? label : active ? `${label}: ${active.name}` : label
        }
        title={iconOnly ? label : active ? `${label}: ${active.name}` : label}
        onClick={() => {
          focusRef.current = "first";
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            focusRef.current = event.key === "ArrowUp" ? "last" : "first";
            setOpen(true);
          }
        }}
      >
        {iconOnly ? (
          <span aria-hidden="true">◫</span>
        ) : (
          <>
            <span className="kt-switcher-mark" aria-hidden="true">
              {active?.icon ?? (
                <span className="kt-initial">
                  {itemInitial(active?.name ?? "Products")}
                </span>
              )}
            </span>
            <span className="kt-switcher-name">{active?.name ?? menuLabel}</span>
            <PiCaretDown className="kt-switcher-chevron" aria-hidden="true" />
          </>
        )}
      </button>
      <FallbackMenuSurface
        id={menuId}
        label={menuLabel}
        open={open}
        onClose={() => {
          focusRef.current = "first";
          setOpen(false);
        }}
        triggerRef={triggerRef}
        align={align}
        focusRef={focusRef}
      >
        {(close) => (
          <>
            <div className="kt-menu-label" role="presentation">
              {menuLabel}
            </div>
            {products.map((product) => {
              const selected = product.id === active?.id;
              const itemRoleProps =
                value === undefined
                  ? { role: "menuitem" as const }
                  : {
                      role: "menuitemradio" as const,
                      "aria-checked": selected,
                    };
              return (
                <button
                  key={product.id}
                  type="button"
                  {...itemRoleProps}
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  disabled={product.disabled}
                  onClick={() => {
                    close(true);
                    if (!selected) onChange?.(product.id);
                  }}
                >
                  <span className="kt-menu-icon" aria-hidden="true">
                    {product.icon ?? (
                      <span className="kt-initial">
                        {itemInitial(product.name)}
                      </span>
                    )}
                  </span>
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{product.name}</span>
                    {product.description ? (
                      <span className="kt-menu-desc">{product.description}</span>
                    ) : null}
                  </span>
                  {selected ? <PiCheck className="kt-menu-check" aria-hidden="true" /> : null}
                </button>
              );
            })}
            {!products.length ? (
              <div className="kt-menu-empty" role="presentation">
                No products available
              </div>
            ) : null}
          </>
        )}
      </FallbackMenuSurface>
    </div>
  );
}

export function ProductSwitcher(props: ProductSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.ProductSwitcher {...props} data-slot="product-switcher" />;
  }
  return <ProductSwitcherFallback {...props} />;
}

function AccountMenuFallback({
  user,
  items = [],
  onAction,
  open: openProp,
  onOpenChange,
  label = "Account menu",
  align = "start",
  className,
  ...rest
}: AccountMenuProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const focusRef = React.useRef<"first" | "last">("first");
  const menuId = React.useId();
  const avatar = user.initials ?? initials(user.name);
  return (
    <div
      {...rest}
      className={cn("kt-account-wrap", className)}
      data-slot="account-menu"
    >
      <button
        ref={triggerRef}
        type="button"
        className="kt-account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${user.name}`}
        title={`${label}: ${user.name}`}
        onClick={() => {
          focusRef.current = "first";
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            focusRef.current = event.key === "ArrowUp" ? "last" : "first";
            setOpen(true);
          }
        }}
      >
        <span className="kt-account-avatar" aria-hidden="true">
          {avatar}
        </span>
        <span className="kt-account-name">{user.name}</span>
        <PiCaretDown className="kt-switcher-chevron" aria-hidden="true" />
      </button>
      <FallbackMenuSurface
        id={menuId}
        label={label}
        open={open}
        onClose={() => {
          focusRef.current = "first";
          setOpen(false);
        }}
        triggerRef={triggerRef}
        align={align}
        focusRef={focusRef}
      >
        {(close) => (
          <>
            <div className="kt-menu-account" role="presentation">
              <span className="kt-menu-account-avatar" aria-hidden="true">
                {avatar}
              </span>
              <span className="kt-menu-account-meta">
                <span className="kt-menu-account-name">{user.name}</span>
                {user.email || user.role ? (
                  <span className="kt-menu-account-email">
                    {[user.role, user.email].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </span>
            </div>
            {items.length > 0 ? (
              <div className="kt-menu-separator" role="separator" />
            ) : null}
            {items.map((item) => (
              <React.Fragment key={item.id}>
                {item.separatorBefore ? (
                  <div className="kt-menu-separator" role="separator" />
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  data-tone={item.tone === "danger" ? "danger" : undefined}
                  disabled={item.disabled}
                  onClick={() => {
                    close(true);
                    onAction?.(item.id);
                  }}
                >
                  {item.icon ? (
                    <span className="kt-menu-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  ) : null}
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{item.label}</span>
                    {item.description ? (
                      <span className="kt-menu-desc">{item.description}</span>
                    ) : null}
                  </span>
                </button>
              </React.Fragment>
            ))}
          </>
        )}
      </FallbackMenuSurface>
    </div>
  );
}

export function AccountMenu(props: AccountMenuProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.AccountMenu {...props} data-slot="account-menu" />;
  }
  return <AccountMenuFallback {...props} />;
}

function serverStatus(status?: string) {
  return status ?? "offline";
}

function serverStatusText(status: string) {
  return status === "error" ? "unavailable" : status;
}

function ServerSwitcherFallback({
  servers,
  value,
  onChange,
  open: openProp,
  onOpenChange,
  onManage,
  manageLabel = "Manage servers",
  label = "Switch server",
  menuLabel = "Servers",
  align = "start",
  disabled = false,
  className,
  ...rest
}: ServerSwitcherProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const focusRef = React.useRef<"first" | "last">("first");
  const menuId = React.useId();
  const current = servers.find((server) => server.id === value) ?? servers[0];
  const currentStatus = serverStatus(current?.status);
  const currentName = current?.name ?? "No server";
  const currentStatusText = serverStatusText(currentStatus);
  return (
    <div
      {...rest}
      className={cn("kt-switcher-wrap", className)}
      data-slot="server-switcher"
    >
      <button
        ref={triggerRef}
        type="button"
        className="kt-switcher kt-server-trigger"
        disabled={disabled || !servers.length}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${currentName} (${currentStatusText})`}
        title={`${label}: ${currentName} (${currentStatusText})`}
        onClick={() => {
          focusRef.current = "first";
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            focusRef.current = event.key === "ArrowUp" ? "last" : "first";
            setOpen(true);
          }
        }}
      >
        <span className="kt-switcher-mark" aria-hidden="true">
          ▤
        </span>
        <span className="kt-switcher-name">{currentName}</span>
        <span
          className="kt-status-dot"
          data-status={currentStatus}
          aria-hidden="true"
        />
        <PiCaretDown className="kt-switcher-chevron" aria-hidden="true" />
      </button>
      <FallbackMenuSurface
        id={menuId}
        label={menuLabel}
        open={open}
        onClose={() => {
          focusRef.current = "first";
          setOpen(false);
        }}
        triggerRef={triggerRef}
        align={align}
        focusRef={focusRef}
      >
        {(close) => (
          <>
            <div className="kt-menu-label" role="presentation">
              {menuLabel}
            </div>
            {servers.map((server) => {
              const status = serverStatus(server.status);
              const selected = server.id === current?.id;
              return (
                <button
                  key={server.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  disabled={server.disabled}
                  onClick={() => {
                    close(true);
                    if (!selected) onChange(server.id);
                  }}
                >
                  <span className="kt-menu-icon" aria-hidden="true">
                    <span className="kt-status-dot" data-status={status} />
                  </span>
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{server.name}</span>
                    <span className="kt-menu-desc">
                      {serverStatusText(status)}
                      {server.description ? ` · ${server.description}` : ""}
                    </span>
                  </span>
                  {selected ? <PiCheck className="kt-menu-check" aria-hidden="true" /> : null}
                </button>
              );
            })}
            {!servers.length ? (
              <div className="kt-menu-empty" role="presentation">
                No servers available
              </div>
            ) : null}
            {onManage ? (
              <>
                <div className="kt-menu-separator" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  data-kt-menu-item=""
                  className="kt-menu-item"
                  onClick={() => {
                    close(true);
                    onManage();
                  }}
                >
                  <span className="kt-menu-icon" aria-hidden="true">
                    ⚙
                  </span>
                  <span className="kt-menu-text">
                    <span className="kt-menu-title">{manageLabel}</span>
                  </span>
                </button>
              </>
            ) : null}
          </>
        )}
      </FallbackMenuSurface>
    </div>
  );
}

export function ServerSwitcher(props: ServerSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.ServerSwitcher {...props} data-slot="server-switcher" />;
  }
  return <ServerSwitcherFallback {...props} />;
}

/* --------------------------------------------------------------------------
   SettingsLayout
   -------------------------------------------------------------------------- */

function SettingsLayoutFallback({
  tabs,
  activeTab,
  onTabChange,
  defaultTab,
  label = "Settings sections",
  title,
  description,
  actions,
  panelClassName,
  className,
  ...rest
}: SettingsLayoutProps) {
  const baseId = sanitizeId(React.useId());
  const firstEnabled = tabs.find((tab) => !tab.disabled);
  const [innerTab, setInnerTab] = React.useState(
    defaultTab ?? firstEnabled?.id ?? tabs[0]?.id ?? "",
  );
  const requested = activeTab ?? innerTab;
  const active =
    tabs.find((tab) => tab.id === requested && !tab.disabled) ?? firstEnabled;
  const activeId = active?.id;
  const tabRefs = React.useRef(new Map<string, HTMLButtonElement>());
  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const panelId = (id: string) => `${baseId}-panel-${id}`;

  function select(id: string) {
    if (tabs.find((tab) => tab.id === id)?.disabled) return;
    if (activeTab === undefined) setInnerTab(id);
    onTabChange?.(id);
  }

  function moveFocus(fromIndex: number, step: number | "first" | "last") {
    if (!tabs.length) return;
    const enabled = tabs
      .map((tab, index) => ({ tab, index }))
      .filter(({ tab }) => !tab.disabled);
    if (!enabled.length) return;
    let next;
    if (step === "first") next = enabled[0];
    else if (step === "last") next = enabled[enabled.length - 1];
    else {
      const position = enabled.findIndex(({ index }) => index === fromIndex);
      next = enabled[(position + step + enabled.length) % enabled.length];
    }
    if (!next) return;
    select(next.tab.id);
    tabRefs.current.get(next.tab.id)?.focus();
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveFocus(index, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveFocus(index, -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveFocus(index, "first");
    } else if (event.key === "End") {
      event.preventDefault();
      moveFocus(index, "last");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(tabs[index].id);
    }
  }

  return (
    <div
      {...rest}
      className={cn("kt-settings", className)}
      data-slot="settings-layout"
    >
      {title || description || actions ? (
        <div className="kt-settings-head">
          {title || description ? (
            <div className="kt-settings-heading">
              {title ? <h2>{title}</h2> : null}
              {description ? <p>{description}</p> : null}
            </div>
          ) : null}
          {actions ? <div className="kt-settings-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div
        className="kt-settings-tabs"
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                if (node) tabRefs.current.set(tab.id, node);
                else tabRefs.current.delete(tab.id);
              }}
              id={tabId(tab.id)}
              type="button"
              role="tab"
              className="kt-settings-tab"
              aria-selected={selected}
              aria-controls={panelId(tab.id)}
              tabIndex={selected ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => select(tab.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {tab.icon ? (
                <span className="kt-settings-tab-icon" aria-hidden="true">
                  {tab.icon}
                </span>
              ) : null}
              {tab.label}
            </button>
          );
        })}
      </div>
      {active ? (
        <section
          id={panelId(active.id)}
          className={cn("kt-settings-panel", panelClassName)}
          role="tabpanel"
          aria-labelledby={tabId(active.id)}
          tabIndex={0}
          data-slot="settings-panel"
        >
          {active.content}
        </section>
      ) : null}
    </div>
  );
}

export function SettingsLayout(props: SettingsLayoutProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.SettingsLayout {...props} data-slot="settings-layout" />;
  }
  return <SettingsLayoutFallback {...props} />;
}

/* --------------------------------------------------------------------------
   ContextMenu
   -------------------------------------------------------------------------- */

function ContextMenuFallback({
  items,
  onSelect,
  children,
  label = "Context actions",
  disabled = false,
  className,
  onContextMenu,
  onKeyDown,
  ...rest
}: ContextMenuProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const menuId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [menu, setMenu] = React.useState<{ x: number; y: number } | null>(null);
  const [position, setPosition] = React.useState<{
    left: number;
    top: number;
  } | null>(null);
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  const closeRef = React.useRef(() => {});

  function close(returnFocus = true) {
    if (returnFocus) {
      const target = returnFocusRef.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
    returnFocusRef.current = null;
    setOpen(false);
    setMenu(null);
    setPosition(null);
  }
  closeRef.current = close;

  function openAt(x: number, y: number, returnTarget: HTMLElement | null) {
    if (disabled) return;
    returnFocusRef.current = returnTarget;
    setMenu({ x, y });
    setPosition({ left: Math.round(x), top: Math.round(y) });
    setOpen(true);
  }

  useIsomorphicLayoutEffect(() => {
    if (!open || !menu) return;
    const element = menuRef.current;
    if (!element) return;
    const place = () => {
      if (!element || !menu) return;
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const viewportWidth =
        document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight;
      const margin = 8;
      const left = Math.max(margin, Math.min(menu.x, viewportWidth - width - margin));
      const top = Math.max(margin, Math.min(menu.y, viewportHeight - height - margin));
      setPosition({ left: Math.round(left), top: Math.round(top) });
    };
    place();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => place())
        : null;
    observer?.observe(element);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, menu]);

  React.useEffect(() => {
    if (!open) return;
    const menuElement = menuRef.current;
    if (!menuElement) return;
    const first = menuElement.querySelector<HTMLElement>(
      "[data-kt-menu-item]:not(:disabled)",
    );
    (first ?? menuElement).focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuElement.contains(target) || rootRef.current?.contains(target)) return;
      closeRef.current(false);
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeRef.current(true);
    };
    const onViewportResize = () => closeRef.current(false);
    const onViewportScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && menuElement.contains(target)) return;
      closeRef.current(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onDocumentKeyDown, true);
    window.addEventListener("resize", onViewportResize);
    window.addEventListener("scroll", onViewportScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      window.removeEventListener("resize", onViewportResize);
      window.removeEventListener("scroll", onViewportScroll, true);
    };
  }, [open]);

  function focusTargetFromEvent(target: EventTarget | null): HTMLElement | null {
    if (target instanceof HTMLElement) {
      return (
        target.closest<HTMLElement>(
          "button, a[href], input, textarea, select, [tabindex]",
        ) ?? target
      );
    }
    return rootRef.current;
  }

  function handleContextMenu(event: React.MouseEvent<HTMLDivElement>) {
    onContextMenu?.(event);
    if (event.defaultPrevented || disabled) return;
    event.preventDefault();
    const target = focusTargetFromEvent(event.target) ?? rootRef.current;
    const rect = target?.getBoundingClientRect();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const x = keyboard ? (rect?.left ?? 0) + 8 : event.clientX;
    const y = keyboard ? (rect?.bottom ?? 0) + 4 : event.clientY;
    openAt(x, y, target);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const target = focusTargetFromEvent(event.target) ?? rootRef.current;
      const rect = target?.getBoundingClientRect();
      openAt((rect?.left ?? 0) + 8, (rect?.bottom ?? 0) + 4, target);
    }
  }

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(true);
      return;
    }
    const list = menuItems(event.currentTarget);
    if (!list.length) return;
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % list.length;
    else if (event.key === "ArrowUp")
      next = index < 0 ? list.length - 1 : (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    if (next === null) return;
    event.preventDefault();
    list[next]?.focus({ preventScroll: true });
  }

  return (
    <>
      <div
        {...rest}
        ref={rootRef}
        className={cn("kt-context-region", className)}
        data-slot="context-menu"
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
      >
        {children}
      </div>
      {open && menu && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={label}
              tabIndex={-1}
              data-slot="menu"
              className="kt-menu kt-context-menu"
              style={{
                position: "fixed",
                left: position.left,
                top: position.top,
                zIndex: 1000,
              }}
              onKeyDown={onMenuKeyDown}
              onContextMenu={(event) => event.preventDefault()}
            >
              {items.length === 0 ? (
                <div className="kt-menu-empty" role="presentation">
                  No actions
                </div>
              ) : (
                items.map((item) => (
                  <React.Fragment key={item.id}>
                    {item.separatorBefore ? (
                      <div className="kt-menu-separator" role="separator" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      data-kt-menu-item=""
                      className="kt-menu-item"
                      data-tone={item.tone === "danger" ? "danger" : undefined}
                      disabled={item.disabled}
                      onClick={() => {
                        close(true);
                        onSelect?.(item.id);
                      }}
                    >
                      {item.icon ? (
                        <span className="kt-menu-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="kt-menu-text">
                        <span className="kt-menu-title">{item.label}</span>
                        {item.description ? (
                          <span className="kt-menu-desc">{item.description}</span>
                        ) : null}
                      </span>
                      {item.shortcut ? (
                        <span className="kt-menu-shortcut">{item.shortcut}</span>
                      ) : null}
                    </button>
                  </React.Fragment>
                ))
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function ContextMenu(props: ContextMenuProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.ContextMenu {...props} data-slot="context-menu" />;
  }
  return <ContextMenuFallback {...props} />;
}

/* --------------------------------------------------------------------------
   NotificationCentre
   -------------------------------------------------------------------------- */

function notificationPlainTitle(item: NotificationItem) {
  return typeof item.title === "string" || typeof item.title === "number"
    ? String(item.title)
    : "notification";
}

function NotificationCentreFallback({
  notifications,
  onRead,
  onReadAll,
  onDismiss,
  onOpen,
  dismissLabel,
  open: openProp,
  onOpenChange,
  label = "Notifications",
  title = "Notifications",
  emptyLabel = "You're all caught up.",
  markAllLabel = "Mark all read",
  closeLabel = "Close notifications",
  align = "end",
  disabled = false,
  className,
  ...rest
}: NotificationCentreProps) {
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();
  const [position, setPosition] = React.useState<{
    left: number;
    top: number;
  } | null>(null);
  const restoreFocusRef = React.useRef(true);
  const closeRef = React.useRef(() => {});
  const unread = notifications.filter((item) => !item.read).length;
  const accessibleLabel = unread > 0 ? `${label}, ${unread} unread` : label;

  useIsomorphicLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    if (!panel || !trigger) return;
    const place = () => {
      if (!panel || !trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const viewportWidth =
        document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight;
      const margin = 8;
      let left = align === "end" ? rect.right - width : rect.left;
      left = Math.max(margin, Math.min(left, viewportWidth - width - margin));
      let top = rect.bottom + 6;
      if (top + height > viewportHeight - margin) {
        const above = rect.top - height - 6;
        top =
          above >= margin
            ? above
            : Math.max(margin, viewportHeight - height - margin);
      }
      top = Math.max(margin, top);
      setPosition({ left: Math.round(left), top: Math.round(top) });
    };
    place();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => place())
        : null;
    observer?.observe(panel);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align]);

  closeRef.current = () => {
    restoreFocusRef.current = true;
    setOpen(false);
  };

  React.useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    if (!panel) return;
    const focusables = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
    const first = focusables()[0];
    (first ?? panel).focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panel.contains(target) || trigger?.contains(target)) return;
      restoreFocusRef.current = false;
      closeRef.current();
    };
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      restoreFocusRef.current = true;
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onDocumentKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      if (restoreFocusRef.current) {
        triggerRef.current?.focus({ preventScroll: true });
      }
      restoreFocusRef.current = true;
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      panel.contains(active) &&
      !active.matches(":disabled")
    ) {
      return;
    }
    const target = panel.querySelector<HTMLElement>(
      'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
    );
    (target ?? panel).focus({ preventScroll: true });
  }, [open, notifications]);

  function onPanelKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (!items.length) {
      event.preventDefault();
      panel.focus({ preventScroll: true });
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !panel.contains(active)) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (active === last || !panel.contains(active)) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  function activate(item: NotificationItem) {
    if (!item.read) onRead?.(item.id);
    onOpen?.(item.id);
  }

  function toneIcon(item: NotificationItem) {
    if (item.icon) return item.icon;
    if (item.tone === "success") return <PiCheckCircle aria-hidden="true" />;
    if (item.tone === "warning" || item.tone === "danger") {
      return <PiWarningCircle aria-hidden="true" />;
    }
    return <PiBell aria-hidden="true" />;
  }

  return (
    <div
      {...rest}
      className={cn("kt-notif", className)}
      data-slot="notification-centre"
    >
      <button
        ref={triggerRef}
        type="button"
        className="kt-btn kt-ghost kt-icon kt-notif-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={accessibleLabel}
        title={accessibleLabel}
        disabled={disabled}
        onClick={() => {
          restoreFocusRef.current = true;
          setOpen(!open);
        }}
      >
        <PiBell aria-hidden="true" />
        {unread > 0 ? (
          <span className="kt-notif-badge" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label={label}
              aria-modal="false"
              tabIndex={-1}
              data-slot="notification-panel"
              className="kt-notif-panel"
              style={{
                position: "fixed",
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                zIndex: 1000,
                visibility: position ? "visible" : "hidden",
              }}
              onKeyDown={onPanelKeyDown}
            >
              <header className="kt-notif-head">
                <div className="kt-notif-heading">
                  <h2>{title}</h2>
                  <span className="kt-notif-state">
                    {unread > 0
                      ? `${unread} unread`
                      : notifications.length
                        ? "All caught up"
                        : "No notifications"}
                  </span>
                </div>
                <div className="kt-notif-actions">
                  {onReadAll ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={unread === 0}
                      onClick={() => onReadAll()}
                    >
                      <PiCheckCircle aria-hidden="true" />
                      {markAllLabel}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={closeLabel}
                    title={closeLabel}
                    onClick={() => {
                      restoreFocusRef.current = true;
                      setOpen(false);
                    }}
                  >
                    <PiX aria-hidden="true" />
                  </Button>
                </div>
              </header>
              {notifications.length === 0 ? (
                <div className="kt-notif-empty" role="status">
                  {emptyLabel}
                </div>
              ) : (
                <ul className="kt-notif-list">
                  {notifications.map((item) => (
                    <li
                      key={item.id}
                      className="kt-notif-item"
                      data-read={item.read ? "true" : "false"}
                      data-tone={item.tone ?? "info"}
                    >
                      <span
                        className="kt-notif-item-icon"
                        data-tone={item.tone ?? "info"}
                        aria-hidden="true"
                      >
                        {toneIcon(item)}
                      </span>
                      <div className="kt-notif-item-body">
                        <span className="kt-sr">
                          {item.read ? "Read. " : "Unread. "}
                        </span>
                        {item.href ? (
                          <a
                            href={item.href}
                            className="kt-notif-item-title"
                            onClick={() => activate(item)}
                          >
                            {item.title}
                          </a>
                        ) : (
                          <button
                            type="button"
                            className="kt-notif-item-title"
                            onClick={() => activate(item)}
                          >
                            {item.title}
                          </button>
                        )}
                        {item.description ? (
                          <p className="kt-notif-item-desc">{item.description}</p>
                        ) : null}
                        {item.time ? (
                          <span className="kt-notif-item-time">{item.time}</span>
                        ) : null}
                      </div>
                      {!item.read ? (
                        <span className="kt-notif-unread" aria-hidden="true" />
                      ) : null}
                      {onDismiss ? (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="kt-notif-dismiss"
                          aria-label={
                            dismissLabel
                              ? dismissLabel(item)
                              : `Dismiss ${notificationPlainTitle(item)}`
                          }
                          onClick={() => onDismiss(item.id)}
                        >
                          <PiTrash aria-hidden="true" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function NotificationCentre(props: NotificationCentreProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.NotificationCentre {...props} data-slot="notification-centre" />;
  }
  return <NotificationCentreFallback {...props} />;
}

export const NotificationCenter = NotificationCentre;

/* --------------------------------------------------------------------------
   ApiKeyField
   -------------------------------------------------------------------------- */

function ApiKeyFieldFallback({
  value,
  label = "API key",
  hint,
  error,
  maskedValue,
  defaultRevealed = false,
  revealed: revealedProp,
  onRevealedChange,
  onCopy,
  revealable = true,
  copyable = true,
  showLabel = "Reveal API key",
  hideLabel = "Hide API key",
  copyLabel = "Copy API key",
  copiedLabel = "Copied",
  disabled = false,
  inputId,
  className,
  ...rest
}: ApiKeyFieldProps) {
  const [isRevealed, setRevealed] = useControllable(
    revealedProp,
    defaultRevealed,
    onRevealedChange,
  );
  const [copied, setCopied] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const uid = sanitizeId(React.useId());
  const controlId = inputId ?? `kt-apikey-${uid}`;
  const noteId = `${controlId}-note`;
  const note = error || hint;

  React.useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  React.useEffect(() => {
    setCopied(false);
  }, [value]);

  async function copy() {
    if (!value) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
    } catch {
      const input = inputRef.current;
      if (input) {
        input.focus({ preventScroll: true });
        input.select();
      }
    }
    setCopied(true);
    onCopy?.(value);
  }

  return (
    <div
      {...rest}
      className={cn("kt-field", "kt-apikey", className)}
      data-slot="api-key-field"
    >
      <label htmlFor={controlId}>{label}</label>
      <div className="kt-apikey-control">
        <input
          ref={inputRef}
          id={controlId}
          className="kt-input"
          type="text"
          readOnly
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          value={isRevealed ? value : (maskedValue ?? maskApiKey(value))}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
        />
        {revealable ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="kt-apikey-reveal"
            aria-label={isRevealed ? hideLabel : showLabel}
            title={isRevealed ? hideLabel : showLabel}
            aria-pressed={isRevealed}
            aria-controls={controlId}
            disabled={disabled}
            onClick={() => setRevealed(!isRevealed)}
          >
            {isRevealed ? (
              <PiEyeSlash aria-hidden="true" />
            ) : (
              <PiEye aria-hidden="true" />
            )}
          </Button>
        ) : null}
        {copyable ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="kt-apikey-copy"
            aria-label={copied ? copiedLabel : copyLabel}
            title={copied ? copiedLabel : copyLabel}
            disabled={disabled || !value}
            onClick={() => void copy()}
          >
            {copied ? <PiCheck aria-hidden="true" /> : <PiCopy aria-hidden="true" />}
          </Button>
        ) : null}
      </div>
      {note ? (
        <span
          id={noteId}
          role={error ? "alert" : undefined}
          className={error ? "kt-error" : "kt-muted"}
        >
          {note}
        </span>
      ) : null}
      <span className="kt-sr" role="status">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}

export function ApiKeyField(props: ApiKeyFieldProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.ApiKeyField {...props} data-slot="api-key-field" />;
  }
  return <ApiKeyFieldFallback {...props} />;
}

/* --------------------------------------------------------------------------
   OfflineState
   -------------------------------------------------------------------------- */

function OfflineStateFallback({
  status = "offline",
  title,
  description,
  onRetry,
  retryLabel = "Try again",
  retrying = false,
  compact = false,
  headingLevel = 3,
  className,
  role = "status",
  ...rest
}: OfflineStateProps) {
  const defaultTitle =
    status === "disconnected"
      ? "Disconnected from the server"
      : status === "reconnecting"
        ? "Reconnecting…"
        : "You're offline";
  const defaultDescription =
    status === "disconnected"
      ? "The workspace is unreachable. Check the server address or try again."
      : status === "reconnecting"
        ? "Trying to reach the workspace. Your current view may be out of date."
        : "Check your connection. Changes are kept on this device until you reconnect.";
  const Heading = (`h${headingLevel}` as "h2" | "h3" | "h4");
  const Icon =
    status === "disconnected"
      ? PiWarningCircle
      : status === "reconnecting"
        ? PiArrowClockwise
        : PiWarning;
  return (
    <div
      {...rest}
      role={role}
      aria-live="polite"
      className={cn("kt-offline", "kt-offline-state", className)}
      data-slot="offline-state"
      data-status={status}
      data-compact={compact ? "true" : undefined}
    >
      <span className="kt-offline-icon" aria-hidden="true">
        <Icon className={status === "reconnecting" ? "kt-offline-spin" : undefined} />
      </span>
      <div className="kt-offline-copy">
        <Heading className="kt-offline-title">{title ?? defaultTitle}</Heading>
        <p className="kt-offline-desc">{description ?? defaultDescription}</p>
        {onRetry ? (
          <div className="kt-offline-actions">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={retrying}
              disabled={retrying}
              onClick={onRetry}
            >
              {!retrying ? <PiArrowClockwise aria-hidden="true" /> : null}
              {retryLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function OfflineState(props: OfflineStateProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.OfflineState {...props} data-slot="offline-state" />;
  }
  return <OfflineStateFallback {...props} />;
}

/* --------------------------------------------------------------------------
   useKeyboardShortcut
   -------------------------------------------------------------------------- */

function isMacPlatform() {
  if (typeof navigator === "undefined") return false;
  const platform = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`;
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

function parseKeyboardShortcut(shortcut: KeyboardShortcutSpec) {
  if (typeof shortcut !== "string") {
    return {
      key:
        shortcut.key === " "
          ? " "
          : shortcut.key.length === 1
            ? shortcut.key.toLowerCase()
            : shortcut.key,
      ctrl: Boolean(shortcut.ctrl),
      meta: Boolean(shortcut.meta),
      alt: Boolean(shortcut.alt),
      shift: Boolean(shortcut.shift),
      mod: Boolean(shortcut.mod),
    };
  }
  const rawTokens = shortcut.split("+").map((token) => token.trim());
  const tokens = rawTokens.filter(Boolean);
  let rawKey = tokens.pop() ?? "";
  if (!rawKey && shortcut.trim() === "+") rawKey = "+";
  let ctrl = false;
  let meta = false;
  let alt = false;
  let shift = false;
  let mod = false;
  for (const token of tokens) {
    const flag = token.toLowerCase();
    if (flag === "mod") mod = true;
    else if (flag === "ctrl" || flag === "control") ctrl = true;
    else if (flag === "meta" || flag === "cmd" || flag === "command") meta = true;
    else if (flag === "alt" || flag === "option" || flag === "opt") alt = true;
    else if (flag === "shift") shift = true;
  }
  const aliases: Record<string, string> = {
    space: " ",
    spacebar: " ",
    esc: "Escape",
    escape: "Escape",
    enter: "Enter",
    return: "Enter",
    tab: "Tab",
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    home: "Home",
    end: "End",
    pageup: "PageUp",
    pagedown: "PageDown",
    backspace: "Backspace",
    delete: "Delete",
    del: "Delete",
  };
  const lowerKey = rawKey.toLowerCase();
  const key = aliases[lowerKey] ?? (rawKey.length === 1 ? lowerKey : rawKey);
  return { key, ctrl, meta, alt, shift, mod };
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest?.('[contenteditable="true"]')) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function matchesShortcut(
  event: KeyboardEvent,
  parsed: ReturnType<typeof parseKeyboardShortcut>,
) {
  const mac = isMacPlatform();
  const wantCtrl = parsed.ctrl || (parsed.mod && !mac);
  const wantMeta = parsed.meta || (parsed.mod && mac);
  if (
    event.ctrlKey !== wantCtrl ||
    event.metaKey !== wantMeta ||
    event.altKey !== parsed.alt
  ) {
    return false;
  }
  if (parsed.shift) {
    if (!event.shiftKey) return false;
  } else if (event.shiftKey && /^[a-z]$/.test(parsed.key)) {
    return false;
  }
  const eventKey = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return eventKey === parsed.key;
}

/**
 * Keyboard shortcut hook matching the design shell contract without requiring
 * the design runtime outside a provider.
 */
export function useKeyboardShortcut(
  shortcut: KeyboardShortcutSpec,
  handler: (event: KeyboardEvent) => void,
  options: KeyboardShortcutOptions = {},
): void {
  const {
    enabled = true,
    ignoreEditable = true,
    preventDefault = true,
    stopPropagation = false,
    target,
    allowRepeat = true,
  } = options;
  const handlerRef = React.useRef(handler);
  handlerRef.current = handler;
  const serialized =
    typeof shortcut === "string" ? shortcut : JSON.stringify(shortcut);
  React.useEffect(() => {
    const eventTarget =
      target === undefined
        ? typeof window !== "undefined"
          ? window
          : null
        : target;
    if (!enabled || !eventTarget) return;
    const parsed = parseKeyboardShortcut(shortcut);
    const onKeyDown = (rawEvent: Event) => {
      const event = rawEvent as KeyboardEvent;
      if (event.defaultPrevented) return;
      if (!allowRepeat && event.repeat) return;
      if (ignoreEditable && isEditableTarget(event.target)) return;
      if (!matchesShortcut(event, parsed)) return;
      if (preventDefault) event.preventDefault();
      if (stopPropagation) event.stopPropagation();
      handlerRef.current(event);
    };
    eventTarget.addEventListener("keydown", onKeyDown);
    return () => eventTarget.removeEventListener("keydown", onKeyDown);
    // serialized captures shortcut identity without re-registering on object literals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    serialized,
    enabled,
    ignoreEditable,
    preventDefault,
    stopPropagation,
    target,
    allowRepeat,
  ]);
}
