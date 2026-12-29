"use client";

import * as React from "react";
import type {
  AccountMenuProps,
  ApiKeyFieldProps,
  AppShellProps,
  ContextMenuProps,
  KeyboardShortcutOptions,
  KeyboardShortcutSpec,
  NotificationCentreProps,
  OfflineStateProps,
  ProductSwitcherProps,
  ServerSwitcherProps,
  SettingsLayoutProps,
  WorkspaceSwitcherProps,
} from "@kasitek/design/shell";

import { useDesignKit } from "./pilot-kit.js";

export type {
  AccountMenuItem,
  AccountMenuProps,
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

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export interface SharedShellContextValue {
  narrow: boolean;
  closeMobile: (restoreFocus?: boolean, origin?: HTMLElement | null) => void;
}

/**
 * Adapter bridge for collapsible Sidebar sections, which render their own
 * canonical frame inside the design AppShell. Mobile open state stays owned
 * by the AppShell so drawer focus/Escape/scrim behavior remains canonical.
 */
export const SharedShellContext =
  React.createContext<SharedShellContextValue | null>(null);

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
  const kit = useDesignKit();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const generatedId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rootId = rest.id ?? `kt-app-${generatedId}`;
  const [measuredNarrow, setMeasuredNarrow] = React.useState(
    layout === "narrow",
  );
  const [innerOpen, setInnerOpen] = React.useState(false);

  useIsomorphicLayoutEffect(() => {
    if (layout !== "auto") return;
    const root =
      rootRef.current ??
      (typeof document !== "undefined"
        ? (document.getElementById(rootId) as HTMLDivElement | null)
        : null);
    if (!root) return;
    rootRef.current = root;
    const update = () => {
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
  }, [layout, rootId]);

  const narrow =
    layout === "narrow" ? true : layout === "wide" ? false : measuredNarrow;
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
        const root = origin?.closest?.(".kt-app") ?? rootRef.current ?? null;
        root?.querySelector<HTMLElement>(".kt-app-menu")?.focus({
          preventScroll: true,
        });
      }
      if (controlledOpenRef.current === undefined && openRef.current) {
        innerSetterRef.current(false);
      }
      if (controlledOpenRef.current !== undefined || onChangeRef.current) {
        onChangeRef.current?.(false);
      }
    },
    [],
  );

  React.useEffect(() => {
    if (narrow) return;
    if (innerOpen) setInnerOpen(false);
    if (mobileOpen) onMobileOpenChange?.(false);
  }, [narrow, mobileOpen, innerOpen, onMobileOpenChange]);

  const context = React.useMemo<SharedShellContextValue>(
    () => ({ narrow, closeMobile }),
    [narrow, closeMobile],
  );

  const handleMobileOpenChange = (next: boolean) => {
    if (mobileOpen === undefined) setInnerOpen(next);
    onMobileOpenChange?.(next);
  };

  const appShellProps: AppShellProps = {
    ...rest,
    id: rootId,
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
  };

  return (
    <SharedShellContext.Provider value={context}>
      <kit.AppShell {...appShellProps} data-slot="app-shell">
        {children}
      </kit.AppShell>
    </SharedShellContext.Provider>
  );
}

export function WorkspaceSwitcher(props: WorkspaceSwitcherProps) {
  const kit = useDesignKit();
  return <kit.WorkspaceSwitcher {...props} data-slot="workspace-switcher" />;
}

export function ProductSwitcher(props: ProductSwitcherProps) {
  const kit = useDesignKit();
  return <kit.ProductSwitcher {...props} data-slot="product-switcher" />;
}

export function AccountMenu(props: AccountMenuProps) {
  const kit = useDesignKit();
  return <kit.AccountMenu {...props} data-slot="account-menu" />;
}

export function ServerSwitcher(props: ServerSwitcherProps) {
  const kit = useDesignKit();
  return <kit.ServerSwitcher {...props} data-slot="server-switcher" />;
}

export function SettingsLayout(props: SettingsLayoutProps) {
  const kit = useDesignKit();
  return <kit.SettingsLayout {...props} data-slot="settings-layout" />;
}

export function ContextMenu(props: ContextMenuProps) {
  const kit = useDesignKit();
  return <kit.ContextMenu {...props} data-slot="context-menu" />;
}

export function NotificationCentre(props: NotificationCentreProps) {
  const kit = useDesignKit();
  return (
    <kit.NotificationCentre {...props} data-slot="notification-centre" />
  );
}

export const NotificationCenter = NotificationCentre;

export function ApiKeyField(props: ApiKeyFieldProps) {
  const kit = useDesignKit();
  return <kit.ApiKeyField {...props} data-slot="api-key-field" />;
}

export function OfflineState(props: OfflineStateProps) {
  const kit = useDesignKit();
  return <kit.OfflineState {...props} data-slot="offline-state" />;
}

/**
 * Keyboard shortcut hook delegated to the design shell implementation.
 */
export function useKeyboardShortcut(
  shortcut: KeyboardShortcutSpec,
  handler: (event: KeyboardEvent) => void,
  options: KeyboardShortcutOptions = {},
): void {
  const kit = useDesignKit();
  kit.useKeyboardShortcut(shortcut, handler, options);
}
