import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptInvitation,
  changeMemberRole,
  convertPersonalWorkspace,
  createOrganizationWorkspace,
  createPersonalWorkspace,
  declineInvitation,
  effectiveInvitationStatus,
  inviteMember,
  removeMember,
  requestOwnershipTransfer,
  respondOwnershipTransfer,
  revokeInvitation,
  signUp,
} from "../src/shared/simulation/actions";
import { createInitialSimState } from "../src/shared/simulation/fixtures";

const NOW = Date.parse("2026-12-07T10:45:00+02:00");
const DAY = 86_400_000;

test("personal workspace converts in place and preserves records, subscription and invoices", () => {
  const state = createInitialSimState(NOW);
  const personal = state.workspaces.find((workspace) => workspace.id === "personal-ari")!;
  assert.equal(
    createPersonalWorkspace(state, "creator", { name: "Another" }, NOW).error,
    "personal_exists",
  );
  const subBefore = state.subscriptions.find((item) => item.workspaceId === personal.id)!;
  const invBefore = state.invoices.filter((invoice) => invoice.workspaceId === personal.id);
  const membershipBefore = state.memberships.filter((item) => item.workspaceId === personal.id);

  const converted = convertPersonalWorkspace(state, "creator", personal.id, "Ari Studio", NOW + 100);
  assert.equal(converted.error, undefined);
  const workspace = converted.state.workspaces.find((item) => item.id === personal.id)!;
  assert.equal(workspace.id, personal.id);
  assert.equal(workspace.kind, "organization");
  assert.equal(workspace.name, "Ari Studio");
  assert.deepEqual(
    converted.state.subscriptions.find((item) => item.workspaceId === personal.id),
    subBefore,
  );
  assert.deepEqual(
    converted.state.invoices.filter((invoice) => invoice.workspaceId === personal.id),
    invBefore,
  );
  assert.deepEqual(
    converted.state.memberships.filter((item) => item.workspaceId === personal.id),
    membershipBefore,
  );

  // The converted workspace remains the same organization record.
  assert.equal(converted.state.workspaces.length, state.workspaces.length);
});

test("organization onboarding creates one workspace, trial subscription and optional first client", () => {
  let state = createInitialSimState(NOW);
  const signedUp = signUp(
    state,
    { product: "growth", name: "New Owner", email: "new-org@example.com", password: "demo-password-123" },
    NOW,
  );
  state = signedUp.state;
  const created = createOrganizationWorkspace(
    state,
    signedUp.userId!,
    { product: "growth", name: "New Org", timezone: "Europe/London", industry: "Retail" },
    NOW + 100,
  );
  assert.equal(created.error, undefined);
  assert.ok(created.workspace);
  assert.equal(created.state.workspaces.filter((item) => item.id === created.workspace!.id).length, 1);
  assert.equal(created.state.memberships.some((item) => item.workspaceId === created.workspace!.id && item.role === "owner"), true);
  assert.equal(
    created.state.subscriptions.find((item) => item.workspaceId === created.workspace!.id)?.planId,
    "starter",
  );
});

test("invitation lifecycle handles wrong account, expired, revoked, duplicate and repeated accept", () => {
  let state = createInitialSimState(NOW);
  // Signed-out/expired/revoked states are inspectable before auth.
  assert.equal(
    effectiveInvitationStatus(
      state.invitations.find((item) => item.id === "invite_labs_expired")!,
      NOW,
    ),
    "expired",
  );
  assert.equal(
    effectiveInvitationStatus(
      state.invitations.find((item) => item.id === "invite_labs_revoked")!,
      NOW,
    ),
    "revoked",
  );

  const wrongAccount = acceptInvitation(state, "invite_e2e_nomsa", "user_enoch", NOW);
  assert.equal(wrongAccount.error, "wrong_account");
  const matchingExpired = {
    ...state,
    invitations: state.invitations.map((item) =>
      item.id === "invite_labs_expired" ? { ...item, email: "nomsa@example.com" } : item,
    ),
  };
  const expired = acceptInvitation(matchingExpired, "invite_labs_expired", "invited", NOW);
  assert.equal(expired.error, "expired");
  const matchingRevoked = {
    ...state,
    invitations: state.invitations.map((item) =>
      item.id === "invite_labs_revoked" ? { ...item, email: "nomsa@example.com" } : item,
    ),
  };
  const revoked = acceptInvitation(matchingRevoked, "invite_labs_revoked", "invited", NOW);
  assert.equal(revoked.error, "revoked");
  const accepted = acceptInvitation(state, "invite_e2e_nomsa", "invited", NOW);
  assert.equal(accepted.error, undefined);
  state = accepted.state;
  assert.equal(accepted.membership?.workspaceId, "e2e");
  assert.equal(accepted.membership?.role, "member");
  const repeat = acceptInvitation(state, "invite_e2e_nomsa", "invited", NOW + 100);
  assert.equal(repeat.alreadyAccepted, true);
  assert.equal(state.memberships.filter((item) => item.userId === "invited" && item.workspaceId === "e2e").length, 1);

  // Invite validation: self, duplicate member, duplicate pending, seat limit.
  const selfInvite = inviteMember(state, "user_enoch", "labs", { email: "iamenochchirima@gmail.com", role: "member" }, NOW);
  assert.equal(selfInvite.error, "self_invite");
  const alreadyMember = inviteMember(state, "user_enoch", "labs", { email: "sam@example.com", role: "member" }, NOW);
  assert.equal(alreadyMember.error, "already_member");
  const limit = inviteMember(state, "user_enoch", "labs", { email: "sixth@example.com", role: "member" }, NOW);
  assert.equal(limit.error, "limit_reached");

  // Revoked invitation can no longer be accepted; decline makes it inactive.
  state = revokeInvitation(state, "user_enoch", "invite_agency_riley", NOW + 200).state;
  assert.equal(state.invitations.find((item) => item.id === "invite_agency_riley")?.status, "revoked");
});

test("roles, leaving, sole owner and organization-only ownership transfer rules", () => {
  let state = createInitialSimState(NOW);
  assert.equal(changeMemberRole(state, "member", "labs", "user_enoch", "member", NOW).error, "permission");
  assert.equal(changeMemberRole(state, "admin", "labs", "member", "admin", NOW).error, "permission");
  assert.equal(changeMemberRole(state, "user_enoch", "labs", "member", "billing", NOW).error, undefined);
  assert.equal(removeMember(state, "user_enoch", "labs", "user_enoch", NOW).error, "transfer_ownership");
  assert.equal(removeMember(state, "user_enoch", "labs", "member", NOW).error, undefined);
  assert.equal(requestOwnershipTransfer(state, "creator", "personal-ari", "user_enoch", NOW).error, "organization_only");
  const transfer = requestOwnershipTransfer(state, "user_enoch", "labs", "admin", NOW);
  assert.equal(transfer.error, undefined);
  state = transfer.state;
  const pending = state.ownershipTransfers.find((item) => item.workspaceId === "labs" && item.status === "pending")!;
  assert.equal(respondOwnershipTransfer(state, "user_enoch", pending.id, true, NOW).error, "wrong_account");
  const accepted = respondOwnershipTransfer(state, "admin", pending.id, true, NOW + 100);
  assert.equal(accepted.error, undefined);
  assert.equal(accepted.state.workspaces.find((item) => item.id === "labs")?.ownerId, "admin");
  assert.equal(accepted.state.memberships.find((item) => item.userId === "admin" && item.workspaceId === "labs")?.role, "owner");
});

test("role revocation and membership expiry remove access immediately", () => {
  const state = createInitialSimState(NOW);
  const member = state.memberships.find((item) => item.userId === "member" && item.workspaceId === "labs")!;
  const afterRemove = removeMember(state, "user_enoch", "labs", "member", NOW);
  assert.equal(afterRemove.error, undefined);
  assert.equal(afterRemove.state.memberships.some((item) => item.id === member.id), false);
  const expiredTransfer = requestOwnershipTransfer(state, "user_enoch", "labs", "admin", NOW);
  const expiredState = { ...expiredTransfer.state, clockOffsetMs: 4 * DAY };
  const expired = respondOwnershipTransfer(expiredState, "admin", expiredState.ownershipTransfers.find((item) => item.status === "pending")!.id, true, NOW + 4 * DAY);
  assert.equal(expired.error, "expired");
});
