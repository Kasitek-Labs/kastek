import * as React from "react";
import {
  ArrowUpRight,
  CalendarDays,
  Download,
  Layers,
  Megaphone,
  Send,
  TrendingUp,
} from "@/shared/icons";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatCard,
  LabStatGrid,
} from "@/shared/components/lab-page";
import { CAMPAIGN_STATUS_META, CHANNEL_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { ChannelFormatIcon } from "./shared-composer";
import type { ChannelFormat, MarketingWorkspaceContext } from "./marketing-types";

const SERIES_BY_TAB: Record<"all" | "campaigns" | "content", { label: string; series: number[] }> =
  {
    all: {
      label: "Attributed conversions (Campaigns + Content)",
      series: [24, 28, 31, 29, 34, 40, 38, 42, 46, 51, 49, 58, 64, 71, 69, 78, 88, 102, 118, 134],
    },
    campaigns: {
      label: "Campaign revenue index (Ads · Email · WhatsApp)",
      series: [12, 14, 18, 16, 22, 26, 24, 30, 38, 45, 52, 60, 74, 86, 95, 112, 128, 146, 162, 184],
    },
    content: {
      label: "Always-on organic reach & newsletter clicks",
      series: [42, 45, 44, 48, 50, 53, 52, 56, 59, 61, 60, 64, 66, 68, 70, 73, 75, 74, 79, 82],
    },
  };

const CHANNEL_BREAKDOWN: {
  format: ChannelFormat;
  spend: string;
  reach: string;
  conversions: number;
  efficiency: string;
}[] = [
  {
    format: "whatsapp",
    spend: "R3,400",
    reach: "4,560 delivered",
    conversions: 312,
    efficiency: "98.4% delivery",
  },
  {
    format: "email",
    spend: "Included",
    reach: "19,740 opens",
    conversions: 284,
    efficiency: "44.8% open rate",
  },
  {
    format: "ad",
    spend: "R35,000",
    reach: "148k impressions",
    conversions: 418,
    efficiency: "4.8x ROAS",
  },
  {
    format: "social",
    spend: "Organic",
    reach: "62.4k reach",
    conversions: 126,
    efficiency: "5.4% eng. rate",
  },
  {
    format: "blog",
    spend: "Organic",
    reach: "9.8k sessions",
    conversions: 94,
    efficiency: "3m 42s avg read",
  },
];

function TrendChart({ series }: { series: number[] }) {
  const width = 760;
  const height = 210;
  const padding = { left: 42, right: 16, top: 16, bottom: 24 };
  const max = Math.max(1, ...series);
  const x = (index: number) =>
    padding.left +
    (index / Math.max(series.length - 1, 1)) * (width - padding.left - padding.right);
  const y = (value: number) =>
    padding.top + (1 - value / max) * (height - padding.top - padding.bottom);
  const points = series.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const area = `${padding.left},${height - padding.bottom} ${points} ${width - padding.right},${height - padding.bottom}`;

  return (
    <div className="lab-panel-body">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="lab-chart-svg"
        role="img"
        aria-label="Marketing performance trend"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => (
          <g key={step}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={y(step * max)}
              y2={y(step * max)}
              stroke="var(--line)"
              strokeDasharray="3 4"
            />
            <text x="0" y={y(step * max) + 4} fontSize="10" fill="var(--ink-3)">
              {Math.round(step * max)}
            </text>
          </g>
        ))}
        <polygon points={area} fill="var(--brand-soft)" opacity="0.8" />
        <polyline
          points={points}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex justify-between pl-10 text-[10px] text-muted-foreground">
        <span>Period start</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function MarketingAnalyticsView({ context }: { context: MarketingWorkspaceContext }) {
  const { campaigns, deliverables, setActiveCampaignId } = useMarketingStore();
  const [days, setDays] = React.useState("30");
  const [scope, setScope] = React.useState<"all" | "campaigns" | "content">("all");

  const activeSeries =
    days === "7" ? SERIES_BY_TAB[scope].series.slice(-7) : SERIES_BY_TAB[scope].series;
  const alwaysOnCount = deliverables.filter((d) => d.campaignId === null).length;

  return (
    <LabPageLayout>
      <LabPage
        title="Analytics"
        description={
          context.product === "agency"
            ? `${context.workspaceName} · Unified campaign ROI and always-on content performance`
            : "Unified performance across multi-channel Campaigns and always-on Content."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="h-9 w-40" aria-label="Analytics date range">
                <CalendarDays className="size-4" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
                <SelectItem value="90">Last 90 days</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={() => toast.success("Marketing report exported — demo only.")}
            >
              <Download className="size-4" />
              Export
            </Button>
          </div>
        }
      >
        <nav className="lab-content-nav" aria-label="Analytics scope">
          {(
            [
              { key: "all", label: "All Marketing" },
              { key: "campaigns", label: "Campaigns" },
              { key: "content", label: "Always-on Content" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setScope(tab.key)}
              className={scope === tab.key ? "is-active" : ""}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <LabStatGrid>
          <LabStatCard
            label="Campaign revenue"
            value="R238,400"
            hint="Last completed · R480k BFCM target"
            icon={TrendingUp}
            href={context.campaignsHref}
          />
          <LabStatCard
            label="Blended ROAS"
            value="5.1x"
            hint="Across Meta, Google & owned sends"
            icon={Megaphone}
          />
          <LabStatCard
            label="WhatsApp delivery"
            value="98.4%"
            hint="Approved template broadcasts"
            icon={Send}
            href={context.templatesHref}
          />
          <LabStatCard
            label="Always-on content"
            value={`${alwaysOnCount} pieces`}
            hint="62.4k organic reach · 44.8% opens"
            icon={Layers}
            href={context.contentHref}
          />
        </LabStatGrid>

        <section className="lab-panel">
          <header className="lab-panel-header">
            <h2>{SERIES_BY_TAB[scope].label}</h2>
            <LabPill tone="info">Last {days} days</LabPill>
          </header>
          <TrendChart series={activeSeries} />
        </section>

        <div className="lab-section-grid lg:grid-cols-2">
          {/* Campaign rollup */}
          <section className="lab-panel">
            <header className="lab-panel-header">
              <h2>Campaigns rollup</h2>
              <Link
                to={context.campaignsHref}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Open Campaigns →
              </Link>
            </header>
            <div className="divide-y px-4 pb-2">
              {campaigns.map((camp) => {
                const statusMeta = CAMPAIGN_STATUS_META[camp.status];
                const metricText = camp.results
                  ? `${camp.results.revenue} (${camp.results.roas})`
                  : camp.liveStats
                    ? `${camp.liveStats.primaryMetricValue} · ${camp.liveStats.primaryMetricLabel.replace(" (30d)", "")}`
                    : camp.brief.targetRevenue;
                return (
                  <div
                    key={camp.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-[13px]"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`${context.campaignsHref}/${camp.id}`}
                        onClick={() => setActiveCampaignId(camp.id)}
                        className="inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {camp.name}
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                      <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                        {camp.dateRange} · {camp.brief.budgetTotal}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 tabular-nums">
                      <span className="font-semibold text-foreground">{metricText}</span>
                      <span className="lab-status-dot" data-tone={statusMeta.tone}>
                        {statusMeta.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Channel breakdown */}
          <section className="lab-panel">
            <header className="lab-panel-header">
              <h2>Channel performance</h2>
              <span className="text-xs font-medium text-muted-foreground">Attribution</span>
            </header>
            <div className="divide-y px-4 pb-2">
              {CHANNEL_BREAKDOWN.map((row) => (
                <div
                  key={row.format}
                  className="flex items-center justify-between gap-3 py-3 text-[13px]"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded-md bg-muted/70 p-1.5 text-foreground/80">
                      <ChannelFormatIcon format={row.format} className="size-3.5" />
                    </span>
                    <div>
                      <div className="font-semibold text-foreground">
                        {CHANNEL_META[row.format].label}
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {row.reach} · Spend: {row.spend}
                      </div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-semibold text-foreground">{row.conversions} conv.</div>
                    <div className="text-xs font-medium text-muted-foreground">
                      {row.efficiency}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
