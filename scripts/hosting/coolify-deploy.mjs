#!/usr/bin/env node
/**
 * Updates image references in Coolify compose services and triggers deployment.
 *
 * Environment:
 *   COOLIFY_BASE_URL          Coolify base URL (https://coolify.kasitek.co.za)
 *   COOLIFY_API_TOKEN         Coolify API token with write + deploy ability
 *   COOLIFY_SERVICE_MAP       JSON object mapping image group name -> Coolify service UUID
 *   CF_ACCESS_CLIENT_ID       Optional Cloudflare Access service token id
 *   CF_ACCESS_CLIENT_SECRET   Optional Cloudflare Access service token secret
 *
 * Options:
 *   --environment staging|production  Target environment (default: production)
 *   --tag <tag>             Image tag to deploy (default: GITHUB_SHA)
 *   --groups a,b            Image groups to update (default: all groups)
 *   --dry-run               Print changes without patching or deploying
 */
import { fileURLToPath } from "node:url";
import { imageGroups, imageReference } from "./deployment-images.mjs";

// The Oracle staging stack predates the production compose service names and
// mounts its built application bundles at /app. When a supported image group
// is deployed there, point the matching service at the GHCR image and drop the
// /app mount so the container runs the image contents instead of the bundle.
const stagingOverrides = {
  "growth-api": {
    composeServices: ["growth"],
    removeVolumePatterns: [/\/app(?::[^:]*)?$/],
  },
  "agency-api": {
    composeServices: ["agency"],
    removeVolumePatterns: [/\/app(?::[^:]*)?$/],
  },
};

function parseArgs(argv) {
  const args = { dryRun: false, environment: "production" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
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

function escapeRegExp(value) {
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
    let removeVolumePatterns = [];
    if (args.environment === "staging") {
      const override = stagingOverrides[name];
      if (!override) {
        skipped.push(name);
        continue;
      }
      composeServices = override.composeServices;
      removeVolumePatterns = override.removeVolumePatterns || [];
    }
    if (!jobs.has(serviceUuid)) {
      jobs.set(serviceUuid, { serviceUuid, groups: [], updates: [] });
    }
    const job = jobs.get(serviceUuid);
    job.groups.push(name);
    job.updates.push({
      name,
      reference: imageReference(name, tag),
      composeServices,
      removeVolumePatterns,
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
    let nextRaw = currentRaw;
    const touched = [];
    const appliedGroups = [];
    for (const update of job.updates) {
      const updated = updateCompose(
        nextRaw,
        update.composeServices,
        update.reference,
        update.removeVolumePatterns,
      );
      nextRaw = updated.raw;
      touched.push(...updated.updatedNames);
      appliedGroups.push(update.name);
    }
    const changed = nextRaw !== currentRaw;
    const result = {
      serviceUuid: job.serviceUuid,
      changed,
      touched,
      deployedGroups: appliedGroups,
      images: Object.fromEntries(
        job.updates
          .filter((update) => appliedGroups.includes(update.name))
          .map((update) => [update.name, update.reference]),
      ),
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
      result.deploy = await api(
        baseUrl,
        token,
        cfId,
        cfSecret,
        `/api/v1/deploy?uuid=${encodeURIComponent(job.serviceUuid)}`,
        { method: "POST" },
      );
    }
    results.push(result);
  }

  console.log(
    JSON.stringify(
      {
        dryRun: args.dryRun,
        environment: args.environment,
        changed: results.some((result) => result.changed),
        skipped,
        services: results,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
