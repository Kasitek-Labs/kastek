import { createServer, type Server } from "node:http";
import type { BillingEntitlementSnapshot } from "@kasitek-labs/contracts";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";

export const TEST_BILLING_SECRET = "growth-test-billing-secret-0000000000000000";
export const TEST_SNAPSHOT_SECRET = "growth-test-snapshot-secret-00000000000000";

const FEATURES = [
  "feature.agents.manage",
  "feature.campaigns.manage",
  "feature.campaigns.send",
  "feature.bookings.access",
  "feature.templates.manage",
  "feature.contacts.access",
  "feature.content.manage",
  "feature.content.publish",
  "feature.analytics.view",
  "feature.inbox.access",
  "agents.feature.manage",
  "agency.feature.agents",
];

function snapshot(
  product: string,
  tenantId: string,
  featureOverrides?: Record<string, boolean>,
  accessOverride?: BillingEntitlementSnapshot["access"],
  connectedChannelLimit?: number,
): BillingEntitlementSnapshot {
  const issuedAt = new Date();
  return {
    version: 1,
    accountId: `acct_test_${product}_${tenantId}`,
    product: product as BillingEntitlementSnapshot["product"],
    tenantId,
    revision: "1",
    access: accessOverride ?? (tenantId.startsWith("read-only")
      ? "read_only"
      : tenantId.startsWith("no-access")
        ? "none"
        : tenantId.startsWith("grace")
          ? "grace"
          : "active"),
    plan: { key: `${product}-test`, name: "Test plan", version: 1 },
    subscription: {
      id: `sub_test_${tenantId}`,
      product: product as BillingEntitlementSnapshot["product"],
      planKey: `${product}-test`,
      planName: "Test plan",
      planVersion: 1,
      status: "active",
      currentPeriodStart: issuedAt.toISOString(),
      currentPeriodEnd: new Date(issuedAt.getTime() + 30 * 86_400_000).toISOString(),
      trialEndsAt: null,
      graceEndsAt: null,
      cancelAtPeriodEnd: false,
      provider: null,
    },
    features: Object.fromEntries(
      (tenantId === "business"
        ? ["feature.agents.manage", "feature.content.manage"]
        : tenantId.startsWith("business-denied")
          ? ["feature.agents.manage"]
          : FEATURES
      ).map((key) => [
        key,
        featureOverrides && key in featureOverrides
          ? featureOverrides[key] === true
          : true,
      ]),
    ),
    limits: {
      "platform.limit.seats": 3,
      "limit.connected_channels": connectedChannelLimit ?? 1,
      "limit.agent_deployments": 1_000_000,
      "limit.campaign_recipients": 1_000_000,
      "limit.social_publishes": 1_000_000,
      "limit.public_api_requests": 1_000_000,
      "limit.agent_tokens": 1_000_000_000,
      "limit.agency_agent_commands": 1_000_000,
    },
    meters:
      tenantId === "meter-at-limit"
        ? { social_publishes: { used: "50.000000", limit: "50" } }
        : tenantId === "meter-under-limit"
          ? { social_publishes: { used: "49.000000", limit: "50" } }
          : {},
    credits: {
      balance: tenantId.startsWith("zero-credit") ? "0" : "1000000",
      reserved: "0",
      available: tenantId.startsWith("zero-credit") ? "0" : "1000000",
      currency: "ZAR",
    },
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 300_000).toISOString(),
  };
}

export async function startBillingFixture(): Promise<{
  url: string;
  state: {
    reservations: Map<
      string,
      {
        id: string;
        status: "pending" | "committed" | "released";
        tenantId: string;
        meterKey: string;
        quantity: string;
        usageKey: string;
      }
    >;
    requests: Array<{
      method: string;
      path: string;
      body: Record<string, unknown>;
    }>;
    accessOverrides: Map<string, BillingEntitlementSnapshot["access"]>;
    channelLimits: Map<string, number>;
  };
  close(): Promise<void>;
}> {
  const countReservations = new Map<
    string,
    {
      id: string;
      status: "pending" | "committed" | "released";
      tenantId: string;
      meterKey: string;
      quantity: string;
      usageKey: string;
    }
  >();
  const seatMemberships = new Map<
    string,
    {
      id: string;
      tenantId: string;
      membershipRef: string;
      status: "active" | "pending" | "released";
      identityKey: string;
    }
  >();
  const requests: Array<{
    method: string;
    path: string;
    body: Record<string, unknown>;
  }> = [];
  const featureOverrides = new Map<string, Record<string, boolean>>();
  const accessOverrides = new Map<string, BillingEntitlementSnapshot["access"]>();
  const channelLimits = new Map<string, number>();
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    if (request.method !== "GET" && request.method !== "HEAD")
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const rawBody = chunks.length ? Buffer.concat(chunks).toString("utf8") : "";
    const body = rawBody
      ? (JSON.parse(rawBody) as Record<string, unknown>)
      : {};
    requests.push({
      method: request.method ?? "",
      path: url.pathname,
      body,
    });
    const send = (value: unknown) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.method === "GET" && url.pathname === "/internal/entitlements") {
      const product = url.searchParams.get("product") ?? "growth";
      const tenantId = url.searchParams.get("tenantId") ?? "org";
      const value = snapshot(
        product,
        tenantId,
        featureOverrides.get(tenantId),
        accessOverrides.get(tenantId),
        channelLimits.get(tenantId),
      );
      return send({
        snapshot: value,
        token: billingSnapshotToken(value, TEST_SNAPSHOT_SECRET),
      });
    }
    if (url.pathname === "/internal/seats/admit") {
      const tenantId = String(body.tenantId ?? "org");
      const membershipRef = String(body.membershipRef ?? "");
      const key = `${tenantId}:${membershipRef}`;
      const identity = (body.identity ?? {}) as Record<string, unknown>;
      const identityKey =
        identity.issuer && identity.subject
          ? `ory:${String(identity.issuer)}:${String(identity.subject)}`
          : `email:${String(identity.email ?? "")}`;
      const existing = seatMemberships.get(key);
      const status = body.status === "pending" ? "pending" : "active";
      if (existing) {
        if (existing.status !== "released") existing.status = status;
        return send({
          admitted: true,
          replayed: existing.status === status && existing.identityKey === identityKey,
          seatId: `seat_fixture_${existing.id}`,
          identityKey,
          membershipId: existing.id,
          status: existing.status,
          limit: null,
          used: String(
            [...seatMemberships.values()].filter(
              (entry) => entry.tenantId === tenantId && entry.status !== "released",
            ).length,
          ),
          remaining: null,
          rejectionReason: null,
        });
      }
      const entry = {
        id: `smem_fixture_${seatMemberships.size + 1}`,
        tenantId,
        membershipRef,
        status,
        identityKey,
      };
      seatMemberships.set(key, entry);
      return send({
        admitted: true,
        replayed: false,
        seatId: `seat_fixture_${entry.id}`,
        identityKey,
        membershipId: entry.id,
        status: entry.status,
        limit: null,
        used: String(
          [...seatMemberships.values()].filter(
            (item) => item.tenantId === tenantId && item.status !== "released",
          ).length,
        ),
        remaining: null,
        rejectionReason: null,
      });
    }
    if (url.pathname === "/internal/seats/release") {
      const tenantId = String(body.tenantId ?? "org");
      const membershipRef = String(body.membershipRef ?? "");
      const key = `${tenantId}:${membershipRef}`;
      const existing = seatMemberships.get(key);
      if (!existing) {
        return send({
          released: false,
          replayed: true,
          seatId: null,
          membershipId: null,
          membershipStatus: "released",
          seatReleased: false,
          limit: null,
          used: "0",
          remaining: null,
        });
      }
      const replayed = existing.status === "released";
      existing.status = "released";
      return send({
        released: !replayed,
        replayed,
        seatId: `seat_fixture_${existing.id}`,
        membershipId: existing.id,
        membershipStatus: "released",
        seatReleased: true,
        limit: null,
        used: String(
          [...seatMemberships.values()].filter(
            (entry) => entry.tenantId === tenantId && entry.status !== "released",
          ).length,
        ),
        remaining: null,
      });
    }
    if (url.pathname === "/internal/counts/reserve") {
      const tenantId = String(body.tenantId ?? "org");
      const meterKey = String(body.meterKey ?? "");
      const quantity = String(body.quantity ?? "1");
      const idempotencyKey = String(body.idempotencyKey ?? "");
      const value = snapshot("growth", tenantId, featureOverrides.get(tenantId));
      const meter = value.meters[meterKey];
      if (
        meter?.limit != null &&
        Number(meter.used) + Number(quantity) > Number(meter.limit)
      )
        return send({
          admitted: false,
          replayed: false,
          reservationId: null,
          status: null,
          meterKey,
          quantity,
          limit: String(meter.limit),
          used: String(meter.used),
          pending: "0",
          remaining: "0",
          periodStart: new Date().toISOString(),
          periodEnd: null,
          rejectionReason: "limit_exceeded",
        });
      const existing = countReservations.get(idempotencyKey);
      if (existing)
        return send({
          admitted:
            existing.status === "pending" || existing.status === "committed",
          replayed: true,
          reservationId: existing.id,
          status: existing.status,
          meterKey: existing.meterKey,
          quantity: existing.quantity,
          limit: null,
          used: "0",
          pending: "0",
          remaining: null,
          periodStart: new Date().toISOString(),
          periodEnd: null,
          rejectionReason: null,
        });
      const reservation = {
        id: `cnt_fixture_${countReservations.size + 1}`,
        status: "pending" as const,
        tenantId,
        meterKey,
        quantity,
        usageKey: String(body.usageIdempotencyKey ?? idempotencyKey),
      };
      countReservations.set(idempotencyKey, reservation);
      return send({
        admitted: true,
        replayed: false,
        reservationId: reservation.id,
        status: reservation.status,
        meterKey,
        quantity,
        limit: null,
        used: "0",
        pending: quantity,
        remaining: null,
        periodStart: new Date().toISOString(),
        periodEnd: null,
        rejectionReason: null,
      });
    }
    if (url.pathname === "/internal/counts/commit") {
      const idempotencyKey = String(body.idempotencyKey ?? "");
      const existing = countReservations.get(idempotencyKey);
      if (!existing)
        return send({
          committed: true,
          replayed: false,
          reservationId: idempotencyKey,
          status: "committed",
          meterKey: String(body.meterKey ?? ""),
          quantity: String(body.quantity ?? "1"),
          usageEventId: `use_fixture_${idempotencyKey}`,
          usageIdempotencyKey: idempotencyKey,
          limit: null,
          used: "0",
          pending: "0",
          remaining: null,
          periodStart: new Date().toISOString(),
          periodEnd: null,
        });
      const replayed = existing.status === "committed";
      existing.status = "committed";
      return send({
        committed: true,
        replayed,
        reservationId: existing.id,
        status: "committed",
        meterKey: existing.meterKey,
        quantity: existing.quantity,
        usageEventId: `use_fixture_${existing.id}`,
        usageIdempotencyKey: existing.usageKey,
        limit: null,
        used: existing.quantity,
        pending: "0",
        remaining: null,
        periodStart: new Date().toISOString(),
        periodEnd: null,
      });
    }
    if (url.pathname === "/internal/counts/release") {
      const idempotencyKey = String(body.idempotencyKey ?? "");
      const existing = countReservations.get(idempotencyKey);
      if (!existing)
        return send({
          released: true,
          replayed: true,
          reservationId: idempotencyKey,
          status: "released",
        });
      const replayed = existing.status === "released";
      if (existing.status === "pending") existing.status = "released";
      return send({
        released: true,
        replayed,
        reservationId: existing.id,
        status: existing.status,
      });
    }
    if (url.pathname === "/internal/accounts/ensure")
      return send({
        accountId: "acct_test",
        product: "growth",
        tenantId: "org",
        revision: "1",
      });
    if (url.pathname === "/internal/usage")
      return send({
        accepted: true,
        duplicate: false,
        creditsCharged: "0",
        balance: "1000000",
        shortfall: "0",
      });
    if (url.pathname === "/internal/credits/grant")
      return send({ grantId: "grant_test", balance: "1000000", replayed: false });
    if (url.pathname === "/internal/credits/revoke")
      return send({ revoked: "0", balance: "1000000" });
    if (url.pathname === "/internal/checkout")
      return send({
        reference: "ks_test",
        authorizationUrl: "https://pay.example/test",
        planKey: "test",
        reused: false,
      });
    if (url.pathname.startsWith("/internal/checkout/"))
      return send({
        reference: "ks_test",
        status: "completed",
        subscriptionId: "sub_test",
        invoiceId: "inv_test",
      });
    if (url.pathname.startsWith("/internal/subscriptions/"))
      return send({ canceled: true, cancelAtPeriodEnd: false, reactivated: true });
    if (url.pathname === "/internal/plans")
      return send({
        plans: [
          {
            key: "kasitek-public-test",
            name: "KasiTek Public Test",
            description: "Public test plan",
            product: "kasitek",
            version: 1,
            versionId: "pv_public_test",
            status: "active",
            interval: "monthly",
            currency: "ZAR",
            amountMinor: "49900",
            taxInclusive: false,
            taxRateBps: 0,
            grossAmountMinor: "49900",
            creditsPerPeriod: "10000000",
            checkoutReady: true,
            effectiveFrom: new Date().toISOString(),
            effectiveTo: null,
            notes: "internal note",
            entitlements: [
              {
                key: "feature.agents.manage",
                value: true,
                kind: "feature",
                name: "Workspace agents",
                description: null,
                unit: null,
                metadata: { enforcement: "hard", internal: "secret" },
                implementationStatus: "implemented",
                visibleToCustomer: true,
                displayGroup: "Features",
                displayOrder: 1,
              },
              {
                key: "platform.limit.seats",
                value: 3,
                kind: "limit",
                name: "Organisation seats",
                description: null,
                unit: "seats",
                metadata: { internal: "secret" },
                implementationStatus: "implemented",
                visibleToCustomer: true,
                displayGroup: "Limits",
                displayOrder: 1,
              },
              {
                key: "internal.hidden",
                value: true,
                kind: "feature",
                name: "Internal hidden",
                description: null,
                unit: null,
                metadata: {},
                implementationStatus: "implemented",
                visibleToCustomer: false,
                displayGroup: "Features",
                displayOrder: 2,
              },
            ],
          },
        ],
      });
    if (url.pathname.startsWith("/internal/plans/"))
      return send({
        key: "test",
        name: "Test plan",
        product: "growth",
        version: 1,
        interval: "monthly",
        currency: "ZAR",
        amountMinor: "100",
        taxInclusive: true,
        taxRateBps: 1500,
        grossAmountMinor: "100",
        creditsPerPeriod: "1000",
        checkoutReady: true,
        entitlements: [],
      });
    if (url.pathname === "/internal/account")
      return send({ account: { id: "acct_test" }, links: [], subscriptions: [] });
    if (url.pathname === "/internal/invoices") return send({ invoices: [] });
    if (url.pathname === "/internal/credits")
      return send({
        credits: {
          balance: "1000000",
          reserved: "0",
          available: "1000000",
          currency: "ZAR",
        },
        grants: [],
        ledger: [],
      });
    if (url.pathname === "/internal/usage")
      return send({ meters: [], recent: [] });
    return send({ ok: true });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Billing fixture failed to listen");
  return {
    url: `http://127.0.0.1:${address.port}`,
    state: {
      reservations: countReservations,
      requests,
      featureOverrides,
      accessOverrides,
      channelLimits,
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
