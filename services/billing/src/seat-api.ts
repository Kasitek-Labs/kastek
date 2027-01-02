import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { BillingProduct } from "@kasitek-labs/contracts";
import { getAccountForTenant } from "./accounts.js";
import type { RawBodyRequest } from "./auth.js";
import { admitSeat, releaseSeat, seatSummary } from "./seats.js";
import { bad, jsonObject, optionalText, text } from "./util.js";

function optionalRevision(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    bad("Seat revision must be a positive integer");
  return value;
}

export function registerSeatApi(
  app: FastifyInstance,
  options: {
    pool: Pool;
    productRequest: (
      request: RawBodyRequest,
    ) => Promise<{ product: BillingProduct; body: Record<string, unknown> }>;
  },
): void {
  const { pool, productRequest } = options;

  app.post("/internal/seats/admit", async (request) => {
    const { product, body } = await productRequest(request as RawBodyRequest);
    const tenantId = text(body.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    const rawIdentity = jsonObject(body.identity);
    const status = body.status === "pending" ? "pending" : "active";
    return admitSeat(pool, {
      billingAccountId: account.id,
      product,
      tenantId,
      membershipRef: text(body.membershipRef, "Membership reference", 240),
      identity: {
        issuer: optionalText(rawIdentity.issuer, 512),
        subject: optionalText(rawIdentity.subject, 512),
        email: optionalText(rawIdentity.email, 320),
      },
      status,
      role: optionalText(body.role, 120),
      metadata: jsonObject(body.metadata),
      revision: optionalRevision(body.revision),
    });
  });

  app.post("/internal/seats/release", async (request) => {
    const { product, body } = await productRequest(request as RawBodyRequest);
    const tenantId = text(body.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    return releaseSeat(pool, {
      billingAccountId: account.id,
      product,
      tenantId,
      membershipRef: text(body.membershipRef, "Membership reference", 240),
      reason: optionalText(body.reason, 240),
      revision: optionalRevision(body.revision),
    });
  });

  app.get("/internal/seats", async (request) => {
    const { product } = await productRequest(request as RawBodyRequest);
    const query = request.query as { product?: unknown; tenantId?: unknown };
    if (query.product !== product) bad("Request product does not match authority");
    const tenantId = text(query.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    return seatSummary(pool, account.id, product, tenantId);
  });
}
