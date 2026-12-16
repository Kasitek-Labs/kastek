import { seedOrgs, seedUser } from "../data/fixtures";
import type { Org, ProductId, User } from "../data/types";
import { AGENCY_NAME, agencyClients } from "../../products/agency/data/clients";

export type Workspace = Org & { product: ProductId; kind: "personal" | "organization" };
export type Membership = {
  userId: string;
  workspaceId: string;
  role: "owner" | "admin" | "billing" | "member" | "reviewer";
  clientId?: string;
};
export type Session =
  | { status: "signed-out" | "expired" | "unverified" }
  | { status: "signed-in"; user: User };

const creator: User = {
  id: "creator", name: "Ari Smith", initials: "AS", email: "ari@example.com",
};

export const profiles = {
  owner: seedUser,
  creator,
  member: { id: "member", name: "Sam Hill", initials: "SH", email: "sam@example.com" },
  reviewer: { id: "reviewer", name: "Alex Green", initials: "AG", email: "alex@example.com" },
} satisfies Record<string, User>;

export const workspaces: Workspace[] = [
  ...seedOrgs.map((org): Workspace => ({ ...org, product: "growth", kind: "organization" })),
  { id: "personal-ari", name: creator.name, logo: null, initials: creator.initials,
    product: "growth", kind: "personal" },
  { id: "agency-studio", name: AGENCY_NAME, logo: null, initials: "KA",
    product: "agency", kind: "organization" },
];

export const memberships: Membership[] = [
  ...seedOrgs.map((org): Membership => ({
    userId: seedUser.id, workspaceId: org.id, role: "owner",
  })),
  { userId: creator.id, workspaceId: "personal-ari", role: "owner" },
  { userId: creator.id, workspaceId: "labs", role: "member" },
  { userId: profiles.member.id, workspaceId: "labs", role: "member" },
  { userId: seedUser.id, workspaceId: "agency-studio", role: "owner" },
  { userId: profiles.reviewer.id, workspaceId: "agency-studio", role: "reviewer", clientId: "harbor" },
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
    cancelSubscription: owner,
    requestUpgrade: grant !== undefined && grant.role !== "reviewer",
  };
}
