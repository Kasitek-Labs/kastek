import * as React from "react";
import {
  ArrowUpRight,
  Cable,
  CalendarDays,
  FileText,
  MessageCircle,
  Send,
} from "@/shared/icons";
import { Link } from "react-router";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import {
  LabPage,
  LabPageLayout,
} from "@/shared/components/lab-page";
import { formatNumber } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  growthAgentFeatures,
  growthConnections,
  growthPosts,
  growthTemplates,
  overviewActivitySeries,
} from "../../data/growth-data";

const activityOptions = [
  {
    key: "messages",
    label: "Messages received",
    series: overviewActivitySeries.messages,
    format: "count",
  },
  {
    key: "deliveries",
    label: "Campaign deliveries",
    series: overviewActivitySeries.deliveries,
    format: "count",
  },
  {
    key: "agentRuns",
    label: "Completed agent runs",
    series: overviewActivitySeries.agentRuns,
    format: "count",
  },
  {
    key: "healthChecks",
    label: "Connection health checks",
    series: overviewActivitySeries.healthChecks,
    format: "count",
  },
  {
    key: "deliveryRate",
    label: "Campaign delivery rate",
    series: [88, 90, 89, 91, 92, 91, 93, 92, 94, 93, 94, 95, 94, 95, 96, 95, 96, 96, 97, 96, 97, 97, 98, 97, 98, 98, 98, 99, 98, 99],
    format: "percent",
  },
  {
    key: "responseTime",
    label: "Conversation response time",
    series: [210, 190, 200, 180, 175, 160, 170, 150, 145, 140, 150, 135, 130, 125, 120, 128, 118, 115, 112, 108, 105, 110, 102, 98, 95, 92, 90, 88, 85, 82],
    format: "seconds",
  },
  {
    key: "failedRuns",
    label: "Failed agent runs",
    series: [3, 2, 4, 2, 1, 3, 2, 2, 1, 2, 1, 3, 2, 1, 1, 2, 1, 1, 2, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0],
    format: "count",
  },
] as const;

function formatActivityValue(value: number, format: string) {
  if (format === "percent") return `${value}%`;
  if (format === "seconds") return `${value}s`;
  return formatNumber(value);
}

function ActivityChart({ series, format }: { series: readonly number[]; format: string }) {
  const width = 680;
  const height = 190;
  const padding = { left: 36, right: 16, top: 16, bottom: 24 };
  const max = Math.max(1, ...series);
  const x = (index: number) =>
    padding.left +
    (index / Math.max(series.length - 1, 1)) * (width - padding.left - padding.right);
  const y = (value: number) =>
    padding.top + (1 - value / max) * (height - padding.top - padding.bottom);
  const points = series.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const area = `${padding.left},${height - padding.bottom} ${points} ${width - padding.right},${height - padding.bottom}`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="lab-chart-svg"
        role="img"
        aria-label="Activity trend"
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
            <text
              x="0"
              y={y(step * max) + 4}
              fontSize="10"
              fill="var(--ink-3)"
            >
              {formatActivityValue(Math.round(step * max), format)}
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
        {series.map((value, index) => (
          <circle
            key={index}
            cx={x(index)}
            cy={y(value)}
            r="2"
            fill="var(--surface)"
            stroke="var(--brand)"
            strokeWidth="1.5"
          >
            <title>{formatActivityValue(value, format)}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between pl-9 text-[10px] text-muted-foreground">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function MiniChart({ kind }: { kind: "line" | "dots" | "wave" | "bars" }) {
  if (kind === "dots") {
    return (
      <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 9 }).map((_, row) =>
          Array.from({ length: 24 }).map((__, col) => (
            <circle
              key={`${row}-${col}`}
              cx={6 + col * 8}
              cy={6 + row * 4.2}
              r={1.6}
              fill="var(--brand)"
              opacity={0.18 + ((row + col) % 5) * 0.16}
            />
          )),
        )}
      </svg>
    );
  }
  if (kind === "bars") {
    const bars = [14, 22, 18, 29, 24, 34, 28, 38, 31, 40, 35, 26];
    return (
      <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
        {bars.map((height, index) => (
          <rect key={index} x={6 + index * 16} y={46 - height} width={9} height={height} rx={3} fill="var(--brand)" opacity={0.45 + (index % 4) * 0.15} />
        ))}
      </svg>
    );
  }
  const path =
    kind === "wave"
      ? "M2 34 C 24 10, 42 42, 64 28 S 104 6, 126 24 S 168 40, 198 14"
      : "M2 38 L 22 30 L 42 33 L 62 22 L 82 26 L 102 17 L 122 21 L 142 12 L 162 16 L 182 8 L 198 10";
  return (
    <svg className="mini-chart" viewBox="0 0 200 46" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`mini-${kind}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L 198 46 L 2 46 Z`} fill={`url(#mini-${kind})`} />
      <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Donut() {
  const segments = [
    { value: 2, color: "var(--brand)" },
    { value: 1, color: "#8b5cf6" },
    { value: 1, color: "#14b8a6" },
    { value: 1, color: "#c2902f" },
    { value: 1, color: "#94a3b8" },
  ];
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
      <circle cx="46" cy="46" r={radius} fill="none" stroke="rgba(17,19,23,0.08)" strokeWidth="13" />
      {segments.map((segment, index) => {
        const length = (segment.value / total) * circumference;
        const dash = `${length} ${circumference - length}`;
        const element = (
          <circle
            key={index}
            cx="46"
            cy="46"
            r={radius}
            fill="none"
            stroke={segment.color}
            strokeWidth="13"
            strokeDasharray={dash}
            strokeDashoffset={-offset}
            transform="rotate(-90 46 46)"
            strokeLinecap="butt"
          />
        );
        offset += length;
        return element;
      })}
    </svg>
  );
}

export function OverviewPage() {
  const { orgCampaigns, unreadCount, activeOrg } = useDemoStore();
  const [days, setDays] = React.useState("30");
  const [activityKey, setActivityKey] = React.useState<string>("messages");

  const selectedActivity =
    activityOptions.find((option) => option.key === activityKey) ?? activityOptions[0];
  const visibleSeries =
    days === "7"
      ? selectedActivity.series.slice(-7)
      : selectedActivity.series;

  const delivered = orgCampaigns.reduce((total, campaign) => total + campaign.deliveredCount, 0);
  const recipients = orgCampaigns.reduce((total, campaign) => total + campaign.totalRecipients, 0);
  const activeCampaigns = orgCampaigns.filter((campaign) =>
    ["SENDING", "SCHEDULED"].includes(campaign.status),
  ).length;
  const approvedTemplates = growthTemplates.filter(
    (template) => template.status === "APPROVED",
  ).length;
  const postsNeedingAttention = growthPosts.filter(
    (post) => post.status === "NEEDS_APPROVAL",
  ).length;
  const connectionIssues = growthConnections.filter(
    (connection) => connection.status === "NEEDS_ATTENTION",
  ).length;
  const campaignFailures = orgCampaigns.filter(
    (campaign) => campaign.failedCount > 0,
  ).length;
  const agentRuns = growthAgentFeatures.reduce((total, agent) => total + agent.runs, 0);
  const recentCampaigns = orgCampaigns.slice(0, 4);

  return (
    <LabPageLayout>
      <LabPage
        title="Overview"
        description={`${activeOrg.name} · last ${days} days`}
        actions={
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="h-9 w-40" aria-label="Overview date range">
              <CalendarDays className="size-4" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
            </SelectContent>
          </Select>
        }
      >
        <div className="lab-kpi-grid">
          {[
            { label: "Messages received", value: "128", delta: "+12.4% vs last period", kind: "line" as const, href: "/growth/inbox" },
            { label: "Campaign deliveries", value: formatNumber(delivered), delta: `${formatNumber(recipients)} recipients`, kind: "dots" as const, href: "/growth/campaigns" },
            { label: "Agent runs", value: formatNumber(agentRuns), delta: `${growthAgentFeatures.length} agents available`, kind: "wave" as const, href: "/growth/agents" },
            { label: "Health checks", value: "12", delta: `${growthConnections.filter((c) => c.status === "CONNECTED").length} connected`, kind: "bars" as const, href: "/growth/connections" },
          ].map((kpi) => (
            <Link key={kpi.label} to={kpi.href} className="lab-glass-card">
              <h3>{kpi.label}</h3>
              <span className="kpi-value">{kpi.value}</span>
              <span className="kpi-delta">{kpi.delta}</span>
              <MiniChart kind={kpi.kind} />
            </Link>
          ))}
        </div>

        <div className="lab-overview-cards lab-overview-row-main">
          <section className="lab-glass-card">
            <header className="flex flex-wrap items-center justify-between gap-3">
              <h3>Activity</h3>
              <Select value={activityKey} onValueChange={setActivityKey}>
                <SelectTrigger className="h-8 w-48 text-xs" aria-label="Overview activity metric">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activityOptions.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </header>
            <div className="mt-3">
              <ActivityChart series={visibleSeries} format={selectedActivity.format} />
              <div className="mt-2 flex justify-end">
                <Link to="/growth/content/analytics" className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                  View report <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Needs attention</h3>
            <div>
              {[
                { icon: MessageCircle, title: "Unread conversations", count: unreadCount, href: "/growth/inbox", action: "Open inbox" },
                { icon: FileText, title: "Posts needing attention", count: postsNeedingAttention, href: "/growth/content", action: "Review" },
                { icon: Cable, title: "Connection issues", count: connectionIssues, href: "/growth/connections", action: "Review" },
                { icon: Send, title: "Campaigns with failures", count: campaignFailures, href: "/growth/campaigns", action: "Review" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex min-h-[56px] items-center gap-3 border-b border-[var(--lab-line)] py-2.5 last:border-0">
                    <span className="lab-glass-chip grid size-8 shrink-0 place-items-center rounded-full text-[var(--brand)]">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] font-medium">{item.title}</span>
                    <span className="text-base font-semibold tabular-nums">{item.count}</span>
                    <Link to={item.href} className="lab-glass-btn inline-flex min-h-7 shrink-0 items-center rounded-md px-2 text-[11px] text-[var(--brand)]">
                      {item.action}
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="lab-overview-cards lab-overview-row-three">
          <section className="lab-glass-card">
            <h3>Top channels</h3>
            <div className="mt-3 space-y-2.5">
              {[
                { label: "WhatsApp", value: "1,240", pct: 78 },
                { label: "Email", value: "860", pct: 54 },
                { label: "Instagram", value: "410", pct: 26 },
                { label: "Messenger", value: "180", pct: 11 },
              ].map((row) => (
                <div key={row.label}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--ink-2)]">{row.label}</span>
                    <span className="font-semibold tabular-nums">{row.value}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--lab-line)]">
                    <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${row.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Campaign mix</h3>
            <div className="mt-3 flex items-center gap-4">
              <Donut />
              <div className="space-y-1.5 text-xs">
                {[
                  { label: "Ongoing", value: "2", color: "var(--brand)" },
                  { label: "Scheduled", value: "1", color: "#8b5cf6" },
                  { label: "Planning", value: "1", color: "#14b8a6" },
                  { label: "Completed", value: "1", color: "#c2902f" },
                  { label: "Paused", value: "1", color: "#94a3b8" },
                ].map((row) => (
                  <div key={row.label} className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ background: row.color }} />
                    <span className="text-[var(--ink-2)]">{row.label}</span>
                    <strong className="ml-auto tabular-nums">{row.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Workspace</h3>
            <div className="mt-2">
              {[
                { label: "Active campaigns", value: activeCampaigns, href: "/growth/campaigns" },
                { label: "Approved templates", value: approvedTemplates, href: "/growth/templates" },
                { label: "WhatsApp numbers", value: 1, href: "/growth/connections" },
                { label: "Contacts", value: 8, href: "/growth/contacts" },
              ].map((row) => (
                <Link key={row.label} to={row.href} className="flex min-h-[44px] items-center justify-between gap-4 border-b border-[var(--lab-line)] text-[13px] text-[var(--ink-2)] last:border-0 hover:text-foreground">
                  <span>{row.label}</span>
                  <strong className="text-base font-semibold text-foreground">{row.value}</strong>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div className="lab-overview-cards">
          <section className="lab-glass-card">
            <header className="flex items-center justify-between">
              <h3>Recent campaigns</h3>
              <Link to="/growth/campaigns" className="text-[11px] text-muted-foreground hover:text-foreground">
                View all
              </Link>
            </header>
            <div className="lab-data-table-wrap mt-2">
              <table className="lab-data-table min-w-[520px]">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Template</th>
                    <th>Delivered</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentCampaigns.map((campaign) => (
                    <tr key={campaign.id}>
                      <td>
                        <Link to={`/growth/campaigns/${campaign.id}`} className="lab-cell-title hover:text-[var(--brand)]">
                          {campaign.name}
                        </Link>
                      </td>
                      <td className="text-xs text-muted-foreground">{campaign.templateName}</td>
                      <td className="lab-cell-num">{formatNumber(campaign.deliveredCount)} / {formatNumber(campaign.totalRecipients)}</td>
                      <td><CampaignStatusBadge status={campaign.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
