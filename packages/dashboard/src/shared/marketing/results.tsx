import * as React from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { LabPill, LabStatCard } from "../components/lab-page";
import { evaluateCommitments, evaluateDeliveryExceptions } from "./agency-commitments";
import { money } from "./campaign-planning";
import { completed } from "./delivery-engine";
import { dayAt } from "./lab-state";
import { CHANNEL_META } from "./marketing-fixtures";
import {
  filterAccessibleItems,
  marketingCan,
  marketingDenialReason,
  type MarketingPermissionScope,
} from "./marketing-permissions";
import { useMarketingStore } from "./marketing-store";
import { buildMarketingSummary, summaryQueryParams, type MetricsFilter } from "./metrics";
import { formatZonedDateTime } from "../lib/timezone";
import { isDemoLabMode } from "../lab-mode";

const EMPTY_VALUE = "__empty__";

function formatDateRangeLabel(since: string, until: string) {
  return since === until ? since : `${since} → ${until}`;
}

function summarySnapshot(commitments: ReturnType<typeof evaluateCommitments>, rows: Array<{ title: string; version: number; status: string }>, receipts: Array<{ destination: string; providerRef?: string; at: number }>, counts: { confirmed: number; inferred: number; unattributed: number; refunds: number }, revenueMinor: number, period: string) {
  return {
    period,
    generatedAt: new Date().toISOString(),
    commitments: commitments.map((row) => ({
      unit: row.commitment.unit,
      promised: row.promised,
      accepted: row.accepted,
      outstanding: row.outstanding,
      carryOver: row.commitment.carryOver ?? 0,
    })),
    versions: rows,
    receipts: receipts.map((receipt) => ({
      destination: receipt.destination,
      receipt: receipt.providerRef,
      at: new Date(receipt.at).toISOString(),
    })),
    outcomes: counts,
    revenueMinor,
  };
}

function defaultResultsScope(
  actor: string,
  isAgency: boolean,
  pathname: string,
): MarketingPermissionScope {
  const clientMatch = pathname.match(/^\/agency\/clients\/([^/]+)/);
  const routeClientId = clientMatch?.[1];
  if (actor === "client") {
    const clientId = routeClientId ?? "client";
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "reviewer",
      assignedClientId: clientId,
      clientId,
    };
  }
  if (actor === "editor" || actor === "reviewer") {
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "member",
      clientId: routeClientId,
    };
  }
  return {
    signedIn: true,
    workspaceKind: isAgency ? "organization" : "personal",
    role: "owner",
    clientId: routeClientId,
  };
}

export function Results({
  campaignId,
  permissionScope,
}: {
  campaignId?: string;
  permissionScope?: MarketingPermissionScope;
}) {
  const {
    state: s,
    insightsDisconnected,
    insightsRefreshedAt,
    setInsightsDisconnected,
    refreshInsights,
    signOffClientReport,
    clientReports,
    actor,
    workspaceTimeZone,
    isLiveMode,
    liveInsightsRaw,
    livePartialErrors,
    liveExportInsights,
  } = useMarketingStore();
  const zone = workspaceTimeZone;
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const base = pathname.split(/\/(campaigns|analytics|content)(\/|$)/)[0] || "/growth";
  const isAgency = pathname.startsWith("/agency/");
  const scopePermissions =
    permissionScope ?? defaultResultsScope(actor, isAgency, pathname);
  const canView = marketingCan(scopePermissions, "view");
  const canExport = marketingCan(scopePermissions, "export");
  const exportDenialReason = marketingDenialReason(scopePermissions, "export");
  const isClientActor =
    actor === "client" || actor === "reviewer" || scopePermissions.role === "reviewer";
  const labMode = isDemoLabMode("demo");
  const [scope, setScope] = React.useState(campaignId ?? params.get("scope") ?? params.get("campaignId") ?? "");
  const [channel, setChannel] = React.useState<MetricsFilter["channel"]>(
    (params.get("channel") as MetricsFilter["channel"]) ?? "",
  );
  const [account, setAccount] = React.useState(params.get("account") ?? "");
  const [since, setSince] = React.useState(params.get("since") ?? "");
  const [until, setUntil] = React.useState(params.get("until") ?? "");
  const [selected, setSelected] = React.useState(params.get("deliverableId") ?? params.get("deliverable") ?? "");
  const [clientSafePreview, setClientSafePreview] = React.useState(params.get("clientSafe") === "1");
  const [signOffNote, setSignOffNote] = React.useState("");
  const [outcomeFilter, setOutcomeFilter] = React.useState<"all" | "confirmed" | "inferred" | "unattributed">(
    "all",
  );
  const [refreshing, setRefreshing] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const effectiveClientSafe = isClientActor || clientSafePreview;

  function syncParams(next: Partial<MetricsFilter> & { scope?: string }) {
    const merged: MetricsFilter = {
      campaignId: campaignId ?? (scope || undefined),
      channel: channel || undefined,
      account: account || undefined,
      since: since || undefined,
      until: until || undefined,
      deliverableId: selected || undefined,
      ...next,
    };
    const nextParams = summaryQueryParams(merged, next.scope);
    nextParams.set("stage", params.get("stage") ?? "Results");
    if (effectiveClientSafe && !isClientActor) nextParams.set("clientSafe", "1");
    setParams(nextParams, { replace: true });
  }

  const summary = buildMarketingSummary(
    s,
    zone,
    {
      campaignId: campaignId ?? (scope || undefined),
      channel: channel || "",
      account: account || "",
      since: since || undefined,
      until: until || undefined,
      deliverableId: selected || undefined,
    },
    { campaignId },
  );
  const { period } = summary;
  const campaign = s.campaigns.find((c) => c.id === campaignId);
  const insightFilter = React.useMemo(
    () => ({
      ...(campaignId ?? (scope && scope !== "standalone" ? scope : undefined)
        ? { campaignId: campaignId ?? scope }
        : {}),
      ...(selected ? { postId: selected } : {}),
      from: period.since,
      to: period.until,
      timezone: zone,
    }),
    [campaignId, scope, selected, period.since, period.until, zone],
  );
  React.useEffect(() => {
    if (!isLiveMode) return;
    void refreshInsights(insightFilter, { silent: true });
  }, [isLiveMode, insightFilter, refreshInsights]);
  const isOpenEnded =
    campaign && (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
  const accessibleDeliverables = filterAccessibleItems(
    scopePermissions,
    summary.deliverables as Array<(typeof summary.deliverables)[number] & { clientId?: string }>,
  );
  const accessibleIds = new Set(accessibleDeliverables.map((item) => item.id));
  const selectedAccessible =
    selected && accessibleIds.has(selected) ? selected : "";
  const items = accessibleDeliverables;
  const events = summary.attempts;
  const outcomes = summary.outcomes;
  const visible = items;
  const sent = events.filter(completed);
  const failed = events.filter((a) => a.status === "failed");
  const unknown = events.filter((a) => a.status === "unknown");
  const held = events.filter((a) => a.status === "held");
  const receipts = sent.filter((a) => Boolean(a.providerRef));
  const metric = summary.objective.metric;
  const actual = summary.objective.actual;
  const deliveryRateLabel = events.length
    ? `${sent.length} / ${events.length} (${Math.round((sent.length / events.length) * 100)}%)`
    : "Unknown (no dispatches yet)";
  const rows = summary.deliverableRows.filter((row) => accessibleIds.has(row.id));
  const commitments = evaluateCommitments(s, zone);
  const exceptions = evaluateDeliveryExceptions(s, zone);
  const currentPeriod = dayAt(s.now, zone).slice(0, 7);
  const latestSignOff = clientReports.find((r) => r.period === currentPeriod);
  const canEdit = marketingCan(scopePermissions, "edit");
  const hasPriorData = summary.comparison.previous !== null;
  const periodCards = [
    { label: "Current", since: period.since, until: period.until },
    { label: "Previous", since: period.previousSince, until: period.previousUntil },
  ];

  function applyPeriodPreset(days: number) {
    const end = dayAt(s.now, zone);
    const start = new Date(Date.parse(end + "T00:00:00Z") - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    setSince(start);
    setUntil(end);
    syncParams({ since: start, until: end });
  }

  function drillParams(extra: Partial<MetricsFilter> = {}) {
    return summaryQueryParams(
      {
        campaignId: campaignId ?? (scope || undefined),
        channel: channel || undefined,
        account: account || undefined,
        since: since || undefined,
        until: until || undefined,
        deliverableId: selected || undefined,
        ...extra,
      },
      scope || undefined,
    ).toString();
  }

  async function download() {
    if (!canExport) {
      toast.error(exportDenialReason ?? "Export permission required");
      return;
    }
    if (isLiveMode && liveExportInsights) {
      setExporting(true);
      try {
        const result = await liveExportInsights({
          campaignId:
            campaignId ?? (scope && scope !== "standalone" ? scope : undefined),
          postId: selectedAccessible || undefined,
          from: period.since,
          to: period.until,
          timezone: zone,
        });
        if (!result.ok || !result.csv) {
          toast.error(result.error ?? "Could not export insights.");
          return;
        }
        const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv" }));
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "marketing-insights.csv";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } finally {
        setExporting(false);
      }
      return;
    }
    const clientSafe = effectiveClientSafe;
    const payload = clientSafe
      ? {
          reportType: "client-safe-summary",
          period: summary.period,
          filter: summary.filter,
          signedOff: latestSignOff ?? null,
          commitments: commitments.map((c) => ({
            unit: c.commitment.unit,
            promised: c.promised,
            accepted: c.accepted,
            outstanding: c.outstanding,
          })),
          publishedReceipts: receipts.map((r) => ({
            destination: r.destination,
            receipt: r.providerRef,
            at: new Date(r.at).toISOString(),
          })),
          confirmedOutcomes: {
            clicks: summary.counts.clicks,
            bookings: summary.counts.bookings,
            purchases: summary.counts.purchases,
            leads: summary.counts.leads,
            refunds: summary.counts.refunds,
            revenueMinor: summary.confirmedRevenueMinor,
          },
          reconciliation: {
            attemptTotal: summary.reconciliation.attemptTotal,
            delivered: summary.counts.delivered,
            failed: summary.counts.failed,
            unknown: summary.counts.unknown,
            held: summary.counts.held,
            balanced: summary.reconciliation.balanced,
          },
        }
      : {
          reportType: "marketing-results",
          period: summary.period,
          filter: summary.filter,
          summary: {
            spendMinor: summary.spendMinor,
            confirmedRevenueMinor: summary.confirmedRevenueMinor,
            refundedMinor: summary.refundedMinor,
            counts: summary.counts,
            objective: summary.objective,
            previous: summary.previous,
            comparison: summary.comparison,
            channels: summary.channels,
            accounts: summary.accounts,
            campaigns: summary.campaigns,
            variants: summary.variants,
            reconciliation: summary.reconciliation,
          },
          rows,
          outcomes: summary.outcomes,
        };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = clientSafe ? "client-safe-summary.json" : "marketing-results.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!canView) {
    return (
      <div className="lab-glass-card text-sm text-muted-foreground">
        {marketingDenialReason(scopePermissions, "view") ?? "Access required"}
      </div>
    );
  }

  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Measurement & Results</h2>
            <p className="text-xs text-muted-foreground">
              Fulfilment, publication receipts and confirmed outcomes · Period reconciliation
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isAgency && !isClientActor && (
              <Button
                size="sm"
                variant={effectiveClientSafe ? "default" : "outline"}
                onClick={() => {
                  const next = !clientSafePreview;
                  setClientSafePreview(next);
                  syncParams({});
                  if (!next) {
                    const nextParams = new URLSearchParams(params);
                    nextParams.delete("clientSafe");
                    setParams(nextParams, { replace: true });
                  }
                }}
              >
                {effectiveClientSafe ? "Exit client-safe preview" : "Client-safe preview"}
              </Button>
            )}
            {isClientActor && <LabPill tone="info">Client-safe report</LabPill>}
            {campaign && canEdit && (
              <Button size="sm" variant="outline" asChild>
                <Link to={base + "/campaigns?duplicate=" + campaign.id}>Duplicate</Link>
              </Button>
            )}
            {!isClientActor && (
              <Button
                size="sm"
                variant="outline"
                disabled={!canExport || exporting}
                title={!canExport ? (exportDenialReason ?? undefined) : undefined}
                onClick={() => void download()}
              >
                {isLiveMode ? (exporting ? "Exporting..." : "Export CSV") : "Export JSON"}
              </Button>
            )}
            {isClientActor && (
              <Button
                size="sm"
                variant="outline"
                disabled={!canExport || exporting}
                title={!canExport ? (exportDenialReason ?? undefined) : undefined}
                onClick={() => void download()}
              >
                {isLiveMode ? (exporting ? "Exporting..." : "Export CSV") : "Export summary"}
              </Button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">Dates and times in {zone}</p>
        <div className="marketing-fields">
          {!campaignId && (
            <label>
              Scope
              <Select
                value={scope || EMPTY_VALUE}
                onValueChange={(value) => {
                  const next = value === EMPTY_VALUE ? "" : value;
                  setScope(next);
                  setSelected("");
                  syncParams({ campaignId: next || undefined, deliverableId: undefined });
                }}
              >
                <SelectTrigger className="w-full" aria-label="Scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={EMPTY_VALUE}>All campaigns and content</SelectItem>
                  <SelectItem value="standalone">Standalone</SelectItem>
                  {s.campaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          )}
          <label>
            Channel
            <Select
              value={channel || EMPTY_VALUE}
              onValueChange={(value) => {
                const next = (value === EMPTY_VALUE ? "" : value) as MetricsFilter["channel"];
                setChannel(next);
                setSelected("");
                syncParams({ channel: next || undefined, deliverableId: undefined });
              }}
            >
              <SelectTrigger className="w-full" aria-label="Channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE}>All channels</SelectItem>
                {Object.entries(CHANNEL_META).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label>
            Account
            <Select
              value={account || EMPTY_VALUE}
              onValueChange={(value) => {
                const next = value === EMPTY_VALUE ? "" : value;
                setAccount(next);
                syncParams({ account: next || undefined });
              }}
            >
              <SelectTrigger className="w-full" aria-label="Account">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE}>All accounts</SelectItem>
                {[...new Set(s.connections.flatMap((connection) => [connection.selectedAccount, ...connection.availableAccounts]))]
                  .sort()
                  .map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </label>
          <label>
            Content
            <Select
              value={selectedAccessible || EMPTY_VALUE}
              onValueChange={(value) => {
                const next = value === EMPTY_VALUE ? "" : value;
                setSelected(next);
                syncParams({ deliverableId: next || undefined });
              }}
            >
              <SelectTrigger className="w-full" aria-label="Content">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE}>All content</SelectItem>
                {items.map((i) => (
                  <SelectItem key={i.id} value={i.id}>
                    {i.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label>
            From
            <Input
              type="date"
              max={until || undefined}
              value={since}
              onChange={(event) => {
                setSince(event.target.value);
                syncParams({ since: event.target.value || undefined });
              }}
            />
          </label>
          <label>
            Until
            <Input
              type="date"
              min={since || undefined}
              value={until}
              onChange={(event) => {
                setUntil(event.target.value);
                syncParams({ until: event.target.value || undefined });
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Period</span>
          {[7, 30, 90].map((days) => (
            <Button key={days} size="sm" variant="outline" onClick={() => applyPeriodPreset(days)}>
              {days} days
            </Button>
          ))}
          <span className="text-muted-foreground">
            {formatDateRangeLabel(period.since, period.until)} · prior{" "}
            {formatDateRangeLabel(period.previousSince, period.previousUntil)}
          </span>
        </div>
        {campaign?.plan && (
          <div className="rounded-lg border bg-secondary/15 p-3 text-xs">
            <p>
              {metric} · <strong>{actual ?? "Unknown"}</strong>
              {summary.objective.target != null ? ` / ${summary.objective.target}` : ""}
              {summary.objective.progress != null ? ` (${summary.objective.progress}%)` : ""}
            </p>
            <p className="mt-1 text-muted-foreground">
              {summary.objective.definition} · Denominator: {summary.objective.denominator}
            </p>
            {summary.objective.unknownReason && (
              <p className="mt-1 text-amber-700 dark:text-amber-300">{summary.objective.unknownReason}</p>
            )}
          </div>
        )}
        <div className="grid gap-2 text-xs sm:grid-cols-2">
          {periodCards.map((card) => (
            <div key={card.label} className="rounded-lg border p-3">
              <strong>{card.label} period</strong>
              <p className="mt-1 text-muted-foreground">
                {formatDateRangeLabel(card.since, card.until)} · {card.label === "Current" ? summary.comparison.current : summary.comparison.previous ?? "No prior data"}{" "}
                {metric.toLowerCase()}
                {card.label === "Current" && summary.comparison.deltaPercent != null
                  ? ` (${summary.comparison.deltaPercent >= 0 ? "+" : ""}${summary.comparison.deltaPercent}%)`
                  : ""}
              </p>
              {card.label === "Current" && (
                <p className="mt-1 text-muted-foreground">{summary.comparison.note}</p>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link
            className="underline"
            to={`${base}/content?view=publish&status=failed${campaignId ? `&campaign=${encodeURIComponent(campaignId)}` : ""}`}
          >
            Failed attempts ({summary.counts.failed})
          </Link>
          <Link
            className="underline"
            to={`${base}/content?view=publish&status=unknown${campaignId ? `&campaign=${encodeURIComponent(campaignId)}` : ""}`}
          >
            Unknown receipts ({summary.counts.unknown})
          </Link>
          <Link
            className="underline"
            to={`${base}/content?view=publish&status=held${campaignId ? `&campaign=${encodeURIComponent(campaignId)}` : ""}`}
          >
            Held work ({summary.counts.held})
          </Link>
          {!isAgency && (
            <Link
              className="underline"
              to={`/growth/contacts?${drillParams({ deliverableId: selected || undefined })}`}
            >
              Contacts
            </Link>
          )}
        </div>
      </div>

      {(isAgency || commitments.length > 0) && (
        <section className="lab-glass-card space-y-3" aria-label="Level 1 Fulfilment">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                Level 1 · Fulfilment
              </span>
              <h3 className="text-sm font-semibold text-foreground">
                Retainer commitments & client-safe summary
              </h3>
            </div>
            {latestSignOff ? (
              <LabPill tone="success">
                Signed off by {latestSignOff.signedOffBy} · {dayAt(latestSignOff.signedOffAt, zone)}
              </LabPill>
            ) : (
              <LabPill tone="neutral">Awaiting account lead sign-off</LabPill>
            )}
          </div>
          {effectiveClientSafe && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
              <strong>Client-safe report active:</strong> Internal notes, draft working states and
              internal retry logs are hidden.
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {commitments.map((row) => (
              <div key={row.commitment.id} className="rounded-lg border p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-foreground">{row.commitment.unit}</strong>
                  <span className="font-semibold tabular-nums">
                    {row.accepted} / {row.promised}
                  </span>
                </div>
                <p className="mt-1 text-muted-foreground">{row.commitment.acceptanceRule}</p>
              </div>
            ))}
          </div>
          {!effectiveClientSafe && exceptions.failedAttempts.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Internal delivery exceptions ({exceptions.failedAttempts.length}) are tracked in Level
              2 separately from client-accepted creative counts.
            </p>
          )}
          {clientReports.length > 0 && (
            <div className="space-y-1.5 border-t pt-3 text-xs">
              <strong>Sign-off history</strong>
              {clientReports.slice(0, 6).map((report) => {
                const snapshot = report.snapshot as
                  | { accepted?: number; promised?: number; confirmedOutcomes?: { purchases?: number; bookings?: number; revenueMinor?: number } }
                  | undefined;
                return (
                  <div key={report.id} className="flex flex-wrap justify-between gap-2 border-t pt-1.5 text-muted-foreground">
                    <span>
                      {report.period} · {report.signedOffBy} · {report.note}
                    </span>
                    <span>
                      {snapshot?.accepted != null ? `${snapshot.accepted}/${snapshot.promised ?? "?"} accepted` : "Snapshot recorded"}
                      {snapshot?.confirmedOutcomes?.revenueMinor != null
                        ? ` · ${money(snapshot.confirmedOutcomes.revenueMinor)}`
                        : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Input
                className="min-w-48 flex-1 text-xs"
                placeholder="Handover note for client summary sign-off"
                value={signOffNote}
                onChange={(e) => setSignOffNote(e.target.value)}
              />
              <Button
                size="sm"
                onClick={() => {
                  const note =
                    signOffNote.trim() ||
                    `${commitments[0]?.accepted ?? 0}/${commitments[0]?.promised ?? 0} creatives accepted; receipts verified.`;
                  const snapshot = summarySnapshot(
                    commitments,
                    items.map((item) => ({
                      title: item.title,
                      version: item.version,
                      status: item.status,
                    })),
                    receipts,
                    {
                      confirmed: summary.confirmed.length,
                      inferred: summary.inferred.length,
                      unattributed: summary.unattributed.length,
                      refunds: summary.counts.refunds,
                    },
                    summary.confirmedRevenueMinor,
                    currentPeriod,
                  );
                  if (signOffClientReport(currentPeriod, note, snapshot)) {
                    toast.success(`Client summary signed off for ${currentPeriod}.`);
                    setSignOffNote("");
                  }
                }}
              >
                Sign off client summary
              </Button>
            </div>
          )}
        </section>
      )}

      <section className="lab-glass-card space-y-3" aria-label="Level 2 Publication Evidence">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
              Level 2 · Publication & delivery evidence
            </span>
            <h3 className="text-sm font-semibold text-foreground">
              Receipts & dispatch breakdown
            </h3>
          </div>
          <LabPill tone={failed.length || unknown.length ? "warning" : "success"}>
            Delivery rate: {deliveryRateLabel}
          </LabPill>
        </div>
        <p className="text-xs text-muted-foreground">
          Provider receipts and publication status stay available here even if platform analytics
          insights are disconnected.
        </p>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <LabStatCard
            label="Published / delivered"
            value={events.length ? `${sent.length} / ${events.length}` : "0 / 0"}
            hint={`${summary.counts.delivered} delivered · ${receipts.length} receipt${receipts.length === 1 ? "" : "s"} recorded`}
          />
          <LabStatCard
            label="Failed"
            value={String(failed.length)}
            hint={failed.length ? "Retry per destination" : "No failures"}
          />
          <LabStatCard
            label="Unknown / held"
            value={`${unknown.length} / ${held.length}`}
            hint={unknown.length ? "Reconcile before retry" : "No reconciliation pending"}
          />
          <LabStatCard
            label="Delivery cost"
            value={events.length ? money(summary.spendMinor) : "—"}
            hint={
              summary.spendMinor && summary.confirmedRevenueMinor
                ? `Confirmed return ${(summary.confirmedRevenueMinor / summary.spendMinor).toFixed(2)}×`
                : "No spend recorded"
            }
          />
        </div>
        {receipts.length > 0 && (
          <div className="space-y-1.5 rounded-lg border bg-secondary/15 p-3 text-xs">
            <strong className="text-foreground">
              Verified publication receipts ({receipts.length})
            </strong>
            <div className="divide-y">
              {receipts.slice(0, 8).map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span>
                    <strong className="text-foreground">
                      {s.deliverables.find((d) => d.id === r.deliverableId)?.title ?? "Content"}
                    </strong>{" "}
                    · {r.destination}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {r.providerRef} · {formatZonedDateTime(r.at, zone)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="lab-glass-card space-y-3" aria-label="Level 3 Outcomes">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
              Level 3 · Content & campaign outcomes
            </span>
            <h3 className="text-sm font-semibold text-foreground">
              Platform insights, clicks, and confirmed conversions
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">
              Insights refreshed: {formatZonedDateTime(insightsRefreshedAt, zone, { timeStyle: "medium" })}
            </span>
            {(!insightsDisconnected || isLiveMode) && (
              <Button
                size="sm"
                variant="outline"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    await refreshInsights(insightFilter);
                  } finally {
                    setRefreshing(false);
                  }
                }}
              >
                {refreshing ? "Refreshing..." : "Refresh"}
              </Button>
            )}
            {!isLiveMode && labMode && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setInsightsDisconnected(!insightsDisconnected)}
              >
                {insightsDisconnected ? "Reconnect insights" : "Simulate insights disconnected"}
              </Button>
            )}
            {!isLiveMode && !labMode && insightsDisconnected && (
              <Button size="sm" variant="outline" onClick={() => setInsightsDisconnected(false)}>
                Reconnect insights
              </Button>
            )}
          </div>
        </div>

        {insightsDisconnected && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            <strong>Platform insights disconnected:</strong> Reach and platform engagement metrics
            are shown as <strong>Unknown</strong> (never replaced with 0). Level 2 publication
            receipts above remain verified.
          </div>
        )}
        {isLiveMode && (
          <div
            className="space-y-2 rounded-lg border bg-secondary/15 p-3 text-xs"
            aria-label="Live reconciled insights"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-foreground">Reconciled delivery &amp; outcomes</strong>
              {liveInsightsRaw && (
                <span className="text-muted-foreground">
                  {liveInsightsRaw.availability === "available"
                    ? "Available"
                    : "Unavailable"}
                  {" · "}
                  {liveInsightsRaw.stale ? "Stale (held or uncertain work)" : "Current"}
                  {" · "}
                  {liveInsightsRaw.period.from.slice(0, 10)} →{" "}
                  {liveInsightsRaw.period.to.slice(0, 10)}{" "}
                  {liveInsightsRaw.period.timezone}
                </span>
              )}
            </div>
            {liveInsightsRaw ? (
              <>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Accepted</span>
                    <strong>{liveInsightsRaw.totals.accepted}</strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Confirmed delivery</span>
                    <strong>{liveInsightsRaw.totals.confirmedDelivery}</strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Failed · Held · Unknown</span>
                    <strong>
                      {liveInsightsRaw.totals.failed} · {liveInsightsRaw.totals.held} ·{" "}
                      {liveInsightsRaw.totals.unknown}
                    </strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Confirmed revenue</span>
                    <strong>{money(liveInsightsRaw.totals.confirmedRevenueMinor)}</strong>
                    <span className="block text-muted-foreground">
                      Inferred {money(liveInsightsRaw.totals.inferredRevenueMinor)} excluded
                    </span>
                  </div>
                </div>
                {liveInsightsRaw.stale && (
                  <p className="text-amber-700 dark:text-amber-300">
                    Some delivery work is held or uncertain; metrics may change after reconciliation.
                  </p>
                )}
                {liveInsightsRaw.availability === "unavailable" && (
                  <p className="text-muted-foreground">
                    No confirmed delivery or outcome records for this period.
                  </p>
                )}
              </>
            ) : livePartialErrors.some((entry) => entry.startsWith("Marketing insights")) ? (
              <p className="text-amber-700 dark:text-amber-300">
                Insights unavailable:{" "}
                {livePartialErrors.find((entry) => entry.startsWith("Marketing insights"))}
              </p>
            ) : (
              <p className="text-muted-foreground">No insights loaded for this period.</p>
            )}
          </div>
        )}

        {isOpenEnded && (
          <div className="grid gap-3 rounded-lg border bg-secondary/15 p-3 text-xs sm:grid-cols-2">
            <div>
              <strong className="text-foreground">Current period</strong>
              <p className="mt-1 text-muted-foreground">
                {metric}:{" "}
                <strong className="text-foreground">
                  {insightsDisconnected && summary.objective.key === "announcement"
                    ? "Unknown (insights disconnected)"
                    : actual ?? "Unknown"}
                </strong>
              </p>
            </div>
            <div>
              <strong className="text-foreground">Previous comparable period</strong>
              <p className="mt-1 text-muted-foreground">
                <strong className="text-foreground">
                  {hasPriorData
                    ? `${summary.comparison.previous} ${metric.toLowerCase()}${summary.comparison.deltaPercent != null ? ` (${summary.comparison.deltaPercent >= 0 ? "+" : ""}${summary.comparison.deltaPercent}%)` : ""}`
                    : "No prior comparable data"}
                </strong>
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <LabStatCard
            label="Platform reach"
            value={summary.reach == null ? "Unknown" : String(summary.reach)}
            hint={summary.reach == null ? "Insights disconnected" : "Estimated reach for completed deliveries"}
          />
          <LabStatCard
            label="Clicks & replies"
            value={`${summary.counts.clicks} / ${summary.counts.replies}`}
            hint={`Inferred engagement · ${summary.inferred.length} inferred outcomes`}
          />
          <LabStatCard
            label="Confirmed conversions"
            value={String(summary.counts.bookings + summary.counts.purchases)}
            hint={`${summary.counts.bookings} bookings · ${summary.counts.purchases} orders · ${summary.counts.leads} qualified leads`}
          />
          <LabStatCard
            label="Confirmed revenue"
            value={
              summary.confirmedRevenueMinor
                ? money(summary.confirmedRevenueMinor)
                : "—"
            }
            hint={
              summary.counts.refunds
                ? `${summary.counts.refunds} refund${summary.counts.refunds === 1 ? "" : "s"} · ${money(summary.refundedMinor)} refunded`
                : "No refunds recorded"
            }
          />
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Outcome reconciliation</h4>
          <div
            className="grid gap-2 rounded-lg border p-3 text-xs sm:grid-cols-2 xl:grid-cols-4"
            aria-label="Outcome reconciliation"
          >
          <div>
            <strong>Confirmed</strong>
            <p className="text-muted-foreground">
              {summary.confirmed.length} outcomes · {summary.counts.purchases} orders ·{" "}
              {summary.counts.bookings} bookings · {summary.counts.leads} leads
            </p>
          </div>
          <div>
            <strong>Inferred</strong>
            <p className="text-muted-foreground">
              {summary.inferred.length} engagement outcomes (clicks and replies)
            </p>
          </div>
          <div>
            <strong>Unattributed</strong>
            <p className="text-muted-foreground">
              {summary.unattributed.length} outcomes outside the 7-day delivery window
            </p>
          </div>
          <div>
            <strong>Unavailable</strong>
            <p className="text-muted-foreground">
              {[
                insightsDisconnected
                  ? "Platform reach and insights unavailable (disconnected)"
                  : "",
                summary.objective.unknownReason ?? "",
              ]
                .filter(Boolean)
                .join(" · ") || "None recorded"}
            </p>
          </div>
          </div>
        </div>

        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-foreground">Content performance breakdown</h4>
            <div className="flex flex-wrap gap-1">
              {summary.channels.map((row) => (
                <Button
                  key={row.channel}
                  size="sm"
                  variant={channel === row.channel ? "default" : "outline"}
                  onClick={() => {
                    const next = channel === row.channel ? "" : row.channel;
                    setChannel(next);
                    syncParams({ channel: next || undefined });
                  }}
                >
                  {CHANNEL_META[row.channel].shortLabel} · {row.delivered}/{row.attempts}
                </Button>
              ))}
            </div>
          </div>
          {!rows.length && (
            <p className="text-xs text-muted-foreground">No content activity in this period.</p>
          )}
          {rows.map((r) => (
            <Button
              key={r.id}
              type="button"
              variant="ghost"
              className="flex h-auto w-full flex-wrap items-start justify-between gap-2 whitespace-normal rounded-none border-t bg-transparent px-0 py-2.5 text-left text-sm font-normal hover:bg-transparent hover:text-inherit"
              onClick={() => {
                const next = selected === r.id ? "" : r.id;
                setSelected(next);
                syncParams({ deliverableId: next || undefined });
              }}
            >
              <span>
                {r.title}
                <small className="block text-muted-foreground">{r.channel}</small>
              </span>
              <span className="text-xs">
                {r.delivered}/{r.attempts} delivered · {r.purchases} orders · {r.bookings} bookings ·{" "}
                {r.confirmedConversions} confirmed
              </span>
            </Button>
          ))}
          <p className="text-xs text-muted-foreground">
            {summary.counts.leads} qualified leads · Cost per lead{" "}
            {summary.costPerLeadMinor != null ? money(summary.costPerLeadMinor) : "Unknown"} · Cost
            per booking{" "}
            {summary.costPerBookingMinor != null ? money(summary.costPerBookingMinor) : "Unknown"} ·
            Clicks are reported separately from confirmed bookings and orders.
          </p>
          {summary.accounts.length > 0 && (
            <div className="rounded-lg border p-2.5 text-xs">
              <strong>Accounts</strong>
              {summary.accounts.map((row) => (
                <Button
                  key={row.account}
                  type="button"
                  variant="ghost"
                  className="mt-1 flex h-auto w-full flex-wrap items-start justify-between gap-2 whitespace-normal rounded-none border-t bg-transparent px-0 pb-0 pt-1 text-left text-xs font-normal hover:bg-transparent hover:text-inherit"
                  onClick={() => {
                    const next = account === row.account ? "" : row.account;
                    setAccount(next);
                    syncParams({ account: next || undefined });
                  }}
                >
                  <span>{row.account}</span>
                  <span className="text-muted-foreground">
                    {row.delivered}/{row.attempts} delivered · {row.outcomes} outcomes ·{" "}
                    {money(row.revenueMinor)}
                  </span>
                </Button>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="lab-glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Outcome history</h2>
            <p className="text-xs text-muted-foreground">
              Seven days from delivery or publication. Confirmed and inferred outcomes are separated,
              with unattributed events kept visible.
            </p>
          </div>
          <Select
            value={outcomeFilter}
            onValueChange={(value) => setOutcomeFilter(value as typeof outcomeFilter)}
          >
            <SelectTrigger className="h-8 text-xs" aria-label="Outcome attribution filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All outcomes</SelectItem>
              <SelectItem value="confirmed">Confirmed</SelectItem>
              <SelectItem value="inferred">Inferred</SelectItem>
              <SelectItem value="unattributed">Unattributed</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {!outcomes.length && <p className="text-sm text-muted-foreground">No outcomes yet</p>}
        {outcomes
          .filter((o) => !effectiveClientSafe || o.match === "Confirmed")
          .filter((o) => outcomeFilter === "all" || o.match.toLowerCase() === outcomeFilter)
          .map((o) => {
            const order = s.orders.find((entry) => entry.outcomeId === o.id);
            const linkedHref = !isAgency
              ? o.kind === "purchase"
                ? `/growth/sales?order=${order?.id ?? `order_${o.id}`}`
                : o.kind === "booking"
                  ? `/growth/bookings?outcome=${o.id}`
                  : o.kind === "reply"
                    ? `/growth/inbox?conversation=reply_${o.id}`
                    : o.kind === "lead"
                      ? `/growth/contacts?contact=${o.contactId}`
                      : undefined
              : undefined;
            return (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"
              >
                <div>
                  <strong>
                    {o.kind} ·{" "}
                    {s.delivery.contacts.find((c) => c.id === o.contactId)?.name ?? "Removed contact"}
                  </strong>
                  <p>
                    {o.reference} {o.note} · {o.match}
                    {o.refunded ? " · Refunded" : ""}
                  </p>
                  <small className="text-muted-foreground">
                    {formatZonedDateTime(o.at, zone)} · {o.deliverableTitle}
                  </small>
                </div>
                {linkedHref && o.kind !== "click" && (
                  <Link className="underline" to={linkedHref}>
                    View record
                  </Link>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
