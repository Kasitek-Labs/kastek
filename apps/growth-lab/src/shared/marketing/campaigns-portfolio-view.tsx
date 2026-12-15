import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";

import { CampaignsScreen, type SharedCampaign } from "@kasitek-labs/ui/screens/campaigns";

import { CampaignBriefDialog } from "./campaign-brief";
import { CAMPAIGN_STATUS_META, CHANNEL_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import type { CampaignStatus, MarketingCampaign, MarketingWorkspaceContext } from "./marketing-types";

/**
 * Lab Campaigns portfolio adapter: marketing-store campaigns mapped onto
 * the shared @kasitek-labs/ui CampaignsScreen (the same portfolio
 * production Growth renders through its WhatsApp campaign APIs). The
 * Lab create wizard (CampaignBriefDialog, with its tailored branches)
 * plugs in through the create slot; board/roadmap/playbook modes from
 * the previous Lab-only portfolio are not part of the shared screen.
 */
export function CampaignsPortfolioView({ context }: { context: MarketingWorkspaceContext }) {
  const navigate = useNavigate();
  const { campaigns, deliverables, setActiveCampaignId, actor } = useMarketingStore();
  const [params, setParams] = useSearchParams();
  const canEdit = actor === "owner" || actor === "editor";

  const [newCampaignOpen, setNewCampaignOpen] = React.useState(
    params.get("new") === "1" || params.has("duplicate"),
  );

  const returnParams = new URLSearchParams(params);
  for (const key of ["new", "duplicate", "template"]) returnParams.delete(key);

  function closeDialog() {
    setNewCampaignOpen(false);
    setParams(returnParams, { replace: true });
  }

  const sharedCampaigns: SharedCampaign[] = campaigns.map((campaign: MarketingCampaign) => {
    const items = deliverables.filter((d) => d.campaignId === campaign.id);
    const delivered = items.filter((i) => ["published", "live"].includes(i.status)).length;
    const sent = items.filter((i) =>
      ["approved", "preloaded", "scheduled", "live", "published"].includes(i.status),
    ).length;
    return {
      id: campaign.id,
      name: campaign.name,
      description: campaign.subtitle || campaign.brief?.goal || "",
      connectionLabel: campaign.channels.map((f) => CHANNEL_META[f].shortLabel).join(" · ") || "—",
      audienceLabel: items.length ? `${items.length} deliverables` : "—",
      status: campaign.status,
      statusLabel: CAMPAIGN_STATUS_META[campaign.status as CampaignStatus]?.label,
      totalRecipients: items.length,
      sentCount: sent,
      deliveredCount: delivered,
      scheduledAt: campaign.dateRange,
      createdAt: "",
    };
  });

  return (
    <CampaignsScreen
      campaigns={sharedCampaigns}
      tabs={[
        { value: "ALL", label: "All campaigns" },
        { value: "ongoing", label: "Active" },
        { value: "scheduled", label: "Scheduled" },
        { value: "planning", label: "Planning" },
        { value: "paused", label: "Paused" },
        { value: "completed", label: "Completed" },
      ]}
      onNewCampaign={canEdit ? () => setNewCampaignOpen(true) : undefined}
      onOpenCampaign={(id) => {
        setActiveCampaignId(id);
        navigate(`${context.campaignsHref}/${id}?${returnParams}`);
      }}
      slots={{
        createDialog:
          newCampaignOpen && canEdit ? (
            <CampaignBriefDialog
              duplicateId={params.get("duplicate")}
              templateId={params.get("template")}
              onClose={closeDialog}
              onCreated={(created) => {
                const query = new URLSearchParams(returnParams);
                const hasDirect = created.channels.some((c) => c === "whatsapp" || c === "email");
                query.set(
                  "stage",
                  created.mode === "quick_send" ? (hasDirect ? "Audience" : "Content") : "Plan",
                );
                navigate(context.campaignsHref + "/" + created.id + "?" + query);
              }}
            />
          ) : null,
      }}
    />
  );
}
