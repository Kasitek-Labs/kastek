import * as React from "react";
import { PlusIcon, SearchXIcon } from "../shell/icons.js";

import { Button } from "../button.js";
import { DetailSheet, EmptyState, Page, PageLayout, PageSearch, Pill, StatStrip } from "../page.js";
import { cn } from "../utils.js";

/**
 * Shared Connections screens (Plan 03 C8).
 * One connections workspace for Lab/Demo and production: account
 * groups with connect/disconnect/reconnect/expired states, a
 * platform catalogue, detail sheet (account selection, status,
 * permissions via adapter slots), and an onboarding wizard shell.
 * Adapters supply connection records and mutations — simulated
 * provider accounts in the Labs, real OAuth/embedded-signup flows
 * (preserved behind connect callbacks) in production.
 */

export type SharedConnectionStatus =
  | "CONNECTED"
  | "NEEDS_ATTENTION"
  | "EXPIRED"
  | "DISCONNECTED"
  | "NOT_CONNECTED"
  | "CONNECTING"
  | string;

export type SharedConnection = {
  id: string;
  name: string;
  providerLabel?: string;
  accountLabel?: string;
  metaLabel?: string;
  status: SharedConnectionStatus;
  statusLabel?: string;
  lastCheckedLabel?: string;
  description?: string;
  icon?: React.ReactNode;
  /** Row click is handled by the adapter (e.g. prod mailbox dialog). */
  externalSelect?: boolean;
  /** Account/page picker shown in the detail sheet (Lab simulation). */
  accounts?: { label: string; options: string[]; value: string; onChange: (value: string) => void };
  disconnectDescription?: string;
  /** Suppress sheet footer connect/disconnect actions for this item. */
  hideActions?: boolean;
};

export type ConnectionCatalogItem = {
  id: string;
  label: string;
  description: string;
  icon?: React.ReactNode;
};

export type ConnectionGroup = { label: string; items: SharedConnection[] };

function normalizeStatus(status: string): string {
  return status.toUpperCase();
}

export function connectionStatusLabel(connection: Pick<SharedConnection, "status" | "statusLabel">): string {
  if (connection.statusLabel) return connection.statusLabel;
  switch (normalizeStatus(connection.status)) {
    case "CONNECTED":
      return "Connected";
    case "NEEDS_ATTENTION":
      return "Needs attention";
    case "EXPIRED":
      return "Expired access";
    case "DISCONNECTED":
    case "NOT_CONNECTED":
      return "Not connected";
    case "CONNECTING":
      return "Connecting";
    default:
      return connection.status.charAt(0) + connection.status.slice(1).toLowerCase().replace(/_/g, " ");
  }
}

function statusTone(status: string): "success" | "warning" | "info" | "neutral" {
  const upper = normalizeStatus(status);
  if (upper === "CONNECTED") return "success";
  if (upper === "NEEDS_ATTENTION" || upper === "EXPIRED" || upper === "REVOKED") return "warning";
  if (upper === "CONNECTING") return "info";
  return "neutral";
}

function isAttention(status: string): boolean {
  const upper = normalizeStatus(status);
  return upper === "NEEDS_ATTENTION" || upper === "EXPIRED" || upper === "REVOKED";
}

function isDisconnected(status: string): boolean {
  const upper = normalizeStatus(status);
  return upper === "DISCONNECTED" || upper === "NOT_CONNECTED";
}

export type ConnectionsScreenProps = {
  groups: ConnectionGroup[];
  catalog?: ConnectionCatalogItem[];
  catalogLabel?: string;
  stats?: { label: string; value: React.ReactNode; hint?: string }[];
  filter?: {
    options: { value: string; label: string }[];
    value: string;
    onChange: (value: string) => void;
    /** Counts from the unfiltered set when the adapter pre-filters groups. */
    counts?: Record<string, number>;
  };
  showSearch?: boolean;
  onConnect?: (connection: SharedConnection) => void | Promise<void>;
  onDisconnect?: (connection: SharedConnection) => void | Promise<void>;
  onCatalogConnect?: (item: ConnectionCatalogItem) => void | Promise<void>;
  onSelectItem?: (connection: SharedConnection) => void;
  detailExtra?: (connection: SharedConnection) => React.ReactNode;
  extraActions?: (connection: SharedConnection) => React.ReactNode;
  banner?: React.ReactNode;
  beforeGroups?: React.ReactNode;
  afterGroups?: React.ReactNode;
  headerActions?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
  backHref?: string;
  /** Render without Page chrome (embedded in a host page, e.g. agency client workspace). */
  bare?: boolean;
};

export function ConnectionListSection({
  groups,
  catalog,
  catalogLabel,
  filter,
  showSearch,
  onConnect,
  onDisconnect,
  onCatalogConnect,
  onSelectItem,
  detailExtra,
  extraActions,
  banner,
  beforeGroups,
  afterGroups,
}: Omit<ConnectionsScreenProps, "stats" | "headerActions" | "onNavigateItem" | "backHref" | "bare">) {
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const allItems = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const selected = allItems.find((item) => item.id === selectedId) ?? null;

  const needle = query.trim().toLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!needle) return true;
        return [item.name, item.providerLabel ?? "", item.accountLabel ?? "", item.metaLabel ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      }),
    }))
    .filter((group) => group.items.length > 0);

  const visibleCatalog = catalog?.filter((item) => {
    if (!needle) return true;
    return `${item.label} ${item.description}`.toLowerCase().includes(needle);
  });

  function openItem(item: SharedConnection) {
    if (item.externalSelect && onSelectItem) {
      onSelectItem(item);
      return;
    }
    setSelectedId(item.id);
  }

  const hasAny = visibleGroups.length > 0 || (visibleCatalog?.length ?? 0) > 0;

  return (
    <>
      {banner}
      {showSearch ? (
        <div className="mb-4">
          <PageSearch value={query} onChange={setQuery} placeholder="Search connections…" ariaLabel="Search connections" />
        </div>
      ) : null}
      {beforeGroups}

      {!hasAny ? (
        <EmptyState
          icon={SearchXIcon}
          title={query ? "No matching connections" : "No connections in this view"}
          description={query ? undefined : "Try a different connection status."}
          action={
            query ? (
              <Button variant="outline" onClick={() => setQuery("")}>
                Clear search
              </Button>
            ) : filter && filter.value !== "ALL" && filter.value !== "all" ? (
              <Button variant="outline" onClick={() => filter.onChange(filter.options[0]?.value ?? "ALL")}>
                Show all
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {visibleGroups.map((group) => (
            <section className="lab-section lab-connection-group mb-4" key={group.label}>
              <header className="lab-connection-group-head">
                <h2>{group.label}</h2>
                <span>{group.items.length}</span>
              </header>
              <div className="lab-connection-list">
                {group.items.map((item) => (
                  <button key={item.id} type="button" className="lab-connection-row" onClick={() => openItem(item)}>
                    {item.icon ? (
                      <span className="lab-connection-brand is-large">{item.icon}</span>
                    ) : (
                      <span className="lab-connection-brand is-large" aria-hidden="true">
                        {item.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="lab-connection-copy">
                      <span className="lab-connection-name">{item.name}</span>
                      <span className="lab-connection-detail">
                        {isDisconnected(item.status) ? "No active account selected" : item.accountLabel ?? item.providerLabel ?? ""}
                      </span>
                      {item.metaLabel ? <span className="lab-connection-meta">{item.metaLabel}</span> : null}
                    </span>
                    <span className="lab-connection-side">
                      <span className="lab-connection-status" data-tone={statusTone(item.status)}>
                        {connectionStatusLabel(item)}
                      </span>
                      {item.lastCheckedLabel ? (
                        <span className="lab-connection-checked">Checked {item.lastCheckedLabel}</span>
                      ) : null}
                    </span>
                    <span className="lab-connection-action" aria-hidden="true">
                      {isDisconnected(item.status) ? <PlusIcon className="size-4" /> : <span aria-hidden="true">›</span>}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}

          {visibleCatalog?.length ? (
            <section className="lab-section lab-connection-group mb-4">
              <header className="lab-connection-group-head">
                <h2>{catalogLabel ?? "Add a platform"}</h2>
                <span>{visibleCatalog.length}</span>
              </header>
              <div className="lab-connection-list">
                {visibleCatalog.map((item) => (
                  <div key={item.id} className="lab-connection-row">
                    {item.icon ? (
                      <span className="lab-connection-brand is-large">{item.icon}</span>
                    ) : (
                      <span className="lab-connection-brand is-large" aria-hidden="true">
                        {item.label.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="lab-connection-copy">
                      <span className="lab-connection-name">{item.label}</span>
                      <span className="lab-connection-meta">{item.description}</span>
                    </span>
                    <span className="lab-connection-side">
                      <span className="lab-connection-status" data-tone="neutral">
                        Available to connect
                      </span>
                    </span>
                    {onCatalogConnect ? (
                      <Button
                        variant="outline"
                        size="icon"
                        className="lab-connection-action"
                        aria-label={`Connect ${item.label}`}
                        onClick={() => void onCatalogConnect(item)}
                      >
                        <PlusIcon className="size-4" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      {afterGroups}

      <DetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        title={selected?.name ?? "Connection"}
        description={
          selected
            ? [selected.providerLabel, selected.statusLabel ? connectionStatusLabel(selected) : undefined]
                .filter(Boolean)
                .join(" · ") || undefined
            : undefined
        }
        footer={
          selected ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">{extraActions?.(selected)}</div>
              <div className="flex flex-wrap gap-2">
                {!selected.hideActions && !isDisconnected(selected.status) && normalizeStatus(selected.status) !== "CONNECTING" && onDisconnect ? (
                  <Button variant="ghost" className="text-destructive" onClick={() => void onDisconnect(selected)}>
                    Disconnect
                  </Button>
                ) : null}
                {!selected.hideActions && (isDisconnected(selected.status) || isAttention(selected.status)) && onConnect ? (
                  <Button onClick={() => void onConnect(selected)}>
                    {isAttention(selected.status) ? "Reconnect account" : "Connect account"}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={statusTone(selected.status)}>{connectionStatusLabel(selected)}</Pill>
              {selected.lastCheckedLabel ? (
                <span className="text-xs text-muted-foreground">Checked {selected.lastCheckedLabel}</span>
              ) : null}
            </div>
            {selected.accounts ? (
              <div className="space-y-2">
                <label
                  htmlFor="connection-account-select"
                  className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground"
                >
                  {selected.accounts.label}
                </label>
                <select
                  id="connection-account-select"
                  aria-label="Selected account or page"
                  value={selected.accounts.value}
                  onChange={(event) => selected.accounts?.onChange(event.target.value)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  {selected.accounts.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            ) : selected.accountLabel ? (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Account</p>
                <p className="mt-1 text-sm">{selected.accountLabel}</p>
              </div>
            ) : null}
            {selected.description ? (
              <div className="rounded-lg border bg-secondary/20 p-3 text-xs leading-5 text-muted-foreground">
                {selected.description}
              </div>
            ) : null}
            {detailExtra?.(selected)}
          </div>
        ) : null}
      </DetailSheet>
    </>
  );
}

export function ConnectionsScreen({
  groups,
  stats,
  filter,
  headerActions,
  onNavigateItem,
  backHref,
  bare = false,
  ...listProps
}: ConnectionsScreenProps) {
  const section = (
    <ConnectionListSection groups={groups} filter={filter} {...listProps} />
  );

  if (bare) return section;

  const allItems = groups.flatMap((group) => group.items);
  const computedStats = stats ?? [
    { label: "Connected", value: allItems.filter((i) => normalizeStatus(i.status) === "CONNECTED").length },
    { label: "Needs attention", value: allItems.filter((i) => isAttention(i.status)).length },
    { label: "Not connected", value: allItems.filter((i) => isDisconnected(i.status)).length },
  ];

  return (
    <PageLayout>
      <Page
        title="Connections"
        description="Social accounts, messaging channels, calendars and services in this workspace."
        backHref={backHref}
        backLabel="Settings"
        onNavigateItem={onNavigateItem}
        actions={headerActions}
        toolbar={
          filter ? (
            <nav className="lab-tabs" aria-label="Connection status">
              {filter.options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={cn("lab-tab", filter.value === option.value && "is-active")}
                  aria-current={filter.value === option.value ? "page" : undefined}
                  aria-pressed={filter.value === option.value}
                  onClick={() => filter.onChange(option.value)}
                >
                  {option.label}
                  <span className="lab-tab-count">
                    {filter.counts?.[option.value] ??
                      (option.value === "ALL" || option.value === "all"
                        ? allItems.length
                        : allItems.filter((item) => normalizeStatus(item.status) === option.value.toUpperCase()).length)}
                  </span>
                </button>
              ))}
            </nav>
          ) : undefined
        }
        summary={<StatStrip items={computedStats} />}
      >
        {section}
      </Page>
    </PageLayout>
  );
}

export type ConnectionWizardShellProps = {
  title: string;
  description?: string;
  steps: { id: string; label: string }[];
  activeStep: string;
  backHref?: string;
  backLabel?: string;
  onNavigateItem?: (href: string) => void;
  children?: React.ReactNode;
};

/** Onboarding wizard chrome (connect flows keep their own step bodies). */
export function ConnectionWizardShell({
  title,
  description,
  steps,
  activeStep,
  backHref,
  backLabel,
  onNavigateItem,
  children,
}: ConnectionWizardShellProps) {
  const activeIndex = Math.max(0, steps.findIndex((step) => step.id === activeStep));
  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        backHref={backHref}
        backLabel={backLabel ?? "Connections"}
        onNavigateItem={onNavigateItem}
        toolbar={
          <nav className="lab-content-nav" aria-label="Connection setup steps">
            {steps.map((step, index) => (
              <span
                key={step.id}
                aria-current={step.id === activeStep ? "step" : undefined}
                className={cn(index === activeIndex && "is-active", "inline-flex items-center gap-1.5")}
              >
                <span className="lab-tab-count">{index + 1}</span>
                {step.label}
              </span>
            ))}
          </nav>
        }
      >
        {children}
      </Page>
    </PageLayout>
  );
}
