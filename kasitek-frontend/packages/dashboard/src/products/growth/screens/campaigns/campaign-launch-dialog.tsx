import * as React from "react";
import { Send } from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import type { Campaign } from "@/shared/data/types";
import { formatNumber, remainingCampaign } from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import { DEFAULT_SCHEDULE_VALUE } from "./campaign-data";

type LaunchTiming = "now" | "later";

function toLocalInput(value: string | null) {
  if (!value) return DEFAULT_SCHEDULE_VALUE;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return DEFAULT_SCHEDULE_VALUE;
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function CampaignLaunchDialog({
  campaign,
  open,
  onOpenChange,
}: {
  campaign: Campaign;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { dispatch } = useDemoStore();
  const remaining = remainingCampaign(campaign);
  const [batchSize, setBatchSize] = React.useState(String(remaining || 1));
  const [timing, setTiming] = React.useState<LaunchTiming>("now");
  const [scheduledAt, setScheduledAt] = React.useState(
    toLocalInput(campaign.scheduledAt),
  );
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setBatchSize(String(remaining || 1));
    setTiming(campaign.scheduledAt ? "later" : "now");
    setScheduledAt(toLocalInput(campaign.scheduledAt));
    setError("");
  }, [campaign.scheduledAt, open, remaining]);

  function launch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const size = Number(batchSize);
    if (!Number.isFinite(size) || size < 1) {
      setError("Choose at least one recipient.");
      return;
    }
    if (size > remaining) {
      setError(`This campaign has ${formatNumber(remaining)} recipients left.`);
      return;
    }
    if (timing === "later" && !scheduledAt) {
      setError("Choose a date and time.");
      return;
    }

    if (timing === "now") {
      dispatch({ type: "updateCampaign", id: campaign.id, patch: { scheduledAt: null } });
      dispatch({ type: "setCampaignStatus", id: campaign.id, status: "SENDING" });
      toast.success(`${formatNumber(size)} recipients queued.`);
    } else {
      dispatch({
        type: "updateCampaign",
        id: campaign.id,
        patch: { scheduledAt: new Date(scheduledAt).toISOString() },
      });
      dispatch({ type: "setCampaignStatus", id: campaign.id, status: "SCHEDULED" });
      toast.success(`Campaign scheduled for ${new Date(scheduledAt).toLocaleString()}.`);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={launch} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Launch campaign</DialogTitle>
            <DialogDescription>
              {formatNumber(remaining)} recipients remaining ·{" "}
              {campaign.templateName}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="campaign-batch-size">Batch size</Label>
            <Input
              id="campaign-batch-size"
              type="number"
              min={1}
              max={remaining || 1}
              value={batchSize}
              onChange={(event) => {
                setBatchSize(event.target.value);
                setError("");
              }}
            />
            <p className="text-[11px] text-muted-foreground">
              Send to up to {formatNumber(remaining)} recipients in this batch.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="campaign-launch-timing">Send time</Label>
            <Select
              value={timing}
              onValueChange={(value) => {
                setTiming(value as LaunchTiming);
                setError("");
              }}
            >
              <SelectTrigger
                id="campaign-launch-timing"
                className="lab-native-select min-h-0 w-full shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="now">Send now</SelectItem>
                <SelectItem value="later">Schedule for later</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {timing === "later" ? (
            <div className="space-y-1.5">
              <Label htmlFor="campaign-launch-time">Date and time</Label>
              <Input
                id="campaign-launch-time"
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => {
                  setScheduledAt(event.target.value);
                  setError("");
                }}
              />
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit">
              <Send className="size-4" />
              {timing === "now" ? "Queue campaign" : "Schedule campaign"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
