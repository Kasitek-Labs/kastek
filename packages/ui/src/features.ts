/**
 * Feature graduation registry (Plan 02 §5).
 *
 * One source of truth for which shared-UI features exist and how far
 * they have graduated:
 * - experimental: Lab/Demo-prototype only, hidden in Demo profile, absent in prod
 * - approved:     shared module exists, Lab adopted, prod adapter pending
 * - integrated:   shared module wired in Demo and at least one real product
 * - stable:       shared module in Demo + all real products, parity verified
 *
 * Demo profile gating and future prod nav composition read this registry
 * instead of ad-hoc per-route checks.
 */

export type FeatureState = "experimental" | "approved" | "integrated" | "stable";

export type FeatureId =
  | "shell"
  | "overview"
  | "content"
  | "calendar"
  | "contacts"
  | "inbox"
  | "bookings"
  | "calls"
  | "analytics"
  | "settings"
  | "developers"
  | "connections"
  | "templates"
  | "posts"
  | "campaigns"
  | "work"
  | "tasks"
  | "catalog"
  | "members";

export type FeatureRegistration = {
  state: FeatureState;
  /** Why it is held at this state (deferred/blocked rationale), when relevant. */
  note?: string;
};

export const FEATURE_REGISTRY: Record<FeatureId, FeatureRegistration> = {
  shell: { state: "stable" },
  overview: { state: "integrated" },
  content: { state: "integrated" },
  calendar: { state: "approved", note: "Shared primitives in Labs; prod week-view adoption pending." },
  contacts: { state: "approved", note: "Shared screen adopted in Growth Lab; prod manager adoption pending." },
  inbox: { state: "experimental" },
  bookings: { state: "experimental" },
  calls: { state: "experimental" },
  analytics: { state: "experimental", note: "Standalone analytics page reuses shared Overview; full screen extraction pending." },
  settings: { state: "experimental" },
  developers: { state: "experimental" },
  connections: { state: "experimental" },
  templates: { state: "experimental" },
  posts: { state: "experimental" },
  campaigns: {
    state: "experimental",
    note: "Deferred by owner: prod campaigns remain backend-only until redesigned; Lab screens are prototype-only.",
  },
  work: { state: "experimental", note: "Lab-only concept, no prod equivalent." },
  tasks: { state: "experimental", note: "Lab-only concept, no prod equivalent." },
  catalog: { state: "experimental", note: "Lab component catalog, not a product feature." },
  members: { state: "experimental", note: "Agency placeholder, no prod equivalent screen yet." },
};

export function featureState(id: FeatureId): FeatureState {
  return FEATURE_REGISTRY[id].state;
}

/** Demo profile shows everything except experimental features. */
export function featureVisibleInDemo(id: FeatureId): boolean {
  return FEATURE_REGISTRY[id].state !== "experimental";
}
