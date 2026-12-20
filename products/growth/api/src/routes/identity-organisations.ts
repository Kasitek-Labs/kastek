import type { FastifyInstance } from "fastify";
import type { CoreContext } from "../context.js";
import { ApiError } from "../error.js";
import { billingServiceConfig, getBillingSnapshot } from "../services/billing-service.js";
import {
  bearerToken,
  identityServiceTokenMatches,
  listIdentitiesOrganisations,
  spectraEntitlementFromSnapshot,
  type SpectraEntitlementResolver,
} from "../services/identity-organisations.js";

/**
 * Internal endpoint used by KasiTek products to resolve organisation
 * memberships and product entitlements for a verified Ory identity.
 * Callers authenticate with the shared Core identity service token.
 */
export function registerIdentityOrganisationRoutes(app: FastifyInstance, context: CoreContext): void {
  app.get<{ Params: { issuer: string; subject: string } }>(
    "/v1/identities/:issuer/:subject/organisations",
    async (request, reply) => {
      const expected = context.config.env.CORE_IDENTITY_SERVICE_TOKEN;
      if (!expected) {
        throw new ApiError(503, "service_unavailable", "Core identity organisation service is not configured");
      }
      if (!identityServiceTokenMatches(bearerToken(request.headers.authorization), expected)) {
        throw new ApiError(401, "unauthorized", "Core identity service token is invalid");
      }
      const { issuer, subject } = request.params;
      if (!issuer || !subject) throw new ApiError(400, "bad_request", "Issuer and subject are required");
      const billing = billingServiceConfig(context.config.env);
      const resolveSpectraEntitlement: SpectraEntitlementResolver | undefined = billing
        ? async (orgId) =>
            spectraEntitlementFromSnapshot(
              await getBillingSnapshot(context.pool, billing, orgId, false, "spectra"),
            )
        : undefined;
      const organisations = await listIdentitiesOrganisations(context.pool, issuer, subject, resolveSpectraEntitlement);
      return reply.header("cache-control", "no-store").send({ organisations });
    },
  );
}
