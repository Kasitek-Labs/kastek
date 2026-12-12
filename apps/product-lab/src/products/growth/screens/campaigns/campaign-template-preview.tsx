import { CheckCheck, Phone, Video } from "@/shared/icons";

import { cn } from "@kasitek-labs/ui/utils";

import type { Campaign } from "@/shared/data/types";
import { formatDate } from "@/shared/lib/format";
import { growthTemplates, type GrowthTemplate } from "../../data/growth-data";

export function templateForCampaign(campaign: Campaign): GrowthTemplate | null {
  const base = campaign.templateName.replace(/\s*·\s*WhatsApp\s*$/i, "").trim();
  return (
    growthTemplates.find(
      (template) =>
        base.toLowerCase() === template.name.toLowerCase() ||
        base.toLowerCase().startsWith(`${template.name.toLowerCase()}`),
    ) ?? null
  );
}

export function CampaignTemplatePreview({
  campaign,
  recipientName,
  compact = false,
}: {
  campaign: Campaign;
  recipientName?: string;
  compact?: boolean;
}) {
  const template = templateForCampaign(campaign);
  const name = recipientName ?? "Thandi";
  const body = (
    template?.body ??
    "Hi {{1}}, this is a short update from our team. Reply if you would like to know more."
  ).replace(/\{\{\d+\}\}/g, name);
  const cta =
    template?.name === "Easter menu"
      ? "BOOK"
      : template?.name === "Spring renewal"
        ? "Renew now"
        : template?.name === "Workshop follow-up"
          ? "View resources"
          : null;

  return (
    <div className={cn("lab-phone", compact && "is-compact")}>
      <div className="lab-phone-head">
        <span className="lab-phone-avatar">KS</span>
        <div className="min-w-0 flex-1">
          <p className="lab-phone-title">KasiTek Studio</p>
          <p className="lab-phone-sub">online</p>
        </div>
        <Video className="size-3.5" />
        <Phone className="size-3.5" />
      </div>
      <div className="lab-phone-body">
        <span className="lab-phone-date">Today</span>
        <div className="lab-phone-bubble">
          <p>{body}</p>
          {cta ? <span className="lab-phone-button">{cta}</span> : null}
          <span className="lab-phone-meta">
            {formatDate(
              campaign.launchedAt ?? campaign.scheduledAt ?? campaign.createdAt,
            )}
            <CheckCheck className="size-3" />
          </span>
        </div>
      </div>
      <div className="lab-phone-foot">
        <span>{campaign.connectionLabel ?? "No connection"}</span>
        <span>{template?.category ?? "MARKETING"}</span>
      </div>
    </div>
  );
}
