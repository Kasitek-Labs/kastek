import type { ReviewPolicy, ReviewStage } from "./editorial";

export type MarketingWorkspaceKind = "personal" | "organization";
export type MarketingMemberStatus =
  | "active"
  | "invited"
  | "removed"
  | "read_only"
  | "over_limit";
export type MarketingMembershipRole =
  | "owner"
  | "admin"
  | "billing"
  | "member"
  | "reviewer"
  | "invited"
  | "removed"
  | "read_only"
  | "over_limit"
  | null;
export type MarketingAction =
  | "view"
  | "edit"
  | "review"
  | "schedule"
  | "recover"
  | "cancel"
  | "export"
  | "manageReviewPolicy"
  | "manageWorkspace";

export type MarketingPermissionScope = {
  signedIn: boolean;
  workspaceKind: MarketingWorkspaceKind;
  role: MarketingMembershipRole;
  memberStatus?: MarketingMemberStatus;
  assignedClientId?: string;
  clientId?: string;
  policy?: ReviewPolicy;
  reviewStage?: ReviewStage | "solo" | null;
};

export type MarketingPermissionMatrix = Record<MarketingAction, boolean>;

const NONE: MarketingPermissionMatrix = {
  view: false,
  edit: false,
  review: false,
  schedule: false,
  recover: false,
  cancel: false,
  export: false,
  manageReviewPolicy: false,
  manageWorkspace: false,
};

const READ_ONLY: MarketingPermissionMatrix = {
  ...NONE,
  view: true,
  export: true,
};

const OWNER: MarketingPermissionMatrix = {
  view: true,
  edit: true,
  review: true,
  schedule: true,
  recover: true,
  cancel: true,
  export: true,
  manageReviewPolicy: true,
  manageWorkspace: true,
};

const MEMBER: MarketingPermissionMatrix = {
  view: true,
  edit: true,
  review: false,
  schedule: false,
  recover: false,
  cancel: false,
  export: true,
  manageReviewPolicy: false,
  manageWorkspace: false,
};

const REVIEWER: MarketingPermissionMatrix = {
  view: true,
  edit: false,
  review: true,
  schedule: false,
  recover: false,
  cancel: false,
  export: true,
  manageReviewPolicy: false,
  manageWorkspace: false,
};

function effectiveMemberStatus(scope: MarketingPermissionScope): MarketingMemberStatus {
  if (scope.memberStatus && scope.memberStatus !== "active") return scope.memberStatus;
  if (
    scope.role === "invited" ||
    scope.role === "removed" ||
    scope.role === "read_only" ||
    scope.role === "over_limit"
  ) {
    return scope.role;
  }
  return "active";
}

/**
 * Shared marketing permission matrix for Personal, Organization and Agency
 * client scopes. The billing workspace role remains owner-equivalent for the
 * simulated dashboard, matching the existing simulation mapping.
 */
export function marketingPermissions(
  scope: MarketingPermissionScope,
): MarketingPermissionMatrix {
  if (!scope.signedIn || !scope.role) return { ...NONE };
  const status = effectiveMemberStatus(scope);
  if (status === "invited" || status === "removed" || status === "over_limit") {
    return { ...NONE };
  }
  if (status === "read_only") {
    if (
      scope.role === "reviewer" &&
      (!scope.clientId || scope.assignedClientId !== scope.clientId)
    ) {
      return { ...NONE };
    }
    return { ...READ_ONLY };
  }
  if (scope.role === "reviewer") {
    if (!scope.clientId || scope.assignedClientId !== scope.clientId) return { ...NONE };
    const clientStage =
      scope.reviewStage === "client" || (!scope.reviewStage && scope.policy === "client");
    return { ...REVIEWER, review: clientStage };
  }
  if (scope.role === "member") return { ...MEMBER };
  if (["owner", "admin", "billing"].includes(scope.role)) {
    if (scope.workspaceKind === "personal" && scope.role !== "owner") return { ...NONE };
    return { ...OWNER };
  }
  return { ...NONE };
}

export function marketingCan(
  scope: MarketingPermissionScope,
  action: MarketingAction,
) {
  return marketingPermissions(scope)[action];
}

export function marketingDenialReason(
  scope: MarketingPermissionScope,
  action: MarketingAction,
): string | null {
  if (marketingCan(scope, action)) return null;
  if (!scope.signedIn) return "Sign in required";
  const status = effectiveMemberStatus(scope);
  if (status === "invited") return "Invited member must accept before accessing";
  if (status === "removed") return "Removed member has no access";
  if (status === "over_limit") return "Workspace seat limit exceeded";
  if (status === "read_only") return "Read-only access";
  if (!scope.role) return "Workspace access required";
  if (scope.role === "reviewer") {
    if (!scope.clientId || scope.assignedClientId !== scope.clientId) {
      return "Reviewer is not assigned to this client";
    }
    if (action === "review") return "Review is only available during client review stage";
  }
  if (scope.workspaceKind === "personal" && scope.role !== "owner") {
    return "Role unavailable in personal workspace";
  }
  return "Permission required";
}

export function filterAccessibleItems<T extends { clientId?: string }>(
  scope: MarketingPermissionScope,
  items: readonly T[],
): T[] {
  if (!items.length) return [];
  const status = effectiveMemberStatus(scope);
  if (
    scope.signedIn &&
    scope.role === "reviewer" &&
    (status === "active" || status === "read_only")
  ) {
    if (!scope.assignedClientId) return [];
    if (scope.clientId && scope.assignedClientId !== scope.clientId) return [];
    return items.filter((item) => {
      const itemClientId = item.clientId ?? scope.clientId;
      return marketingCan({ ...scope, clientId: itemClientId }, "view");
    });
  }
  if (!marketingCan(scope, "view")) return [];
  return [...items];
}
