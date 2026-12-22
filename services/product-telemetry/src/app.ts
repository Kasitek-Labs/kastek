import { timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { sanitizeTelemetryEvent, type ProductTelemetryEvent } from "@kasitek-labs/contracts";
import type { ProductTelemetryConfig } from "./config.js";
import { EphemeralRateLimiter } from "./rate-limit.js";
import type { ProductTelemetryStore } from "./types.js";

export interface BuildProductTelemetryAppOptions {
  config: ProductTelemetryConfig;
  store: ProductTelemetryStore;
  rateLimiter?: EphemeralRateLimiter;
}

function constantTimeBearerMatch(header: string | undefined, secret: string): boolean {
  if (!header || !header.startsWith("Bearer ")) return false;
  const presented = Buffer.from(header.slice("Bearer ".length).trim(), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

function clampDays(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 30;
  return Math.max(1, Math.min(365, Math.floor(num)));
}

export async function buildProductTelemetryApp(
  options: BuildProductTelemetryAppOptions,
): Promise<FastifyInstance> {
  const { config, store } = options;
  const rateLimiter = options.rateLimiter ?? new EphemeralRateLimiter(config.rateLimitPerMin);

  // Never log client IPs, headers, or request payloads.
  const app = Fastify({
    logger: false,
    bodyLimit: config.maxBodyBytes,
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "product-telemetry",
    store: config.store,
  }));

  app.post("/v1/events", async (request, reply) => {
    const clientAddr = request.socket.remoteAddress ?? "unknown";
    if (!rateLimiter.allow(clientAddr)) {
      return reply.code(429).send({ error: "rate_limited" });
    }

    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return reply.code(400).send({ error: "invalid_payload" });
    }

    const rawRecord = body as Record<string, unknown>;
    let candidates: unknown[];
    if (Array.isArray(rawRecord.events)) {
      candidates = rawRecord.events;
    } else if ("events" in rawRecord) {
      return reply.code(400).send({ error: "invalid_events_batch" });
    } else {
      candidates = [rawRecord];
    }

    if (candidates.length === 0) {
      return reply.code(400).send({ error: "empty_batch" });
    }
    if (candidates.length > config.maxBatchSize) {
      return reply.code(400).send({ error: "batch_too_large" });
    }

    const valid: ProductTelemetryEvent[] = [];
    let rejected = 0;
    for (const candidate of candidates) {
      const sanitized = sanitizeTelemetryEvent(candidate);
      if (sanitized) valid.push(sanitized);
      else rejected += 1;
    }

    if (valid.length === 0) {
      return reply.code(400).send({ error: "no_valid_events", accepted: 0, rejected });
    }

    await store.insertEvents(valid);
    return reply.code(202).send({ accepted: valid.length, rejected });
  });

  app.get("/v1/admin/summary", async (request, reply) => {
    if (!config.adminSecret) {
      return reply.code(503).send({ error: "admin_secret_unconfigured" });
    }
    if (!constantTimeBearerMatch(request.headers.authorization, config.adminSecret)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const query = (request.query ?? {}) as Record<string, unknown>;
    const days = clampDays(query.days);
    const summary = await store.querySummary(days);
    return reply.code(200).send(summary);
  });

  return app;
}
