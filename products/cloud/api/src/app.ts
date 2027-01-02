import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import type { CloudConfig } from "./config.js";
import type { CloudStore } from "./store/types.js";
import { createOryAuth } from "./accounts/ory.js";
import { registerAccountRoutes } from "./accounts/routes.js";
import { registerWorkspaceRoutes } from "./workspaces/routes.js";
import { registerHostRoutes } from "./hosts/routes.js";
import { registerHostProxyRoutes } from "./hosts/proxy.js";
import { registerDeploymentRoutes } from "./deployments/routes.js";
import { registerEntitlementRoutes } from "./entitlements/routes.js";
import { registerPairedEntitlementRoutes } from "./entitlements/server.js";
import { registerUsageRoutes } from "./usage/routes.js";
import { registerInferenceRoutes } from "./inference/routes.js";
import { registerNexusPairingRoutes } from "./pairing/routes.js";
import {
  ENROLLMENT_PROTOCOL_VERSION,
  ENROLLMENT_TOKEN_TTL_SECONDS,
  registerNexusEnrollmentRoutes,
} from "./pairing/enrollment.js";
import { registerBillingRoutes } from "./billing/routes.js";
import { registerOrganizationRoutes } from "./organizations/routes.js";
import { createCloudBillingClient, type CloudBillingClient } from "./billing/client.js";
import { registerSearchRoutes } from "./search/routes.js";
import { PairingHttpError, createCloudTokenAuthority } from "./pairing/tokens.js";
import { CloudHttpError } from "./http/errors.js";
import { ConflictError, DuplicateResourceError, NotFoundError } from "./store/errors.js";
import type { FetchLike } from "./hosts/verify.js";
import {
  ProductTelemetryClient,
  detectTelemetryDeployment,
  sanitizeTelemetryError,
} from "@kasitek-labs/server-support/product-telemetry";

export interface BuildCloudAppOptions {
  config: CloudConfig;
  store: CloudStore;
  fetchImpl?: FetchLike;
  productTelemetry?: ProductTelemetryClient;
  billingClient?: CloudBillingClient | null;
}

export async function buildCloudApp(options: BuildCloudAppOptions): Promise<FastifyInstance> {
  const { config, store } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const productTelemetry =
    options.productTelemetry ??
    new ProductTelemetryClient({
      product: "nexus-api",
      version: "0.1.0",
      deployment: detectTelemetryDeployment(process.env, "self-hosted"),
      env: process.env,
      fetchImpl: fetchImpl as typeof fetch,
    });
  const app = Fastify({
    logger: config.nodeEnv === "test" ? false : { level: config.nodeEnv === "production" ? "info" : "debug" },
  });

  const oryAuth = createOryAuth({ config, store, fetchImpl });
  const principalFor = oryAuth.principalFor;
  const tokens = await createCloudTokenAuthority(config);

  app.get("/.well-known/nexus/jwks.json", async (_request, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return tokens.jwks();
  });
  app.get("/.well-known/nexus/configuration", async () => ({
    issuer: tokens.issuer,
    jwks_uri: `${tokens.issuer}/.well-known/nexus/jwks.json`,
    product: "nexus",
    pairing_token_ttl_seconds: 300,
    enrollment_protocol_version: ENROLLMENT_PROTOCOL_VERSION,
    enrollment_inspect_url: `${tokens.issuer}/v1/enrollments/inspect`,
    enrollment_claim_url: `${tokens.issuer}/v1/enrollments/claim`,
    enrollment_token_ttl_seconds: ENROLLMENT_TOKEN_TTL_SECONDS,
  }));

  app.addHook("onRequest", async (request, reply) => {
    const impersonationHeader = Object.keys(request.headers).some((name) =>
      name.toLowerCase().startsWith("x-cloud-account-"),
    );
    if (impersonationHeader) {
      return reply.code(403).send({
        error: { code: "IMPERSONATION_NOT_ALLOWED", message: "Identity headers are not accepted" },
      });
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const pathname = (request.url.split("?")[0] ?? "");
      if (pathname.startsWith("/api/v1/")) {
        const expected = config.frontendUrl ? new URL(config.frontendUrl).origin : null;
        const origin = request.headers.origin;
        if (expected && origin !== expected) {
          return reply.code(403).send({ error: { code: "FORBIDDEN", message: "Invalid request origin" } });
        }
      }
    }
  });

  app.get("/health", async () => ({ status: "ok" }));
  app.get("/api/v1/telemetry", async () => productTelemetry.publicStatus());

  oryAuth.registerRoutes(app);

  registerAccountRoutes(app, { store, principalFor });
  registerWorkspaceRoutes(app, { store, principalFor });
  registerOrganizationRoutes(app, { config, store, principalFor, fetchImpl });
  app.addContentTypeParser(["application/octet-stream"], { parseAs: "buffer" }, (_request, body, done) => {
    done(null, body);
  });

  const billing =
    options.billingClient === undefined
      ? createCloudBillingClient(config)
      : options.billingClient;
  registerHostRoutes(app, { config, store, principalFor, fetchImpl, tokens, billing });
  registerHostProxyRoutes(app, { config, store, principalFor, fetchImpl, tokens, billing });
  registerNexusPairingRoutes(app, { config, store, principalFor, fetchImpl, tokens, billing });
  registerNexusEnrollmentRoutes(app, { config, store, principalFor, fetchImpl, tokens, billing });
  registerDeploymentRoutes(app, { store, principalFor });
  registerEntitlementRoutes(app, { config, store, principalFor, billing });
  registerPairedEntitlementRoutes(app, { config, store, tokens, billing });
  registerUsageRoutes(app, { store, principalFor });
  registerBillingRoutes(app, { config, store, principalFor, billing });
  registerInferenceRoutes(app, { config, store, principalFor, fetchImpl, billing });
  registerSearchRoutes(app, { config, store, fetchImpl, billing });

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: "INVALID_INPUT",
          message: "Request validation failed",
          issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        },
      });
    }
    if (error instanceof PairingHttpError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    if (error instanceof CloudHttpError) {
      if (error.retryAfterSeconds !== undefined) {
        reply.header("retry-after", String(error.retryAfterSeconds));
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof DuplicateResourceError) {
      return reply.code(409).send({ error: { code: "DUPLICATE_RESOURCE", message: error.message } });
    }
    if (error instanceof ConflictError) {
      return reply.code(409).send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof NotFoundError) {
      return reply.code(404).send({ error: { code: "NOT_FOUND", message: error.message } });
    }
    const fastifyError = error as FastifyError;
    if (typeof fastifyError.statusCode === "number" && fastifyError.statusCode >= 400 && fastifyError.statusCode < 500) {
      const status = fastifyError.statusCode;
      const code =
        status === 413
          ? "REQUEST_TOO_LARGE"
          : status === 415
            ? "UNSUPPORTED_MEDIA_TYPE"
            : "INVALID_REQUEST";
      const message =
        status === 413
          ? "Request body is too large"
          : status === 415
            ? "Request content type is not supported"
            : "Request is invalid";
      return reply.code(status).send({ error: { code, message } });
    }
    request.log.error({ err: error }, "Unhandled cloud API error");
    void productTelemetry.emit("error.unhandled", {
      errorCode: "internal",
      errorStage: "unknown",
      success: false,
      ...sanitizeTelemetryError(error),
    });
    return reply.code(500).send({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  return app;
}
