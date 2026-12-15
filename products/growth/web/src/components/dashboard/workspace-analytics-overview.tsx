import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Cable, FileText, MessageCircle, Send, Users } from "@/components/ui/interface-icons";
import { AnalyticsCoverageBadge, AnalyticsFreshnessBadge } from "@/components/analytics/analytics-feedback";
import { createAnalyticsDateRange, fetchAnalyticsCatalog, fetchAnalyticsReport, hasObservedAnalyticsData, latestObservedAnalyticsValue, type AnalyticsReport } from "@/lib/analytics";
import { OverviewScreen } from "@kasitek-labs/ui/screens/overview";
import { Page, PageLayout } from "@kasitek-labs/ui/page";
import "@kasitek-labs/ui/page.css";
import "@kasitek-labs/ui/screens/overview.css";

const OVERVIEW_METRIC_SET = "overview.summary@1";
const highlightConfig = [
  { key: "conversation.messages.received@1", label: "Messages received", href: "/inbox", icon: MessageCircle },
  { key: "campaign.recipients.delivered@1", label: "Campaign deliveries", href: "/campaigns", icon: Send },
  { key: "connection.health_checks@1", label: "Connection health checks", href: "/connections", icon: Cable },
] as const;
const chartConfig = [
  ...highlightConfig,
  { key: "campaign.delivery_rate@1", label: "Campaign delivery rate" },
  { key: "conversation.response_time_ms@1", label: "Conversation response time" },
] as const;

export type OverviewSummary = {
  recentCampaigns: { id: string; name: string; status: string; deliveredCount: number; totalRecipients: number; templateName: string; connectionLabel: string | null }[];
  activeCampaigns: number;
  templateStatusMap: Record<string, number>;
  connections: { id: string; phoneDisplayNumber: string | null; phoneNumberId: string; currentQualityRating: string }[];
  contactsAggregate?: { total: number };
  campaignStatusMap?: Record<string, number>;
  topChannels?: { channel: string; count: number }[];
  attention?: { unreadConversations: number; socialAttention: number; connectionAttention: number; campaignFailures: number };
};

/**
 * Production Growth overview: real analytics/report fetching preserved,
 * rendering delegated to the shared @kasitek-labs/ui OverviewScreen that
 * the Labs also use (mock adapter there, real adapter here).
 */
export function WorkspaceAnalyticsOverview({ summary }: { summary?: OverviewSummary }) {
  const navigate = useNavigate();
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [days, setDays] = useState("30");
  const [retry, setRetry] = useState(0);
  const load = useCallback(async (cancelled: () => boolean) => {
    setLoading(true); setError(null);
    try {
      const catalog = await fetchAnalyticsCatalog();
      const next = await fetchAnalyticsReport({ ...createAnalyticsDateRange({ days: Number(days), timezone: catalog.timezone }), interval: "day", metric_set: OVERVIEW_METRIC_SET, include_descendants: false });
      if (!cancelled()) setReport(next);
    } catch (cause) { if (!cancelled()) setError(cause instanceof Error ? cause : new Error("Unable to load overview analytics")); }
    finally { if (!cancelled()) setLoading(false); }
  }, [days]);
  useEffect(() => { let cancelled = false; void load(() => cancelled); return () => { cancelled = true; }; }, [load, retry]);

  const results = new Map((report?.metrics ?? []).map((metric) => [`${metric.key}@${metric.version}`, metric]));
  const highlightKinds = ["line", "dots", "bars"] as const;
  const highlights = highlightConfig
    .filter((config) => summary || hasObservedAnalyticsData(results.get(config.key) ?? { series: [] }))
    .map((config, index) => {
      const metric = results.get(config.key);
      const value = metric ? latestObservedAnalyticsValue(metric) : null;
      return {
        label: config.label,
        value: value === null ? "—" : formatMetricValue(value, metric!.unit),
        delta: value === null ? "No reported data" : "Latest reported period",
        kind: highlightKinds[index] ?? "line",
        href: config.href,
      };
    });

  const activityOptions = chartConfig.map((config) => {
    const metric = results.get(config.key);
    return {
      key: config.key,
      label: config.label,
      format: (metric?.unit === "percent" ? "percent" : "count") as "percent" | "count",
      series: (metric?.series ?? []).map((point) => point.value),
    };
  });
  const selectedMetric = results.get(chartConfig[0].key) ?? [...results.values()][0];
  const activityState = loading ? "loading" : error ? "error" : selectedMetric && hasObservedAnalyticsData(selectedMetric) ? "ready" : "empty";

  const activityFooter = selectedMetric && hasObservedAnalyticsData(selectedMetric) ? (
    <details className="mt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer">View data</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <AnalyticsCoverageBadge coverage={selectedMetric.coverage} />
        <AnalyticsFreshnessBadge freshness={selectedMetric.freshness} />
      </div>
      <table className="mt-2 w-full text-left">
        <thead><tr><th>Date</th><th>Value</th></tr></thead>
        <tbody>{selectedMetric.series.map((point, index) => (
          <tr key={index}>
            <td className="py-1">{new Date(point.bucket_start).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: report?.timezone })}</td>
            <td>{point.value === null ? "—" : formatMetricValue(point.value, selectedMetric.unit)}</td>
          </tr>
        ))}</tbody>
      </table>
    </details>
  ) : undefined;

  const screen = (
    <OverviewScreen
      days={days}
      onDaysChange={setDays}
      onNavigateItem={(href) => navigate(href)}
      highlights={highlights}
      activityOptions={activityOptions}
      activityState={activityState}
      onRetryActivity={() => setRetry((value) => value + 1)}
      activityFooter={activityFooter}
      reportHref="/analytics"
      attention={
        summary?.attention
          ? [
              { icon: <MessageCircle className="size-4" />, title: "Unread conversations", count: summary.attention.unreadConversations, href: "/inbox", action: "Open inbox" },
              { icon: <FileText className="size-4" />, title: "Posts needing attention", count: summary.attention.socialAttention, href: "/content", action: "Review" },
              { icon: <Cable className="size-4" />, title: "Connection issues", count: summary.attention.connectionAttention, href: "/connections", action: "Review" },
              { icon: <Send className="size-4" />, title: "Campaigns with failures", count: summary.attention.campaignFailures, href: "/campaigns", action: "Review" },
            ]
          : undefined
      }
      stats={
        summary
          ? [
              { label: "Active campaigns", value: summary.activeCampaigns, href: "/campaigns" },
              { label: "Approved templates", value: summary.templateStatusMap.APPROVED || 0, href: "/templates" },
              { label: "Connected WhatsApp numbers", value: summary.connections.length, href: "/connections" },
              ...(summary.contactsAggregate ? [{ label: "Contacts", value: summary.contactsAggregate.total, href: "/contacts" }] : []),
            ]
          : undefined
      }
      channels={
        summary?.topChannels?.length
          ? (() => {
              const max = Math.max(1, ...summary.topChannels.map((c) => c.count));
              const labels: Record<string, string> = { whatsapp: "WhatsApp", x: "X" };
              return summary.topChannels.map((c) => ({
                label: labels[c.channel] ?? c.channel.charAt(0).toUpperCase() + c.channel.slice(1),
                value: c.count.toLocaleString(),
                pct: Math.round((c.count / max) * 100),
              }));
            })()
          : undefined
      }
      mix={
        summary
          ? [
              { label: "Ongoing", value: Number(summary.campaignStatusMap?.SENDING ?? 0), color: "var(--brand)" },
              { label: "Scheduled", value: Number(summary.campaignStatusMap?.SCHEDULED ?? 0), color: "#8b5cf6" },
              { label: "Planning", value: Number(summary.campaignStatusMap?.DRAFT ?? 0), color: "#14b8a6" },
              { label: "Completed", value: Number(summary.campaignStatusMap?.COMPLETED ?? 0), color: "#c2902f" },
              { label: "Paused", value: Number(summary.campaignStatusMap?.PAUSED ?? 0), color: "#94a3b8" },
            ]
          : undefined
      }
      campaigns={
        summary
          ? summary.recentCampaigns.map((campaign) => ({
              id: campaign.id,
              name: campaign.name,
              template: campaign.templateName,
              deliveredLabel: `${campaign.deliveredCount.toLocaleString()} / ${campaign.totalRecipients.toLocaleString()}`,
              statusLabel: campaign.status.replaceAll("_", " ").toLowerCase(),
            }))
          : undefined
      }
      campaignsHref={summary ? "/campaigns" : undefined}
      campaignHref={(id) => `/campaigns/${encodeURIComponent(id)}`}
      quickActions={
        summary
          ? [
              { label: "Inbox", icon: <MessageCircle className="size-5" />, href: "/inbox" },
              { label: "Create post", icon: <FileText className="size-5" />, href: "/content" },
              { label: "Contacts", icon: <Users className="size-5" />, href: "/contacts" },
              { label: "New campaign", icon: <Send className="size-5" />, href: "/campaigns/create" },
            ]
          : undefined
      }
    />
  );

  if (!summary) return screen;
  return (
    <PageLayout>
      <Page title="Overview">{screen}</Page>
    </PageLayout>
  );
}

function formatMetricValue(value: number, unit: string) { if (unit === "USD") return `$${value.toLocaleString(undefined, { maximumFractionDigits: 4 })}`; if (unit === "milliseconds") return `${value.toLocaleString(undefined, { maximumFractionDigits: 0 })} ms`; if (unit === "percent") return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`; return value.toLocaleString(undefined, { maximumFractionDigits: unit === "count" || unit === "tokens" ? 0 : 2 }); }
