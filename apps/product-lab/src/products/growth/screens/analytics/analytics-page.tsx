import * as React from "react";
import { ArrowUpRight, CalendarDays, Download, MessageCircle, Send } from "@/shared/icons";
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

import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatCard,
  LabStatGrid,
} from "@/shared/components/lab-page";
import { formatNumber } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  growthAgentFeatures,
  overviewActivitySeries,
} from "../../data/growth-data";

const metrics = [
  { key: "messages", label: "Messages received", series: overviewActivitySeries.messages },
  { key: "deliveries", label: "Campaign deliveries", series: overviewActivitySeries.deliveries },
  { key: "agentRuns", label: "Completed agent runs", series: overviewActivitySeries.agentRuns },
  { key: "responseTime", label: "Response time (s)", series: [210, 190, 200, 180, 175, 160, 170, 150, 145, 140, 150, 135, 130, 125, 120, 128, 118, 115, 112, 108, 105, 110, 102, 98, 95, 92, 90, 88, 85, 82] },
];

function AnalyticsChart({ series }: { series: number[] }) {
  const width = 760;
  const height = 220;
  const padding = { left: 44, right: 18, top: 18, bottom: 26 };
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
      <svg viewBox={`0 0 ${width} ${height}`} className="lab-chart-svg" role="img" aria-label="Analytics trend">
        {[0, 0.25, 0.5, 0.75, 1].map((step) => (
          <g key={step}>
            <line x1={padding.left} x2={width - padding.right} y1={y(step * max)} y2={y(step * max)} stroke="var(--line)" strokeDasharray="3 4" />
            <text x="0" y={y(step * max) + 4} fontSize="10" fill="var(--ink-3)">
              {Math.round(step * max).toLocaleString("en-US")}
            </text>
          </g>
        ))}
        <polygon points={area} fill="var(--brand-soft)" opacity="0.8" />
        <polyline points={points} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="flex justify-between pl-10 text-[10px] text-muted-foreground">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const { orgCampaigns, unreadCount } = useDemoStore();
  const [days, setDays] = React.useState("30");
  const [metricKey, setMetricKey] = React.useState("messages");
  const metric = metrics.find((item) => item.key === metricKey) ?? metrics[0];
  const series = days === "7" ? metric.series.slice(-7) : metric.series;

  const delivered = orgCampaigns.reduce((total, campaign) => total + campaign.deliveredCount, 0);
  const sent = orgCampaigns.reduce((total, campaign) => total + campaign.sentCount, 0);
  const deliveryRate = sent ? Math.round((delivered / sent) * 100) : 0;
  const totalCampaigns = orgCampaigns.length;
  const topCampaigns = orgCampaigns.slice(0, 5);
  const agentRuns = growthAgentFeatures.reduce((total, agent) => total + agent.runs, 0);

  return (
    <LabPageLayout>
      <LabPage
        title="Analytics"
        description="Campaign, conversation and agent performance."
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
            <Button variant="outline" onClick={() => toast.success("Report exported — demo only.")}>
              <Download className="size-4" />
              Export
            </Button>
          </div>
        }
      >
        <LabStatGrid>
          <LabStatCard label="Messages received" value="128" hint="Latest reported period" icon={MessageCircle} />
          <LabStatCard label="Campaign deliveries" value={formatNumber(delivered)} hint={`${totalCampaigns} campaigns`} icon={Send} />
          <LabStatCard label="Delivery rate" value={`${deliveryRate}%`} hint={`${formatNumber(sent)} sent`} />
          <LabStatCard label="Completed agent runs" value={formatNumber(agentRuns)} hint={`${growthAgentFeatures.length} agents`} />
        </LabStatGrid>

        <section className="lab-panel mx-[18px] mb-[18px]">
          <header className="lab-panel-header">
            <h2>Activity</h2>
            <Select value={metricKey} onValueChange={setMetricKey}>
              <SelectTrigger className="h-8 w-52 text-xs" aria-label="Analytics metric">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {metrics.map((item) => (
                  <SelectItem key={item.key} value={item.key}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </header>
          <AnalyticsChart series={series} />
        </section>

        <div className="lab-panel-grid">
          <section className="lab-panel">
            <header className="lab-panel-header">
              <h2>Campaign performance</h2>
              <Link to="/growth/campaigns" className="text-[11px] text-muted-foreground hover:text-foreground">
                View campaigns
              </Link>
            </header>
            <div className="lab-data-table-wrap">
              <table className="lab-data-table min-w-[540px]">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Delivered</th>
                    <th>Rate</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {topCampaigns.map((campaign) => {
                    const rate = campaign.sentCount
                      ? Math.round((campaign.deliveredCount / campaign.sentCount) * 100)
                      : 0;
                    return (
                      <tr key={campaign.id}>
                        <td>
                          <Link
                            to={`/growth/campaigns/${campaign.id}`}
                            className="lab-cell-title hover:text-[var(--brand)]"
                          >
                            {campaign.name}
                          </Link>
                          <div className="lab-secondary">{campaign.templateName}</div>
                        </td>
                        <td className="lab-cell-num">
                          {formatNumber(campaign.deliveredCount)} /{" "}
                          {formatNumber(campaign.totalRecipients)}
                        </td>
                        <td className="lab-cell-num">{rate}%</td>
                        <td>
                          <CampaignStatusBadge status={campaign.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lab-panel">
            <header className="lab-panel-header">
              <h2>Conversations</h2>
            </header>
            <div className="px-4">
              {[
                { label: "Messages received", value: "128" },
                { label: "Messages sent", value: "96" },
                { label: "Average response time", value: "82s" },
                { label: "Unread conversations", value: String(unreadCount) },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex min-h-[56px] items-center justify-between gap-4 border-b border-[var(--lab-line)] text-[13px] text-muted-foreground last:border-0"
                >
                  <span>{row.label}</span>
                  <strong className="text-lg font-semibold text-foreground">{row.value}</strong>
                </div>
              ))}
              <Link
                to="/growth/inbox"
                className="flex items-center gap-1 py-3 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Open inbox
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </section>
        </div>

        <section className="lab-panel mx-[18px] mb-[18px]">
          <header className="lab-panel-header">
            <h2>Agent activity</h2>
            <Link to="/growth/agents" className="text-[11px] text-muted-foreground hover:text-foreground">
              Manage agents
            </Link>
          </header>
          <div className="max-h-[300px] overflow-y-auto">
            {growthAgentFeatures.map((agent) => (
              <div
                key={agent.id}
                className="flex items-center gap-3 border-b border-[var(--lab-line)] px-4 py-3 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{agent.name}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{agent.lastRun}</p>
                </div>
                <LabPill tone={agent.status === "Ready" ? "success" : agent.status === "Beta" ? "info" : "warning"}>
                  {agent.status}
                </LabPill>
                <span className="w-20 text-right text-sm font-semibold tabular-nums">
                  {agent.runs} runs
                </span>
              </div>
            ))}
          </div>
        </section>
      </LabPage>
    </LabPageLayout>
  );
}
