import { useNavigate, useRevalidator } from "react-router";
import { CampaignsScreen, type SharedCampaign } from "@kasitek-labs/ui/screens/campaigns";
import "@kasitek-labs/ui/page.css";
import { CAMPAIGN_ANALYTICS_METRICS, FeatureAnalyticsPanel } from "@/components/analytics/feature-analytics-panel";

type Campaign = {
  id: string;
  name: string;
  description: string | null;
  templateName: string;
  templateLanguage: string;
  status: string;
  scheduledAt: string | null;
  launchedAt: string | null;
  completedAt: string | null;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  blockedCount: number;
  unsubscribedCount: number;
  createdAt: string;
  connectionLabel: string | null;
  templateStatus: string | null;
  listLabel: string | null;
  defaultBatchSize: number | null;
};

/**
 * Production campaigns list adapter (Plan 03 C5): loader-fetched WhatsApp
 * campaigns mapped onto the shared @kasitek-labs/ui CampaignsScreen (the
 * same portfolio the Lab renders). Reporting stays a prod slot.
 */
export default function CampaignsPageClient({ campaigns, loadError }: { campaigns: Campaign[]; loadError?: string | null }) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const shared: SharedCampaign[] = campaigns.map((campaign) => ({
    id: campaign.id,
    name: campaign.name,
    description: campaign.description,
    templateName: campaign.templateName,
    connectionLabel: campaign.connectionLabel,
    audienceLabel: campaign.listLabel,
    status: campaign.status,
    totalRecipients: campaign.totalRecipients,
    sentCount: campaign.sentCount,
    deliveredCount: campaign.deliveredCount,
    readCount: campaign.readCount,
    failedCount: campaign.failedCount,
    blockedCount: campaign.blockedCount,
    unsubscribedCount: campaign.unsubscribedCount,
    scheduledAt: campaign.scheduledAt,
    launchedAt: campaign.launchedAt,
    completedAt: campaign.completedAt,
    createdAt: campaign.createdAt,
  }));

  return (
    <CampaignsScreen
      campaigns={shared}
      tabs={[
        { value: "ALL", label: "All campaigns" },
        { value: "DRAFT", label: "Drafts" },
        { value: "SCHEDULED", label: "Scheduled" },
        { value: "SENDING", label: "Sending" },
        { value: "COMPLETED", label: "Completed" },
      ]}
      loadError={loadError}
      onRetry={() => void revalidator.revalidate()}
      onOpenCampaign={(id) => navigate(`/campaigns/${id}`)}
      onNewCampaign={() => navigate("/campaigns/create")}
      slots={{
        reportPanel: (
          <FeatureAnalyticsPanel title="Campaign" description="" metricKeys={CAMPAIGN_ANALYTICS_METRICS} />
        ),
      }}
    />
  );
}
