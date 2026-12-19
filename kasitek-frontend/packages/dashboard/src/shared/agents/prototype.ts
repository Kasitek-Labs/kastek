import { resolveTimeZone, wallTimeInZone } from "../lib/timezone";
import { templateById } from "./templates";
import type { AgentRecord } from "./types";

export type PrototypeSupportState = {
  open: boolean;
  dayIndex: number;
  dayName: string;
  localTime: string;
  timezone: string;
  scheduleLabel: string;
  reason: string;
};

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function minutesOf(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return hours * 60 + minutes;
}

export function prototypeSupportState(
  agent: Pick<AgentRecord, "prototype">,
  at: number,
  fallbackTimezone = "Africa/Johannesburg",
): PrototypeSupportState {
  const prototype = agent.prototype;
  const timezone = resolveTimeZone(prototype?.timezone, resolveTimeZone(fallbackTimezone));
  const supportDays = prototype?.supportDays ?? [1, 2, 3, 4, 5];
  const supportStart = prototype?.supportStart ?? "09:00";
  const supportEnd = prototype?.supportEnd ?? "17:00";
  const wall = wallTimeInZone(at, timezone);
  const localTime = wall.slice(11, 16);
  const dateParts = wall.slice(0, 10).split("-").map(Number);
  const dayIndex = new Date(
    Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]),
  ).getUTCDay();
  const dayOpen = supportDays.includes(dayIndex);
  const minute = minutesOf(localTime);
  const start = minutesOf(supportStart);
  const end = minutesOf(supportEnd);
  const withinHours = minute >= start && minute < end;
  const open = dayOpen && withinHours && start < end;
  const dayName = DAY_NAMES[dayIndex] ?? "Today";
  const scheduleLabel = `${supportDays.length === 7 ? "Every day" : supportDays.map((entry) => DAY_NAMES[entry]?.slice(0, 3)).join(", ")} · ${supportStart}–${supportEnd} ${timezone}`;
  let reason = "Within support days and hours.";
  if (!dayOpen) reason = `${dayName} is outside configured support days.`;
  else if (start >= end) reason = "Support hours are not configured as a valid open range.";
  else if (minute < start) reason = `Before support hours (${supportStart}–${supportEnd} ${timezone}).`;
  else if (minute >= end) reason = `After support hours (${supportStart}–${supportEnd} ${timezone}).`;
  return {
    open,
    dayIndex,
    dayName,
    localTime,
    timezone,
    scheduleLabel,
    reason,
  };
}

export function missingPrototypeSources(agent: AgentRecord) {
  const template = templateById(agent.templateId);
  const required = template?.requiredKnowledge ?? ["business_profile"];
  return required.filter((kind) => {
    const source = agent.knowledge.find((item) => item.kind === kind);
    return !source || !source.enabled || source.state !== "connected";
  });
}

export type PrototypeSendGate = {
  allowed: boolean;
  kind?: "handover" | "out_of_hours" | "missing_source";
  reason?: string;
  escalation: string;
};

export function prototypeSendGate(
  agent: AgentRecord,
  at: number,
  fallbackTimezone = "Africa/Johannesburg",
): PrototypeSendGate {
  const prototype = agent.prototype;
  const owner = agent.ownerName || "a human owner";
  if (prototype?.handedOverAt) {
    return {
      allowed: false,
      kind: "handover",
      reason: "This test conversation was handed over to a human. Automated replies are paused until an explicit restart.",
      escalation: owner,
    };
  }
  const missing = missingPrototypeSources(agent);
  if (missing.length) {
    const labels = missing
      .map((kind) => agent.knowledge.find((source) => source.kind === kind)?.label ?? kind.replaceAll("_", " "))
      .join(", ");
    return {
      allowed: false,
      kind: "missing_source",
      reason: `Approved knowledge is missing or disconnected (${labels}). Capture the enquiry and hand over to a human.`,
      escalation: owner,
    };
  }
  const support = prototypeSupportState(agent, at, fallbackTimezone);
  if (!support.open) {
    return {
      allowed: false,
      kind: "out_of_hours",
      reason: `Outside support hours (${support.scheduleLabel}). ${support.reason} Capture the enquiry and escalate to ${owner}; do not send an automated reply.`,
      escalation: owner,
    };
  }
  return { allowed: true, escalation: owner };
}

export type PrototypeScenarioId =
  | "missing_source"
  | "out_of_hours"
  | "unavailable_slot"
  | "explicit_confirmation"
  | "competing_reservation"
  | "handover";

export type PrototypeScenarioResult = {
  id: PrototypeScenarioId;
  title: string;
  status: "pass" | "attention" | "info";
  behavior: string;
  escalation: string;
  sources: string[];
};

export function runPrototypeScenario(
  id: PrototypeScenarioId,
  input: {
    agent: AgentRecord;
    now: number;
    capacity: number;
    timezone?: string;
  },
): PrototypeScenarioResult {
  const { agent, now, capacity } = input;
  const owner = agent.ownerName || "a human owner";
  const timezone = resolveTimeZone(agent.prototype?.timezone, input.timezone);
  const support = prototypeSupportState(agent, now, timezone);
  const missing = missingPrototypeSources(agent);
  if (id === "missing_source") {
    const sourceLabels = agent.knowledge
      .filter((source) => source.enabled && source.state === "connected")
      .slice(0, 4)
      .map((source) => source.label);
    if (missing.length) {
      const labels = missing
        .map((kind) => agent.knowledge.find((source) => source.kind === kind)?.label ?? kind)
        .join(", ");
      return {
        id,
        title: "Missing source",
        status: "attention",
        behavior: `Required source missing or disconnected: ${labels}. The prototype refuses to guess, captures the enquiry and hands it over for manual handling.`,
        escalation: `Escalate to ${owner}. Activation stays blocked until required sources reconnect.`,
        sources: sourceLabels,
      };
    }
    return {
      id,
      title: "Missing source",
      status: "pass",
      behavior:
        "Required sources are connected. Disabling or revoking any required source blocks answers for that topic and hands the enquiry over instead of inventing a response.",
      escalation: `Escalate to ${owner}.`,
      sources: sourceLabels,
    };
  }
  if (id === "out_of_hours") {
    return {
      id,
      title: "Out-of-hours enquiry",
      status: support.open ? "pass" : "attention",
      behavior: `${support.open ? `Currently open (${support.localTime} ${timezone}). ` : `Currently closed (${support.localTime} ${timezone}). `}Outside ${support.scheduleLabel}, the prototype captures the enquiry, states the next staffed window and escalates without an automated reply.`,
      escalation: `Escalate to ${owner} at the next staffed period.`,
      sources: [`Hours: ${support.scheduleLabel}`, support.reason],
    };
  }
  if (id === "unavailable_slot") {
    return {
      id,
      title: "Unavailable slot",
      status: capacity <= 0 ? "attention" : "pass",
      behavior:
        capacity <= 0
          ? "Availability is 0. Offer a waitlist or handover; never confirm a booking."
          : `Availability is ${capacity}. If a slot becomes unavailable, the answer offers an alternative or waitlist and never confirms automatically.`,
      escalation: `Escalate booking conflicts to ${owner}.`,
      sources: [`Simulated capacity: ${capacity}`],
    };
  }
  if (id === "explicit_confirmation") {
    return {
      id,
      title: "Explicit booking confirmation",
      status: "pass",
      behavior:
        "Booking and customer-facing replies remain pending actions. A human must explicitly approve the exact action before capacity is reserved or a reply is simulated as sent.",
      escalation: `Approval required from an eligible owner or admin; escalate blockers to ${owner}.`,
      sources: ["Approval-gated: Confirm booking, Send booking reply"],
    };
  }
  if (id === "competing_reservation") {
    return {
      id,
      title: "Competing reservation",
      status: "pass",
      behavior:
        "Two requests compete for one remaining slot: the first approved confirmation reserves the slot and reduces capacity to 0; the second is blocked with 'No capacity remaining'. No duplicate reservation is created.",
      escalation: `Escalate the competing request to ${owner} for an alternative slot.`,
      sources: [`Simulated capacity: ${capacity}`],
    };
  }
  if (agent.prototype?.handedOverAt) {
    return {
      id,
      title: "Human handover",
      status: "attention",
      behavior: `This prototype was handed over to a human at ${new Date(agent.prototype.handedOverAt).toLocaleString("en-ZA")}. Automated replies stay paused until an explicit restart; handed-off conversations never restart automatically.`,
      escalation: `Human owner handles the conversation: ${owner}.`,
      sources: ["Handover active"],
    };
  }
  return {
    id,
    title: "Human handover",
    status: "pass",
    behavior:
      "Handover cancels pending agent actions, marks the conversation handed over and pauses automated replies. A human reply or explicit restart is required; it never restarts automatically.",
    escalation: `Handover target: ${owner}.`,
    sources: ["Approval-gated actions are cancelled on handover"],
  };
}

export const PROTOTYPE_SCENARIOS: Array<{ id: PrototypeScenarioId; label: string }> = [
  { id: "missing_source", label: "Missing source" },
  { id: "out_of_hours", label: "Out-of-hours" },
  { id: "unavailable_slot", label: "Unavailable slot" },
  { id: "explicit_confirmation", label: "Booking confirmation" },
  { id: "competing_reservation", label: "Competing reservation" },
  { id: "handover", label: "Handover" },
];
