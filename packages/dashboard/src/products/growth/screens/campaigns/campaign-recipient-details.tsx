import type { ReactNode } from "react";
import { AlertTriangle, Copy } from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import type { Campaign } from "@/shared/data/types";
import { formatShortDateTime } from "@/shared/lib/format";
import type {
  CampaignRecipient,
  CampaignRecipientStatus,
} from "./campaign-recipients";
import { CampaignTemplatePreview } from "./campaign-template-preview";

const statusLabels: Record<CampaignRecipientStatus, string> = {
  PENDING: "Pending",
  QUEUED: "Queued",
  PROCESSING: "Processing",
  SENT: "Sent",
  DELIVERED: "Delivered",
  READ: "Read",
  FAILED: "Failed",
  BLOCKED: "Blocked",
  SKIPPED: "Skipped",
  UNSUBSCRIBED: "Unsubscribed",
};

export function RecipientStatusBadge({
  status,
}: {
  status: CampaignRecipientStatus;
}) {
  return (
    <span className="lab-recipient-status" data-status={status}>
      {statusLabels[status]}
    </span>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function CampaignRecipientDetails({
  campaign,
  recipient,
}: {
  campaign: Campaign;
  recipient: CampaignRecipient;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <RecipientStatusBadge status={recipient.status} />
        <span className="lab-pill">{recipient.list}</span>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-lg border bg-secondary/20 px-3 py-2">
        <span className="text-sm font-medium">{recipient.phone}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Copy phone number"
          onClick={() => {
            void navigator.clipboard?.writeText(recipient.phone);
            toast.success("Phone number copied.");
          }}
        >
          <Copy className="size-3.5" />
          Copy
        </Button>
      </div>

      <dl className="lab-contact-list">
        <DetailRow label="List" value={recipient.list} />
        <DetailRow label="Location" value={recipient.location} />
        <DetailRow
          label="Sent"
          value={recipient.sentAt ? formatShortDateTime(recipient.sentAt) : "—"}
        />
        <DetailRow
          label="Delivered"
          value={
            recipient.deliveredAt
              ? formatShortDateTime(recipient.deliveredAt)
              : "—"
          }
        />
        <DetailRow
          label="Read"
          value={recipient.readAt ? formatShortDateTime(recipient.readAt) : "—"}
        />
        <DetailRow
          label="Failed"
          value={recipient.failedAt ? formatShortDateTime(recipient.failedAt) : "—"}
        />
      </dl>

      {recipient.errorMessage ? (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{recipient.errorMessage}</span>
        </div>
      ) : null}

      <section>
        <p className="lab-contact-label">Message</p>
        <CampaignTemplatePreview
          campaign={campaign}
          recipientName={recipient.name.split(" ")[0]}
          compact
        />
      </section>
    </div>
  );
}
