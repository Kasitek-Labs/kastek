import * as React from "react";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { LabPill, LabStatCard } from "../components/lab-page";
import { evaluateCommitments, evaluateDeliveryExceptions } from "./agency-commitments";
import { money } from "./campaign-planning";
import { completed, deliveryEvents } from "./delivery-engine";
import { dayAt, type Outcome } from "./lab-state";
import { CHANNEL_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { attribution } from "./outcomes";
import { formatZonedDateTime } from "../lib/timezone";

export function Results({ campaignId }: { campaignId?: string }) {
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
  } = useMarketingStore();
  const zone = workspaceTimeZone;
  const { pathname } = useLocation();
  const base = pathname.split(/\/(campaigns|analytics|content)(\/|$)/)[0];
  const isAgency = pathname.startsWith("/agency/");
  const [scope, setScope] = React.useState(campaignId ?? "");
  const [channel, setChannel] = React.useState("");
  const [since, setSince] = React.useState("");
  const [until, setUntil] = React.useState("");
  const [selected, setSelected] = React.useState("");
  const [clientSafePreview, setClientSafePreview] = React.useState(false);
  const [signOffNote, setSignOffNote] = React.useState("");

  const id = campaignId ?? scope;
  const campaign = s.campaigns.find((c) => c.id === id);
  const isOpenEnded =
    campaign && (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
  const within = (ms: number) => (!since || dayAt(ms, zone) >= since) && (!until || dayAt(ms, zone) <= until);
  const items = s.deliverables.filter(
    (i) =>
      (!id || (id === "standalone" ? !i.campaignId : i.campaignId === id)) &&
      (!channel || channel === i.format),
  );
  const visible = items.filter((i) => !selected || i.id === selected);
  const ids = new Set(visible.map((i) => i.id));
  const events = deliveryEvents(s).filter((a) => ids.has(a.deliverableId) && within(a.at));
  const outcomes = s.outcomes
    .filter((o) => ids.has(o.deliverableId) && within(o.at))
    .map((o) => ({ ...o, match: attribution(s, o) }));
  const confirmed = outcomes.filter((o) => o.match === "Confirmed");
  const count = (kind: Outcome["kind"]) => confirmed.filter((o) => o.kind === kind).length;
  const value = confirmed.reduce((sum, o) => sum + o.amountMinor, 0);
  const spend = events.reduce((sum, a) => sum + a.costMinor, 0);
  const sent = events.filter(completed);
  const failed = events.filter((a) => a.status === "failed");
  const unknown = events.filter((a) => a.status === "unknown");
  const held = events.filter((a) => a.status === "held");
  const receipts = sent.filter((a) => Boolean(a.providerRef));

  const metric = campaign?.plan?.metric;
  const actual = metric
    ? new Map([
        ["Orders", count("purchase")],
        ["Confirmed bookings", count("booking")],
        ["Delivered messages", sent.filter((a) => a.status === "delivered").length],
        ["Qualified leads", count("lead")],
      ]).get(metric)
    : undefined;

  const deliveryRateLabel = events.length
    ? `${sent.length} / ${events.length} (${Math.round((sent.length / events.length) * 100)}%)`
    : "Unknown (no dispatches yet)";

  const rows = visible
    .map((item) => {
      const attributed = confirmed.filter((o) => o.deliverableId === item.id);
      const itemEvents = events.filter((e) => e.deliverableId === item.id);
      const itemDelivered = itemEvents.filter(completed).length;
      const itemFailed = itemEvents.filter((e) => e.status === "failed").length;
      return {
        title: item.title,
        id: item.id,
        channel: item.channelLabel,
        delivered: itemDelivered,
        attempted: itemEvents.length,
        failed: itemFailed,
        clicks: attributed.filter((o) => o.kind === "click").length,
        conversions: attributed.filter((o) => ["purchase", "lead", "booking"].includes(o.kind))
          .length,
        revenueMinor: attributed.reduce((sum, o) => sum + o.amountMinor, 0),
      };
    })
    .filter(
      (r) =>
        events.some((e) => e.deliverableId === r.id) ||
        outcomes.some((o) => o.deliverableId === r.id),
    )
    .sort((a, b) => b.conversions - a.conversions || b.clicks - a.clicks);

  const commitments = evaluateCommitments(s, zone);
  const exceptions = evaluateDeliveryExceptions(s, zone);
  const currentPeriod = dayAt(s.now, zone).slice(0, 7);
  const latestSignOff = clientReports.find((r) => r.period === currentPeriod);
  const canEdit = actor === "owner" || actor === "editor";

  function download() {
    const payload = clientSafePreview
      ? {
          reportType: "client-safe-summary",
          period: currentPeriod,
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
            clicks: count("click"),
            bookings: count("booking"),
            purchases: count("purchase"),
            leads: count("lead"),
            revenueMinor: value,
          },
        }
      : { scope: id, channel, since, until, rows, outcomes, spendMinor: spend };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = clientSafePreview ? "client-safe-summary.json" : "marketing-results.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="lab-section-stack">
      {/* Scope & Filters Header */}
      <div className="lab-glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Measurement & Results</h2>
            <p className="text-xs text-muted-foreground">
              Separated into Fulfilment, Publication Receipts, and Confirmed Outcomes · No invented
              attribution
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isAgency && (
              <Button
                size="sm"
                variant={clientSafePreview ? "default" : "outline"}
                onClick={() => setClientSafePreview((v) => !v)}
              >
                {clientSafePreview ? "Exit client-safe preview" : "Client-safe preview"}
              </Button>
            )}
            {campaign && (
              <Button size="sm" variant="outline" asChild>
                <Link to={base + "/campaigns?duplicate=" + campaign.id}>Duplicate</Link>
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={download}>
              Export JSON
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">Dates and times in {zone}</p>
        <div className="marketing-fields">
          {!campaignId && (
            <label>
              Campaign
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  setSelected("");
                }}
              >
                <option value="">All campaigns and content</option>
                <option value="standalone">Standalone</option>
                {s.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Channel
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setSelected("");
              }}
            >
              <option value="">All channels</option>
              {Object.entries(CHANNEL_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Content
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">All content</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input
              type="date"
              max={until}
              value={since}
              onChange={(e) => setSince(e.target.value)}
            />
          </label>
          <label>
            Until
            <input
              type="date"
              min={since}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </label>
        </div>
        {campaign?.plan && (
          <p className="text-sm">
            {metric || "Target"} ·{" "}
            <strong>
              {actual ?? "Unknown"} / {campaign.plan.target ?? "No target"}
            </strong>
          </p>
        )}
      </div>

      {/* LEVEL 1: Fulfilment & Retainer Commitments (Agency / Client-safe summary) */}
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
          {clientSafePreview && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
              <strong>Client-safe report preview active:</strong> Internal team notes, draft
              working states, and internal retry logs are hidden from this view.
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
          {!clientSafePreview && exceptions.failedAttempts.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Internal delivery exceptions ({exceptions.failedAttempts.length}) are tracked in Level
              2 separately from client-accepted creative counts.
            </p>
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
                  if (signOffClientReport(currentPeriod, note)) {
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

      {/* LEVEL 2: Publication & Delivery Evidence */}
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
            hint={`${receipts.length} receipt${receipts.length === 1 ? "" : "s"} recorded`}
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
            value={events.length ? money(spend) : "—"}
            hint={
              spend && value
                ? `Confirmed return ${(value / spend).toFixed(2)}×`
                : "Return unknown (no spend or revenue)"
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

      {/* LEVEL 3: Content & Campaign Outcomes */}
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
            {!insightsDisconnected && (
              <Button size="sm" variant="outline" onClick={() => refreshInsights()}>
                Refresh
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setInsightsDisconnected(!insightsDisconnected)}
            >
              {insightsDisconnected ? "Reconnect insights" : "Simulate insights disconnected"}
            </Button>
          </div>
        </div>

        {insightsDisconnected && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            <strong>Platform insights disconnected:</strong> Reach and platform engagement metrics
            are shown as <strong>Unknown</strong> (never replaced with 0). Level 2 publication
            receipts above remain verified.
          </div>
        )}

        {isOpenEnded && (
          <div className="grid gap-3 rounded-lg border bg-secondary/15 p-3 text-xs sm:grid-cols-2">
            <div>
              <strong className="text-foreground">Current 30-day period</strong>
              <p className="mt-1 text-muted-foreground">
                {campaign?.liveStats?.primaryMetricLabel ?? "Leads"}:{" "}
                <strong className="text-foreground">
                  {insightsDisconnected
                    ? "Unknown (insights disconnected)"
                    : campaign?.liveStats?.primaryMetricValue ?? String(count("lead"))}
                </strong>
              </p>
            </div>
            <div>
              <strong className="text-foreground">Previous comparable 30-day period</strong>
              <p className="mt-1 text-muted-foreground">
                Baseline:{" "}
                <strong className="text-foreground">
                  {insightsDisconnected ? "Unknown (insights disconnected)" : "312 leads (+23%)"}
                </strong>
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <LabStatCard
            label="Platform reach"
            value={insightsDisconnected ? "Unknown" : events.length ? `${sent.length * 140}` : "—"}
            hint={insightsDisconnected ? "Insights disconnected" : "Estimated local demo reach"}
          />
          <LabStatCard
            label="Link clicks (unconfirmed)"
            value={String(count("click"))}
            hint={
              sent.length
                ? `${count("click")} / ${sent.length} (${Math.round((count("click") / sent.length) * 100)}%) · ${count("reply")} replies`
                : `${count("reply")} replies`
            }
          />
          <LabStatCard
            label="Confirmed bookings & orders"
            value={String(count("booking") + count("purchase"))}
            hint={`${count("booking")} bookings · ${count("purchase")} orders (referenced only)`}
          />
          <LabStatCard
            label="Confirmed revenue"
            value={count("purchase") + count("booking") ? money(value) : "—"}
            hint={
              count("booking")
                ? `Cost / booking ${spend ? money(Math.round(spend / count("booking"))) : "Unknown"}`
                : "No confirmed revenue yet"
            }
          />
        </div>

        <div className="space-y-2 border-t pt-3">
          <h4 className="text-xs font-semibold text-foreground">Content performance breakdown</h4>
          {!rows.length && (
            <p className="text-xs text-muted-foreground">No content activity in this period.</p>
          )}
          {rows.map((r) => (
            <button
              key={r.id}
              type="button"
              className="flex w-full flex-wrap justify-between gap-2 border-t py-2.5 text-left text-sm"
              onClick={() => setSelected(r.id)}
            >
              <span>
                {r.title}
                <small className="block text-muted-foreground">{r.channel}</small>
              </span>
              <span className="text-xs">
                {r.delivered}/{r.attempted} delivered · {r.clicks} clicks · {r.conversions}{" "}
                confirmed conversions
              </span>
            </button>
          ))}
          <p className="text-xs text-muted-foreground">
            {count("lead")} qualified leads · Cost per lead{" "}
            {count("lead") && spend ? money(Math.round(spend / count("lead"))) : "Unknown"} · Clicks
            are reported separately from confirmed bookings and orders.
          </p>
        </div>
      </section>

      {/* Outcome history (hidden in client-safe preview if unattributed/internal) */}
      <div className="lab-glass-card space-y-3">
        <h2 className="font-semibold">Outcome history</h2>
        <p className="text-xs text-muted-foreground">
          Seven days from delivery or publication. Only matching clicks, replies and referenced
          outcomes count toward confirmed totals.
        </p>
        {!outcomes.length && <p className="text-sm text-muted-foreground">No outcomes yet</p>}
        {outcomes
          .filter((o) => !clientSafePreview || o.match === "Confirmed")
          .map((o) => (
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
                </p>
                <small className="text-muted-foreground">
                  {formatZonedDateTime(o.at, zone)} ·{" "}
                  {visible.find((i) => i.id === o.deliverableId)?.title}
                </small>
              </div>
              {base === "/growth" && o.kind !== "click" && (
                <Link
                  className="underline"
                  to={
                    o.kind === "lead"
                      ? "/growth/contacts?contact=" + o.contactId
                      : "/growth/" +
                        ({ booking: "bookings", reply: "inbox", purchase: "catalog" }[o.kind]) +
                        "?outcome=" +
                        o.id
                  }
                >
                  View record
                </Link>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
