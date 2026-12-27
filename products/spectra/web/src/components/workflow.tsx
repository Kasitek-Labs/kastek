import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { CommandPalette, type CommandPaletteItem } from "@kasitek-labs/ui/command-palette";
import { ConfirmDialog as SharedConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { JsonEditor as SharedJsonEditor, JsonPreview as SharedJsonPreview } from "@kasitek-labs/ui/code";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { UnsupportedPanel as SharedUnsupportedPanel } from "@kasitek-labs/ui/feedback";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import { ErrorBanner, Modal, Notice, StatusPill } from "./ui";
import { isUnsupportedError, workflowErrorMessage, type WorkflowUnsupportedError } from "../lib/workflow";
import { useWorkflow } from "../state/workflow";
import type { JsonObject } from "../lib/types";

/*
 * P3 shared workflow wrappers over public @kasitek-labs/ui adapters.
 * Domain behavior (capability-gated palette loading, JSON parsing helpers,
 * dirty/action hooks and pending guards) stays product-owned here.
 */

export function PageIntro({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <PageHeader className="page-head">
      <PageHeaderContent>
        <span className="eyebrow">{eyebrow}</span>
        <PageHeaderTitle>{title}</PageHeaderTitle>
        {children ? <PageHeaderDescription className="muted">{children}</PageHeaderDescription> : null}
      </PageHeaderContent>
      {actions ? <PageHeaderActions className="page-actions">{actions}</PageHeaderActions> : null}
    </PageHeader>
  );
}

export function ActionFeedback({
  error,
  notice,
  onRetry,
}: {
  error: unknown;
  notice?: string | null;
  onRetry?: () => void;
}) {
  if (!error && !notice) return null;
  return (
    <div className="stack">
      {error ? (
        isUnsupportedError(error) ? (
          <UnsupportedPanel error={error} />
        ) : (
          <ErrorBanner error={workflowErrorMessage(error)} onRetry={onRetry} />
        )
      ) : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}
    </div>
  );
}

export function UnsupportedPanel({ error }: { error: WorkflowUnsupportedError }) {
  return <SharedUnsupportedPanel message={error.message} replacement={error.replacement} />;
}

export interface ActionController {
  busy: boolean;
  error: unknown;
  notice: string | null;
  run<T>(fn: () => Promise<T>, successNotice?: string): Promise<T | undefined>;
  clear: () => void;
}

export function useAction(): ActionController {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  async function run<T>(fn: () => Promise<T>, successNotice?: string): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await fn();
      if (successNotice) setNotice(successNotice);
      return result;
    } catch (caught) {
      setError(caught);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    error,
    notice,
    run,
    clear: () => {
      setError(null);
      setNotice(null);
    },
  };
}

export function parseJsonObject(text: string): { ok: true; value: JsonObject } | { ok: false; error: string } {
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "The document must be a JSON object." };
    }
    return { ok: true, value: value as JsonObject };
  } catch (caught) {
    return { ok: false, error: caught instanceof Error ? caught.message : "Invalid JSON." };
  }
}

export function JsonEditor({
  label = "JSON document",
  value,
  onChange,
  rows = 16,
  disabled,
  hint,
  mono = true,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  disabled?: boolean;
  hint?: ReactNode;
  mono?: boolean;
}) {
  return (
    <SharedJsonEditor
      label={label}
      value={value}
      onChange={onChange}
      rows={rows}
      disabled={disabled}
      hint={hint}
      mono={mono}
    />
  );
}

// Shared AlertDialog confirmation wrapper with busy/danger semantics and
// topmost-only Escape/overlay handling. Callers keep their async guards.
export function ConfirmDialog({
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <SharedConfirmDialog
      open
      title={title}
      description={children}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      danger={danger}
      busy={busy}
      busyLabel="Working…"
      closeOnConfirm={false}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
      onConfirm={onConfirm}
    />
  );
}

export function MetaGrid({ entries }: { entries: Array<[string, ReactNode]> }) {
  return (
    <DescriptionList>
      {entries.map(([label, value]) => (
        <DescriptionListItem key={label} term={label}>
          {value}
        </DescriptionListItem>
      ))}
    </DescriptionList>
  );
}

export function StatusCell({ status }: { status: string | undefined | null }) {
  if (!status) return <span className="muted">—</span>;
  return <StatusPill status={status} />;
}

export function CapabilityBanner() {
  const { mode, canEdit, roleLabel } = useWorkflow();
  if (canEdit) return null;
  return (
    <Notice tone="info">
      You are signed in as <strong>{roleLabel}</strong>. {mode === "managed" ? "Read-only" : "Limited"} access: editing and publishing
      actions are disabled by your workspace role.
    </Notice>
  );
}

export function downloadTextFile(filename: string, content: string, contentType = "application/json") {
  const blob = new Blob([content], { type: contentType });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface PaletteLink {
  to: string;
  label: string;
  group: string;
}

export function SearchPalette({
  open,
  onClose,
  base,
  links,
}: {
  open: boolean;
  onClose: () => void;
  base: string;
  links: PaletteLink[];
}) {
  const { client } = useWorkflow();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [entities, setEntities] = useState<PaletteLink[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      const found: PaletteLink[] = [];
      const tasks: Array<Promise<void>> = [];
      if (client.capabilities.profiles) {
        tasks.push(
          client.listProfiles().then((items) => {
            for (const item of items) found.push({ to: `${base}/profiles/${encodeURIComponent(item.id)}`, label: item.name, group: "Agent profile" });
          }),
        );
      }
      if (client.capabilities.datasets) {
        tasks.push(
          client.listDatasets().then((items) => {
            for (const item of items) found.push({ to: `${base}/library?tab=datasets`, label: `${item.name} · ${item.version}`, group: "Dataset" });
          }),
        );
      }
      tasks.push(
        client.listSuites().then((items) => {
          for (const item of items) found.push({ to: `${base}/suites/${encodeURIComponent(item.id)}`, label: item.name, group: "Suite" });
        }),
      );
      tasks.push(
        client.listTargets().then((items) => {
          for (const item of items) found.push({ to: `${base}/targets/${encodeURIComponent(item.id)}`, label: item.name, group: "Target" });
        }),
      );
      tasks.push(
        client.listPlans(true).then((items) => {
          for (const item of items) found.push({ to: `${base}/plans/${encodeURIComponent(item.id)}`, label: item.name, group: "Regression plan" });
        }),
      );
      if (client.capabilities.triage) {
        tasks.push(
          client.listRegressions({}).then((items) => {
            for (const item of items) found.push({ to: `${base}/triage/${encodeURIComponent(item.id)}`, label: item.title ?? item.id, group: "Regression" });
          }),
        );
      }
      if (client.capabilities.hostedConnections || client.capabilities.agentServerConnections) {
        tasks.push(
          client.connectionsOverview().then((overview) => {
            for (const provider of overview.providers) {
              found.push({
                to: `${base}/connections`,
                label: `${provider.name} · ${provider.preset}`,
                group: "Provider",
              });
            }
            for (const connection of overview.agentServers ?? []) {
              const name = typeof connection.name === "string" ? connection.name : typeof connection.label === "string" ? connection.label : String(connection.id ?? "agent server");
              found.push({ to: `${base}/connections`, label: name, group: "Agent server" });
            }
            for (const runner of overview.privateRunners) {
              found.push({ to: `${base}/connections`, label: runner.name, group: "Private runner" });
            }
          }),
        );
      }
      await Promise.allSettled(tasks);
      if (active) setEntities(found);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, client, base]);

  const q = query.trim().toLowerCase();
  const all = useMemo(() => [...links, ...entities], [links, entities]);
  const filtered = useMemo(
    () =>
      q
        ? all.filter((item) => `${item.label} ${item.group} ${item.to}`.toLowerCase().includes(q)).slice(0, 30)
        : all.slice(0, 24),
    [all, q],
  );
  const items = useMemo<CommandPaletteItem[]>(
    () =>
      filtered.map((item) => ({
        id: `${item.group}-${item.to}-${item.label}`,
        label: item.label,
        group: item.group,
        meta: item.group,
        onSelect: () => {
          onClose();
          navigate(item.to);
        },
      })),
    [filtered, navigate, onClose],
  );

  return (
    <CommandPalette
      open={open}
      onClose={onClose}
      items={items}
      label="Search Spectra"
      inputLabel="Search pages, profiles, plans, suites, targets, datasets, connections and regressions"
      placeholder="Jump to a page, profile, plan, dataset, or regression…"
      emptyMessage="No matches."
      query={query}
      onQueryChange={setQuery}
      filter={() => true}
      returnFocus
    />
  );
}

export function tabsFromSearch(defaultTab: string, allowed: string[]): string {
  if (typeof window === "undefined") return defaultTab;
  const requested = new URLSearchParams(window.location.search).get("tab");
  return requested && allowed.includes(requested) ? requested : defaultTab;
}

export function useTabQuery(defaultTab: string, allowed: string[]): [string, (tab: string) => void] {
  const [tab, setTab] = useState(() => tabsFromSearch(defaultTab, allowed));
  const set = (next: string) => {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  };
  return [allowed.includes(tab) ? tab : defaultTab, set];
}

export function JsonPreview({ value }: { value: unknown }) {
  return <SharedJsonPreview value={value} copyable={false} />;
}
