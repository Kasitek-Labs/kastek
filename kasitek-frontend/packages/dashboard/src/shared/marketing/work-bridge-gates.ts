import { resolveTimeZone } from "../lib/timezone";
import { dayAt, type LabState } from "./lab-state";
import type { OperationalGate } from "./marketing-types";
import { campaignHref, type WorkRouteContext } from "./work-bridge-route";

export type WorkCampaignGateStatus = "done" | "overdue" | "blocked" | "open";

export type WorkCampaignGateDependency = {
  id: string;
  title: string;
  done: boolean;
};

export type WorkCampaignGate = {
  id: string;
  title: string;
  detail: string;
  campaignId: string;
  campaignName: string;
  owner: string;
  dueLabel: string;
  dueToday: boolean;
  overdue: boolean;
  blocking: boolean;
  category: OperationalGate["category"];
  categoryLabel: string;
  phaseKey: OperationalGate["phaseKey"];
  done: boolean;
  status: WorkCampaignGateStatus;
  dependencies: WorkCampaignGateDependency[];
  blocked: boolean;
  blockedBy: WorkCampaignGateDependency[];
  planHref: string;
  source: "campaign";
};

const CATEGORY_LABELS: Record<OperationalGate["category"], string> = {
  qa: "QA",
  approval: "Approval",
  tracking: "Tracking",
  audience: "Audience",
  rollback: "Rollback",
};

export function gateCategoryLabel(category: OperationalGate["category"]) {
  return CATEGORY_LABELS[category] ?? category;
}

export function buildWorkCampaignGates({
  state,
  route,
  workspaceTimeZone,
}: {
  state: LabState;
  route: WorkRouteContext;
  workspaceTimeZone?: string;
}): WorkCampaignGate[] {
  const zone = resolveTimeZone(workspaceTimeZone, "Africa/Johannesburg");
  const now = Number.isFinite(state?.now) ? state.now : Date.now();
  const today = dayAt(now, zone);
  const rawGates = Array.isArray(state?.gates) ? state.gates : [];
  const gateById = new Map<string, OperationalGate>();
  for (const gate of rawGates) {
    if (gate?.id && !gateById.has(gate.id)) gateById.set(gate.id, gate);
  }
  const campaigns = new Map(
    (Array.isArray(state?.campaigns) ? state.campaigns : []).map((campaign) => [
      campaign.id,
      campaign,
    ]),
  );

  const rows: WorkCampaignGate[] = [];
  for (const gate of gateById.values()) {
    const campaign = campaigns.get(gate.campaignId);
    const dueLabel = gate.dueLabel ?? "";
    const isoDue = /^\d{4}-\d{2}-\d{2}$/.test(dueLabel);
    const overdue = !gate.done && isoDue && dueLabel < today;
    const dueToday = !gate.done && isoDue && dueLabel === today;
    const dependencies = (gate.dependsOn ?? []).map((id) => {
      const dependency = gateById.get(id);
      return {
        id,
        title: dependency?.title ?? id,
        done: Boolean(dependency?.done),
      };
    });
    const blockedBy = dependencies.filter((dependency) => !dependency.done);
    const blocked = !gate.done && blockedBy.length > 0;
    const status: WorkCampaignGateStatus = gate.done
      ? "done"
      : overdue
        ? "overdue"
        : blocked
          ? "blocked"
          : "open";
    rows.push({
      id: gate.id,
      title: gate.title,
      detail: gate.detail,
      campaignId: gate.campaignId,
      campaignName: campaign?.name ?? "Campaign",
      owner: gate.owner,
      dueLabel,
      dueToday,
      overdue,
      blocking: gate.blocking,
      category: gate.category,
      categoryLabel: gateCategoryLabel(gate.category),
      phaseKey: gate.phaseKey,
      done: gate.done,
      status,
      dependencies,
      blocked,
      blockedBy,
      planHref: campaignHref(route, gate.campaignId, "Plan"),
      source: "campaign",
    });
  }

  const statusOrder: Record<WorkCampaignGateStatus, number> = {
    overdue: 0,
    blocked: 1,
    open: 2,
    done: 3,
  };
  return rows.sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      a.dueLabel.localeCompare(b.dueLabel) ||
      a.title.localeCompare(b.title),
  );
}
