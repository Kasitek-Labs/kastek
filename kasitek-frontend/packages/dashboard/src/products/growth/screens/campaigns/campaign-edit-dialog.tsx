import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";

import type { Campaign } from "@/shared/data/types";
import { useDemoStore } from "@/shared/store/demo-store";
import { CampaignForm, type CampaignFormResult } from "./campaign-form";

export function CampaignEditDialog({
  campaign,
  open,
  onOpenChange,
}: {
  campaign: Campaign;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { dispatch, activeOrg } = useDemoStore();

  function save(result: CampaignFormResult) {
    dispatch({
      type: "updateCampaign",
      id: campaign.id,
      patch: {
        name: result.name,
        description: result.description || null,
        templateName: result.templateName,
        audience: result.audience,
      },
    });
    toast.success("Campaign updated.");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit campaign</DialogTitle>
          <DialogDescription>
            Update the campaign details. The demo data changes immediately.
          </DialogDescription>
        </DialogHeader>
        <CampaignForm
          key={campaign.id}
          campaign={campaign}
          activeOrgName={activeOrg.name}
          submitLabel="Save changes"
          onSubmit={save}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
