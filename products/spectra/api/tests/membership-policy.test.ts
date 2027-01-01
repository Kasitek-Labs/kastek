import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { as, createTestApp, session } from "./helpers.js";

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
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const status = body.status === "pending" ? "pending" : "active";
      const key = `${tenantId}:${membershipRef}`;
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
      const tenantId = String(body.tenantId ?? "");
      const membershipRef = String(body.membershipRef ?? "");
      const key = `${tenantId}:${membershipRef}`;
      const existing = state.memberships.get(key);
      if (!existing)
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
      const replayed = existing.status === "released";
      existing.status = "released";
      const holder = state.holders.get(existing.holderId);
      const stillActive = [...state.memberships.values()].some(
        (membership) =>
          membership.holderId === existing.holderId &&
          membership.status !== "released",
      );
      if (holder && !stillActive) holder.status = "released";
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
