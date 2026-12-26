import type { CampaignStatus } from "@/shared/data/types";
import { campaignStatusLabel } from "@/shared/lib/format";

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return (
    <span className="lab-status-badge" data-status={status}>
      {campaignStatusLabel(status)}
    </span>
  );
}
