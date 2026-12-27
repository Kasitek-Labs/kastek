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

/**
 * Shared AppShell adapter. Delegates to the design shell inside a provider and
 * keeps a tokenized semantic frame outside the provider (legacy consumers).
 */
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
  const generatedId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (kit) {
    return (
      <kit.AppShell
        sidebar={sidebar}
        header={header}
        mobileOpen={mobileOpen}
        onMobileOpenChange={onMobileOpenChange}
        layout={layout}
        frame={frame}
        contentClassName={contentClassName}
        mainProps={mainProps}
        skipLink={skipLink}
        className={className}
        {...rest}
      >
        {children}
      </kit.AppShell>
    );
  }
  const skipConfig = typeof skipLink === "object" && skipLink ? skipLink : null;
  const mainId = mainProps?.id ?? skipConfig?.targetId ?? `kt-main-${generatedId}`;
  const skipLabel =
    typeof skipLink === "string"
      ? skipLink
      : skipConfig?.label ?? "Skip to main content";
  return (
    <div
      {...rest}
      className={cn(
        "kt-app-shell",
        `kt-app-shell-${layout}`,
        `kt-app-shell-${frame}`,
        className,
      )}
      data-slot="app-shell"
      data-mobile-open={mobileOpen || undefined}
    >
      {skipLink !== false ? (
        <a className="kt-skip-link" href={`#${mainId}`}>
          {skipLabel}
        </a>
      ) : null}
      <div className="kt-app-shell-sidebar" data-slot="app-shell-sidebar">
        {sidebar}
      </div>
      <div className="kt-app-shell-main">
        {header ? (
          <div className="kt-app-shell-header" data-slot="app-shell-header">
            {header}
          </div>
        ) : null}
        <main
          {...mainProps}
          id={mainId}
          tabIndex={-1}
          className={cn(
            "kt-app-shell-content",
            contentClassName,
            mainProps?.className,
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function WorkspaceSwitcher({
  workspaces,
  value,
  onChange,
  open,
  onOpenChange,
  label,
  menuLabel,
  createLabel,
  onCreate,
  align,
  disabled,
  className,
  ...rest
}: WorkspaceSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.WorkspaceSwitcher
        workspaces={workspaces}
        value={value}
        onChange={onChange}
        open={open}
        onOpenChange={onOpenChange}
        label={label}
        menuLabel={menuLabel}
        createLabel={createLabel}
        onCreate={onCreate}
        align={align}
        disabled={disabled}
        className={className}
        {...rest}
      />
    );
  }
  return (
    <div
      {...rest}
      className={cn("kt-workspace-switcher", className)}
      data-slot="workspace-switcher"
    >
      <label>
        <span>{label ?? "Workspace"}</span>
        <select
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label ?? "Workspace"}
        >
          {workspaces.map((workspace) => (
            <option
              key={workspace.id}
              value={workspace.id}
              disabled={(workspace as { disabled?: boolean }).disabled}
            >
              {workspace.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function ProductSwitcher({
  products,
  value,
  onChange,
  open,
  onOpenChange,
  label,
  menuLabel,
  align,
  iconOnly,
  disabled,
  className,
  ...rest
}: ProductSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.ProductSwitcher
        products={products}
        value={value}
        onChange={onChange}
        open={open}
        onOpenChange={onOpenChange}
        label={label}
        menuLabel={menuLabel}
        align={align}
        iconOnly={iconOnly}
        disabled={disabled}
        className={className}
        {...rest}
      />
    );
  }
  const current = products.find((product) => product.id === value);
  return (
    <div
      {...rest}
      className={cn("kt-product-switcher", className)}
      data-slot="product-switcher"
    >
      <select
        value={value ?? ""}
        disabled={disabled}
        aria-label={label ?? "Product"}
        onChange={(event) => onChange?.(event.target.value)}
      >
        {current ? null : <option value="">{label ?? "Product"}</option>}
        {products.map((product) => (
          <option
            key={product.id}
            value={product.id}
            disabled={product.disabled}
          >
            {product.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AccountMenu({
  user,
  items,
  onAction,
  open,
  onOpenChange,
  label,
  align,
  className,
  ...rest
}: AccountMenuProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.AccountMenu
        user={user}
        items={items}
        onAction={onAction}
        open={open}
        onOpenChange={onOpenChange}
        label={label}
        align={align}
        className={className}
        {...rest}
      />
    );
  }
  return (
    <div
      {...rest}
      className={cn("kt-account-menu", className)}
      data-slot="account-menu"
    >
      <span>{user.name}</span>
      {items && items.length > 0 ? (
        <div role="menu" aria-label={label ?? "Account menu"}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => onAction?.(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ServerSwitcher({
  servers,
  value,
  onChange,
  open,
  onOpenChange,
  onManage,
  manageLabel,
  label,
  menuLabel,
  align,
  disabled,
  className,
  ...rest
}: ServerSwitcherProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.ServerSwitcher
        servers={servers}
        value={value}
        onChange={onChange}
        open={open}
        onOpenChange={onOpenChange}
        onManage={onManage}
        manageLabel={manageLabel}
        label={label}
        menuLabel={menuLabel}
        align={align}
        disabled={disabled}
        className={className}
        {...rest}
      />
    );
  }
  return (
    <div
      {...rest}
      className={cn("kt-server-switcher", className)}
      data-slot="server-switcher"
    >
      <label>
        <span>{label ?? "Server"}</span>
        <select
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label ?? "Server"}
        >
          {servers.map((server) => (
            <option
              key={server.id}
              value={server.id}
              disabled={server.disabled}
            >
              {server.name}
            </option>
          ))}
        </select>
      </label>
      {onManage ? (
        <button type="button" onClick={onManage}>
          {manageLabel ?? "Manage servers"}
        </button>
      ) : null}
    </div>
  );
}

export function SettingsLayout({
  tabs,
  activeTab,
  onTabChange,
  defaultTab,
  label,
  title,
  description,
  actions,
  panelClassName,
  className,
  ...rest
}: SettingsLayoutProps) {
  const kit = useDesignPilotKit();
  const baseId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [internalTab, setInternalTab] = React.useState(
    defaultTab ?? tabs.find((tab) => !tab.disabled)?.id ?? tabs[0]?.id ?? "",
  );
  if (kit) {
    return (
      <kit.SettingsLayout
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={onTabChange}
        defaultTab={defaultTab}
        label={label}
        title={title}
        description={description}
        actions={actions}
        panelClassName={panelClassName}
        className={className}
        {...rest}
      />
    );
  }
  const firstEnabled = tabs.find((tab) => !tab.disabled);
  const requested = activeTab ?? internalTab;
  const active =
    tabs.find((tab) => tab.id === requested && !tab.disabled) ?? firstEnabled;
  return (
    <div
      {...rest}
      className={cn("kt-settings", className)}
      data-slot="settings-layout"
    >
      {title || description || actions ? (
        <div className="kt-settings-head">
          <div>
            {title ? <h2>{title}</h2> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div>{actions}</div> : null}
        </div>
      ) : null}
      <div
        className="kt-settings-tabs"
        role="tablist"
        aria-label={label ?? "Settings sections"}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`${baseId}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={tab.id === active?.id}
            aria-controls={`${baseId}-panel-${tab.id}`}
            disabled={tab.disabled}
            onClick={() => {
              if (tab.disabled) return;
              if (activeTab === undefined) setInternalTab(tab.id);
              onTabChange?.(tab.id);
            }}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>
      {active ? (
        <div
          id={`${baseId}-panel-${active.id}`}
          className={cn("kt-settings-panel", panelClassName)}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${active.id}`}
        >
          {active.content}
        </div>
      ) : null}
    </div>
  );
}

export function ContextMenu({
  items,
  onSelect,
  children,
  label,
  disabled,
  className,
  ...rest
}: ContextMenuProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.ContextMenu
        items={items}
        onSelect={onSelect}
        label={label}
        disabled={disabled}
        className={className}
        {...rest}
      >
        {children}
      </kit.ContextMenu>
    );
  }
  return (
    <div
      {...rest}
      className={cn("kt-context-menu", className)}
      data-slot="context-menu"
    >
      {children}
      {!disabled && items.length > 0 ? (
        <div role="menu" aria-label={label ?? "Context menu"}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => onSelect?.(item.id)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function NotificationCentre({
  notifications,
  onRead,
  onReadAll,
  onDismiss,
  onOpen,
  dismissLabel,
  open,
  onOpenChange,
  label,
  title,
  emptyLabel,
  markAllLabel,
  closeLabel,
  align,
  disabled,
  className,
  ...rest
}: NotificationCentreProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.NotificationCentre
        notifications={notifications}
        onRead={onRead}
        onReadAll={onReadAll}
        onDismiss={onDismiss}
        onOpen={onOpen}
        dismissLabel={dismissLabel}
        open={open}
        onOpenChange={onOpenChange}
        label={label}
        title={title}
        emptyLabel={emptyLabel}
        markAllLabel={markAllLabel}
        closeLabel={closeLabel}
        align={align}
        disabled={disabled}
        className={className}
        {...rest}
      />
    );
  }
  return (
    <div
      {...rest}
      className={cn("kt-notifications", className)}
      data-slot="notification-centre"
    >
      <strong>{title ?? "Notifications"}</strong>
      {notifications.length === 0 ? (
        <p>{emptyLabel ?? "No notifications"}</p>
      ) : (
        <ul aria-label={label ?? "Notifications"}>
          {notifications.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen?.(item.id)}>
                {item.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const NotificationCenter = NotificationCentre;

export function ApiKeyField({
  value,
  label = "API key",
  hint,
  error,
  maskedValue,
  defaultRevealed,
  revealed,
  onRevealedChange,
  onCopy,
  revealable,
  copyable,
  showLabel,
  hideLabel,
  copyLabel,
  copiedLabel,
  disabled,
  inputId,
  className,
  ...rest
}: ApiKeyFieldProps) {
  const kit = useDesignPilotKit();
  const generatedId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (kit) {
    return (
      <kit.ApiKeyField
        value={value}
        label={label}
        hint={hint}
        error={error}
        maskedValue={maskedValue}
        defaultRevealed={defaultRevealed}
        revealed={revealed}
        onRevealedChange={onRevealedChange}
        onCopy={onCopy}
        revealable={revealable}
        copyable={copyable}
        showLabel={showLabel}
        hideLabel={hideLabel}
        copyLabel={copyLabel}
        copiedLabel={copiedLabel}
        disabled={disabled}
        inputId={inputId}
        className={className}
        {...rest}
      />
    );
  }
  const fieldId = inputId ?? `${generatedId}-api-key`;
  return (
    <div
      {...rest}
      className={cn("kt-field", className)}
      data-slot="api-key-field"
    >
      <label className="kt-field-label" htmlFor={fieldId}>
        <span>{label}</span>
        <input
          id={fieldId}
          className="kt-input"
          value={value}
          disabled={disabled}
          readOnly
        />
      </label>
      {hint ? <small className="kt-field-note kt-muted">{hint}</small> : null}
      {error ? (
        <small className="kt-field-note kt-error" role="alert">
          {error}
        </small>
      ) : null}
    </div>
  );
}

export function OfflineState({
  status = "offline",
  title,
  description,
  onRetry,
  retryLabel = "Retry",
  retrying,
  compact,
  headingLevel,
  className,
  ...rest
}: OfflineStateProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.OfflineState
        status={status}
        title={title}
        description={description}
        onRetry={onRetry}
        retryLabel={retryLabel}
        retrying={retrying}
        compact={compact}
        headingLevel={headingLevel}
        className={className}
        {...rest}
      />
    );
  }
  return (
    <div
      {...rest}
      role={rest.role ?? "status"}
      className={cn("kt-offline-state", className)}
      data-slot="offline-state"
      data-status={status}
      data-compact={compact || undefined}
    >
      <strong>{title ?? "You are offline"}</strong>
      {description ? <p>{description}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} disabled={retrying}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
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
  React.useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const eventTarget: EventTarget | null = target ?? window;
    if (!eventTarget) return;
    const onKeyDown = (rawEvent: Event) => {
      const event = rawEvent as KeyboardEvent;
      if (!allowRepeat && event.repeat) return;
      if (ignoreEditable) {
        const origin = event.target as HTMLElement | null;
        if (
          origin &&
          origin.closest?.('input, textarea, select, [contenteditable="true"]')
        ) {
          return;
        }
      }
      const matches =
        typeof shortcut === "string"
          ? event.key.toLowerCase() === shortcut.toLowerCase()
          : event.key.toLowerCase() === shortcut.key.toLowerCase() &&
            (shortcut.ctrl ? event.ctrlKey : true) &&
            (shortcut.meta ? event.metaKey : true) &&
            (shortcut.alt ? event.altKey : true) &&
            (shortcut.shift ? event.shiftKey : true) &&
            (shortcut.mod ? event.ctrlKey || event.metaKey : true);
      if (!matches) return;
      if (preventDefault) event.preventDefault();
      if (stopPropagation) event.stopPropagation();
      handlerRef.current(event);
    };
    eventTarget.addEventListener("keydown", onKeyDown);
    return () => eventTarget.removeEventListener("keydown", onKeyDown);
  }, [
    allowRepeat,
    enabled,
    ignoreEditable,
    preventDefault,
    shortcut,
    stopPropagation,
    target,
  ]);
}
