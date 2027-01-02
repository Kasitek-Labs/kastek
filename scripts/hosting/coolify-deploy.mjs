#!/usr/bin/env node
/**
 * Updates image references in Coolify compose services, triggers deployment,
 * verifies the rollout, and restores the previous compose configuration when
 * verification fails.
 *
 * Environment:
 *   COOLIFY_BASE_URL          Coolify base URL (https://coolify.kasitek.co.za)
 *   COOLIFY_API_TOKEN         Coolify API token with write + deploy ability
 *   COOLIFY_SERVICE_MAP       JSON object mapping image group name -> Coolify service UUID
 *   CF_ACCESS_CLIENT_ID       Optional Cloudflare Access service token id
 *   CF_ACCESS_CLIENT_SECRET   Optional Cloudflare Access service token secret
 *   COOLIFY_DEPLOY_TIMEOUT_SECONDS    Wait for deployment readiness (default 600)
 *   COOLIFY_HEALTH_TIMEOUT_SECONDS    Wait for public health endpoints (default 120)
 *   COOLIFY_ROLLBACK_TIMEOUT_SECONDS  Wait for rollback readiness (default 300)
 *
 * Options:
 *   --environment staging|production  Target environment (default: production)
 *   --tag <tag>             Image tag to deploy (default: GITHUB_SHA)
 *   --groups a,b            Image groups to update (default: all groups)
 *   --dry-run               Print changes without patching or deploying
 *   --skip-verify           Deploy without waiting for rollout verification
 */
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  imageGroups,
  imageReference,
  migrationJobs,
} from "./deployment-images.mjs";

// Staging keeps the original short compose service names for Growth and Agency
// and runs the analytics publisher as a second container in each unit. Every
// other image group uses the same compose service names as production.
const stagingOverrides = {
  "growth-api": {
    composeServices: ["growth", "growth-analytics-worker"],
  },
  "agency-api": {
    composeServices: ["agency", "agency-analytics-worker"],
  },
  "staging-web": {
    composeServices: ["static-web"],
  },
};

function parseArgs(argv) {
  const args = {
    dryRun: false,
    environment: "production",
    skipVerify: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--skip-verify") args.skipVerify = true;
    else if (arg === "--tag") args.tag = argv[++i];
    else if (arg === "--groups") args.groups = argv[++i];
    else if (arg === "--environment") args.environment = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!["staging", "production"].includes(args.environment)) {
    throw new Error(`Unknown environment: ${args.environment}`);
  }
  return args;
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function updateCompose(raw, composeServices, image, removeVolumePatterns = []) {
  const lines = raw.split("\n");
  const updatedNames = [];
  for (const service of composeServices) {
    const startPattern = new RegExp(`^  ${escapeRegExp(service)}:\\s*$`);
    const start = lines.findIndex((line) => startPattern.test(line));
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
    const next = [];
    for (let index = 0; index < start + 1; index += 1) next.push(lines[index]);
    for (let index = start + 1; index < end; index += 1) {
      const line = lines[index];
      if (/^\s+image:\s*/.test(line)) {
        const indent = line.match(/^(\s+)/)[1];
        next.push(`${indent}image: ${image}`);
        replacedImage = true;
      } else if (/^\s+pull_policy:\s*/.test(line)) {
        // Let Coolify pull the newly tagged image before starting the stack.
      } else if (
        /^\s*-\s+/.test(line) &&
        removeVolumePatterns.some((pattern) => pattern.test(line.trim()))
      ) {
        // Drop the old code mount so the container runs the image contents.
      } else {
        next.push(line);
      }
    }
    if (!replacedImage) {
      throw new Error(`Compose service "${service}" has no image line`);
    }
    for (let index = end; index < lines.length; index += 1) next.push(lines[index]);
    lines.length = 0;
    lines.push(...next);
    updatedNames.push(service);
  }
  return { raw: lines.join("\n"), updatedNames };
}

function findServicesBounds(lines) {
  const start = lines.findIndex((line) => /^services:\s*$/.test(line));
  if (start === -1) throw new Error("Compose has no services section");
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^[A-Za-z0-9_.-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return { start, end };
}

export function findServiceBlock(lines, serviceName) {
  const bounds = findServicesBounds(lines);
  const headerPattern = new RegExp(`^  ${escapeRegExp(serviceName)}:\\s*$`);
  for (let index = bounds.start + 1; index < bounds.end; index += 1) {
    if (!headerPattern.test(lines[index])) continue;
    let end = index + 1;
    while (end < bounds.end && !/^  [A-Za-z0-9_.-]+:\s*$/.test(lines[end])) {
      end += 1;
    }
    return { start: index, end };
  }
  return null;
}

function commandLines(command) {
  const scalar = (value) =>
    /^[A-Za-z0-9_./:@-]+$/.test(value) ? value : JSON.stringify(value);
  return ["    command:", ...command.map((item) => `    - ${scalar(item)}`)];
}

function filterDependsOn(blockLines, excluded) {
  const out = [blockLines[0]];
  let index = 1;
  while (index < blockLines.length) {
    const match = blockLines[index].match(/^      ([A-Za-z0-9_.-]+):\s*$/);
    if (!match) {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < blockLines.length && !/^      [A-Za-z0-9_.-]+:\s*$/.test(blockLines[end])) {
      end += 1;
    }
    if (!excluded.has(match[1])) out.push(...blockLines.slice(index, end));
    index = end;
  }
  return out.length > 1 ? out : null;
}

function buildMigrationBlock(sourceBlock, migration, image) {
  const lines = sourceBlock.slice(1);
  const out = [`  ${migration.service}:`];
  let index = 0;
  let replacedImage = false;
  while (index < lines.length) {
    const fieldMatch = lines[index].match(/^    ([A-Za-z0-9_.-]+):/);
    if (!fieldMatch) {
      index += 1;
      continue;
    }
    const key = fieldMatch[1];
    let end = index + 1;
    while (end < lines.length && !/^    [A-Za-z0-9_.-]+:/.test(lines[end])) {
      end += 1;
    }
    if (
      [
        "ports",
        "volumes",
        "expose",
        "healthcheck",
        "container_name",
        "pull_policy",
      ].includes(key)
    ) {
      index = end;
      continue;
    }
    if (key === "image") {
      out.push(`    image: ${image}`);
      replacedImage = true;
    } else if (key === "restart") {
      out.push('    restart: "no"');
    } else if (key === "command") {
      if (migration.command) out.push(...commandLines(migration.command));
    } else if (key === "depends_on") {
      // Keep infrastructure dependencies (for example the dedicated Postgres)
      // on the one-shot migration, but never make it depend on itself.
      const filtered = filterDependsOn(
        lines.slice(index, end),
        new Set([migration.service]),
      );
      if (filtered) out.push(...filtered);
    } else if (key === "working_dir" && migration.workingDir) {
      out.push(`    working_dir: ${migration.workingDir}`);
    } else {
      out.push(...lines.slice(index, end));
    }
    index = end;
  }
  if (!replacedImage) {
    throw new Error(`Source compose service for ${migration.service} has no image line`);
  }
  if (migration.workingDir && !lines.some((line) => /^    working_dir:/.test(line))) {
    out.push(`    working_dir: ${migration.workingDir}`);
  }
  return out;
}

export function applyMigration(raw, composeServices, migration, migrationImage) {
  const lines = raw.split("\n");
  const existing = findServiceBlock(lines, migration.service);
  if (existing) lines.splice(existing.start, existing.end - existing.start);
  const sourceName = composeServices[0];
  if (!sourceName) {
    throw new Error(`Migration ${migration.service} requires a parent compose service`);
  }
  const source = findServiceBlock(lines, sourceName);
  if (!source) {
    throw new Error(`Compose service "${sourceName}" not found in Coolify compose`);
  }
  const block = buildMigrationBlock(
    lines.slice(source.start, source.end),
    migration,
    migrationImage,
  );
  const bounds = findServicesBounds(lines);
  let insertAt = bounds.end;
  while (insertAt > bounds.start + 1 && lines[insertAt - 1].trim() === "") {
    insertAt -= 1;
  }
  lines.splice(insertAt, 0, ...block);
  for (const service of composeServices) {
    const current = findServiceBlock(lines, service);
    if (!current) {
      throw new Error(`Compose service "${service}" not found in Coolify compose`);
    }
    const kept = [];
    let preservedDependencies = [];
    let index = current.start + 1;
    while (index < current.end) {
      const fieldMatch = lines[index].match(/^    ([A-Za-z0-9_.-]+):/);
      if (!fieldMatch) {
        kept.push(lines[index]);
        index += 1;
        continue;
      }
      let end = index + 1;
      while (end < current.end && !/^    [A-Za-z0-9_.-]+:/.test(lines[end])) end += 1;
      if (fieldMatch[1] === "depends_on") {
        const filtered = filterDependsOn(
          lines.slice(index, end),
          new Set([migration.service]),
        );
        if (filtered) preservedDependencies = filtered.slice(1);
      } else {
        kept.push(...lines.slice(index, end));
      }
      index = end;
    }
    kept.push(
      "    depends_on:",
      ...preservedDependencies,
      `      ${migration.service}:`,
      "        condition: service_completed_successfully",
    );
    lines.splice(current.start + 1, current.end - (current.start + 1), ...kept);
  }
  return { raw: lines.join("\n"), service: migration.service };
}

async function api(baseUrl, token, cfId, cfSecret, path, init = {}) {
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    ...(init.headers || {}),
  };
  if (cfId && cfSecret) {
    headers["CF-Access-Client-Id"] = cfId;
    headers["CF-Access-Client-Secret"] = cfSecret;
  }
  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${path}`, {
    ...init,
    headers,
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    throw new Error(
      `Coolify API ${init.method || "GET"} ${path} failed (${response.status}): ${
        typeof payload === "string" ? payload : JSON.stringify(payload)
      }`,
    );
  }
  return payload;
}

function parseServiceMap(raw) {
  if (!raw) throw new Error("COOLIFY_SERVICE_MAP is required");
  let map;
  try {
    map = JSON.parse(raw);
  } catch {
    throw new Error("COOLIFY_SERVICE_MAP must be valid JSON");
  }
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    throw new Error("COOLIFY_SERVICE_MAP must be a JSON object");
  }
  return map;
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

export function readinessIssues(service, expectedApps, sinceMs) {
  const issues = [];
  const serviceStatus = String(service.status || "");
  if (!(serviceStatus.startsWith("running") && !serviceStatus.includes("unhealthy"))) {
    issues.push(`service: status=${serviceStatus}`);
  }
  const apps = new Map(
    (service.applications || []).map((application) => [application.name, application]),
  );
  for (const [name, image] of expectedApps) {
    const application = apps.get(name);
    if (!application) {
      issues.push(`${name}: missing`);
      continue;
    }
    const status = String(application.status || "");
    const running = status.startsWith("running") && !status.includes("unhealthy");
    // PATCH updates application rows before the container is recreated, so
    // require both the row update and the container last-online time to be
    // fresh relative to the deploy request.
    const freshUpdated = parseTimestamp(application.updated_at) >= sinceMs - 10000;
    const freshOnline = parseTimestamp(application.last_online_at) >= sinceMs - 10000;
    const imageOk = !image || application.image === image;
    if (!(running && freshUpdated && freshOnline && imageOk)) {
      issues.push(
        `${name}: status=${status} image=${application.image} updated_at=${application.updated_at} last_online_at=${application.last_online_at}`,
      );
    }
  }
  return issues;
}

async function waitForServicesReady(ctx, deployments, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastIssues = [];
  let stableRounds = 0;
  for (;;) {
    const states = await Promise.all(
      deployments.map(async (deployment) => ({
        deployment,
        service: await api(
          ctx.baseUrl,
          ctx.token,
          ctx.cfId,
          ctx.cfSecret,
          `/api/v1/services/${deployment.serviceUuid}`,
        ),
      })),
    );
    lastIssues = [];
    for (const { deployment, service } of states) {
      const issues = readinessIssues(
        service,
        deployment.expectedApps,
        deployment.startedAtMs,
      );
      if (issues.length > 0) {
        lastIssues.push(`${deployment.label} (${deployment.serviceUuid}): ${issues.join("; ")}`);
      }
    }
    if (lastIssues.length === 0) {
      stableRounds += 1;
      // Require two consecutive observations so a container that immediately
      // crash-loops is not reported as a healthy deployment.
      if (stableRounds >= 2) return states;
    } else {
      stableRounds = 0;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Coolify deployment did not become ready:\n${lastIssues.join("\n")}`);
    }
    await sleep(5000);
  }
}

async function waitForHealth(urls, timeoutMs) {
  if (urls.length === 0) return;
  const deadline = Date.now() + timeoutMs;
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
            return response.status >= 200 && response.status < 400
              ? null
              : `${url} -> HTTP ${response.status}`;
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

async function verifyDeployments(ctx, deployments, deployTimeoutMs, healthTimeoutMs) {
  const states = await waitForServicesReady(ctx, deployments, deployTimeoutMs);
  const urls = [...new Set(deployments.flatMap((deployment) => deployment.healthUrls))];
  await waitForHealth(urls, healthTimeoutMs);
  return {
    ok: true,
    services: states.map(({ deployment, service }) => ({
      serviceUuid: deployment.serviceUuid,
      groups: deployment.groups,
      status: service.status,
      applications: (service.applications || [])
        .filter((application) => deployment.expectedApps.has(application.name))
        .map((application) => ({
          name: application.name,
          image: application.image,
          status: application.status,
        })),
    })),
    healthUrls: urls,
  };
}

async function rollbackDeployments(ctx, deployments, rollbackTimeoutMs) {
  const results = [];
  for (const deployment of [...deployments].reverse()) {
    const startedAt = Date.now();
    try {
      await api(
        ctx.baseUrl,
        ctx.token,
        ctx.cfId,
        ctx.cfSecret,
        `/api/v1/services/${deployment.serviceUuid}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docker_compose_raw: Buffer.from(deployment.previousRaw, "utf8").toString("base64"),
          }),
        },
      );
      const deploy = await api(
        ctx.baseUrl,
        ctx.token,
        ctx.cfId,
        ctx.cfSecret,
        `/api/v1/deploy?uuid=${encodeURIComponent(deployment.serviceUuid)}`,
        { method: "POST" },
      );
      results.push({
        serviceUuid: deployment.serviceUuid,
        restoredCompose: true,
        startedAt,
        deploy,
      });
    } catch (error) {
      results.push({
        serviceUuid: deployment.serviceUuid,
        restoredCompose: false,
        error: error.message,
      });
    }
  }
  const restored = results.filter((result) => result.restoredCompose);
  if (restored.length > 0) {
    try {
      await waitForServicesReady(
        ctx,
        restored.map((result) => {
          const deployment = deployments.find(
            (item) => item.serviceUuid === result.serviceUuid,
          );
          return {
            ...deployment,
            startedAtMs: result.startedAt,
            expectedApps: deployment.previousExpectedApps,
          };
        }),
        rollbackTimeoutMs,
      );
      for (const result of restored) result.ready = true;
    } catch (error) {
      for (const result of restored) result.ready = false;
      results.push({ rollbackReadinessError: error.message });
    }
  }
  return results;
}

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tag = args.tag || process.env.GITHUB_SHA;
  const baseUrl = process.env.COOLIFY_BASE_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  const cfId = process.env.CF_ACCESS_CLIENT_ID;
  const cfSecret = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!tag) throw new Error("--tag or GITHUB_SHA is required");
  if (!baseUrl || !token) {
    throw new Error("COOLIFY_BASE_URL and COOLIFY_API_TOKEN are required");
  }
  const serviceMap = parseServiceMap(process.env.COOLIFY_SERVICE_MAP);

  const requestedGroups = (args.groups || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const groups =
    requestedGroups.length > 0 ? requestedGroups : Object.keys(imageGroups);
  for (const name of groups) {
    if (!imageGroups[name]) throw new Error(`Unknown image group: ${name}`);
  }

  const jobs = new Map();
  const skipped = [];
  for (const name of groups) {
    const group = imageGroups[name];
    const serviceUuid = serviceMap[name];
    if (!serviceUuid) {
      skipped.push(name);
      continue;
    }
    let composeServices = group.composeServices;
    if (args.environment === "staging") {
      const override = stagingOverrides[name];
      if (override) composeServices = override.composeServices;
    }
    const migration = migrationJobs[name];
    if (migration && composeServices.length === 0) {
      throw new Error(`Migration group ${name} has no compose services`);
    }
    if (!jobs.has(serviceUuid)) {
      jobs.set(serviceUuid, { serviceUuid, groups: [], updates: [] });
    }
    const job = jobs.get(serviceUuid);
    job.groups.push(name);
    job.updates.push({
      name,
      reference: imageReference(name, tag),
      migration: migration
        ? {
            ...migration,
            image: migration.imageGroup
              ? imageReference(migration.imageGroup, tag)
              : imageReference(name, tag),
          }
        : null,
      composeServices,
    });
  }

  if (jobs.size === 0) {
    console.log(
      JSON.stringify(
        { environment: args.environment, changed: false, skipped, services: [] },
        null,
        2,
      ),
    );
    return;
  }

  const results = [];
  const deployments = [];
  for (const job of jobs.values()) {
    const service = await api(
      baseUrl,
      token,
      cfId,
      cfSecret,
      `/api/v1/services/${job.serviceUuid}`,
    );
    const currentRaw = service.docker_compose_raw;
    if (!currentRaw) {
      throw new Error(`Coolify service ${job.serviceUuid} has no docker_compose_raw`);
    }
    const beforeApps = new Map(
      (service.applications || []).map((application) => [
        application.name,
        application,
      ]),
    );
    let nextRaw = currentRaw;
    const touched = [];
    const appliedGroups = [];
    const expectedApps = new Map();
    const migrationServices = [];
    const healthUrls = [];
    for (const update of job.updates) {
      if (update.migration) {
        const applied = applyMigration(
          nextRaw,
          update.composeServices,
          update.migration,
          update.migration.image,
        );
        nextRaw = applied.raw;
        migrationServices.push({
          name: applied.service,
          image: update.migration.image,
          command: update.migration.command || null,
        });
      }
      const updated = updateCompose(nextRaw, update.composeServices, update.reference);
      nextRaw = updated.raw;
      touched.push(...updated.updatedNames);
      appliedGroups.push(update.name);
      for (const name of updated.updatedNames) {
        expectedApps.set(name, update.reference);
      }
      healthUrls.push(
        ...((imageGroups[update.name].health || {})[args.environment] || []),
      );
    }
    const changed = nextRaw !== currentRaw;
    const result = {
      serviceUuid: job.serviceUuid,
      changed,
      touched,
      deployedGroups: appliedGroups,
      images: Object.fromEntries(
        appliedGroups.map((name) => [
          name,
          imageReference(name, tag),
        ]),
      ),
      migrationServices,
    };
    if (changed && !args.dryRun) {
      await api(
        baseUrl,
        token,
        cfId,
        cfSecret,
        `/api/v1/services/${job.serviceUuid}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            docker_compose_raw: Buffer.from(nextRaw, "utf8").toString("base64"),
          }),
        },
      );
      const startedAtMs = Date.now();
      result.deploy = await api(
        baseUrl,
        token,
        cfId,
        cfSecret,
        `/api/v1/deploy?uuid=${encodeURIComponent(job.serviceUuid)}`,
        { method: "POST" },
      );
      if (!args.skipVerify) {
        deployments.push({
          serviceUuid: job.serviceUuid,
          label: appliedGroups.join("+"),
          groups: appliedGroups,
          previousRaw: currentRaw,
          expectedApps,
          previousExpectedApps: new Map(
            [...expectedApps.keys()]
              .filter((name) => beforeApps.has(name))
              .map((name) => [name, beforeApps.get(name).image]),
          ),
          healthUrls: [...new Set(healthUrls)],
          startedAtMs,
        });
      }
    }
    results.push(result);
  }

  const report = {
    dryRun: args.dryRun,
    environment: args.environment,
    changed: results.some((result) => result.changed),
    skipped,
    services: results,
  };

  if (!args.dryRun && !args.skipVerify && deployments.length > 0) {
    try {
      report.verification = await verifyDeployments(
        { baseUrl, token, cfId, cfSecret },
        deployments,
        timeoutMs("COOLIFY_DEPLOY_TIMEOUT_SECONDS", 600),
        timeoutMs("COOLIFY_HEALTH_TIMEOUT_SECONDS", 120),
      );
    } catch (error) {
      let rollback;
      try {
        rollback = await rollbackDeployments(
          { baseUrl, token, cfId, cfSecret },
          deployments,
          timeoutMs("COOLIFY_ROLLBACK_TIMEOUT_SECONDS", 300),
        );
      } catch (rollbackError) {
        rollback = [{ rollbackError: rollbackError.message }];
      }
      report.verification = { ok: false, error: error.message, rollback };
      console.error(JSON.stringify(report, null, 2));
      throw new Error(`Deployment verification failed: ${error.message}`);
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
