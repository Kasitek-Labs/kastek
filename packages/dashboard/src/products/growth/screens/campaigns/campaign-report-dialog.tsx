import { Download } from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Progress } from "@kasitek-labs/ui/progress";

import type { Campaign, CampaignStatus } from "@/shared/data/types";
import { campaignStatusLabel, formatNumber } from "@/shared/lib/format";

const reportStatuses: CampaignStatus[] = [
  "DRAFT",
  "SCHEDULED",
  "SENDING",
  "PAUSED",
  "COMPLETED",
  "FAILED",
];

export function CampaignReportDialog({
  open,
  onOpenChange,
  campaigns,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaigns: Campaign[];
}) {
  const totalRecipients = campaigns.reduce((total, campaign) => total + campaign.totalRecipients, 0);
  const totalSent = campaigns.reduce((total, campaign) => total + campaign.sentCount, 0);
  const totalDelivered = campaigns.reduce(
    (total, campaign) => total + campaign.deliveredCount,
    0,
  );
  const totalFailed = campaigns.reduce((total, campaign) => total + campaign.failedCount, 0);
  const deliveryRate = totalSent ? Math.round((totalDelivered / totalSent) * 100) : 0;
  const activeCampaigns = campaigns.filter(
    (campaign) => campaign.status === "SENDING" || campaign.status === "SCHEDULED",
  ).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Campaign reporting</DialogTitle>
          <DialogDescription>
            A live summary of the {campaigns.length} campaigns in this demo workspace.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Campaigns", campaigns.length],
            ["Recipients", formatNumber(totalRecipients)],
            ["Delivered", formatNumber(totalDelivered)],
            ["Active", activeCampaigns],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border bg-secondary/20 px-3 py-3">
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                {label}
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>

        <div className="space-y-2 rounded-xl border p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Delivery rate</span>
            <span className="tabular-nums text-muted-foreground">{deliveryRate}%</span>
          </div>
          <Progress value={deliveryRate} className="h-2" />
          <div className="flex justify-between text-[11px] text-muted-foreground">
            <span>{formatNumber(totalSent)} sent</span>
            <span>{formatNumber(totalFailed)} failed</span>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
            By status
          </h3>
          {reportStatuses.map((status) => {
            const count = campaigns.filter((campaign) => campaign.status === status).length;
            const share = campaigns.length ? Math.round((count / campaigns.length) * 100) : 0;
            return (
              <div key={status} className="grid grid-cols-[92px_1fr_36px] items-center gap-3">
                <span className="text-xs text-muted-foreground">{campaignStatusLabel(status)}</span>
                <Progress value={share} className="h-1.5" />
                <span className="text-right text-xs tabular-nums text-muted-foreground">{count}</span>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={() => toast.info("Report export is unavailable in the demo.")}
          >
            <Download className="size-3.5" />
            Export report
          </Button>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
