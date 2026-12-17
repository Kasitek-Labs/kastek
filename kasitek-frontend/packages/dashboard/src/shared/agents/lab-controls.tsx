import * as React from "react";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { useMarketingStore } from "../marketing/marketing-store";
import { recordOutcome } from "../marketing/outcomes";
import { useAgentsStore } from "./agents-store";

/**
 * Demo Lab only: fixture controls and injected failures for agent scenarios.
 * Rendered inside MarketingTools, which only mounts in Demo Lab mode.
 */
export function AgentsLabControls() {
  const agents = useAgentsStore();
  const marketing = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [campaignId, setCampaignId] = React.useState(
    () => marketing.campaigns[0]?.id ?? "",
  );
  React.useEffect(() => {
    if (!marketing.campaigns.some((campaign) => campaign.id === campaignId)) {
      setCampaignId(marketing.campaigns[0]?.id ?? "");
    }
  }, [marketing.campaigns, campaignId]);

  function recordLeads(count: number) {
    const campaign = marketing.campaigns.find((item) => item.id === campaignId);
    const deliverable = campaign
      ? marketing.deliverables.find((item) => item.campaignId === campaign.id) ??
        marketing.deliverables[0]
      : undefined;
    const contact = marketing.state.delivery.contacts[0];
    if (!campaign || !deliverable || !contact) {
      toast.error("Add a campaign deliverable and contact first.");
      return;
    }
    const ok = marketing.simulate(`Recorded ${count} qualified lead${count === 1 ? "" : "s"}`, (draft) => {
      const batch = Date.now().toString(36);
      for (let index = 0; index < count; index += 1) {
        try {
          recordOutcome(draft, {
            kind: "lead",
            deliverableId: deliverable.id,
            contactId: contact.id,
            amountMinor: 0,
            reference: `LAB-${batch}-${index + 1}`,
            note: "Demo Lab monitor simulation",
          });
        } catch (error) {
          if (index === 0) {
            throw error instanceof Error ? error : new Error(String(error));
          }
          break;
        }
      }
    });
    if (ok) {
      toast.success(
        `Recorded ${count} qualified lead${count === 1 ? "" : "s"} on ${campaign.name}.`,
      );
    }
  }

  function clearOutcomes() {
    const deliverableIds = new Set(
      marketing.deliverables
        .filter((item) => item.campaignId === campaignId)
        .map((item) => item.id),
    );
    if (!deliverableIds.size) {
      toast.error("This campaign has no deliverables to clear.");
      return;
    }
    const ok = marketing.mutate("Cleared lab monitor outcomes", (draft) => {
      draft.outcomes = draft.outcomes.filter((outcome) => !deliverableIds.has(outcome.deliverableId));
    });
    if (ok) toast.info("Cleared recorded outcomes for this campaign.");
  }

  async function resetAgents() {
    const confirmed = await confirm({
      title: "Reset agents in this scope?",
      description: `${agents.scope.label} agents, runs, approvals and templates will be cleared. Other workspaces, clients and marketing records stay intact.`,
      confirmLabel: "Reset agents",
      variant: "destructive",
    });
    if (!confirmed) return;
    const result = agents.resetScope();
    if (!result.ok) toast.error(result.error ?? "Could not reset agents.");
    else toast.success("Agent records reset for this scope.");
  }

  return (
    <section className="border-t pt-4">
      <h3>Agents</h3>
      <p className="mb-2 text-xs text-muted-foreground">
        Fixture switches and injected failures for the active scope. No real accounts or sends.
      </p>
      <div className="space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={Boolean(agents.state.lab?.agentsDisabled)}
            onChange={(event) => {
              const result = agents.setLabControls({
                agentsDisabled: event.target.checked,
              });
              if (!result.ok) toast.error(result.error ?? "Could not update lab control.");
              else toast.info(
                event.target.checked
                  ? "Agents disabled for manual fallback."
                  : "Agents available again.",
              );
            }}
          />
          Disable agents (manual fallback)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={Boolean(agents.state.lab?.failNextRun)}
            onChange={(event) => {
              const result = agents.setLabControls({
                failNextRun: event.target.checked,
              });
              if (!result.ok) toast.error(result.error ?? "Could not update lab control.");
            }}
          />
          Fail next agent action
        </label>
        <div className="rounded-lg border border-[var(--lab-line)] p-3">
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Campaign monitor simulation
          </div>
          <label className="mb-2 grid gap-1 text-xs">
            Campaign
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={campaignId}
              onChange={(event) => setCampaignId(event.target.value)}
              aria-label="Lab monitor campaign"
            >
              {marketing.campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => recordLeads(1)}>
              Record 1 qualified lead
            </Button>
            <Button size="sm" variant="outline" onClick={() => recordLeads(100)}>
              Record 100 qualified leads
            </Button>
            <Button size="sm" variant="ghost" onClick={clearOutcomes}>
              Clear outcomes
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Use with clock advances (no data → threshold crossing → repeat evaluation → recovery).
            Budgets are never changed.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void resetAgents()}>
          Reset agents (this scope)
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const result = agents.replayEvent("lead_created:");
            if (!result.ok) toast.error(result.error ?? "Could not replay the event.");
            else if (result.removed === 0) toast.info("No processed lead event to replay yet.");
            else toast.info("Replayed the last lead event with the same event ID. Dedupe keeps one run.");
          }}
        >
          Replay last lead event (same ID)
        </Button>
      </div>
    </section>
  );
}
