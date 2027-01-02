"use client";

import { FormEvent, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from "@/components/admin/page-states";

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...(init.headers ?? {}) } : init?.headers,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(typeof payload?.error === "string" ? payload.error : "Billing request failed");
  return payload as T;
}

function dateText(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

function money(amountMinor: string | null | undefined, currency: string) {
  if (amountMinor == null) return "—";
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amountMinor) / 100);
}

function usd(microUsd: string | null | undefined) {
  if (microUsd == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(microUsd) / 1_000_000);
}

function statusVariant(status: string) {
  if (status === "open" || status === "failed" || status === "attention") return "attention" as const;
  if (status === "resolved" || status === "released" || status === "sent" || status === "paid") return "success" as const;
  if (status === "finalized" || status === "refunded") return "danger" as const;
  return "secondary" as const;
}

type Issue = {
  id: string;
  billingAccountId: string | null;
  provider: string;
  resourceType: string;
  resourceId: string;
  issueType: string;
  status: string;
  details: Record<string, unknown>;
  detectedAt: string;
  resolvedAt: string | null;
};

function ReconciliationPanel() {
  const [filter, setFilter] = useState("open");
  const [items, setItems] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Issue | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void apiJson<{ issues: Issue[] }>(
      `/api/billing/reconciliation-issues${filter === "all" ? "" : `?status=${filter}`}`,
    )
      .then((result) => {
        if (!cancelled) setItems(result.issues);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Issues unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, revision]);

  async function resolve() {
    if (!selected || !reason.trim()) return;
    setBusy(true);
    setError("");
    try {
      await apiJson(`/api/billing/reconciliation-issues/${encodeURIComponent(selected.id)}/resolve`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setNotice("Issue resolved.");
      setSelected(null);
      setReason("");
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Issue could not be resolved");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FormField id="reconciliation-filter" label="Status">
          <Select
            id="reconciliation-filter"
            className="w-auto"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="all">All</option>
          </Select>
        </FormField>
        <button type="button" onClick={() => setRevision((value) => value + 1)} className={buttonClassName({ variant: "outline", size: "sm" })}>
          Refresh
        </button>
      </div>
      {notice ? <p role="status" className="rounded-md border border-status-success/25 bg-status-success-soft p-3 text-sm text-status-success">{notice}</p> : null}
      {error ? <AdminErrorState message={error} onRetry={() => setRevision((value) => value + 1)} /> : null}
      {loading ? <AdminLoadingState rows={3} /> : null}
      {!loading && !error && !items.length ? <AdminEmptyState title="No issues" /> : null}
      {!loading && items.length ? (
        <div className="divide-y divide-line rounded-md border border-line">
          {items.map((item) => (
            <article key={item.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
                    <p className="text-sm font-medium text-foreground">{item.issueType.replaceAll("_", " ")}</p>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    {item.provider} · {item.resourceType} · {item.resourceId}
                  </p>
                  {item.billingAccountId ? (
                    <p className="mt-0.5 break-all text-xs text-muted-foreground">Account {item.billingAccountId}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{dateText(item.detectedAt)}</span>
                  {item.status === "open" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(item);
                        setReason("");
                        setNotice("");
                      }}
                      className={buttonClassName({ variant: "outline", size: "sm" })}
                    >
                      Resolve
                    </button>
                  ) : null}
                </div>
              </div>
              <pre className="overflow-x-auto rounded-md bg-secondary/40 p-3 text-xs text-muted-foreground">
                {JSON.stringify(item.details ?? {}, null, 2)}
              </pre>
              {item.resolvedAt ? <p className="text-xs text-muted-foreground">Resolved {dateText(item.resolvedAt)}</p> : null}
            </article>
          ))}
        </div>
      ) : null}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open && !busy) setSelected(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve issue</DialogTitle>
            <DialogDescription>{selected?.issueType.replaceAll("_", " ")} · {selected?.resourceId}</DialogDescription>
          </DialogHeader>
          <FormField id="issue-resolution-reason" label="Resolution reason" required>
            <Textarea
              id="issue-resolution-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Reviewed provider event"
            />
          </FormField>
          {error ? <p role="alert" className="rounded-md border border-status-danger/25 bg-status-danger-soft p-3 text-sm text-status-danger">{error}</p> : null}
          <DialogFooter>
            <button type="button" disabled={busy} onClick={() => setSelected(null)} className={buttonClassName({ variant: "ghost", size: "md" })}>
              Cancel
            </button>
            <button type="button" disabled={busy || !reason.trim()} onClick={() => void resolve()} className={buttonClassName({ size: "md" })}>
              {busy ? "Resolving..." : "Resolve"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Dispute = {
  id: string;
  billingAccountId: string;
  providerDisputeId: string;
  chargeReference: string;
  invoiceId: string | null;
  amountMinor: string;
  currency: string;
  status: string;
  frozenMicroUsd: string;
  resolutionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

function DisputesPanel() {
  const [filter, setFilter] = useState("open");
  const [items, setItems] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<Dispute | null>(null);
  const [outcome, setOutcome] = useState<"release" | "finalize">("release");
  const [reason, setReason] = useState("");
  const [lossAmountMinor, setLossAmountMinor] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void apiJson<{ disputes: Dispute[] }>(
      `/api/billing/disputes${filter === "all" ? "" : `?status=${filter}`}`,
    )
      .then((result) => {
        if (!cancelled) setItems(result.disputes);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Disputes unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, revision]);

  async function resolve() {
    if (!selected || !reason.trim()) return;
    setBusy(true);
    setError("");
    try {
      await apiJson(`/api/billing/disputes/${encodeURIComponent(selected.id)}/resolve`, {
        method: "POST",
        body: JSON.stringify({
          outcome,
          reason: reason.trim(),
          ...(outcome === "finalize" && lossAmountMinor.trim()
            ? { lossAmountMinor: lossAmountMinor.trim() }
            : {}),
        }),
      });
      setNotice(`Dispute ${outcome === "release" ? "released" : "finalized"}.`);
      setSelected(null);
      setReason("");
      setLossAmountMinor("");
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dispute could not be resolved");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FormField id="dispute-filter" label="Status">
          <Select id="dispute-filter" className="w-auto" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="open">Open</option>
            <option value="released">Released</option>
            <option value="finalized">Finalized</option>
            <option value="all">All</option>
          </Select>
        </FormField>
        <button type="button" onClick={() => setRevision((value) => value + 1)} className={buttonClassName({ variant: "outline", size: "sm" })}>
          Refresh
        </button>
      </div>
      {notice ? <p role="status" className="rounded-md border border-status-success/25 bg-status-success-soft p-3 text-sm text-status-success">{notice}</p> : null}
      {error ? <AdminErrorState message={error} onRetry={() => setRevision((value) => value + 1)} /> : null}
      {loading ? <AdminLoadingState rows={2} /> : null}
      {!loading && !error && !items.length ? <AdminEmptyState title="No disputes" /> : null}
      {!loading && items.length ? (
        <div className="divide-y divide-line rounded-md border border-line">
          {items.map((item) => (
            <article key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
                  <p className="text-sm font-medium text-foreground">{item.providerDisputeId}</p>
                  <span className="text-sm text-foreground">{money(item.amountMinor, item.currency)}</span>
                </div>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  Charge {item.chargeReference} · Account {item.billingAccountId}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Frozen {usd(item.frozenMicroUsd)} · opened {dateText(item.createdAt)}
                  {item.resolutionReason ? ` · ${item.resolutionReason}` : ""}
                </p>
              </div>
              {item.status === "open" ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelected(item);
                    setOutcome("release");
                    setReason("");
                    setLossAmountMinor("");
                    setNotice("");
                  }}
                  className={buttonClassName({ variant: "outline", size: "sm" })}
                >
                  Resolve
                </button>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open && !busy) setSelected(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve dispute</DialogTitle>
            <DialogDescription>
              {selected?.providerDisputeId} · {selected ? money(selected.amountMinor, selected.currency) : ""}
            </DialogDescription>
          </DialogHeader>
          <FormField id="dispute-outcome" label="Outcome" required>
            <Select id="dispute-outcome" value={outcome} onChange={(event) => setOutcome(event.target.value === "finalize" ? "finalize" : "release")}>
              <option value="release">Release frozen credits</option>
              <option value="finalize">Finalize loss</option>
            </Select>
          </FormField>
          {outcome === "finalize" ? (
            <FormField id="dispute-loss" label="Loss amount (minor units)" hint="Leave blank to finalize the disputed amount.">
              <Input
                id="dispute-loss"
                inputMode="numeric"
                value={lossAmountMinor}
                onChange={(event) => setLossAmountMinor(event.target.value)}
              />
            </FormField>
          ) : null}
          <FormField id="dispute-reason" label="Resolution reason" required>
            <Textarea id="dispute-reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Provider evidence reviewed" />
          </FormField>
          {error ? <p role="alert" className="rounded-md border border-status-danger/25 bg-status-danger-soft p-3 text-sm text-status-danger">{error}</p> : null}
          <DialogFooter>
            <button type="button" disabled={busy} onClick={() => setSelected(null)} className={buttonClassName({ variant: "ghost", size: "md" })}>
              Cancel
            </button>
            <button type="button" disabled={busy || !reason.trim()} onClick={() => void resolve()} className={buttonClassName({ size: "md" })}>
              {busy ? "Resolving..." : "Resolve"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Organization = { id: string; name: string; ownerEmail: string | null };
type Invoice = {
  id: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  issuedAt: string;
  paymentReference: string | null;
  lines: Array<{ id: string; description: string; amountMinor: string }>;
  creditNotes?: Array<{
    id: string;
    creditNoteNumber: string;
    kind: string;
    status: string;
    totalMinor: string;
    currency: string;
    issuedAt: string;
  }>;
};

function InvoicesPanel() {
  const [query, setQuery] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState<Organization | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function search(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await apiJson<{ organizations: Organization[] }>(
        `/api/billing/organizations?q=${encodeURIComponent(query)}&limit=25`,
      );
      setOrganizations(result.organizations);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account search failed");
    } finally {
      setLoading(false);
    }
  }

  async function load(organization: Organization) {
    setSelected(organization);
    setLoading(true);
    setError("");
    try {
      const result = await apiJson<{ invoices: Invoice[] }>(
        `/api/billing/accounts/${encodeURIComponent(organization.id)}/invoices`,
      );
      setInvoices(result.invoices);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invoices unavailable");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={search}>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search account name, email, ID, or tenant"
          aria-label="Search billing accounts"
        />
        <button type="submit" disabled={loading} className={buttonClassName({ size: "sm" })}>
          Search
        </button>
      </form>
      {error ? <AdminErrorState message={error} /> : null}
      {organizations.length ? (
        <div className="divide-y divide-line rounded-md border border-line">
          {organizations.map((organization) => (
            <button
              key={organization.id}
              type="button"
              onClick={() => void load(organization)}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
            >
              <span>
                <span className="block font-medium text-foreground">{organization.name}</span>
                <span className="block text-xs text-muted-foreground">{organization.ownerEmail || organization.id}</span>
              </span>
              <span className="break-all text-xs text-muted-foreground">{organization.id}</span>
            </button>
          ))}
        </div>
      ) : null}
      {loading ? <AdminLoadingState rows={2} /> : null}
      {selected && !loading ? (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium text-foreground">{selected.name}</p>
            <p className="break-all text-xs text-muted-foreground">{selected.id}</p>
          </div>
          {!invoices.length ? <AdminEmptyState title="No invoices" /> : null}
          {invoices.map((invoice) => (
            <article key={invoice.id} className="space-y-2 rounded-md border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-xs text-foreground">{invoice.invoiceNumber}</p>
                    <Badge variant={statusVariant(invoice.status)}>{invoice.status.replaceAll("_", " ")}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Issued {dateText(invoice.issuedAt)} · Reference {invoice.paymentReference || "—"}
                  </p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-medium text-foreground">{money(invoice.totalMinor, invoice.currency)}</p>
                  <p className="text-xs text-muted-foreground">
                    Subtotal {money(invoice.subtotalMinor, invoice.currency)} · Tax {money(invoice.taxMinor, invoice.currency)}
                  </p>
                </div>
              </div>
              <div className="space-y-1 border-t border-line pt-2 text-xs text-muted-foreground">
                {invoice.lines.map((line) => (
                  <p key={line.id}>{line.description} · {money(line.amountMinor, invoice.currency)}</p>
                ))}
              </div>
              {invoice.creditNotes?.length ? (
                <div className="space-y-1 border-t border-line pt-2 text-xs text-muted-foreground">
                  {invoice.creditNotes.map((note) => (
                    <p key={note.id}>
                      {note.creditNoteNumber} · {note.kind} · {money(note.totalMinor, note.currency)} · {dateText(note.issuedAt)}
                    </p>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type Notice = {
  id: string;
  billingAccountId: string;
  recipient: string;
  kind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
};

function NoticesPanel() {
  const [filter, setFilter] = useState("failed");
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void apiJson<{ notifications: Notice[] }>(
      `/api/billing/notifications?limit=100${filter === "all" ? "" : `&status=${filter}`}`,
    )
      .then((result) => {
        if (!cancelled) setItems(result.notifications);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Notices unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, revision]);

  async function retry(id: string) {
    setBusyId(id);
    setError("");
    try {
      await apiJson(`/api/billing/notifications/${encodeURIComponent(id)}/retry`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice("Notice queued for retry.");
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notice could not be retried");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FormField id="notice-filter" label="Status">
          <Select id="notice-filter" className="w-auto" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="failed">Failed</option>
            <option value="pending">Pending</option>
            <option value="sent">Sent</option>
            <option value="all">All</option>
          </Select>
        </FormField>
        <button type="button" onClick={() => setRevision((value) => value + 1)} className={buttonClassName({ variant: "outline", size: "sm" })}>
          Refresh
        </button>
      </div>
      {notice ? <p role="status" className="rounded-md border border-status-success/25 bg-status-success-soft p-3 text-sm text-status-success">{notice}</p> : null}
      {error ? <AdminErrorState message={error} onRetry={() => setRevision((value) => value + 1)} /> : null}
      {loading ? <AdminLoadingState rows={2} /> : null}
      {!loading && !error && !items.length ? <AdminEmptyState title="No notices" /> : null}
      {!loading && items.length ? (
        <div className="divide-y divide-line rounded-md border border-line">
          {items.map((item) => (
            <article key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
                  <p className="text-sm font-medium text-foreground">{item.kind.replaceAll("_", " ")}</p>
                </div>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {item.recipient} · {item.billingAccountId}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Attempts {item.attempts} · {dateText(item.createdAt)}
                  {item.lastError ? ` · ${item.lastError}` : ""}
                </p>
              </div>
              {item.status === "failed" || item.status === "pending" ? (
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void retry(item.id)}
                  className={buttonClassName({ variant: "outline", size: "sm" })}
                >
                  {busyId === item.id ? "Queueing..." : "Retry"}
                </button>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type AuditRow = {
  id: string;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

function AuditPanel() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void apiJson<{ audit: AuditRow[] }>("/api/billing/audit")
      .then((result) => {
        if (!cancelled) setItems(result.audit);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Audit log unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" onClick={() => setRevision((value) => value + 1)} className={buttonClassName({ variant: "outline", size: "sm" })}>
          Refresh
        </button>
      </div>
      {error ? <AdminErrorState message={error} onRetry={() => setRevision((value) => value + 1)} /> : null}
      {loading ? <AdminLoadingState rows={3} /> : null}
      {!loading && !error && !items.length ? <AdminEmptyState title="No audit entries" /> : null}
      {!loading && items.length ? (
        <div className="divide-y divide-line rounded-md border border-line">
          {items.slice(0, 150).map((item) => (
            <article key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
              <div>
                <p className="font-medium text-foreground">{item.action}</p>
                <p className="mt-0.5 break-all text-xs text-muted-foreground">
                  {item.actor_id} · {item.resource_type} · {item.resource_id || "—"}
                </p>
              </div>
              <span className="text-xs text-muted-foreground">{dateText(item.created_at)}</span>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function BillingRecoveryControls() {
  const [tab, setTab] = useState("reconciliation");

  return (
    <section className="v-card mt-6 space-y-5 p-[var(--density-card-padding)]">
      <div>
        <h2 className="text-base font-semibold tracking-[-0.01em] text-foreground">Recovery and audit</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Reconcile provider issues, resolve disputes, inspect invoices and retry customer notices.
        </p>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <div className="overflow-x-auto">
          <TabsList>
            <TabsTrigger value="reconciliation">Reconciliation</TabsTrigger>
            <TabsTrigger value="disputes">Disputes</TabsTrigger>
            <TabsTrigger value="invoices">Invoices</TabsTrigger>
            <TabsTrigger value="notices">Notices</TabsTrigger>
            <TabsTrigger value="audit">Audit</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="reconciliation" className="mt-4">
          {tab === "reconciliation" ? <ReconciliationPanel /> : null}
        </TabsContent>
        <TabsContent value="disputes" className="mt-4">
          {tab === "disputes" ? <DisputesPanel /> : null}
        </TabsContent>
        <TabsContent value="invoices" className="mt-4">
          {tab === "invoices" ? <InvoicesPanel /> : null}
        </TabsContent>
        <TabsContent value="notices" className="mt-4">
          {tab === "notices" ? <NoticesPanel /> : null}
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          {tab === "audit" ? <AuditPanel /> : null}
        </TabsContent>
      </Tabs>
    </section>
  );
}
