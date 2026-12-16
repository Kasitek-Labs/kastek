import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import type { Campaign, CampaignStatus } from "@/shared/data/types";
import { LabPage, LabPageLayout } from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { CampaignForm, type CampaignFormResult } from "./campaign-form";
import { countForAudience, makeCampaignId } from "./campaign-data";

export function CampaignCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeOrg, dispatch } = useDemoStore();
  const initialTemplate = searchParams.get("template") ?? undefined;

  function createCampaign(result: CampaignFormResult) {
    const now = new Date().toISOString();
    const status: CampaignStatus =
      result.scheduleMode === "now"
        ? "SENDING"
        : result.scheduleMode === "later"
          ? "SCHEDULED"
          : "DRAFT";
    const campaign: Campaign = {
      id: makeCampaignId(),
      orgId: activeOrg.id,
      name: result.name,
      description: result.description || null,
      templateName: result.templateName,
      templateLanguage: "en",
      status,
      scheduledAt: result.scheduledAt,
      launchedAt: result.scheduleMode === "now" ? now : null,
      completedAt: null,
      totalRecipients: countForAudience(result.audience),
      sentCount: 0,
      deliveredCount: 0,
      failedCount: 0,
      blockedCount: 0,
      unsubscribedCount: 0,
      createdAt: now,
      connectionLabel: result.connectionLabel,
      audience: result.audience,
    };
    dispatch({ type: "createCampaign", campaign });
    toast.success(`“${result.name}” created.`);
    navigate(`/growth/campaigns/${campaign.id}`);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Create campaign"
        backHref="/growth/campaigns"
        backLabel="Campaigns"
        description={`${activeOrg.name} · WhatsApp`}
      >
        <div className="max-w-2xl px-[18px] pb-[18px]">
          <CampaignForm
            activeOrgName={activeOrg.name}
            initialTemplate={initialTemplate}
            submitLabel="Create campaign"
            onSubmit={createCampaign}
            onCancel={() => navigate("/growth/campaigns")}
          />
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
