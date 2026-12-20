import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Modal, Notice, StatusPill } from "./ui";
import { isUnsupportedError, workflowErrorMessage, type WorkflowUnsupportedError } from "../lib/workflow";
import { useWorkflow } from "../state/workflow";
import type { JsonObject } from "../lib/types";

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
    <header className="page-head">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {children ? <p className="muted">{children}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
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
          <div className="banner banner-error" role="alert">
            <span>{workflowErrorMessage(error)}</span>
            {onRetry ? (
              <button type="button" className="btn btn-small" onClick={onRetry}>
                Retry
              </button>
            ) : null}
          </div>
        )
      ) : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}
    </div>
  );
}

export function UnsupportedPanel({ error }: { error: WorkflowUnsupportedError }) {
  return (
    <div className="banner banner-warning" role="status">
      <div>
        <strong>Not supported in this mode.</strong> {error.message}
        {error.replacement ? (
          <div className="small" style={{ marginTop: 4 }}>
            <span className="muted">What to use instead: </span>
            {error.replacement}
          </div>
        ) : null}
      </div>
    </div>
  );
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
  const parsed = parseJsonObject(value);
  return (
    <label className="field json-editor">
      <span>{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        disabled={disabled}
        spellCheck={false}
        className={mono ? "mono" : undefined}
        aria-label={label}
      />
      {hint ? <small>{hint}</small> : null}
      {!parsed.ok ? (
        <small style={{ color: "#ffb3ab" }} role="alert">
          Invalid JSON: {parsed.error}
        </small>
      ) : null}
    </label>
  );
}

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
    <Modal title={title} onClose={onCancel}>
      <div className="stack">
        <div>{children}</div>
        <div className="form-actions" style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function MetaGrid({ entries }: { entries: Array<[string, ReactNode]> }) {
  return (
    <dl className="meta-grid">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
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
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    setQuery("");
    setHighlight(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      if (previous && document.contains(previous)) previous.focus();
    };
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

  if (!open) return null;
  const q = query.trim().toLowerCase();
  const all = [...links, ...entities];
  const filtered = q
    ? all.filter((item) => `${item.label} ${item.group} ${item.to}`.toLowerCase().includes(q)).slice(0, 30)
    : all.slice(0, 24);

  const choose = (index: number) => {
    const item = filtered[index];
    if (!item) return;
    onClose();
    navigate(item.to);
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="modal palette-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search Spectra"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="modal-body stack">
          <input
            ref={inputRef}
            className="palette-input"
            aria-label="Search pages, profiles, plans, suites, targets, datasets, connections and regressions"
            placeholder="Jump to a page, profile, plan, dataset, or regression…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlight(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setHighlight((value) => Math.min(filtered.length - 1, value + 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlight((value) => Math.max(0, value - 1));
              }
              if (event.key === "Enter") {
                event.preventDefault();
                choose(highlight);
              }
            }}
          />
          <div className="palette-results" role="listbox">
            {filtered.length === 0 ? <p className="muted small">No matches.</p> : null}
            {filtered.map((item, index) => (
              <button
                type="button"
                key={`${item.group}-${item.to}-${item.label}`}
                className={`palette-item ${index === highlight ? "active" : ""}`}
                role="option"
                aria-selected={index === highlight}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => {
                  onClose();
                  navigate(item.to);
                }}
              >
                <span>{item.label}</span>
                <small className="muted">{item.group}</small>
              </button>
            ))}
          </div>
          <p className="muted small">Press ↑ ↓ to move, Enter to open, Esc to close.</p>
        </div>
      </div>
    </div>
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
  const text = useMemo(() => {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);
  return <pre className="code-block">{text}</pre>;
}
