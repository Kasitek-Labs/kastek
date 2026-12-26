import type { LabState } from "./lab-state";
import type { DemoRecipient } from "./delivery-audience";

const DAY = 86_400_000;

export type SegmentConditionField =
  | "tag"
  | "list"
  | "product"
  | "purchase_count"
  | "spend_minor"
  | "recency_days"
  | "bookings"
  | "lead_stage"
  | "previous_campaign"
  | "last_contact_days";

export type SegmentConditionOperator =
  | "is"
  | "is_not"
  | "gte"
  | "lte"
  | "within_days"
  | "older_than_days";

export type SegmentCondition = {
  id: string;
  kind: "condition";
  field: SegmentConditionField;
  operator: SegmentConditionOperator;
  value: string | number;
  windowDays?: number;
};

export type SegmentGroup = {
  id?: string;
  kind: "group";
  match: "all" | "any";
  children: SegmentNode[];
  exclude?: SegmentNode[];
};

export type SegmentNode = SegmentGroup | SegmentCondition;

export type SegmentMode = "fixed" | "dynamic";

export type MarketingSegment = {
  id: string;
  name: string;
  description?: string;
  owner: string;
  mode: SegmentMode;
  definition: SegmentGroup;
  fixedContactIds?: string[];
  lastSnapshotIds?: string[];
  lastEvaluatedAt?: number;
  createdAt: number;
  archived?: boolean;
};

export type SegmentConditionResult = {
  condition: SegmentCondition;
  matched: boolean;
  reason: string;
};

export type SegmentMatch = {
  contact: DemoRecipient;
  matched: boolean;
  reasons: string[];
  conditionResults: SegmentConditionResult[];
};

export type SegmentEvaluation = {
  segment: MarketingSegment;
  evaluatedAt: number;
  rows: SegmentMatch[];
  matchedIds: string[];
  matchedCount: number;
  suppressedCount: number;
};

export type SegmentRecalculation = {
  segmentId: string;
  mode: SegmentMode;
  added: string[];
  removed: string[];
  unchanged: string[];
  suppressed: string[];
  evaluatedAt: number;
};

export function conditionId() {
  return `segcond_${Math.random().toString(36).slice(2, 10)}`;
}

export function condition(
  field: SegmentConditionField,
  operator: SegmentConditionOperator,
  value: string | number,
  windowDays?: number,
): SegmentCondition {
  return {
    id: conditionId(),
    kind: "condition",
    field,
    operator,
    value,
    ...(windowDays ? { windowDays } : {}),
  };
}

export function group(
  match: "all" | "any",
  children: SegmentNode[],
  exclude?: SegmentNode[],
): SegmentGroup {
  return {
    id: `seggroup_${Math.random().toString(36).slice(2, 10)}`,
    kind: "group",
    match,
    children,
    ...(exclude?.length ? { exclude } : {}),
  };
}

export function fieldLabel(field: SegmentConditionField): string {
  return {
    tag: "Tag",
    list: "List",
    product: "Product",
    purchase_count: "Purchase count",
    spend_minor: "Spend",
    recency_days: "Purchase recency",
    bookings: "Bookings",
    lead_stage: "Lead stage",
    previous_campaign: "Previous campaign",
    last_contact_days: "Last contact",
  }[field];
}

export function operatorLabel(operator: SegmentConditionOperator): string {
  return {
    is: "is",
    is_not: "is not",
    gte: "at least",
    lte: "at most",
    within_days: "within",
    older_than_days: "older than",
  }[operator];
}

function outcomesFor(state: LabState, contactId: string) {
  return state.outcomes.filter((outcome) => outcome.contactId === contactId);
}

function inWindow(state: LabState, at: number, windowDays?: number) {
  if (!windowDays) return true;
  return state.now - at <= windowDays * DAY;
}

function purchaseOutcomes(state: LabState, contactId: string, windowDays?: number) {
  return outcomesFor(state, contactId).filter(
    (outcome) => outcome.kind === "purchase" && inWindow(state, outcome.at, windowDays),
  );
}

function lastContactAt(state: LabState, contactId: string): number | null {
  const outcomeTimes = outcomesFor(state, contactId).map((outcome) => outcome.at);
  const attemptTimes = state.delivery.attempts
    .filter(
      (attempt) =>
        attempt.contactId === contactId &&
        !["queued", "held", "skipped", "cancelled"].includes(attempt.status),
    )
    .map((attempt) => attempt.at);
  const times = [...outcomeTimes, ...attemptTimes];
  return times.length ? Math.max(...times) : null;
}

function compareNumber(actual: number, operator: SegmentConditionOperator, expected: number) {
  if (operator === "is" || operator === "gte" || operator === "within_days") return actual >= expected;
  if (operator === "lte" || operator === "older_than_days") return actual <= expected;
  if (operator === "is_not") return actual !== expected;
  return false;
}

function numericWindowLabel(windowDays?: number) {
  return windowDays ? ` in ${windowDays}d` : "";
}

export function evaluateCondition(
  state: LabState,
  contact: DemoRecipient,
  item: SegmentCondition,
): SegmentConditionResult {
  const value = item.value;
  const textValue = String(value).trim().toLowerCase();
  const numericValue = typeof value === "number" ? value : Number(value);
  let matched = false;
  let reason = "";

  switch (item.field) {
    case "tag": {
      const tags = contact.tags.map((tag) => tag.toLowerCase());
      const has = tags.includes(textValue);
      matched = item.operator === "is_not" ? !has : has;
      reason = `Tag ${matched ? "matches" : "does not match"} “${value}” (${contact.tags.join(", ") || "none"})`;
      break;
    }
    case "list": {
      const list = (contact.tags[0] ?? "").toLowerCase();
      const has = list === textValue;
      matched = item.operator === "is_not" ? !has : has;
      reason = `List ${matched ? "matches" : "does not match"} “${value}” (${contact.tags[0] ?? "none"})`;
      break;
    }
    case "product": {
      const has = outcomesFor(state, contact.id).some(
        (outcome) =>
          outcome.kind === "purchase" &&
          (outcome.productId ?? outcome.reference ?? "").toLowerCase() === textValue,
      );
      matched = item.operator === "is_not" ? !has : has;
      reason = `Product ${matched ? "has been" : "has not been"} purchased (${value})`;
      break;
    }
    case "purchase_count": {
      const actual = purchaseOutcomes(state, contact.id, item.windowDays).length;
      matched = compareNumber(actual, item.operator, numericValue);
      reason = `${actual} purchase${actual === 1 ? "" : "s"}${numericWindowLabel(item.windowDays)} (${operatorLabel(item.operator)} ${numericValue})`;
      break;
    }
    case "spend_minor": {
      const actual = purchaseOutcomes(state, contact.id, item.windowDays).reduce(
        (sum, outcome) => sum + outcome.amountMinor,
        0,
      );
      matched = compareNumber(actual, item.operator, numericValue);
      reason = `Spend R${(actual / 100).toFixed(2)}${numericWindowLabel(item.windowDays)} (${operatorLabel(item.operator)} R${(numericValue / 100).toFixed(2)})`;
      break;
    }
    case "recency_days": {
      const latest = purchaseOutcomes(state, contact.id).sort((a, b) => b.at - a.at)[0];
      if (!latest) {
        matched = item.operator === "is_not";
        reason = "No purchase history";
      } else {
        const days = Math.floor((state.now - latest.at) / DAY);
        matched = compareNumber(days, item.operator, numericValue);
        reason = `Last purchase ${days}d ago (${operatorLabel(item.operator)} ${numericValue}d)`;
      }
      break;
    }
    case "bookings": {
      const actual = outcomesFor(state, contact.id).filter(
        (outcome) => outcome.kind === "booking" && inWindow(state, outcome.at, item.windowDays),
      ).length;
      const count = Math.max(actual, contact.booked ? 1 : 0);
      matched = compareNumber(count, item.operator, numericValue);
      reason = `${count} booking${count === 1 ? "" : "s"}${numericWindowLabel(item.windowDays)} (${operatorLabel(item.operator)} ${numericValue})`;
      break;
    }
    case "lead_stage": {
      const stage = contact.stage.toLowerCase();
      const has = stage === textValue;
      matched = item.operator === "is_not" ? !has : has;
      reason = `Lead stage ${matched ? "is" : "is not"} ${contact.stage}`;
      break;
    }
    case "previous_campaign": {
      const has = outcomesFor(state, contact.id).some((outcome) => {
        const deliverable = state.deliverables.find((item) => item.id === outcome.deliverableId);
        return deliverable?.campaignId === value;
      });
      matched = item.operator === "is_not" ? !has : has;
      reason = `Previous campaign ${matched ? "matched" : "did not match"} (${value})`;
      break;
    }
    case "last_contact_days": {
      const last = lastContactAt(state, contact.id);
      if (last === null) {
        matched = false;
        reason = "No contact history yet";
      } else {
        const days = Math.max(0, Math.floor((state.now - last) / DAY));
        if (item.operator === "within_days") matched = days <= numericValue;
        else if (item.operator === "older_than_days") matched = days > numericValue;
        else matched = compareNumber(days, item.operator, numericValue);
        reason = `Last contact ${days}d ago (${operatorLabel(item.operator)} ${numericValue}d)`;
      }
      break;
    }
  }

  return { condition: item, matched, reason };
}

export function evaluateNode(
  state: LabState,
  contact: DemoRecipient,
  node: SegmentNode,
): { matched: boolean; reasons: string[]; conditionResults: SegmentConditionResult[] } {
  if (node.kind === "condition") {
    const result = evaluateCondition(state, contact, node);
    return {
      matched: result.matched,
      reasons: [`${result.matched ? "✓" : "✕"} ${result.reason}`],
      conditionResults: [result],
    };
  }

  const childResults = node.children.map((child) => evaluateNode(state, contact, child));
  const exclusions = (node.exclude ?? []).map((child) => evaluateNode(state, contact, child));
  const childrenMatch =
    node.match === "all"
      ? childResults.every((result) => result.matched)
      : childResults.some((result) => result.matched);
  const excluded = exclusions.some((result) => result.matched);
  const matched = childrenMatch && !excluded;
  const reasons = [
    ...childResults.map((result) =>
      `${result.matched ? "✓" : "✕"} ${result.matched ? "Condition met" : "Condition not met"}: ${result.reasons.join("; ")}`,
    ),
    ...exclusions.map((result) =>
      `${result.matched ? "✕ Excluded" : "✓ Not excluded"}: ${result.reasons.join("; ")}`,
    ),
  ];
  return {
    matched,
    reasons,
    conditionResults: [
      ...childResults.flatMap((result) => result.conditionResults),
      ...exclusions.flatMap((result) => result.conditionResults),
    ],
  };
}

export function defaultSegmentDefinition(): SegmentGroup {
  return group("all", [condition("tag", "is", "vip")]);
}

export function seedSegments(): MarketingSegment[] {
  return [
    {
      id: "segment_vip",
      name: "VIP customers",
      description: "Customers tagged VIP or on the existing customers list.",
      owner: "Maya",
      mode: "dynamic",
      definition: group("any", [condition("tag", "is", "vip"), condition("tag", "is", "customer")]),
      createdAt: 0,
    },
    {
      id: "segment_workshop",
      name: "Workshop attendees",
      description: "People on the workshop attendees list.",
      owner: "Maya",
      mode: "fixed",
      definition: group("all", [condition("list", "is", "workshop attendees")]),
      createdAt: 0,
    },
    {
      id: "segment_bookers",
      name: "Recent bookers",
      description: "Anyone with a confirmed booking in the last 90 days.",
      owner: "Nadia",
      mode: "dynamic",
      definition: group("all", [condition("bookings", "gte", 1, 90)]),
      createdAt: 0,
    },
  ];
}

export function segmentMembers(state: LabState, segment: MarketingSegment): DemoRecipient[] {
  if (segment.mode === "fixed") {
    const ids = new Set(segment.fixedContactIds ?? []);
    return state.delivery.contacts.filter((contact) => ids.has(contact.id));
  }
  return state.delivery.contacts.filter(
    (contact) => evaluateNode(state, contact, segment.definition).matched,
  );
}

export function evaluateSegment(state: LabState, segment: MarketingSegment): SegmentEvaluation {
  const fixed = segment.mode === "fixed" ? new Set(segment.fixedContactIds ?? []) : null;
  const rows = state.delivery.contacts.map((contact) => {
    const evaluated = evaluateNode(state, contact, segment.definition);
    const matched = fixed ? fixed.has(contact.id) : evaluated.matched;
    return {
      contact,
      matched,
      reasons: fixed
        ? [
            ...evaluated.reasons,
            fixed.has(contact.id)
              ? "Fixed membership includes this contact"
              : "Fixed membership excludes this contact until recalculated",
          ]
        : evaluated.reasons,
      conditionResults: evaluated.conditionResults,
    };
  });
  const matched = rows.filter((row) => row.matched);
  return {
    segment,
    evaluatedAt: state.now,
    rows,
    matchedIds: matched.map((row) => row.contact.id),
    matchedCount: matched.length,
    suppressedCount: matched.filter((row) => !row.contact.consent).length,
  };
}

export function previewSegmentRecalculation(
  state: LabState,
  segment: MarketingSegment,
): SegmentRecalculation {
  const definitionMatches = state.delivery.contacts
    .filter((contact) => evaluateNode(state, contact, segment.definition).matched)
    .map((contact) => contact.id);
  const currentIds =
    segment.mode === "fixed"
      ? (segment.fixedContactIds ?? [])
      : (segment.lastSnapshotIds ?? definitionMatches);
  const current = new Set(currentIds);
  const next = new Set(definitionMatches);
  const added = definitionMatches.filter((id) => !current.has(id));
  const removed = currentIds.filter((id) => !next.has(id));
  const unchanged = definitionMatches.filter((id) => current.has(id));
  const suppressed = state.delivery.contacts
    .filter((contact) => next.has(contact.id) && !contact.consent)
    .map((contact) => contact.id);
  return {
    segmentId: segment.id,
    mode: segment.mode,
    added,
    removed,
    unchanged,
    suppressed,
    evaluatedAt: state.now,
  };
}

export function recalculateSegment(state: LabState, segmentId: string): SegmentRecalculation | null {
  const segment = state.segments.find((item) => item.id === segmentId);
  if (!segment) return null;
  const preview = previewSegmentRecalculation(state, segment);
  const nextIds = state.delivery.contacts
    .filter((contact) => evaluateNode(state, contact, segment.definition).matched)
    .map((contact) => contact.id);
  if (segment.mode === "fixed") segment.fixedContactIds = nextIds;
  else segment.lastSnapshotIds = nextIds;
  segment.lastEvaluatedAt = state.now;
  return preview;
}

export function segmentUsage(state: LabState, segmentId: string): number {
  return Object.values(state.delivery.audiences).filter((rules) =>
    (rules.segmentIds ?? []).includes(segmentId),
  ).length;
}

export function segmentById(state: LabState, segmentId: string) {
  return state.segments.find((segment) => segment.id === segmentId);
}

export function duplicateSegment(segment: MarketingSegment, name: string): MarketingSegment {
  return {
    ...structuredClone(segment),
    id: `segment_${Math.random().toString(36).slice(2, 10)}`,
    name,
    createdAt: Date.now(),
    lastEvaluatedAt: undefined,
    archived: false,
    lastSnapshotIds: segment.mode === "dynamic" ? segment.lastSnapshotIds : undefined,
  };
}
