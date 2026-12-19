import type {
  AgentActivityEvent,
  AgentRecord,
  AgentRun,
  AgentRunAction,
  AgentScopeInfo,
} from "./types";
import { canManageAgent } from "./policy";

export type PendingApproval = {
  run: AgentRun;
  action: AgentRunAction;
  agent?: AgentRecord;
};

export function pendingApprovals(
  runs: AgentRun[],
  agents: AgentRecord[],
  scope?: AgentScopeInfo,
): PendingApproval[] {
  const list: PendingApproval[] = [];
  for (const run of runs) {
    if (run.status === "cancelled" || run.status === "handed_over") continue;
    for (const action of run.actions) {
      if (action.status !== "pending" || !action.requiresApproval) continue;
      if (scope?.isReviewer && !action.clientVisible) continue;
      list.push({
        run,
        action,
        agent: agents.find((agent) => agent.id === run.agentId),
      });
    }
  }
  return list.sort((left, right) => right.run.createdAt - left.run.createdAt);
}

export function agentRuns(runs: AgentRun[], agentId: string) {
  return runs
    .filter((run) => run.agentId === agentId)
    .sort((left, right) => right.createdAt - left.createdAt);
}

export function latestRun(runs: AgentRun[], agentId: string) {
  return agentRuns(runs, agentId)[0];
}

export function agentNeedsAttention(agent: AgentRecord, runs: AgentRun[]) {
  const reasons: string[] = [];
  if (agent.status === "paused") reasons.push("Paused");
  const scoped = agentRuns(runs, agent.id);
  const pending = scoped.reduce(
    (count, run) =>
      count +
      run.actions.filter((action) => action.status === "pending" && action.requiresApproval).length,
    0,
  );
  if (pending) reasons.push(`${pending} approval${pending === 1 ? "" : "s"} waiting`);
  const blocked = scoped.find((run) => run.status === "blocked" || run.status === "failed");
  if (blocked) reasons.push(blocked.status === "failed" ? "Run failed" : "Blocked");
  const missingKnowledge = agent.knowledge.some(
    (source) => source.enabled && (source.state === "revoked" || source.state === "disconnected"),
  );
  if (missingKnowledge && agent.status === "active") reasons.push("Knowledge needs attention");
  return reasons;
}

export function visibleAgentsForScope(agents: AgentRecord[], scope: AgentScopeInfo) {
  if (scope.isReviewer) return [];
  return agents.filter((agent) => {
    if (scope.kind === "agency_client") return agent.clientId === scope.clientId;
    if (scope.kind === "personal") return agent.scopeKind === "personal";
    if (scope.kind === "organization") return !agent.clientId;
    return true;
  });
}

export function visibleActivityForScope(
  activity: AgentActivityEvent[],
  scope: AgentScopeInfo,
): AgentActivityEvent[] {
  if (!scope.isReviewer) return activity;
  return [];
}

export function editableDraft(scope: AgentScopeInfo) {
  return canManageAgent(scope);
}

export function formatSimulatedCost(minor: number) {
  return `R${(minor / 100).toFixed(2)}`;
}

export function runDurationLabel(run: AgentRun) {
  if (!run.finishedAt) return "In progress";
  const seconds = Math.max(0, Math.round((run.finishedAt - run.createdAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return `${minutes}m`;
}

export function sortActivity(items: AgentActivityEvent[]) {
  return [...items].sort((left, right) => right.at - left.at);
}
