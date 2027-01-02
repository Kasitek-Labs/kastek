import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { as, createTestApp, session } from "./helpers.js";
import {
  enqueueSpectraInvitationAdmission,
  enqueueSpectraMemberAdmission,
  enqueueSpectraMemberRelease,
  processSpectraSeatOutbox,
  reconcileSpectraSeats,
  spectraInvitationRef,
  spectraMembershipRef,
} from "../src/accounts/membership-seats.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";

const BILLING_SECRET = "spectra-policy-billing-secret-000000000000";
const SNAPSHOT_SECRET = "spectra-policy-snapshot-secret-00000000000";

interface FakeSeatMembership {
  id: string;
  tenantId: string;
  membershipRef: string;
  holderId: string;
  status: "active" | "pending" | "released";
  identityKey: string;
  email: string | null;
}

async function fakeBillingServer(limit = 5) {
  const state = {
    limit,
    ensureCalls: [] as Array<Record<string, unknown>>,
    admitCalls: [] as Array<Record<string, unknown>>,
    releaseCalls: [] as Array<Record<string, unknown>>,
    memberships: new Map<string, FakeSeatMembership>(),
    holders: new Map<string, { id: string; email: string | null; status: "active" | "released" }>(),
    revisions: new Map<string, { revision: number; action: "admit" | "release" }>(),
    forceLimitRefs: new Set<string>(),
    onAdmit: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
    onRelease: null as null | ((body: Record<string, unknown>) => Promise<void> | void),
  };
  const keyFor = (identity: Record<string, unknown>) =>
    identity.issuer && identity.subject
      ? `ory:${String(identity.issuer)}:${String(identity.subject)}`
      : `email:${String(identity.email ?? "").toLowerCase()}`;
  const used = () =>
    [...state.holders.values()].filter((holder) => holder.status === "active").length;
  const findHolder = (identity: Record<string, unknown>) => {
    const key = keyFor(identity);
    const direct = state.holders.get(key);
    if (direct) return direct;
    const email = typeof identity.email === "string" ? identity.email.toLowerCase() : null;
    if (!email) return undefined;
    return [...state.holders.values()].find((holder) => holder.email === email);
  };
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    if (request.method !== "GET" && request.method !== "HEAD")
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8")
      ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>)
      : {};
    const send = (value: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (url.pathname === "/internal/accounts/ensure") {
      state.ensureCalls.push(body);
      return send({
        accountId: `acct_${String(body.tenantId)}`,
        product: "spectra",
        tenantId: body.tenantId,
        revision: "1",
      });
    }
    if (url.pathname === "/internal/seats/admit") {
      state.admitCalls.push(body);
      if (state.onAdmit) await state.onAdmit(body);
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const status = body.status === "pending" ? "pending" : "active";
      const key = `${tenantId}:${membershipRef}`;
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(key);
      if (revision !== null && held) {
        if (held.revision > revision)
          return send({
            admitted: false,
            replayed: false,
            stale: true,
            seatId: null,
            identityKey: keyFor(identity),
            membershipId: null,
            status: null,
            limit: String(state.limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: null,
          });
        if (held.revision === revision && held.action !== "admit")
          return send({ error: "seat revision conflict" }, 409);
      }
      if (state.forceLimitRefs.has(membershipRef) && status === "active")
        return send({
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey: keyFor(identity),
          membershipId: null,
          status: null,
          limit: String(state.limit),
          used: String(state.limit),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        });
      const existing = state.memberships.get(key);
      let holder = existing
        ? state.holders.get(existing.holderId)
        : findHolder(identity);
      if (!holder) {
        if (used() >= state.limit)
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: keyFor(identity),
            membershipId: null,
            status: null,
            limit: String(state.limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        const id = keyFor(identity);
        holder = {
          id,
          email:
            typeof identity.email === "string"
              ? identity.email.toLowerCase()
              : null,
          status: "active",
        };
        state.holders.set(id, holder);
      } else if (holder.status === "released") {
        if (used() >= state.limit)
          return send({
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: holder.id,
            membershipId: null,
            status: null,
            limit: String(state.limit),
            used: String(used()),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          });
        holder.status = "active";
      }
      const membership: FakeSeatMembership = {
        id: existing?.id ?? `smem_${state.memberships.size + 1}`,
        tenantId,
        membershipRef,
        holderId: holder.id,
        status,
        identityKey: keyFor(identity),
        email:
          typeof identity.email === "string"
            ? identity.email.toLowerCase()
            : holder.email,
      };
      state.memberships.set(key, membership);
      if (revision !== null)
        state.revisions.set(key, { revision, action: "admit" });
      return send({
        admitted: true,
        replayed: existing?.status === status && existing?.holderId === membership.holderId,
        seatId: holder.id,
        identityKey: membership.identityKey,
        membershipId: membership.id,
        status,
        limit: String(state.limit),
        used: String(used()),
        remaining: String(Math.max(0, state.limit - used())),
        rejectionReason: null,
      });
    }
    if (url.pathname === "/internal/seats/release") {
      state.releaseCalls.push(body);
      if (state.onRelease) await state.onRelease(body);
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const key = `${tenantId}:${membershipRef}`;
      const revision =
        typeof body.revision === "number" ? body.revision : null;
      const held = state.revisions.get(key);
      if (revision !== null && held) {
        if (held.revision > revision) {
          const current = state.memberships.get(key);
          return send({
            released: false,
            replayed: false,
            stale: true,
            seatId: current?.holderId ?? null,
            membershipId: current?.id ?? null,
            membershipStatus: current?.status ?? "released",
            seatReleased: false,
            limit: String(state.limit),
            used: String(used()),
            remaining: String(Math.max(0, state.limit - used())),
          });
        }
        if (held.revision === revision && held.action !== "release")
          return send({ error: "seat revision conflict" }, 409);
      }
      const existing = state.memberships.get(key);
      if (!existing) {
        if (revision !== null)
          state.revisions.set(key, { revision, action: "release" });
        return send({
          released: false,
          replayed: true,
          seatId: null,
          membershipId: null,
          membershipStatus: "released",
          seatReleased: false,
          limit: String(state.limit),
          used: String(used()),
          remaining: String(Math.max(0, state.limit - used())),
        });
      }
      const replayed = existing.status === "released";
      existing.status = "released";
      const holder = state.holders.get(existing.holderId);
      const stillActive = [...state.memberships.values()].some(
        (membership) =>
          membership.holderId === existing.holderId &&
          membership.status !== "released",
      );
      if (holder && !stillActive) holder.status = "released";
      if (revision !== null)
        state.revisions.set(key, { revision, action: "release" });
      return send({
        released: !replayed,
        replayed,
        seatId: existing.holderId,
        membershipId: existing.id,
        membershipStatus: "released",
        seatReleased: !stillActive,
        limit: String(state.limit),
        used: String(used()),
        remaining: String(Math.max(0, state.limit - used())),
      });
    }
    send({ error: "not found" }, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function withBillingEnv<T>(url: string, run: () => Promise<T>): Promise<T> {
  const saved = new Map(
    ["BILLING_SERVICE_URL", "BILLING_SERVICE_SECRET", "BILLING_SNAPSHOT_SECRET"].map(
      (key) => [key, process.env[key]],
    ),
  );
  process.env.BILLING_SERVICE_URL = url;
  process.env.BILLING_SERVICE_SECRET = BILLING_SECRET;
  process.env.BILLING_SNAPSHOT_SECRET = SNAPSHOT_SECRET;
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("standalone Spectra local memberships remain independent without Billing", async () => {
  const app = await createTestApp();
  try {
    const owner = await session(app.app, "standalone-owner@example.com");
    const ownerId = owner.body.account.id as string;
    const workspaceId = owner.workspaceId;
    const invite = await app.app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: as("standalone-owner@example.com"),
      payload: { email: "standalone-invitee@example.com", role: "runner" },
    });
    assert.equal(invite.statusCode, 201, invite.body);
    const accepted = await app.app.inject({
      method: "POST",
      url: "/api/invitations/accept",
      headers: as("standalone-invitee@example.com"),
      payload: { token: invite.json().token },
    });
    assert.equal(accepted.statusCode, 200, accepted.body);
    const members = await app.app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/members`,
      headers: as("standalone-owner@example.com"),
    });
    assert.equal(members.statusCode, 200, members.body);
    const invitee = (members.json().members as Array<{ accountId: string; email: string }>).find(
      (member) => member.email === "standalone-invitee@example.com",
    );
    assert.ok(invitee);
    assert.notEqual(invitee.accountId, ownerId);
    const removed = await app.app.inject({
      method: "DELETE",
      url: `/api/workspaces/${workspaceId}/members/${invitee.accountId}`,
      headers: as("standalone-owner@example.com"),
    });
    assert.equal(removed.statusCode, 200, removed.body);
  } finally {
    await app.app.close();
  }
});

test("managed Spectra local memberships admit, release and fail closed on seat limits while Core-derived memberships stay covered by Core", async () => {
  const billing = await fakeBillingServer(1);
  try {
    await withBillingEnv(billing.url, async () => {
      const app = await createTestApp();
      try {
        const ownerEmail = "managed-owner@example.com";
        const owner = await session(app.app, ownerEmail);
        const ownerId = owner.body.account.id as string;
        const workspaceId = owner.workspaceId;
        assert.ok(
          billing.state.admitCalls.some(
            (call) =>
              call.membershipRef === `spectra:member:${workspaceId}:${ownerId}` &&
              call.status === "active",
          ),
        );
        assert.ok(
          billing.state.ensureCalls.some((call) => call.tenantId === workspaceId),
        );

        // Core-derived workspace membership is covered by Core organization
        // seat admission and must not create a separate Spectra seat.
        const admitsBeforeCore = billing.state.admitCalls.length;
        await app.store.syncCoreMemberships(ownerId, [
          { orgId: "core-org-policy", name: "Core Policy Org", role: "owner" },
        ]);
        assert.equal(billing.state.admitCalls.length, admitsBeforeCore);

        // Seat limit 1 is occupied by the owner: inviting another person fails
        // closed and removes the local invitation.
        const deniedInvite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${workspaceId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: "blocked@example.com", role: "runner" },
        });
        assert.equal(deniedInvite.statusCode, 403, deniedInvite.body);
        assert.match(deniedInvite.body, /seats/i);
        const invitations = await app.app.inject({
          method: "GET",
          url: `/api/workspaces/${workspaceId}/invitations`,
          headers: as(ownerEmail),
        });
        assert.equal(invitations.statusCode, 200, invitations.body);
        assert.equal(
          (invitations.json().invitations as Array<{ email: string }>).some(
            (item) => item.email === "blocked@example.com",
          ),
          false,
        );

        // Raising the limit lets the same account create a team workspace and
        // invite a second member; accepting and removing release only their refs.
        billing.state.limit = 3;
        const team = await app.app.inject({
          method: "POST",
          url: "/api/workspaces",
          headers: as(ownerEmail),
          payload: { name: "Managed Team" },
        });
        assert.equal(team.statusCode, 201, team.body);
        const teamId = team.json().workspace.id as string;
        const invite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${teamId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: "teammate@example.com", role: "runner" },
        });
        assert.equal(invite.statusCode, 201, invite.body);
        const invitationId = invite.json().invitation.id as string;
        assert.ok(
          billing.state.admitCalls.some(
            (call) =>
              call.membershipRef === `spectra:invitation:${invitationId}` &&
              call.status === "pending",
          ),
        );
        const accepted = await app.app.inject({
          method: "POST",
          url: "/api/invitations/accept",
          headers: as("teammate@example.com"),
          payload: { token: invite.json().token },
        });
        assert.equal(accepted.statusCode, 200, accepted.body);
        assert.ok(
          billing.state.releaseCalls.some(
            (call) => call.membershipRef === `spectra:invitation:${invitationId}`,
          ),
        );
        const members = await app.app.inject({
          method: "GET",
          url: `/api/workspaces/${teamId}/members`,
          headers: as(ownerEmail),
        });
        const teammate = (members.json().members as Array<{ accountId: string; email: string }>).find(
          (member) => member.email === "teammate@example.com",
        );
        assert.ok(teammate);
        assert.ok(
          billing.state.admitCalls.some(
            (call) =>
              call.membershipRef === `spectra:member:${teamId}:${teammate.accountId}` &&
              call.status === "active",
          ),
        );
        const removed = await app.app.inject({
          method: "DELETE",
          url: `/api/workspaces/${teamId}/members/${teammate.accountId}`,
          headers: as(ownerEmail),
        });
        assert.equal(removed.statusCode, 200, removed.body);
        assert.ok(
          billing.state.releaseCalls.some(
            (call) =>
              call.membershipRef === `spectra:member:${teamId}:${teammate.accountId}` &&
              call.reason === "member_removed",
          ),
        );
      } finally {
        await app.app.close();
      }
    });
  } finally {
    await billing.close();
  }
});

async function waitSpectraUntil(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition was not met before timeout");
}
async function waitSpectraBriefly(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

test("managed Spectra delayed admission racing member removal converges to a released seat", async () => {
  const billing = await fakeBillingServer(10);
  try {
    await withBillingEnv(billing.url, async () => {
      const app = await createTestApp();
      try {
        const ownerEmail = "race-owner@example.com";
        const teammateEmail = "race-teammate@example.com";
        const owner = await session(app.app, ownerEmail);
        const team = await app.app.inject({
          method: "POST",
          url: "/api/workspaces",
          headers: as(ownerEmail),
          payload: { name: "Race Team" },
        });
        assert.equal(team.statusCode, 201, team.body);
        const teamId = team.json().workspace.id as string;
        const teammate = await session(app.app, teammateEmail);
        const teammateId = teammate.body.account.id as string;
        const invite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${teamId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: teammateEmail, role: "runner" },
        });
        assert.equal(invite.statusCode, 201, invite.body);
        const token = invite.json().token as string;
        const memberRef = spectraMembershipRef(teamId, teammateId);
        let admitArrived!: () => void;
        const arrived = new Promise<void>((resolve) => {
          admitArrived = resolve;
        });
        let admitGate!: () => void;
        const gate = new Promise<void>((resolve) => {
          admitGate = resolve;
        });
        billing.state.onAdmit = async (body) => {
          if (
            body.membershipRef === memberRef &&
            body.status === "active"
          ) {
            admitArrived();
            await gate;
          }
        };
        const acceptPromise = app.app.inject({
          method: "POST",
          url: "/api/invitations/accept",
          headers: as(teammateEmail),
          payload: { token },
        });
        await arrived;
        const removePromise = app.app.inject({
          method: "DELETE",
          url: `/api/workspaces/${teamId}/members/${teammateId}`,
          headers: as(ownerEmail),
        });
        await Promise.race([
          waitSpectraUntil(() => {
            if (
              !billing.state.releaseCalls.some(
                (call) => call.membershipRef === memberRef,
              )
            )
              return false;
            return (
              billing.state.memberships.get(`${teamId}:${memberRef}`)
                ?.status === "released"
            );
          }),
          waitSpectraBriefly(250),
        ]);
        admitGate();
        const [acceptRes, removeRes] = await Promise.all([
          acceptPromise,
          removePromise,
        ]);
        assert.equal(removeRes.statusCode, 200, removeRes.body);
        assert.equal(acceptRes.statusCode, 200, acceptRes.body);
        assert.equal(await app.store.getMembership(teamId, teammateId), null);
        const outbox = await app.store.getSeatOutbox(teamId, memberRef);
        assert.equal(outbox?.action, "release");
        assert.ok(outbox?.deliveredAt);
        const membership = billing.state.memberships.get(
          `${teamId}:${memberRef}`,
        );
        assert.ok(!membership || membership.status === "released");
        const admitCall = billing.state.admitCalls.find(
          (call) =>
            call.membershipRef === memberRef && call.status === "active",
        );
        const releaseCall = billing.state.releaseCalls.find(
          (call) => call.membershipRef === memberRef,
        );
        assert.ok(admitCall);
        assert.ok(releaseCall);
        assert.ok(
          Number(releaseCall.revision) > Number(admitCall.revision),
          `release revision ${String(releaseCall.revision)} must follow admit revision ${String(admitCall.revision)}`,
        );
      } finally {
        billing.state.onAdmit = null;
        await app.app.close();
      }
    });
  } finally {
    await billing.close();
  }
});

test("managed Spectra outdated release cannot override a later active readmission", async () => {
  const billing = await fakeBillingServer(10);
  try {
    await withBillingEnv(billing.url, async () => {
      const app = await createTestApp();
      try {
        const ownerEmail = "inverse-owner@example.com";
        const teammateEmail = "inverse-teammate@example.com";
        await session(app.app, ownerEmail);
        const team = await app.app.inject({
          method: "POST",
          url: "/api/workspaces",
          headers: as(ownerEmail),
          payload: { name: "Inverse Team" },
        });
        assert.equal(team.statusCode, 201, team.body);
        const teamId = team.json().workspace.id as string;
        const teammate = await session(app.app, teammateEmail);
        const teammateId = teammate.body.account.id as string;
        const firstInvite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${teamId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: teammateEmail, role: "runner" },
        });
        assert.equal(firstInvite.statusCode, 201, firstInvite.body);
        const accepted = await app.app.inject({
          method: "POST",
          url: "/api/invitations/accept",
          headers: as(teammateEmail),
          payload: { token: firstInvite.json().token },
        });
        assert.equal(accepted.statusCode, 200, accepted.body);
        const memberRef = spectraMembershipRef(teamId, teammateId);
        let releaseArrived!: () => void;
        const arrived = new Promise<void>((resolve) => {
          releaseArrived = resolve;
        });
        let releaseGate!: () => void;
        const gate = new Promise<void>((resolve) => {
          releaseGate = resolve;
        });
        billing.state.onRelease = async (body) => {
          if (body.membershipRef === memberRef) {
            releaseArrived();
            await gate;
          }
        };
        const removePromise = app.app.inject({
          method: "DELETE",
          url: `/api/workspaces/${teamId}/members/${teammateId}`,
          headers: as(ownerEmail),
        });
        await arrived;
        const secondInvite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${teamId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: teammateEmail, role: "runner" },
        });
        assert.equal(secondInvite.statusCode, 201, secondInvite.body);
        const reacceptPromise = app.app.inject({
          method: "POST",
          url: "/api/invitations/accept",
          headers: as(teammateEmail),
          payload: { token: secondInvite.json().token },
        });
        await Promise.race([
          waitSpectraUntil(() =>
            billing.state.admitCalls.some(
              (call) =>
                call.membershipRef === memberRef &&
                call.status === "active" &&
                typeof call.revision === "number" &&
                call.revision >= 3,
            ),
          ),
          waitSpectraBriefly(250),
        ]);
        releaseGate();
        const [removeRes, reacceptRes] = await Promise.all([
          removePromise,
          reacceptPromise,
        ]);
        assert.equal(removeRes.statusCode, 200, removeRes.body);
        assert.equal(reacceptRes.statusCode, 200, reacceptRes.body);
        assert.equal(
          await app.store.getMembership(teamId, teammateId),
          "runner",
        );
        const outbox = await app.store.getSeatOutbox(teamId, memberRef);
        assert.equal(outbox?.action, "admit");
        assert.ok(outbox?.deliveredAt);
        const membership = billing.state.memberships.get(
          `${teamId}:${memberRef}`,
        );
        assert.equal(membership?.status, "active");
        assert.equal(
          billing.state.holders.get(membership?.holderId ?? "")?.status,
          "active",
        );
        const releaseCall = billing.state.releaseCalls.find(
          (call) => call.membershipRef === memberRef,
        );
        const latestAdmit = [...billing.state.admitCalls]
          .reverse()
          .find(
            (call) =>
              call.membershipRef === memberRef && call.status === "active",
          );
        assert.ok(releaseCall);
        assert.ok(latestAdmit);
        assert.ok(
          Number(latestAdmit.revision) > Number(releaseCall.revision),
          `readmit revision ${String(latestAdmit.revision)} must follow release revision ${String(releaseCall.revision)}`,
        );
      } finally {
        billing.state.onRelease = null;
        await app.app.close();
      }
    });
  } finally {
    await billing.close();
  }
});

test("Spectra pending accepted membership cannot authorize access and background denial restores the invitation", async () => {
  const billing = await fakeBillingServer(10);
  try {
    await withBillingEnv(billing.url, async () => {
      const app = await createTestApp();
      try {
        const ownerEmail = "crash-owner@example.com";
        const teammateEmail = "crash-teammate@example.com";
        await session(app.app, ownerEmail);
        const team = await app.app.inject({
          method: "POST",
          url: "/api/workspaces",
          headers: as(ownerEmail),
          payload: { name: "Crash Team" },
        });
        assert.equal(team.statusCode, 201, team.body);
        const teamId = team.json().workspace.id as string;
        const teammate = await session(app.app, teammateEmail);
        const teammateId = teammate.body.account.id as string;
        const invite = await app.app.inject({
          method: "POST",
          url: `/api/workspaces/${teamId}/invitations`,
          headers: as(ownerEmail),
          payload: { email: teammateEmail, role: "runner" },
        });
        assert.equal(invite.statusCode, 201, invite.body);
        const token = invite.json().token as string;
        const memberRef = spectraMembershipRef(teamId, teammateId);
        const invitation = (await app.store.listInvitations(teamId))[0]!;
        assert.equal(
          await app.store.acceptInvitation(invitation.id, teammateId),
          true,
        );
        await enqueueSpectraMemberAdmission(app.store, {
          workspaceId: teamId,
          accountId: teammateId,
          role: "runner",
          status: "active",
          metadata: { invitationId: invitation.id },
        });
        const denied = await app.app.inject({
          method: "GET",
          url: `/api/workspaces/${teamId}`,
          headers: as(teammateEmail),
        });
        assert.equal(denied.statusCode, 403, denied.body);

        billing.state.forceLimitRefs.add(memberRef);
        await reconcileSpectraSeats(app.store);
        assert.equal(await app.store.getMembership(teamId, teammateId), null);
        const restored = (
          await app.store.listInvitations(teamId)
        ).find((item) => item.id === invitation.id);
        assert.equal(restored?.acceptedAt, null);
        const invitationOutbox = await app.store.getSeatOutbox(
          teamId,
          spectraInvitationRef(invitation.id),
        );
        assert.equal(invitationOutbox?.action, "admit");
        assert.equal(invitationOutbox?.status, "pending");
        assert.equal(invitationOutbox?.deliveredAt, null);
        const memberOutbox = await app.store.getSeatOutbox(
          teamId,
          memberRef,
        );
        assert.equal(memberOutbox?.action, "release");
        assert.ok(memberOutbox?.deliveredAt);
        assert.notEqual(
          billing.state.memberships.get(`${teamId}:${memberRef}`)?.status,
          "active",
        );

        billing.state.forceLimitRefs.delete(memberRef);
        const retried = await app.app.inject({
          method: "POST",
          url: "/api/invitations/accept",
          headers: as(teammateEmail),
          payload: { token },
        });
        assert.equal(retried.statusCode, 200, retried.body);
        const allowed = await app.app.inject({
          method: "GET",
          url: `/api/workspaces/${teamId}`,
          headers: as(teammateEmail),
        });
        assert.equal(allowed.statusCode, 200, allowed.body);
      } finally {
        await app.app.close();
      }
    });
  } finally {
    await billing.close();
  }
});

test(
  "PostgreSQL Spectra seat outbox serializes delayed admit/release and rolls back denied acceptance",
  { skip: !process.env.SPECTRA_TEST_DATABASE_URL },
  async () => {
    const pool = new Pool({
      connectionString: process.env.SPECTRA_TEST_DATABASE_URL!,
    });
    const billing = await fakeBillingServer(10);
    try {
      await pool.query("DROP SCHEMA IF EXISTS spectra CASCADE");
      await runMigrations(pool, schemaDirectory);
      await withBillingEnv(billing.url, async () => {
        const store = new PostgresSpectraStore(pool);
        const owner = await store.ensureAccount({
          issuer: "https://ory.example.test",
          subject: "pg-race-owner",
          email: "pg-race-owner@example.com",
          displayName: "PG Owner",
        });
        const teammate = await store.ensureAccount({
          issuer: "https://ory.example.test",
          subject: "pg-race-member",
          email: "pg-race-member@example.com",
          displayName: "PG Member",
        });
        const workspace = await store.createWorkspace(
          owner.id,
          "PG Race Team",
        );
        const tenantId = await store.getBillingTenantId(workspace.id);
        const memberRef = spectraMembershipRef(workspace.id, teammate.id);
        const invitation = await store.createInvitation({
          workspaceId: workspace.id,
          email: teammate.email,
          role: "runner",
          tokenHash: "pg-race-invitation-hash",
          invitedBy: owner.id,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        });
        const accepted = await store.acceptInvitationWithSeat({
          invitationId: invitation.id,
          accountId: teammate.id,
          workspaceId: workspace.id,
          tenantId,
          membershipRef: memberRef,
          role: "runner",
          metadata: { invitationId: invitation.id },
        });
        assert.equal(accepted.accepted, true);
        assert.equal(accepted.priorRole, null);
        let admitArrived!: () => void;
        const arrived = new Promise<void>((resolve) => {
          admitArrived = resolve;
        });
        let admitGate!: () => void;
        const gate = new Promise<void>((resolve) => {
          admitGate = resolve;
        });
        billing.state.onAdmit = async (body) => {
          if (body.membershipRef === memberRef && body.status === "active") {
            admitArrived();
            await gate;
          }
        };
        const workerA = processSpectraSeatOutbox(store, {
          membershipRef: memberRef,
        });
        await arrived;
        await enqueueSpectraMemberRelease(
          store,
          workspace.id,
          teammate.id,
          "member_removed",
        );
        assert.equal(
          await store.removeMember(workspace.id, teammate.id),
          true,
        );
        const workerB = processSpectraSeatOutbox(store, {
          membershipRef: memberRef,
        });
        await Promise.race([workerB, waitSpectraBriefly(250)]);
        admitGate();
        await Promise.all([workerA, workerB]);
        assert.equal(
          await store.getMembership(workspace.id, teammate.id),
          null,
        );
        const outbox = await store.getSeatOutbox(tenantId, memberRef);
        assert.equal(outbox?.action, "release");
        assert.ok(outbox?.deliveredAt);
        const membership = billing.state.memberships.get(
          `${tenantId}:${memberRef}`,
        );
        assert.ok(!membership || membership.status === "released");
        const admitCall = billing.state.admitCalls.find(
          (call) =>
            call.membershipRef === memberRef && call.status === "active",
        );
        const releaseCall = billing.state.releaseCalls.find(
          (call) => call.membershipRef === memberRef,
        );
        assert.ok(admitCall);
        assert.ok(releaseCall);
        assert.ok(
          Number(releaseCall.revision) > Number(admitCall.revision),
          `release revision ${String(releaseCall.revision)} must follow admit revision ${String(admitCall.revision)}`,
        );

        const secondInvitation = await store.createInvitation({
          workspaceId: workspace.id,
          email: teammate.email,
          role: "runner",
          tokenHash: "pg-race-invitation-hash-2",
          invitedBy: owner.id,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        });
        await enqueueSpectraInvitationAdmission(store, {
          workspaceId: workspace.id,
          invitationId: secondInvitation.id,
          role: "runner",
        });
        const secondAccepted = await store.acceptInvitationWithSeat({
          invitationId: secondInvitation.id,
          accountId: teammate.id,
          workspaceId: workspace.id,
          tenantId,
          membershipRef: memberRef,
          role: "runner",
          metadata: { invitationId: secondInvitation.id },
        });
        assert.equal(secondAccepted.accepted, true);
        const rolledBack = await store.rollbackAcceptedInvitationSeat({
          invitationId: secondInvitation.id,
          accountId: teammate.id,
          workspaceId: workspace.id,
          tenantId,
          membershipRef: memberRef,
          reason: "admission_rejected",
        });
        assert.equal(rolledBack?.action, "release");
        assert.equal(
          await store.getMembership(workspace.id, teammate.id),
          null,
        );
        const invitations = await store.listInvitations(workspace.id);
        assert.equal(
          invitations.find((item) => item.id === secondInvitation.id)
            ?.acceptedAt,
          null,
        );
        const invitationOutbox = await store.getSeatOutbox(
          tenantId,
          spectraInvitationRef(secondInvitation.id),
        );
        assert.equal(invitationOutbox?.action, "admit");
        assert.equal(invitationOutbox?.status, "pending");
        await store.markSeatOutboxDelivered(
          rolledBack!.id,
          rolledBack!.revision,
        );
      });
    } finally {
      billing.state.onAdmit = null;
      await billing.close();
      await pool.end();
    }
  },
);
