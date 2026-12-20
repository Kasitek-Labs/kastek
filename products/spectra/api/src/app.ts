import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import type { SpectraConfig } from "./config.js";
import { decodeSecretKey } from "./config.js";
import type { SpectraStore } from "./store/types.js";
import { createDevelopmentAuth, type PrincipalResolver } from "./accounts/session.js";
import { createOryAuth, sanitizeReturnTo, type FetchLike } from "./accounts/ory.js";
import { createEvidenceStore, type EvidenceStore } from "./evidence.js";
import { TargetExecutionError } from "./engine.js";
import { SpectraError } from "./errors.js";
import { registerSpectraRoutes } from "./routes.js";
import type { LookupLike } from "./engine.js";

export interface BuildSpectraAppOptions {
  config: SpectraConfig;
  store: SpectraStore;
  evidenceStore?: EvidenceStore;
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  timeoutMs?: number;
}

export async function buildSpectraApp(options: BuildSpectraAppOptions): Promise<FastifyInstance> {
  const { config, store } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const app = Fastify({
    logger: config.nodeEnv === "test" ? false : { level: config.nodeEnv === "production" ? "info" : "debug" },
    bodyLimit: 2 * 1024 * 1024,
  });

  const secretKey = config.secretKey ? decodeSecretKey(config.secretKey) : null;
  const evidenceStore = options.evidenceStore ?? createEvidenceStore(config, secretKey, fetchImpl);
  const oryAuth = config.authMode === "ory" ? createOryAuth({ config, store, fetchImpl }) : null;
  const principalFor: PrincipalResolver = oryAuth ? oryAuth.principalFor : createDevelopmentAuth(store);
  const frontendOrigin = config.frontendUrl ? new URL(config.frontendUrl).origin : null;

  app.addHook("onRequest", async (request, reply) => {
    if (config.authMode !== "development") {
      const impersonationHeader = Object.keys(request.headers).some((name) => name.toLowerCase().startsWith("x-spectra-account-"));
      if (impersonationHeader) {
        return reply.code(403).send({ error: { code: "IMPERSONATION_NOT_ALLOWED", message: "Development identity headers are not accepted" } });
      }
    }
    if (frontendOrigin && request.headers.origin === frontendOrigin) {
      reply.header("access-control-allow-origin", frontendOrigin);
      reply.header("vary", "Origin");
      reply.header("access-control-allow-credentials", "true");
      reply.header("access-control-allow-headers", "content-type, authorization, idempotency-key");
      reply.header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (request.method === "OPTIONS") {
      return reply.code(204).send();
    }
    const path = request.url.split("?")[0] ?? request.url;
    if (config.maintenanceMode === "read_only" && !["GET", "HEAD", "OPTIONS"].includes(request.method) && path.startsWith("/api/") && !path.startsWith("/api/auth/")) {
      reply.header("retry-after", "30");
      return reply.code(503).send({ error: { code: "MAINTENANCE", message: "Spectra is in read-only maintenance mode; writes are temporarily disabled" } });
    }
    if (
      config.maintenanceMode === "drain" &&
      request.method === "POST" &&
      (/^\/api\/workspaces\/[^/]+\/runs\/?$/.test(path) ||
        /^\/api\/workspaces\/[^/]+\/plan-executions(\/|$)/.test(path) ||
        path === "/api/runners/poll")
    ) {
      reply.header("retry-after", "30");
      return reply.code(503).send({ error: { code: "MAINTENANCE", message: "Spectra is draining workers; new jobs are temporarily disabled" } });
    }
    if (config.authMode === "ory" && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const origin = request.headers.origin;
      const host = request.headers.host;
      const sameOrigin = Boolean(origin && host && new URL(origin).host === host);
      if (origin && origin !== frontendOrigin && !sameOrigin) {
        return reply.code(403).send({ error: { code: "FORBIDDEN", message: "Invalid request origin" } });
      }
    }
  });

  app.get("/health", async () => ({ status: "ok", service: "spectra-api", maintenanceMode: config.maintenanceMode }));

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

  registerSpectraRoutes(app, {
    config,
    store,
    evidenceStore,
    secretKey,
    principalFor,
    fetchImpl,
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });

  app.setNotFoundHandler(async (_request, reply) =>
    reply.code(404).send({ error: { code: "NOT_FOUND", message: "Route not found" } }),
  );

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
    if (error instanceof SpectraError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof TargetExecutionError) {
      return reply.code(400).send({ error: { code: error.code, message: error.message } });
    }
    if ("statusCode" in error && typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 500) {
      const rawIssues = "issues" in error ? (error as { issues?: unknown }).issues : undefined;
      const issues = Array.isArray(rawIssues)
        ? rawIssues
            .filter((issue): issue is { path?: unknown; message?: unknown } => Boolean(issue && typeof issue === "object"))
            .map((issue) => ({ path: String(issue.path ?? ""), message: String(issue.message ?? "") }))
        : undefined;
      return reply
        .code(error.statusCode)
        .send({ error: { code: "BAD_REQUEST", message: error.message, ...(issues && issues.length ? { issues } : {}) } });
    }
    request.log.error({ err: error }, "Unhandled Spectra API error");
    return reply.code(500).send({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  return app;
}
