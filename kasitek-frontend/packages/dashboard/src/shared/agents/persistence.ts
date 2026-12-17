import { emptyAgentsState } from "./factory";
import type {
  AgentActivityEvent,
  AgentChatMessage,
  AgentRecord,
  AgentRun,
  AgentTemplate,
  AgentsState,
} from "./types";

export const AGENTS_SCHEMA_VERSION = 1 as const;
export const AGENTS_STORAGE_PREFIX = "kasitek-lab:agents:v1:";

export function isAgentRecord(value: unknown): value is AgentRecord {
  if (!value || typeof value !== "object") return false;
  const agent = value as Record<string, unknown>;
  return (
    agent.schema === 1 &&
    typeof agent.id === "string" &&
    typeof agent.name === "string" &&
    typeof agent.role === "string" &&
    typeof agent.ownerName === "string" &&
    typeof agent.product === "string" &&
    typeof agent.workspaceId === "string" &&
    typeof agent.scopeKind === "string" &&
    typeof agent.status === "string" &&
    ["draft", "active", "paused", "archived"].includes(String(agent.status)) &&
    typeof agent.configRevision === "number" &&
    (agent.autonomy === undefined ||
      ["assistant", "supervised", "autonomous"].includes(String(agent.autonomy))) &&
    Array.isArray(agent.responsibilities) &&
    Array.isArray(agent.knowledge) &&
    Array.isArray(agent.grants) &&
    Array.isArray(agent.triggers) &&
    Boolean(agent.limits && typeof agent.limits === "object")
  );
}

export function isAgentRun(value: unknown): value is AgentRun {
  if (!value || typeof value !== "object") return false;
  const run = value as Record<string, unknown>;
  return (
    typeof run.id === "string" &&
    typeof run.agentId === "string" &&
    typeof run.title === "string" &&
    typeof run.instruction === "string" &&
    typeof run.createdAt === "number" &&
    Array.isArray(run.actions) &&
    Array.isArray(run.outputs) &&
    Array.isArray(run.evidence) &&
    typeof run.status === "string"
  );
}

export function isAgentsState(value: unknown): value is AgentsState {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  return (
    state.schema === AGENTS_SCHEMA_VERSION &&
    Number.isSafeInteger(state.revision) &&
    (state.revision as number) >= 0 &&
    Array.isArray(state.agents) &&
    state.agents.every(isAgentRecord) &&
    Array.isArray(state.runs) &&
    state.runs.every(isAgentRun) &&
    Array.isArray(state.activity) &&
    state.activity.every(
      (event) =>
        Boolean(event) &&
        typeof (event as AgentActivityEvent).id === "string" &&
        typeof (event as AgentActivityEvent).label === "string",
    ) &&
    Array.isArray(state.chats) &&
    state.chats.every(
      (message) =>
        Boolean(message) &&
        typeof (message as AgentChatMessage).id === "string" &&
        typeof (message as AgentChatMessage).text === "string",
    ) &&
    Array.isArray(state.customTemplates) &&
    state.customTemplates.every(
      (template) =>
        Boolean(template) &&
        typeof (template as AgentTemplate).id === "string" &&
        typeof (template as AgentTemplate).name === "string",
    )
  );
}

export function parseAgentsState(raw: string): AgentsState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Unsupported or damaged agent data");
  }
  if (!isAgentsState(parsed)) throw new Error("Unsupported or damaged agent data");
  return parsed;
}

export function openAgentsScope(scopeKey: string, now = Date.now()) {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return { state: emptyAgentsState(), raw: null as string | null, problem: "" };
  }
  try {
    const raw = window.localStorage.getItem(scopeKey);
    if (raw === null) {
      const state = emptyAgentsState();
      return { state, raw: null as string | null, problem: "" };
    }
    return { state: parseAgentsState(raw), raw, problem: "" };
  } catch {
    return {
      state: emptyAgentsState(),
      raw: null as string | null,
      problem: "Agent storage is unavailable or contains incompatible data. Saved data was not overwritten.",
    };
  }
}

export function readAgentsScope(scopeKey: string): AgentsState {
  try {
    const raw = window.localStorage.getItem(scopeKey);
    if (raw === null) return emptyAgentsState();
    return parseAgentsState(raw);
  } catch {
    return emptyAgentsState();
  }
}
