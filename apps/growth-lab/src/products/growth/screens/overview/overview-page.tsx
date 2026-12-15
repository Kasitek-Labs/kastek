import * as React from "react";
import { useNavigate } from "react-router";

import { OverviewScreen } from "@kasitek-labs/ui/screens/overview";

import { Cable, FileText, MessageCircle, Send } from "@/shared/icons";
import { LabPage, LabPageLayout } from "@/shared/components/lab-page";
import { formatNumber } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  growthConnections,
  growthPosts,
  growthTemplates,
  overviewActivitySeries,
} from "../../data/growth-data";

/**
 * Lab Overview adapter: fixture/demo-store data into the shared
 * @kasitek-labs/ui OverviewScreen that production Growth also renders
 * (real adapter in the Growth web app).
 */

const activityOptions = [
  {
    key: "messages",
    label: "Messages received",
    series: overviewActivitySeries.messages,
    format: "count" as const,
  },
  {
    key: "deliveries",
    label: "Campaign deliveries",
    series: overviewActivitySeries.deliveries,
    format: "count" as const,
  },
  {
    key: "agentRuns",
    label: "Completed agent runs",
    series: overviewActivitySeries.agentRuns,
    format: "count" as const,
  },
  {
    key: "healthChecks",
    label: "Connection health checks",
    series: overviewActivitySeries.healthChecks,
    format: "count" as const,
  },
  {
    key: "deliveryRate",
    label: "Campaign delivery rate",
    series: [88, 90, 89, 91, 92, 91, 93, 92, 94, 93, 94, 95, 94, 95, 96, 95, 96, 96, 97, 96, 97, 97, 98, 97, 98, 98, 98, 99, 98, 99],
    format: "percent" as const,
  },
  {
    key: "responseTime",
    label: "Conversation response time",
    series: [210, 190, 200, 180, 175, 160, 170, 150, 145, 140, 150, 135, 130, 125, 120, 128, 118, 115, 112, 108, 105, 110, 102, 98, 95, 92, 90, 88, 85, 82],
    format: "seconds" as const,
  },
  {
    key: "failedRuns",
    label: "Failed agent runs",
    series: [3, 2, 4, 2, 1, 3, 2, 2, 1, 2, 1, 3, 2, 1, 1, 2, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0],
    format: "count" as const,
  },
];

export function OverviewPage() {
  const { orgCampaigns, unreadCount, activeOrg } = useDemoStore();
  const navigate = useNavigate();
  const [days, setDays] = React.useState("30");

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

  return (
    <LabPageLayout>
      <LabPage title="Overview" description={`${activeOrg.name} · last ${days} days`}>
        <OverviewScreen
          days={days}
          onDaysChange={setDays}
          onNavigateItem={(href) => navigate(href)}
          highlights={[
            { label: "Messages received", value: "128", delta: "+12.4% vs last period", kind: "line", href: "/inbox" },
            { label: "Campaign deliveries", value: formatNumber(delivered), delta: `${formatNumber(recipients)} recipients`, kind: "dots", href: "/campaigns" },
            { label: "Health checks", value: "12", delta: `${growthConnections.filter((c) => c.status === "CONNECTED").length} connected`, kind: "bars", href: "/connections" },
          ]}
          activityOptions={activityOptions.map((option) => ({
            ...option,
            series: days === "7" ? option.series.slice(-7) : option.series,
          }))}
          reportHref="/content/analytics"
          attention={[
            { icon: <MessageCircle className="size-4" />, title: "Unread conversations", count: unreadCount, href: "/inbox", action: "Open inbox" },
            { icon: <FileText className="size-4" />, title: "Posts needing attention", count: postsNeedingAttention, href: "/content", action: "Review" },
            { icon: <Cable className="size-4" />, title: "Connection issues", count: connectionIssues, href: "/connections", action: "Review" },
            { icon: <Send className="size-4" />, title: "Campaigns with failures", count: campaignFailures, href: "/campaigns", action: "Review" },
          ]}
          channels={[
            { label: "WhatsApp", value: "1,240", pct: 78 },
            { label: "Email", value: "860", pct: 54 },
            { label: "Instagram", value: "410", pct: 26 },
            { label: "Messenger", value: "180", pct: 11 },
          ]}
          mix={[
            { label: "Ongoing", value: 2, color: "var(--brand)" },
            { label: "Scheduled", value: 1, color: "#8b5cf6" },
            { label: "Planning", value: 1, color: "#14b8a6" },
            { label: "Completed", value: 1, color: "#c2902f" },
            { label: "Paused", value: 1, color: "#94a3b8" },
          ]}
          stats={[
            { label: "Active campaigns", value: activeCampaigns, href: "/campaigns" },
            { label: "Approved templates", value: approvedTemplates, href: "/templates" },
            { label: "WhatsApp numbers", value: 1, href: "/connections" },
            { label: "Contacts", value: 8, href: "/contacts" },
          ]}
          campaigns={orgCampaigns.slice(0, 4).map((campaign) => ({
            id: campaign.id,
            name: campaign.name,
            template: campaign.templateName,
            deliveredLabel: `${formatNumber(campaign.deliveredCount)} / ${formatNumber(campaign.totalRecipients)}`,
            statusLabel: campaign.status,
          }))}
          campaignsHref="/campaigns"
          campaignHref={(id) => `/campaigns/${id}`}
        />
      </LabPage>
    </LabPageLayout>
  );
}
