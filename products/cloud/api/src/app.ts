import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import type { CloudConfig } from "./config.js";
import type { CloudStore } from "./store/types.js";
import { createDevelopmentAuth, type PrincipalResolver } from "./accounts/session.js";
import { createOryAuth, sanitizeReturnTo } from "./accounts/ory.js";
import { registerAccountRoutes } from "./accounts/routes.js";
import { registerWorkspaceRoutes } from "./workspaces/routes.js";
import { registerHostRoutes } from "./hosts/routes.js";
import { registerHostProxyRoutes } from "./hosts/proxy.js";
import { registerDeploymentRoutes } from "./deployments/routes.js";
import { registerEntitlementRoutes } from "./entitlements/routes.js";
import { registerUsageRoutes } from "./usage/routes.js";
import { registerInferenceRoutes } from "./inference/routes.js";
import { CloudHttpError } from "./http/errors.js";
import { DuplicateResourceError, NotFoundError } from "./store/errors.js";
import type { FetchLike } from "./hosts/verify.js";

export interface BuildCloudAppOptions {
  config: CloudConfig;
  store: CloudStore;
  fetchImpl?: FetchLike;
}

export async function buildCloudApp(options: BuildCloudAppOptions): Promise<FastifyInstance> {
  const { config, store } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const app = Fastify({
    logger: config.nodeEnv === "test" ? false : { level: config.nodeEnv === "production" ? "info" : "debug" },
  });

  const oryAuth =
    config.authMode === "ory" ? createOryAuth({ config, store, fetchImpl }) : null;
  const principalFor: PrincipalResolver = oryAuth
    ? oryAuth.principalFor
    : createDevelopmentAuth(store);

  app.addHook("onRequest", async (request, reply) => {
    if (config.authMode !== "development") {
      const impersonationHeader = Object.keys(request.headers).some((name) =>
        name.toLowerCase().startsWith("x-cloud-account-"),
      );
      if (impersonationHeader) {
        return reply.code(403).send({
          error: { code: "IMPERSONATION_NOT_ALLOWED", message: "Development identity headers are not accepted" },
        });
      }
    }
    if (config.authMode === "ory" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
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

  if (oryAuth) {
    oryAuth.registerRoutes(app);
  } else {
    app.get("/api/auth/config", async () => ({
      mode: config.authMode,
      loginUrl: "/api/auth/login",
      logoutUrl: "/api/auth/logout",
    }));
    app.get("/api/auth/login", async (request, reply) => {
      const query = request.query as { returnTo?: string };
      const returnTo = sanitizeReturnTo(query.returnTo);
      if (config.frontendUrl) return reply.redirect(`${config.frontendUrl}${returnTo}`);
      return reply.redirect(returnTo);
    });
    app.post("/api/auth/logout", async () => ({ ok: true }));
  }

  registerAccountRoutes(app, { store, principalFor });
  registerWorkspaceRoutes(app, { store, principalFor });
  app.addContentTypeParser(["application/octet-stream"], { parseAs: "buffer" }, (_request, body, done) => {
    done(null, body);
  });

  registerHostRoutes(app, { config, store, principalFor, fetchImpl });
  registerHostProxyRoutes(app, { config, store, principalFor, fetchImpl });
  registerDeploymentRoutes(app, { store, principalFor });
  registerEntitlementRoutes(app, { config, store, principalFor });
  registerUsageRoutes(app, { store, principalFor });
  registerInferenceRoutes(app, { config, store, principalFor, fetchImpl });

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
    return reply.code(500).send({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  return app;
}
