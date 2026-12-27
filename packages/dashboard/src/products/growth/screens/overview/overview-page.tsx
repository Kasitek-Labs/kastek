import * as React from "react";
import {
  ArrowUpRight,
  Cable,
  CalendarDays,
  FileText,
  MessageCircle,
  Send,
  Sparkles,
} from "@/shared/icons";
import { Link } from "react-router";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import {
  ActivityChart,
  Donut,
  MiniChart,
} from "@/shared/components/overview-visuals";
import {
  LabPage,
  LabPageLayout,
} from "@/shared/components/lab-page";
import { formatNumber } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import { useAgentsStore } from "@/shared/agents/agents-store";
import { pendingApprovals } from "@/shared/agents/selectors";
import {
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

export function OverviewPage() {
  const { orgCampaigns, unreadCount, activeOrg } = useDemoStore();
  const agents = useAgentsStore();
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
  const completedAgentRuns = agents.runs.filter((run) => run.status === "completed").length;
  const activeAgents = agents.agents.filter((agent) => agent.status === "active").length;
  const pendingAgentApprovals = pendingApprovals(agents.runs, agents.agents, agents.scope).length;
  const failedAgentRuns = agents.runs.filter(
    (run) => run.status === "failed" || run.status === "blocked",
  ).length;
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
            { label: "Agent runs", value: formatNumber(completedAgentRuns), delta: `${activeAgents} agents active`, kind: "wave" as const, href: "/growth/agents?tab=activity" },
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
                { icon: Sparkles, title: "Pending agent approvals", count: pendingAgentApprovals, href: "/growth/agents?tab=approvals", action: "Review" },
                { icon: FileText, title: "Failed agent runs", count: failedAgentRuns, href: "/growth/agents?tab=activity", action: "Inspect" },
                { icon: FileText, title: "Posts needing attention", count: postsNeedingAttention, href: "/growth/content", action: "Review" },
                { icon: Cable, title: "Connection issues", count: connectionIssues, href: "/growth/connections", action: "Review" },
                { icon: Send, title: "Campaigns with failures", count: campaignFailures, href: "/growth/campaigns", action: "Review" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex min-h-[56px] items-center gap-3 border-b border-[var(--lab-line)] py-2.5 last:border-0">
                    <span className="lab-glass-chip grid size-8 shrink-0 place-items-center rounded-full text-[var(--kt-accent)]">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] font-medium">{item.title}</span>
                    <span className="text-base font-semibold tabular-nums">{item.count}</span>
                    <Link to={item.href} className="lab-glass-btn inline-flex min-h-7 shrink-0 items-center rounded-md px-2 text-[11px] text-[var(--kt-accent)]">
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
                    <span className="text-[var(--kt-muted)]">{row.label}</span>
                    <span className="font-semibold tabular-nums">{row.value}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--lab-line)]">
                    <div className="h-full rounded-full bg-[var(--kt-accent)]" style={{ width: `${row.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Campaign mix</h3>
            <div className="mt-3 flex items-center gap-4">
              <Donut
                segments={[
                  { value: 2, color: "var(--kt-accent)" },
                  { value: 1, color: "#8b5cf6" },
                  { value: 1, color: "#14b8a6" },
                  { value: 1, color: "#c2902f" },
                  { value: 1, color: "#94a3b8" },
                ]}
              />
              <div className="space-y-1.5 text-xs">
                {[
                  { label: "Ongoing", value: "2", color: "var(--kt-accent)" },
                  { label: "Scheduled", value: "1", color: "#8b5cf6" },
                  { label: "Planning", value: "1", color: "#14b8a6" },
                  { label: "Completed", value: "1", color: "#c2902f" },
                  { label: "Paused", value: "1", color: "#94a3b8" },
                ].map((row) => (
                  <div key={row.label} className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ background: row.color }} />
                    <span className="text-[var(--kt-muted)]">{row.label}</span>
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
                { label: "Active agents", value: activeAgents, href: "/growth/agents" },
                { label: "Approved templates", value: approvedTemplates, href: "/growth/templates" },
                { label: "WhatsApp numbers", value: 1, href: "/growth/connections" },
                { label: "Contacts", value: 8, href: "/growth/contacts" },
              ].map((row) => (
                <Link key={row.label} to={row.href} className="flex min-h-[44px] items-center justify-between gap-4 border-b border-[var(--lab-line)] text-[13px] text-[var(--kt-muted)] last:border-0 hover:text-foreground">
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
              <Table className="lab-data-table min-w-[520px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Template</TableHead>
                    <TableHead>Delivered</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentCampaigns.map((campaign) => (
                    <TableRow key={campaign.id}>
                      <TableCell>
                        <Link to={`/growth/campaigns/${campaign.id}`} className="lab-cell-title hover:text-[var(--kt-accent)]">
                          {campaign.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{campaign.templateName}</TableCell>
                      <TableCell className="lab-cell-num">{formatNumber(campaign.deliveredCount)} / {formatNumber(campaign.totalRecipients)}</TableCell>
                      <TableCell><CampaignStatusBadge status={campaign.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
