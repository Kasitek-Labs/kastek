import { useState } from "react";
import { useNavigate } from "react-router";
import { CampaignDetailScreen } from "@kasitek-labs/ui/screens/campaigns";
import { StatStrip } from "@kasitek-labs/ui/page";
import "@kasitek-labs/ui/page.css";
import CampaignDetailPageClient from "./campaign-detail-page-client";

type Campaign = Parameters<typeof CampaignDetailPageClient>[0]["campaign"];
type Recipient = Parameters<typeof CampaignDetailPageClient>[0]["recipients"][number];

function formatDate(value: string | null) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "—";
  return new Date(value).toLocaleString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Production campaign detail adapter (Plan 03 C5): shared
 * CampaignDetailScreen stage chrome (same stages the Lab renders).
 * Overview shows template/audience/counts from the loader payload;
 * Results carries the existing live detail workspace (launch/pause/
 * resume/retry/send-more, recipient inspector, realtime refresh)
 * unchanged behind the slot, preserving all send safeguards.
 */
export default function CampaignDetailAdapter({
  campaign,
  recipients,
}: {
  campaign: Campaign;
  recipients: Recipient[];
}) {
  const navigate = useNavigate();
  const [stage, setStage] = useState("Overview");

  return (
    <CampaignDetailScreen
      title={campaign.name}
      description={
        [
          campaign.description || campaign.templateName,
          campaign.connectionLabel,
          campaign.listLabel,
        ]
          .filter(Boolean)
          .join(" · ") || undefined
      }
      backHref="/campaigns"
      backLabel="Campaigns"
      onNavigateItem={(href) => navigate(href)}
      statusLabel={campaign.status.charAt(0) + campaign.status.slice(1).toLowerCase().replaceAll("_", " ")}
      stages={["Overview", "Results"]}
      stage={stage}
      onStageChange={setStage}
    >
      {stage === "Overview" ? (
        <div className="space-y-4">
          <StatStrip
            items={[
              { label: "Recipients", value: campaign.totalRecipients.toLocaleString("en-ZA") },
              { label: "Sent", value: campaign.sentCount.toLocaleString("en-ZA") },
              { label: "Delivered", value: campaign.deliveredCount.toLocaleString("en-ZA") },
              { label: "Read", value: campaign.readCount.toLocaleString("en-ZA") },
              { label: "Failed", value: campaign.failedCount.toLocaleString("en-ZA") },
            ]}
          />
          <section className="lab-section space-y-3 p-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Template</p>
                <p className="mt-1">
                  {campaign.templateName} · {campaign.templateLanguage}
                  {campaign.templateStatus ? ` · ${campaign.templateStatus}` : ""}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Audience</p>
                <p className="mt-1">{campaign.listLabel || "—"}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Connection</p>
                <p className="mt-1">{campaign.connectionLabel || "WhatsApp"}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Blocked / Unsubscribed</p>
                <p className="mt-1">
                  {campaign.blockedCount.toLocaleString("en-ZA")} / {campaign.unsubscribedCount.toLocaleString("en-ZA")}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Scheduled</p>
                <p className="mt-1">{formatDate(campaign.scheduledAt)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Launched</p>
                <p className="mt-1">{formatDate(campaign.launchedAt)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Completed</p>
                <p className="mt-1">{formatDate(campaign.completedAt)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Created</p>
                <p className="mt-1">{formatDate(campaign.createdAt)}</p>
              </div>
            </div>
            {campaign.description ? (
              <p className="text-muted-foreground">{campaign.description}</p>
            ) : null}
          </section>
        </div>
      ) : (
        <CampaignDetailPageClient campaign={campaign} recipients={recipients} />
      )}
    </CampaignDetailScreen>
  );
}
