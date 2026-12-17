import type { AgentRecord, AgentTrigger } from "./types";

export function normalizeMentionKey(value: string) {
  return value
    .toLowerCase()
    .replace(/^\s*@/, "")
    .replace(/[\s._-]+/g, "");
}

/**
 * Finds active agents explicitly mentioned with @Name in comment or task text.
 * Matches the agent's first name token or its full name with spaces/separators
 * removed (for example @Maya or @ContentCreator for "Content Creator").
 */
export function extractAgentMentions(text: string, agents: AgentRecord[]) {
  const tokens = Array.from(text.matchAll(/@([\p{L}\p{N}][\p{L}\p{N}._-]*)/gu)).map(
    (match) => match[1],
  );
  if (!tokens.length) return [];
  const seen = new Set<string>();
  const matches: AgentRecord[] = [];
  for (const token of tokens) {
    const key = normalizeMentionKey(token);
    if (!key) continue;
    const agent = agents.find((item) => {
      if (item.status !== "active") return false;
      const nameParts = item.name.trim().split(/\s+/);
      const firstName = normalizeMentionKey(nameParts[0] ?? "");
      return key === normalizeMentionKey(item.name) || key === firstName;
    });
    if (agent && !seen.has(agent.id)) {
      seen.add(agent.id);
      matches.push(agent);
    }
  }
  return matches;
}

export function canAgentRespondToMention(agent: AgentRecord) {
  if (agent.status !== "active") return false;
  return agent.triggers.some(
    (trigger) =>
      trigger.enabled && (trigger.kind === "mention" || trigger.kind === "on_request"),
  );
}

export function eventTriggersFor(agent: AgentRecord, event: AgentTrigger["event"]) {
  if (agent.status !== "active") return [];
  return agent.triggers.filter(
    (trigger) =>
      trigger.enabled && trigger.kind === "event" && trigger.event === event,
  );
}

export function mentionInstruction(agent: AgentRecord, text: string, sourceLabel?: string) {
  return `Comment mention for ${agent.name}${sourceLabel ? ` on ${sourceLabel}` : ""}: ${text}`;
}

export function triggerKindLabel(trigger: AgentTrigger) {
  if (trigger.kind === "event" && trigger.event) {
    return trigger.event.replaceAll("_", " ");
  }
  return trigger.kind;
}
