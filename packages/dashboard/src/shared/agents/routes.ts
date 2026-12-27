import type { AgentScopeInfo } from "./types";

export function agentHubPath(scope: Pick<AgentScopeInfo, "product" | "clientId">) {
  return scope.product === "agency" && scope.clientId
    ? `/agency/clients/${scope.clientId}/agents`
    : scope.product === "agency"
      ? "/agency/agents"
      : "/growth/agents";
}

export function agentDetailPath(
  scope: Pick<AgentScopeInfo, "product" | "clientId">,
  agentId: string,
) {
  return `${agentHubPath(scope)}/${encodeURIComponent(agentId)}`;
}

export function agentEditPath(
  scope: Pick<AgentScopeInfo, "product" | "clientId">,
  agentId: string,
) {
  return `${agentHubPath(scope)}/${encodeURIComponent(agentId)}/edit`;
}

export function agentNewPath(scope: Pick<AgentScopeInfo, "product" | "clientId">) {
  return `${agentHubPath(scope)}/new`;
}

export function contentStudioPath(scope: Pick<AgentScopeInfo, "product" | "clientId">) {
  return scope.product === "agency" && scope.clientId
    ? `/agency/clients/${scope.clientId}/content`
    : scope.product === "agency"
      ? "/agency/overview"
      : "/growth/content";
}

export function tasksPath(scope: Pick<AgentScopeInfo, "product" | "clientId">) {
  return scope.product === "agency" ? agentHubPath(scope) : "/growth/tasks";
}

export function agencyClientAgentHubPath(clientId: string) {
  return `/agency/clients/${clientId}/agents`;
}

export function agencyClientAgentDetailPath(clientId: string, agentId: string) {
  return `/agency/clients/${clientId}/agents/${encodeURIComponent(agentId)}`;
}

export function agentInitialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
