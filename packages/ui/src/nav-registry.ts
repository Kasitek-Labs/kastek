import type { FeatureId } from "./features.js";
import type { LabNavGroup, LabNavItem } from "./shell/nav.js";

/**
 * Single-source navigation registry (Plan 02 whole-frontend extraction).
 *
 * Both the Demo apps and the real products build their sidebar nav from
 * this one definition — adding an item here (with its route wired in each
 * app) makes it appear everywhere the item is visible. Visibility is
 * explicit per environment: experimental Lab-only items stay out of prod,
 * deferred items (campaigns) stay out of prod nav until promoted.
 * Icons are resolved by each app (iconKey -> host icon component) so the
 * registry stays renderer-agnostic.
 */

export type NavItemDef = {
  id: string;
  label: string;
  group: string;
  iconKey: string;
  demoHref?: string;
  prodHref?: string;
  feature?: FeatureId;
  /** Billing feature key (prod gating); locked items link to lockedHref. */
  featureKey?: string;
  tourId?: string;
  demoVisible: boolean;
  prodVisible: boolean;
};

export const GROWTH_NAV_REGISTRY: NavItemDef[] = [
  { id: "overview", label: "Overview", group: "Home", iconKey: "overview", demoHref: "/workspace", prodHref: "/workspace", feature: "overview", tourId: "overview", demoVisible: true, prodVisible: true },
  { id: "work", label: "My work", group: "Home", iconKey: "work", demoHref: "/work", feature: "work", demoVisible: true, prodVisible: false },
  { id: "tasks", label: "Tasks", group: "Home", iconKey: "tasks", demoHref: "/tasks", feature: "tasks", demoVisible: true, prodVisible: false },
  { id: "inbox", label: "Inbox", group: "Customer", iconKey: "inbox", demoHref: "/inbox", prodHref: "/inbox", feature: "inbox", tourId: "inbox", demoVisible: true, prodVisible: true },
  { id: "calls", label: "Calls", group: "Customer", iconKey: "calls", demoHref: "/calls", prodHref: "/calls", feature: "calls", demoVisible: true, prodVisible: true },
  { id: "contacts", label: "Contacts", group: "Customer", iconKey: "contacts", demoHref: "/contacts", prodHref: "/contacts", feature: "contacts", demoVisible: true, prodVisible: true },
  { id: "bookings", label: "Bookings", group: "Customer", iconKey: "bookings", demoHref: "/bookings", prodHref: "/bookings", feature: "bookings", tourId: "bookings", demoVisible: true, prodVisible: true },
  { id: "calendar", label: "Calendar", group: "Schedule", iconKey: "calendar", demoHref: "/calendar", prodHref: "/calendar", feature: "calendar", demoVisible: true, prodVisible: true },
  { id: "campaigns", label: "Campaigns", group: "Marketing", iconKey: "campaigns", demoHref: "/campaigns", prodHref: "/campaigns", feature: "campaigns", tourId: "campaigns", demoVisible: true, prodVisible: true },
  { id: "content", label: "Content", group: "Marketing", iconKey: "content", demoHref: "/content", prodHref: "/content", feature: "content", featureKey: "feature.content.manage", tourId: "content", demoVisible: true, prodVisible: true },
  { id: "templates", label: "Templates", group: "Marketing", iconKey: "templates", demoHref: "/templates", prodHref: "/templates", feature: "templates", demoVisible: true, prodVisible: true },
  { id: "analytics", label: "Analytics", group: "Marketing", iconKey: "analytics", demoHref: "/analytics", prodHref: "/content/analytics", feature: "analytics", featureKey: "feature.analytics.view", demoVisible: true, prodVisible: true },
  { id: "developers", label: "Developers", group: "Manage", iconKey: "developers", demoHref: "/developers", prodHref: "/developers", feature: "developers", tourId: "developers", demoVisible: true, prodVisible: true },
  { id: "connections", label: "Connections", group: "Manage", iconKey: "connections", demoHref: "/connections", prodHref: "/connections", feature: "connections", tourId: "connections", demoVisible: true, prodVisible: true },
];

export function buildNavGroups(
  defs: NavItemDef[],
  options: {
    environment: "demo" | "prod";
    iconResolver: (iconKey: string) => LabNavItem["icon"];
    /** Additional adapter-level filter (features, roles, engagement). */
    includeItem?: (def: NavItemDef) => boolean;
    isLocked?: (def: NavItemDef) => boolean;
    lockedHref?: string;
  },
): LabNavGroup[] {
  const groups: LabNavGroup[] = [];
  const byLabel = new Map<string, LabNavGroup>();
  for (const def of defs) {
    const visible =
      (options.environment === "demo" ? def.demoVisible : def.prodVisible) &&
      (options.includeItem?.(def) ?? true);
    const href = options.environment === "demo" ? def.demoHref : def.prodHref ?? def.demoHref;
    if (!visible || !href) continue;
    const locked = options.isLocked?.(def) ?? false;
    const item: LabNavItem = {
      name: def.label,
      href,
      icon: options.iconResolver(def.iconKey),
      badgeKey: def.id === "inbox" ? "inbox" : undefined,
      locked,
      lockedHref: locked ? options.lockedHref ?? "/upgrade" : undefined,
      tourId: def.tourId,
    };
    let group = byLabel.get(def.group);
    if (!group) {
      group = { label: def.group, items: [] };
      byLabel.set(def.group, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** Agency (partner) mode nav. Content is prod-only until the Lab gains an agency-level content page. */
export const AGENCY_NAV_REGISTRY: NavItemDef[] = [
  { id: "agency-overview", label: "Overview", group: "", iconKey: "overview", demoHref: "/overview", prodHref: "/app", demoVisible: true, prodVisible: true },
  { id: "agency-content", label: "Content", group: "", iconKey: "content", prodHref: "/app/content", demoVisible: false, prodVisible: true },
  { id: "agency-clients", label: "Clients", group: "", iconKey: "clients", demoHref: "/clients", prodHref: "/clients", demoVisible: true, prodVisible: true },
  { id: "agency-members", label: "Members", group: "", iconKey: "members", demoHref: "/members", prodHref: "/app/members", demoVisible: true, prodVisible: true },
];

/** Workspace (tenant) mode nav; visibility gated by engagement/features/roles in the prod adapter. */
export const WORKSPACE_NAV_REGISTRY: NavItemDef[] = [
  { id: "ws-overview", label: "Overview", group: "Workspace", iconKey: "overview", demoHref: "/", prodHref: "/", demoVisible: false, prodVisible: true },
  { id: "ws-brief", label: "Business profile", group: "Workspace", iconKey: "brief", demoHref: "/brief", prodHref: "/brief", demoVisible: false, prodVisible: true },
  { id: "ws-content", label: "Content", group: "Workspace", iconKey: "content", demoHref: "/content", prodHref: "/content", demoVisible: false, prodVisible: true },
  { id: "ws-campaigns", label: "Campaigns", group: "Workspace", iconKey: "campaigns", demoHref: "/campaigns", prodHref: "/campaigns", demoVisible: false, prodVisible: true },
  { id: "ws-work", label: "Work", group: "Workspace", iconKey: "work", demoHref: "/work", prodHref: "/work", demoVisible: false, prodVisible: true },
  { id: "ws-assets", label: "Assets", group: "Workspace", iconKey: "assets", demoHref: "/assets", prodHref: "/assets", demoVisible: false, prodVisible: true },
  { id: "ws-approvals", label: "Approvals", group: "Workspace", iconKey: "approvals", demoHref: "/approvals", prodHref: "/approvals", demoVisible: false, prodVisible: true },
  { id: "ws-reports", label: "Reports", group: "Workspace", iconKey: "reports", demoHref: "/reports", prodHref: "/reports", demoVisible: false, prodVisible: true },
  { id: "ws-leads", label: "Leads", group: "Workspace", iconKey: "leads", demoHref: "/leads", prodHref: "/leads", demoVisible: false, prodVisible: true },
  { id: "ws-billing", label: "Billing", group: "Workspace", iconKey: "billing", demoHref: "/billing", prodHref: "/billing", feature: "billing", demoVisible: false, prodVisible: true },
  { id: "ws-settings", label: "Settings", group: "Workspace", iconKey: "settings", demoHref: "/settings", prodHref: "/settings", demoVisible: false, prodVisible: true },
];

/** Client portal mode nav (prod only; Lab client shells build per-client nav from fixture data). */
export const CLIENT_NAV_REGISTRY: NavItemDef[] = [
  { id: "client-overview", label: "Overview", group: "Customer portal", iconKey: "overview", prodHref: "/client", demoVisible: false, prodVisible: true },
  { id: "client-content", label: "Content", group: "Customer portal", iconKey: "content", prodHref: "/client/content", demoVisible: false, prodVisible: true },
  { id: "client-work", label: "Work", group: "Customer portal", iconKey: "work", prodHref: "/client/work", demoVisible: false, prodVisible: true },
  { id: "client-reports", label: "Reports", group: "Customer portal", iconKey: "reports", prodHref: "/client/reports", demoVisible: false, prodVisible: true },
  { id: "client-leads", label: "Leads", group: "Customer portal", iconKey: "leads", prodHref: "/client/leads", demoVisible: false, prodVisible: true },
  { id: "client-account", label: "Account", group: "Customer portal", iconKey: "account", prodHref: "/client/account", demoVisible: false, prodVisible: true },
];
