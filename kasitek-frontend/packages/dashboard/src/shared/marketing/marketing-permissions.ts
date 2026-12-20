import type { ReviewPolicy, ReviewStage } from "./editorial";

export type MarketingWorkspaceKind = "personal" | "organization";
export type MarketingMembershipRole =
  | "owner"
  | "admin"
  | "billing"
  | "member"
  | "reviewer"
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

/**
 * Shared marketing permission matrix for Personal, Organization and Agency
 * client scopes. The billing workspace role remains owner-equivalent for the
 * simulated dashboard, matching the existing simulation mapping.
 */
export function marketingPermissions(
  scope: MarketingPermissionScope,
): MarketingPermissionMatrix {
  if (!scope.signedIn || !scope.role) return { ...NONE };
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
