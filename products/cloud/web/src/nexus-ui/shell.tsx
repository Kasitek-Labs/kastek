import {
  useEffect,
  useId,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  LogOut,
  Moon,
  Search,
  Sun,
  SunMoon,
  X,
} from "@kasitek-labs/ui/icons";
import { BrandMark } from "@kasitek-labs/ui/brand";
import { Button as SharedButton } from "@kasitek-labs/ui/button";
import {
  CommandPalette as SharedCommandPalette,
  type CommandPaletteItem,
} from "@kasitek-labs/ui/command-palette";
import { Popover } from "@kasitek-labs/ui/popover";
import { AppShell as SharedAppShell } from "@kasitek-labs/ui/shell";
import { Sidebar, type SidebarSection } from "@kasitek-labs/ui/sidebar";
import { Avatar, cx, StatusDot, type Tone } from "./primitives";

export type ShellIcon = ComponentType<{
  size?: number | string;
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
  strokeWidth?: number | string;
}>;

/** Nexus mark, using the canonical shared product geometry. */
export function NexusMark({ size = 24 }: { size?: number }) {
  return <BrandMark product="nexus" size={size} decorative className="nexus-mark" />;
}

/** Backwards-compatible alias for the previous mark export. */
export const KasiTekMark = NexusMark;

export interface ShellNavItem {
  id: string;
  label: string;
  icon: ShellIcon;
  active?: boolean;
  count?: number;
  title?: string;
  onSelect: () => void;
}

export interface ShellNavGroup {
  id?: string;
  label: string;
  items: ShellNavItem[];
  /** Force collapsible behaviour; defaults to auto (groups with 3+ items). */
  collapsible?: boolean;
}

export interface ShellServerOption {
  id: string;
  label: string;
  description?: string;
  tone?: Tone;
  icon?: ReactNode;
  active?: boolean;
  onSelect: () => void;
}

export interface ShellServerOptionGroup {
  label?: string;
  options: ShellServerOption[];
}

export interface ShellServerContext {
  workspace?: ReactNode;
  icon?: ReactNode;
  label: string;
  meta?: string;
  tone?: Tone;
  optionsLabel?: string;
  options?: ShellServerOption[];
  groups?: ShellServerOptionGroup[];
  /** Extra popover content rendered under the server options. */
  children?: ReactNode;
}

export interface ShellAccount {
  onBilling?: () => void;
  name: string;
  detail?: string;
  title?: string;
  onSelect?: () => void;
}

export interface ShellToast {
  message: string;
  tone?: "success" | "info" | "danger";
}

export interface AppShellProps {
  brand: { name: string; product: string; mark?: ReactNode; onSelect?: () => void };
  navGroups: ShellNavGroup[];
  server: ShellServerContext;
  account: ShellAccount;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onRefresh?: () => void;
  refreshBusy?: boolean;
  onSearch?: () => void;
  searchLabel?: string;
  searchShortcut?: string;
  onSignOut?: () => void;
  productSwitcher?: ReactNode;
  headerActions?: ReactNode;
  overlay?: ReactNode;
  toast?: ShellToast | null;
  onDismissToast?: () => void;
  navLabel?: string;
  children: ReactNode;
}

const SIDEBAR_STORAGE_KEY = "kasitek:shell-collapsed";

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function AppShell({
  brand,
  navGroups,
  server,
  account,
  theme,
  onToggleTheme,
  onSearch,
  searchLabel = "Search",
  searchShortcut = "⌘K",
  onSignOut,
  productSwitcher,
  headerActions,
  overlay,
  toast,
  onDismissToast,
  navLabel = "Primary navigation",
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 940,
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage may be unavailable in private contexts.
    }
  }, [collapsed]);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 940);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!narrow && mobileOpen) setMobileOpen(false);
  }, [narrow, mobileOpen]);

  useEffect(() => {
    if (!onSearch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMobileOpen(false);
        onSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSearch]);

  const navItemMap = useMemo(() => {
    const map = new Map<string, ShellNavItem>();
    for (const group of navGroups) {
      for (const item of group.items) map.set(item.id, item);
    }
    return map;
  }, [navGroups]);

  const activeNavId = navGroups.flatMap((group) => group.items).find((item) => item.active)?.id;

  const sections = useMemo<SidebarSection[]>(
    () =>
      navGroups.map((group, groupIndex) => {
        const groupKey = group.id ?? `${group.label}-${groupIndex}`;
        const collapsible = group.collapsible ?? group.items.length >= 3;
        return {
          id: groupKey,
          label: group.label || undefined,
          collapsible,
          collapsed: Boolean(closedGroups[groupKey]),
          onToggle: () =>
            setClosedGroups((current) => ({ ...current, [groupKey]: !current[groupKey] })),
          items: group.items.map((item) => {
            const Icon = item.icon;
            return {
              id: item.id,
              label: item.label,
              icon: <Icon size={15} aria-hidden="true" />,
              badge:
                typeof item.count === "number" && item.count > 0 ? (
                  <span aria-label={`${item.count} pending`}>{item.count}</span>
                ) : undefined,
            };
          }),
        };
      }),
    [closedGroups, navGroups],
  );

  const sidebarHeader = (
    <div className="shell-brand-row nexus-sidebar-brand">
      <button
        type="button"
        className="shell-brand"
        onClick={brand.onSelect}
        aria-label={brand.name}
        title={brand.name}
        disabled={!brand.onSelect}
      >
        <span className="brand-mark" aria-hidden="true">
          {brand.mark ?? <NexusMark />}
        </span>
      </button>
      {server.workspace ?? <span className="shell-brand-copy">{brand.name}</span>}
    </div>
  );

  const sidebarSearch = onSearch ? (
    <SharedButton
      variant="ghost"
      size="sm"
      className="shell-search"
      onClick={() => {
        setMobileOpen(false);
        onSearch();
      }}
      aria-label={searchLabel}
      title={searchLabel}
    >
      <Search size={14} aria-hidden="true" />
      <span className="shell-search-label">{searchLabel}</span>
      <kbd>{searchShortcut}</kbd>
    </SharedButton>
  ) : undefined;

  const sidebarFooter = (
    <div className="shell-sidebar-foot nexus-sidebar-foot">
      <SharedButton
        variant="ghost"
        size="sm"
        className="shell-theme-row"
        onClick={onToggleTheme}
        title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      >
        <SunMoon size={15} aria-hidden="true" />
        <span className="shell-theme-label">Switch theme</span>
      </SharedButton>
      <div className="shell-account">
        <Popover
          placement="top-start"
          role="dialog"
          label={account.name}
          className="nexus-profile"
          unstyled
          trigger={
            <SharedButton
              variant="ghost"
              size="sm"
              className="shell-account-btn"
              aria-label={account.name}
              title={account.title ?? account.name}
              disabled={!account.onSelect}
            >
              <Avatar name={account.name} size="sm" />
              <span className="shell-account-copy">
                <span className="shell-account-name">{account.name}</span>
                {account.detail ? (
                  <span className="shell-account-detail">{account.detail}</span>
                ) : null}
              </span>
            </SharedButton>
          }
        >
          {({ close }) => (
            <>
              <button
                type="button"
                onClick={() => {
                  close();
                  setMobileOpen(false);
                  account.onSelect?.();
                }}
              >
                Account &amp; settings
              </button>
              {account.onBilling && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setMobileOpen(false);
                    account.onBilling?.();
                  }}
                >
                  Billing &amp; usage
                </button>
              )}
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setMobileOpen(false);
                    onSignOut();
                  }}
                >
                  <LogOut size={14} /> Sign out
                </button>
              )}
            </>
          )}
        </Popover>
      </div>
    </div>
  );

  const header = (
    <div className="nexus-shell-header">
      {productSwitcher}
      <ServerSwitcher server={server} onCloseMobile={() => setMobileOpen(false)} />
      <div className="shell-toolbar-spacer" />
      <div className="shell-toolbar-actions">
        {onSearch ? (
          <SharedButton
            variant="ghost"
            size="sm"
            className="icon-btn shell-only-mobile"
            onClick={() => {
              setMobileOpen(false);
              onSearch();
            }}
            aria-label={searchLabel}
            title={searchLabel}
          >
            <Search size={16} />
          </SharedButton>
        ) : null}
        {headerActions}
        <SharedButton
          variant="ghost"
          size="sm"
          className="icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Light theme" : "Dark theme"}
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </SharedButton>
      </div>
    </div>
  );

  return (
    <SharedAppShell
      className={cx(
        "nexus-app-shell app-frame",
        collapsed && !narrow && "is-collapsed",
        mobileOpen && narrow && "is-mobile-open",
      )}
      frame="flush"
      layout={narrow ? "narrow" : "wide"}
      mobileOpen={narrow ? mobileOpen : undefined}
      onMobileOpenChange={(open) => setMobileOpen(open)}
      header={header}
      contentClassName="shell-content nexus-shell-content"
      sidebar={
        <Sidebar
          className="shell-sidebar nexus-shell-sidebar"
          header={sidebarHeader}
          search={sidebarSearch}
          sections={sections}
          activeId={activeNavId}
          onNavigate={(id) => {
            navItemMap.get(id)?.onSelect();
          }}
          footer={sidebarFooter}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          label={navLabel}
          navigationLabel="Sections"
          collapseLabel="Collapse sidebar"
          expandLabel="Expand sidebar"
          closeLabel="Close sidebar"
        />
      }
    >
      {children}

      {overlay}

      {toast ? (
        <div className="toast-region" role="status" aria-live="polite">
          <div
            className={cx(
              "toast",
              toast.tone === "danger"
                ? "toast-danger"
                : toast.tone === "info"
                  ? "toast-info"
                  : "toast-success",
            )}
          >
            {toast.tone === "danger" ? (
              <AlertTriangle size={15} aria-hidden="true" />
            ) : toast.tone === "info" ? (
              <Info size={15} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} aria-hidden="true" />
            )}
            <span>{toast.message}</span>
            {onDismissToast ? (
              <button
                type="button"
                onClick={onDismissToast}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </SharedAppShell>
  );
}

function ServerSwitcher({
  server,
  onCloseMobile,
}: {
  server: ShellServerContext;
  onCloseMobile: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const panelId = `shell-server-panel-${reactId}`;
  const optionGroups: ShellServerOptionGroup[] =
    server.groups?.filter((group) => group.options.length > 0) ??
    (server.options?.length ? [{ label: server.optionsLabel, options: server.options }] : []);
  const interactive = Boolean(optionGroups.length || server.children);

  const face = (
    <>
      <span className="shell-server-icon" aria-hidden="true">
        {server.icon ?? <span className="shell-server-glyph">K</span>}
      </span>
      <span className="shell-server-label">{server.label}</span>
      {server.meta ? <span className="shell-server-meta">{server.meta}</span> : null}
      {server.tone ? <StatusDot tone={server.tone} /> : null}
      {interactive ? (
        <ChevronDown size={14} className="shell-server-chevron" aria-hidden="true" />
      ) : null}
    </>
  );

  if (!interactive) {
    return <div className="shell-server is-static">{face}</div>;
  }

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      placement="bottom-start"
      role="dialog"
      label="Workspace context"
      id={panelId}
      className="shell-popover"
      unstyled
      trigger={
        <span className="shell-server-anchor">
          <button
            type="button"
            className={cx("shell-server", open && "is-open")}
            aria-haspopup="true"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
          >
            {face}
          </button>
        </span>
      }
    >
      {({ close }) => (
        <>
          {optionGroups.map((group, groupIndex) => (
            <div key={group.label ?? groupIndex} className="shell-popover-section">
              {group.label ? <div className="shell-popover-label">{group.label}</div> : null}
              <div className="shell-popover-list">
                {group.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={cx("shell-popover-item", option.active && "is-active")}
                    onClick={() => {
                      close();
                      onCloseMobile();
                      option.onSelect();
                    }}
                  >
                    <span className="shell-popover-item-icon" aria-hidden="true">
                      {option.icon}
                    </span>
                    <span className="shell-popover-item-copy">
                      <span className="shell-popover-item-title">
                        {option.label}
                        {option.tone ? <StatusDot tone={option.tone} /> : null}
                      </span>
                      {option.description ? (
                        <span className="shell-popover-item-desc">{option.description}</span>
                      ) : null}
                    </span>
                    {option.active ? (
                      <Check size={14} className="shell-popover-check" aria-hidden="true" />
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {server.children ? (
            <div className="shell-popover-section shell-popover-custom">{server.children}</div>
          ) : null}
        </>
      )}
    </Popover>
  );
}

export interface ShellCommandEntry {
  id: string;
  label: string;
  hint?: string;
  kind: string;
  icon: ShellIcon;
  onSelect: () => void;
}

export function CommandPalette({
  entries,
  onClose,
  placeholder = "Jump to a page or resource…",
}: {
  entries: ShellCommandEntry[];
  onClose: () => void;
  placeholder?: string;
}) {
  const items = useMemo<CommandPaletteItem[]>(
    () =>
      entries.map((entry) => {
        const Icon = entry.icon;
        return {
          id: entry.id,
          label: entry.label,
          description: entry.hint,
          group: entry.kind,
          icon: <Icon size={15} aria-hidden="true" />,
          onSelect: entry.onSelect,
        };
      }),
    [entries],
  );

  return (
    <SharedCommandPalette
      open
      onClose={onClose}
      items={items}
      placeholder={placeholder}
      resetQueryOnOpen
    />
  );
}

/** Small labelled row used in popover custom bodies (fixture controls, server details). */
export function ShellOptionRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="shell-option-row">
      <span className="shell-option-label">{label}</span>
      <div className="shell-option-control">{children}</div>
    </div>
  );
}

export function ShellSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segmented shell-segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={cx(value === option.value && "active")}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Shared icon button used by app-specific toolbar actions. */
export function ToolbarButton({
  icon,
  label,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: ReactNode; label: string }) {
  return (
    <SharedButton
      type="button"
      variant="ghost"
      size="sm"
      className="shell-toolbar-button"
      aria-label={label}
      title={label}
      {...rest}
    >
      {icon}
      {children ? <span>{children}</span> : null}
    </SharedButton>
  );
}
