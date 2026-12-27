#!/usr/bin/env node
/**
 * Resolves immutable GHCR image digests for Kasitek-Labs/agents and
 * Kasitek-Labs/execution, updates the kasitek-nexus-agents Coolify compose
 * stack, deploys it, verifies readiness + HTTPS health checks, and rolls back
 * the previous compose definition on verification failure.
 *
 * Environment:
 *   COOLIFY_BASE_URL                    Coolify base URL (https://coolify.kasitek.co.za)
 *   COOLIFY_API_TOKEN                   Coolify API token with write + deploy ability
 *   NEXUS_AGENTS_COOLIFY_SERVICE_UUID   Coolify service UUID for kasitek-nexus-agents
 *   CF_ACCESS_CLIENT_ID                 Optional Cloudflare Access service token id
 *   CF_ACCESS_CLIENT_SECRET             Optional Cloudflare Access service token secret
 *   COOLIFY_DEPLOY_TIMEOUT_SECONDS      Wait for deployment readiness (default 600)
 *   COOLIFY_HEALTH_TIMEOUT_SECONDS      Wait for public health endpoints (default 120)
 *   COOLIFY_ROLLBACK_TIMEOUT_SECONDS    Wait for rollback readiness (default 300)
 *
 * Options:
 *   --service-uuid <uuid>      Coolify service UUID (overrides env)
 *   --agents-tag <tag>         Tag in ghcr.io/kasitek-labs/agents to pin and deploy
 *   --engine-tag <tag>         Tag in ghcr.io/kasitek-labs/execution to pin and deploy
 *   --health-base-url <url>    Public base URL for /health and /ready checks
 *   --dry-run                  Print planned compose updates without patching or deploying
 *   --skip-verify              Deploy without waiting for rollout verification
 */
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const GHCR_REGISTRY = "ghcr.io/kasitek-labs";
export const DEFAULT_HEALTH_BASE_URL = "https://nexus-agents.kasitek.co.za";
export const AGENTS_SERVICES = ["migrate", "api", "worker", "knowledge-worker"];
export const ENGINE_SERVICES = ["engine"];
export const EXPECTED_RUNNING_APPS = [
  "api",
  "worker",
  "knowledge-worker",
  "engine",
  "engine-ticker",
];

const DIGEST_RE = /^sha256:[a-f0-9]{64}$/i;
const MANIFEST_ACCEPT = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function timeoutMs(name, fallbackSeconds) {
  const value = Number(process.env[name]);
  return (Number.isFinite(value) && value > 0 ? value : fallbackSeconds) * 1000;
}

function parseTimestamp(value) {
  if (!value) return 0;
  const text = String(value);
  const iso = text.includes("T") ? text : `${text.replace(" ", "T")}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseArgs(argv) {
  const args = {
    dryRun: false,
    skipVerify: false,
    healthBaseUrl: DEFAULT_HEALTH_BASE_URL,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--skip-verify") {
      args.skipVerify = true;
    } else if (arg === "--service-uuid") {
      const val = argv[++i];
      if (!val) throw new Error("--service-uuid requires a value");
      args.serviceUuid = val.trim();
    } else if (arg === "--agents-tag") {
      const val = argv[++i];
      if (!val) throw new Error("--agents-tag requires a value");
      args.agentsTag = val.trim();
    } else if (arg === "--engine-tag") {
      const val = argv[++i];
      if (!val) throw new Error("--engine-tag requires a value");
      args.engineTag = val.trim();
    } else if (arg === "--health-base-url") {
      const val = argv[++i];
      if (!val) throw new Error("--health-base-url requires a value");
      args.healthBaseUrl = val.trim().replace(/\/+$/, "");
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!args.agentsTag && !args.engineTag) {
    throw new Error("At least one of --agents-tag or --engine-tag is required");
  }
  return args;
}

export function formatPinnedImage(repo, tag, digest) {
  if (!repo || !/^[a-z0-9._-]+$/i.test(repo)) {
    throw new Error(`Invalid repository name: ${repo}`);
  }
  if (!tag || /\s/.test(tag)) {
    throw new Error(`Invalid image tag: ${tag}`);
  }
  if (!DIGEST_RE.test(digest || "")) {
    throw new Error(`Invalid SHA-256 image digest: ${digest}`);
  }
  return `${GHCR_REGISTRY}/${repo}:${tag}@${digest.toLowerCase()}`;
}

function updateServicesImage(raw, services, image) {
  const lines = raw.split("\n");
  const updatedServices = [];
  for (const service of services) {
    const headerPattern = new RegExp(`^  ${escapeRegExp(service)}:\\s*$`);
    const start = lines.findIndex((line) => headerPattern.test(line));
    if (start === -1) {
      throw new Error(`Compose service "${service}" not found in Coolify compose`);
    }
    let end = lines.length;
    for (let index = start + 1; index < lines.length; index += 1) {
      if (/^ {2}[A-Za-z0-9_.-]+:\s*$/.test(lines[index])) {
        end = index;
        break;
      }
      if (/^[A-Za-z0-9_.-]+:\s*$/.test(lines[index])) {
        end = index;
        break;
      }
    }
    let replacedImage = false;
    const next = [...lines.slice(0, start + 1)];
    for (let index = start + 1; index < end; index += 1) {
      const line = lines[index];
      if (/^\s+image:\s*/.test(line)) {
        const indent = line.match(/^(\s+)/)[1];
        next.push(`${indent}image: ${image}`);
        replacedImage = true;
      } else {
        next.push(line);
      }
    }
    if (!replacedImage) {
      throw new Error(`Compose service "${service}" has no image line`);
    }
    next.push(...lines.slice(end));
    lines.length = 0;
    lines.push(...next);
    updatedServices.push(service);
  }
  return { raw: lines.join("\n"), updatedServices };
}

export function updateServiceCompose(raw, { agentsImage, engineImage }) {
  if (!agentsImage && !engineImage) {
    throw new Error("No image updates supplied");
  }
  let current = raw;
  const updatedServices = [];
  if (agentsImage) {
    const res = updateServicesImage(current, AGENTS_SERVICES, agentsImage);
    current = res.raw;
    updatedServices.push(...res.updatedServices);
  }
  if (engineImage) {
    const res = updateServicesImage(current, ENGINE_SERVICES, engineImage);
    current = res.raw;
    updatedServices.push(...res.updatedServices);
  }
  return { raw: current, updatedServices };
}

export function currentServiceImages(raw) {
  const images = new Map();
  const lines = raw.split("\n");
  let current = null;
  for (const line of lines) {
    if (/^[A-Za-z0-9_.-]+:\s*$/.test(line)) {
      current = null;
      continue;
    }
    const header = line.match(/^  ([A-Za-z0-9_.-]+):\s*$/);
    if (header) {
      current = header[1];
      continue;
    }
    if (current) {
      const imageMatch = line.match(/^\s+image:\s*(\S+)\s*$/);
      if (imageMatch) images.set(current, imageMatch[1]);
    }
  }
  return images;
}

export async function resolveGhcrDigest(repo, tag, fetchImpl = fetch) {
  const tokenRes = await fetchImpl(
    `https://ghcr.io/token?scope=${encodeURIComponent(`repository:kasitek-labs/${repo}:pull`)}`,
    { signal: AbortSignal.timeout(15000) },
  );
  if (!tokenRes.ok) {
    throw new Error(`GHCR token request for ${repo} failed: HTTP ${tokenRes.status}`);
  }
  const tokenData = await tokenRes.json();
  const token = tokenData?.token;
  if (!token) {
    throw new Error(`GHCR token response for ${repo} did not contain a token`);
  }
  const manifestRes = await fetchImpl(
    `https://ghcr.io/v2/kasitek-labs/${repo}/manifests/${encodeURIComponent(tag)}`,
    {
      method: "HEAD",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: MANIFEST_ACCEPT,
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!manifestRes.ok) {
    throw new Error(
      `GHCR manifest lookup for ${repo}:${tag} failed: HTTP ${manifestRes.status}`,
    );
  }
  const digest = manifestRes.headers.get("docker-content-digest");
  if (!DIGEST_RE.test(digest || "")) {
    throw new Error(`GHCR manifest for ${repo}:${tag} returned invalid digest: ${digest}`);
  }
  return digest.toLowerCase();
}

async function coolifyApi(baseUrl, token, cfId, cfSecret, path, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (cfId && cfSecret) {
    headers.set("CF-Access-Client-Id", cfId);
    headers.set("CF-Access-Client-Secret", cfSecret);
  }
  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(
      `Coolify API ${init.method || "GET"} ${path} failed: HTTP ${response.status} ${body}`,
    );
  }
  return body ? JSON.parse(body) : null;
}

export function readinessIssues(service, expectedApps, sinceMs) {
  const issues = [];
  const serviceStatus = String(service.status || "");
  if (!(serviceStatus.startsWith("running") && !serviceStatus.includes("unhealthy"))) {
    issues.push(`service: status=${serviceStatus}`);
  }
  const apps = new Map(
    (service.applications || []).map((application) => [application.name, application]),
  );
  for (const [name, expectedImage] of expectedApps) {
    const application = apps.get(name);
    if (!application) {
      issues.push(`${name}: missing`);
      continue;
    }
    const status = String(application.status || "");
    const running = status.startsWith("running") && !status.includes("unhealthy");
    const freshUpdated = parseTimestamp(application.updated_at) >= sinceMs - 10000;
    const freshOnline = parseTimestamp(application.last_online_at) >= sinceMs - 10000;
    const imageOk = !expectedImage || application.image === expectedImage;
    if (!(running && freshUpdated && freshOnline && imageOk)) {
      issues.push(
        `${name}: status=${status} image=${application.image} updated_at=${application.updated_at} last_online_at=${application.last_online_at}`,
      );
    }
  }
  return issues;
}

async function waitForServiceReady(ctx, serviceUuid, expectedApps, sinceMs, limitMs) {
  const deadline = Date.now() + limitMs;
  let lastIssues = [];
  let stableRounds = 0;
  for (;;) {
    const service = await coolifyApi(
      ctx.baseUrl,
      ctx.token,
      ctx.cfId,
      ctx.cfSecret,
      `/api/v1/services/${serviceUuid}`,
    );
    lastIssues = readinessIssues(service, expectedApps, sinceMs);
    if (lastIssues.length === 0) {
      stableRounds += 1;
      if (stableRounds >= 2) return service;
    } else {
      stableRounds = 0;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Coolify deployment did not become ready:\n${lastIssues.join("\n")}`);
    }
    await sleep(5000);
  }
}

async function waitForHealth(urls, limitMs) {
  const deadline = Date.now() + limitMs;
  let failures = [];
  for (;;) {
    failures = (
      await Promise.all(
        urls.map(async (url) => {
          try {
            const response = await fetch(url, {
              redirect: "manual",
              signal: AbortSignal.timeout(10000),
            });
            await response.body?.cancel();
            return response.status === 200 ? null : `${url} -> HTTP ${response.status}`;
          } catch (error) {
            return `${url} -> ${error.message}`;
          }
        }),
      )
    ).filter(Boolean);
    if (failures.length === 0) return;
    if (Date.now() >= deadline) {
      throw new Error(`Post-deploy health check failed:\n${failures.join("\n")}`);
    }
    await sleep(5000);
  }
}

async function rollbackService(ctx, serviceUuid, previousRaw, previousApps, limitMs) {
  const startedAt = Date.now();
  await coolifyApi(
    ctx.baseUrl,
    ctx.token,
    ctx.cfId,
    ctx.cfSecret,
    `/api/v1/services/${serviceUuid}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docker_compose_raw: Buffer.from(previousRaw, "utf8").toString("base64"),
      }),
    },
  );
  await coolifyApi(
    ctx.baseUrl,
    ctx.token,
    ctx.cfId,
    ctx.cfSecret,
    `/api/v1/deploy?uuid=${encodeURIComponent(serviceUuid)}`,
    { method: "POST" },
  );
  await waitForServiceReady(ctx, serviceUuid, previousApps, startedAt, limitMs);
}

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  const serviceUuid = args.serviceUuid || process.env.NEXUS_AGENTS_COOLIFY_SERVICE_UUID;
  const baseUrl = process.env.COOLIFY_BASE_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  const cfId = process.env.CF_ACCESS_CLIENT_ID;
  const cfSecret = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!serviceUuid) {
    throw new Error("--service-uuid or NEXUS_AGENTS_COOLIFY_SERVICE_UUID is required");
  }
  if (!baseUrl || !token) {
    throw new Error("COOLIFY_BASE_URL and COOLIFY_API_TOKEN are required");
  }

  let agentsImage;
  let engineImage;
  if (args.agentsTag) {
    const digest = await resolveGhcrDigest("agents", args.agentsTag);
    agentsImage = formatPinnedImage("agents", args.agentsTag, digest);
  }
  if (args.engineTag) {
    const digest = await resolveGhcrDigest("execution", args.engineTag);
    engineImage = formatPinnedImage("execution", args.engineTag, digest);
  }

  const ctx = { baseUrl, token, cfId, cfSecret };
  const service = await coolifyApi(
    ctx.baseUrl,
    ctx.token,
    ctx.cfId,
    ctx.cfSecret,
    `/api/v1/services/${serviceUuid}`,
  );
  const previousRaw = service.docker_compose_raw;
  if (typeof previousRaw !== "string" || !previousRaw.includes("services:")) {
    throw new Error(`Service ${serviceUuid} returned an unexpected docker_compose_raw`);
  }

  const previousImages = currentServiceImages(previousRaw);
  const { raw: nextRaw, updatedServices } = updateServiceCompose(previousRaw, {
    agentsImage,
    engineImage,
  });
  const nextImages = currentServiceImages(nextRaw);

  const plan = {
    serviceUuid,
    dryRun: args.dryRun,
    updatedServices,
    images: Object.fromEntries(
      updatedServices.map((name) => [
        name,
        { previous: previousImages.get(name) || null, next: nextImages.get(name) || null },
      ]),
    ),
    healthUrls: [`${args.healthBaseUrl}/health`, `${args.healthBaseUrl}/ready`],
  };

  if (args.dryRun) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const deployTimeoutMs = timeoutMs("COOLIFY_DEPLOY_TIMEOUT_SECONDS", 600);
  const healthTimeoutMs = timeoutMs("COOLIFY_HEALTH_TIMEOUT_SECONDS", 120);
  const rollbackTimeoutMs = timeoutMs("COOLIFY_ROLLBACK_TIMEOUT_SECONDS", 300);

  const startedAt = Date.now();
  await coolifyApi(
    ctx.baseUrl,
    ctx.token,
    ctx.cfId,
    ctx.cfSecret,
    `/api/v1/services/${serviceUuid}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docker_compose_raw: Buffer.from(nextRaw, "utf8").toString("base64"),
      }),
    },
  );
  await coolifyApi(
    ctx.baseUrl,
    ctx.token,
    ctx.cfId,
    ctx.cfSecret,
    `/api/v1/deploy?uuid=${encodeURIComponent(serviceUuid)}`,
    { method: "POST" },
  );

  if (args.skipVerify) {
    console.log(JSON.stringify({ ...plan, deployed: true, verified: false }, null, 2));
    return;
  }

  const expectedApps = EXPECTED_RUNNING_APPS.map((name) => [
    name,
    nextImages.get(name) || null,
  ]);
  const previousExpectedApps = EXPECTED_RUNNING_APPS.map((name) => [
    name,
    previousImages.get(name) || null,
  ]);

  try {
    await waitForServiceReady(ctx, serviceUuid, expectedApps, startedAt, deployTimeoutMs);
    await waitForHealth(plan.healthUrls, healthTimeoutMs);
    console.log(JSON.stringify({ ...plan, deployed: true, verified: true }, null, 2));
  } catch (error) {
    console.error(`Deployment verification failed: ${error.message}`);
    try {
      await rollbackService(
        ctx,
        serviceUuid,
        previousRaw,
        previousExpectedApps,
        rollbackTimeoutMs,
      );
      console.error("Rollback completed and service recovered on previous compose.");
    } catch (rollbackError) {
      console.error(`Rollback failed: ${rollbackError.message}`);
    }
    throw error;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
