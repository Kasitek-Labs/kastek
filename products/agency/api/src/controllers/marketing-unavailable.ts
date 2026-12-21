import type { FastifyInstance } from "fastify";
import type { TenantContext } from "../context.js";

const UNAVAILABLE_METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

/**
 * Agency marketing is intentionally unavailable until a separate approved contract exists.
 * Never proxy to Growth and never fall back to seeded records.
 */
export function registerMarketingUnavailableRoutes(
  app: FastifyInstance,
  _context: TenantContext,
): void {
  const unavailable = async (
    _request: unknown,
    reply: { code(status: number): { send(body: unknown): unknown } },
  ) =>
    reply.code(501).send({
      error: "Agency marketing is not available in this product yet.",
      code: "capability_unavailable",
    });
  for (const url of ["/api/marketing", "/api/marketing/*"]) {
    app.route({
      method: [...UNAVAILABLE_METHODS],
      url,
      handler: unavailable,
    });
  }
}
