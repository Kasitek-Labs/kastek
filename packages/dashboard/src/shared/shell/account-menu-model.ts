import type { MembershipRole } from "@/shared/simulation/identity";

export type AccountMenuItemId =
  | "profile"
  | "team"
  | "settings"
  | "upgrade"
  | "sign-out";

export type AccountMenuItemDef = {
  id: AccountMenuItemId;
  label: string;
  href?: string;
  separatorBefore?: boolean;
  tone?: "danger";
};

export type ClientReviewerInput = {
  realAuthMode?: "real" | "simulation" | null;
  realUser?: {
    audience?: "tenant" | "client";
    tenantClientId?: string;
  } | null;
  memberships: ReadonlyArray<{
    userId: string;
    role: MembershipRole;
    clientId?: string;
  }>;
  accountId?: string | null;
};

export function resolveClientReviewerSession({
  realAuthMode,
  realUser,
  memberships,
  accountId,
}: ClientReviewerInput): {
  isClientReviewer: boolean;
  reviewerClientId: string | null;
} {
  if (realAuthMode === "real") {
    const isClientReviewer = realUser?.audience === "client";
    return {
      isClientReviewer,
      reviewerClientId: isClientReviewer ? (realUser?.tenantClientId ?? null) : null,
    };
  }

  const reviewerMembership = accountId
    ? memberships.find(
        (membership) =>
          membership.userId === accountId &&
          membership.role === "reviewer" &&
          Boolean(membership.clientId),
      )
    : undefined;

  return {
    isClientReviewer: Boolean(reviewerMembership),
    reviewerClientId: reviewerMembership?.clientId ?? null,
  };
}

export function buildAccountMenuItemDefs({
  isAgency,
  isClientReviewer,
  reviewerClientId,
  canRequestUpgrade,
}: {
  isAgency: boolean;
  isClientReviewer: boolean;
  reviewerClientId: string | null;
  canRequestUpgrade: boolean;
}): AccountMenuItemDef[] {
  if (isAgency && isClientReviewer) {
    const items: AccountMenuItemDef[] = [];
    if (reviewerClientId) {
      items.push({
        id: "settings",
        label: "Settings",
        href: `/agency/clients/${encodeURIComponent(reviewerClientId)}/settings`,
      });
    }
    items.push({
      id: "sign-out",
      label: "Sign out",
      separatorBefore: items.length > 0,
      tone: "danger",
    });
    return items;
  }

  const items: AccountMenuItemDef[] = [
    {
      id: "profile",
      label: "Profile",
      href: isAgency
        ? "/agency/settings?section=profile"
        : "/growth/workspace/settings?section=profile",
    },
    {
      id: "team",
      label: "Team",
      href: isAgency ? "/agency/members" : "/growth/workspace/team",
    },
    {
      id: "settings",
      label: "Settings",
      href: isAgency ? "/agency/settings" : "/growth/workspace/settings",
    },
  ];

  if (canRequestUpgrade) {
    items.push({
      id: "upgrade",
      label: "Upgrade",
      href: isAgency ? "/agency/upgrade" : "/growth/upgrade",
    });
  }

  items.push({
    id: "sign-out",
    label: "Sign out",
    separatorBefore: true,
    tone: "danger",
  });

  return items;
}
