import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { BillingProduct } from "@kasitek-labs/contracts";
import { getAccountForTenant } from "./accounts.js";
import type { RawBodyRequest } from "./auth.js";
import { commitCount, releaseCount, reserveCount } from "./counts.js";
import { bigValue, jsonObject, optionalText, text } from "./util.js";

export function registerCountApi(
  app: FastifyInstance,
  options: {
    pool: Pool;
    productRequest: (
      request: RawBodyRequest,
    ) => Promise<{ product: BillingProduct; body: Record<string, unknown> }>;
  },
): void {
  const { pool, productRequest } = options;

  app.post("/internal/counts/reserve", async (request) => {
    const { product, body } = await productRequest(request as RawBodyRequest);
    const tenantId = text(body.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    return reserveCount(pool, {
      billingAccountId: account.id,
      product,
      tenantId,
      meterKey: text(body.meterKey, "Meter key", 120),
      quantity: bigValue(
        body.quantity,
        "Count quantity",
        1n,
        9_007_199_254_740_991n,
      ).toString(),
      workspaceId: optionalText(body.workspaceId, 256),
      reference: optionalText(body.reference, 240),
      idempotencyKey: text(body.idempotencyKey, "Count idempotency key", 240),
      usageIdempotencyKey:
        optionalText(body.usageIdempotencyKey, 240) ?? undefined,
      metadata: jsonObject(body.metadata),
    });
  });

  app.post("/internal/counts/commit", async (request) => {
    const { product, body } = await productRequest(request as RawBodyRequest);
    const tenantId = text(body.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    return commitCount(pool, {
      billingAccountId: account.id,
      product,
      tenantId,
      idempotencyKey: text(body.idempotencyKey, "Count idempotency key", 240),
      meterKey: optionalText(body.meterKey, 120) ?? undefined,
      quantity:
        body.quantity == null
          ? undefined
          : bigValue(
              body.quantity,
              "Count quantity",
              1n,
              9_007_199_254_740_991n,
            ).toString(),
      workspaceId: optionalText(body.workspaceId, 256),
      metadata: jsonObject(body.metadata),
    });
  });

  app.post("/internal/counts/release", async (request) => {
    const { product, body } = await productRequest(request as RawBodyRequest);
    const tenantId = text(body.tenantId, "Tenant id", 256);
    const { account } = await getAccountForTenant(pool, product, tenantId);
    return releaseCount(pool, {
      billingAccountId: account.id,
      product,
      tenantId,
      idempotencyKey: text(body.idempotencyKey, "Count idempotency key", 240),
      meterKey: optionalText(body.meterKey, 120) ?? undefined,
      workspaceId: optionalText(body.workspaceId, 256),
      reason: optionalText(body.reason, 240),
    });
  });
}
