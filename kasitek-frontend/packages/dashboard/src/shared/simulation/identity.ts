import { seedOrgs, seedUser } from "../data/fixtures";
import type { Org, ProductId, User } from "../data/types";
import { AGENCY_NAME, agencyClients } from "../../products/agency/data/clients";

export type Workspace = Org & {
  product: ProductId;
  kind: "personal" | "organization";
  ownerId?: string;
  timezone?: string;
  currency?: string;
  industry?: string;
  contactsCount?: number;
  sendsCount?: number;
  createdAt?: number;
};
export type MembershipRole = "owner" | "admin" | "billing" | "member" | "reviewer";
export type Membership = {
  id?: string;
  userId: string;
  workspaceId: string;
  role: MembershipRole;
  clientId?: string;
  joinedAt?: number;
};
export type Session =
  | { status: "signed-out" | "expired" | "unverified" }
  | { status: "signed-in"; user: User };

export const DEMO_PASSWORD = "kasi-demo-2026";

const creator: User = {
  id: "creator", name: "Ari Smith", initials: "AS", email: "ari@example.com",
};

export const profiles = {
  owner: seedUser,
  creator,
  member: { id: "member", name: "Sam Hill", initials: "SH", email: "sam@example.com" },
  admin: { id: "admin", name: "Lerato Kgosi", initials: "LK", email: "lerato@labsorg.co.za" },
  billing: { id: "billing", name: "Jordan Lee", initials: "JL", email: "jordan@example.com" },
  reviewer: { id: "reviewer", name: "Alex Green", initials: "AG", email: "alex@example.com" },
  invited: { id: "invited", name: "Nomsa Khumalo", initials: "NK", email: "nomsa@example.com" },
} satisfies Record<string, User>;

const workspaceDefaults = {
  timezone: "Africa/Johannesburg",
  currency: "ZAR",
  createdAt: Date.parse("2026-01-15T09:00:00+02:00"),
};

export const workspaces: Workspace[] = [
  ...seedOrgs.map((org, index): Workspace => ({
    ...org,
    product: "growth",
    kind: "organization",
    ownerId: seedUser.id,
    ...workspaceDefaults,
    contactsCount: index === 0 ? 8 : 0,
  })),
  {
    id: "personal-ari",
    name: creator.name,
    logo: null,
    initials: creator.initials,
    product: "growth",
    kind: "personal",
    ownerId: creator.id,
    ...workspaceDefaults,
    contactsCount: 0,
  },
  {
    id: "agency-studio",
    name: AGENCY_NAME,
    logo: null,
    initials: "KA",
    product: "agency",
    kind: "organization",
    ownerId: seedUser.id,
    ...workspaceDefaults,
    contactsCount: 0,
  },
];

export const memberships: Membership[] = [
  ...seedOrgs.map((org): Membership => ({
    id: `mem_${seedUser.id}_${org.id}`,
    userId: seedUser.id,
    workspaceId: org.id,
    role: "owner",
    joinedAt: workspaceDefaults.createdAt,
  })),
  {
    id: `mem_${creator.id}_personal-ari`,
    userId: creator.id,
    workspaceId: "personal-ari",
    role: "owner",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${creator.id}_labs`,
    userId: creator.id,
    workspaceId: "labs",
    role: "member",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${profiles.member.id}_labs`,
    userId: profiles.member.id,
    workspaceId: "labs",
    role: "member",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${profiles.admin.id}_labs`,
    userId: profiles.admin.id,
    workspaceId: "labs",
    role: "admin",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${profiles.billing.id}_labs`,
    userId: profiles.billing.id,
    workspaceId: "labs",
    role: "billing",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${seedUser.id}_agency-studio`,
    userId: seedUser.id,
    workspaceId: "agency-studio",
    role: "owner",
    joinedAt: workspaceDefaults.createdAt,
  },
  {
    id: `mem_${profiles.reviewer.id}_agency-studio`,
    userId: profiles.reviewer.id,
    workspaceId: "agency-studio",
    role: "reviewer",
    clientId: "harbor",
    joinedAt: workspaceDefaults.createdAt,
  },
];

export function resolveMembership(
  session: Session, workspace: Workspace, clientId?: string,
  grants: readonly Membership[] = memberships,
) {
  if (session.status !== "signed-in") return;
  const grant = grants.find(m => m.userId === session.user.id && m.workspaceId === workspace.id);
  if (!grant || (workspace.kind === "personal" && grant.role !== "owner")) return;
  if (clientId !== undefined &&
    (workspace.product !== "agency" || !agencyClients.some(client => client.id === clientId))) return;
  if (grant.role === "reviewer" && (!clientId || grant.clientId !== clientId)) return;
  return grant;
}

export function selectableWorkspaces(session: Session, product: ProductId) {
  return workspaces.filter(w => w.product === product && resolveMembership(session, w));
}

export function permissions(grant?: Membership) {
  const owner = grant?.role === "owner";
  return {
    manageTeam: owner || grant?.role === "admin",
    manageBilling: owner || grant?.role === "billing",
    manageSettings: owner || grant?.role === "admin",
    cancelSubscription: owner,
    requestUpgrade: grant !== undefined && grant.role !== "reviewer",
  };
}
