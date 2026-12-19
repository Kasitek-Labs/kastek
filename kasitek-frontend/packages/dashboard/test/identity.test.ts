import test from "node:test";
import assert from "node:assert/strict";
import {
  permissions, profiles, resolveMembership, selectableWorkspaces, workspaces,
  type Session,
} from "../src/shared/simulation/identity";

const signedIn = (profile: keyof typeof profiles): Session =>
  ({ status: "signed-in", user: profiles[profile] });

test("unavailable sessions and revoked memberships cannot fall back to a seeded owner", () => {
  for (const status of ["signed-out", "expired", "unverified"] as const) {
    assert.deepEqual(selectableWorkspaces({ status }, "growth"), []);
  }
  assert.equal(resolveMembership(signedIn("owner"), workspaces[0], undefined, []), undefined);
  assert.equal(permissions().manageBilling, false);
});

test("one identity can own personal Growth and be an ordinary organization member", () => {
  const session = signedIn("creator");
  const choices = selectableWorkspaces(session, "growth");
  const personal = choices.find(w => w.kind === "personal")!;
  const org = choices.find(w => w.id === "labs")!;
  assert.equal(choices.length, 2);
  assert.equal(permissions(resolveMembership(session, personal)).manageBilling, true);
  assert.equal(permissions(resolveMembership(session, org)).manageBilling, false);
  assert.equal(resolveMembership(signedIn("owner"), personal), undefined);
  assert.equal(resolveMembership(session, org, "labs"), undefined);
  assert.deepEqual(selectableWorkspaces(session, "agency"), []);
});

test("a reviewer has only the invited client, never the agency payer", () => {
  const agency = selectableWorkspaces(signedIn("owner"), "agency")[0];
  const session = signedIn("reviewer");
  assert.equal(resolveMembership(session, agency), undefined);
  assert.equal(resolveMembership(session, agency, "labs"), undefined);
  assert.equal(resolveMembership(signedIn("owner"), agency, "unknown"), undefined);
  const grant = resolveMembership(session, agency, "harbor");
  assert.equal(grant?.role, "reviewer");
  assert.equal(permissions(grant).requestUpgrade, false);
  assert.equal(permissions(grant).manageBilling, false);
});

test("team administration and billing delegation are independent", () => {
  const grant = { workspaceId: "labs", userId: "member" };
  const admin = permissions({ ...grant, role: "admin" });
  const billing = permissions({ ...grant, role: "billing" });
  assert.equal(admin.manageTeam, true);
  assert.equal(admin.manageBilling, false);
  assert.equal(billing.manageTeam, false);
  assert.equal(billing.manageBilling, true);
  assert.equal(billing.cancelSubscription, false);
});
