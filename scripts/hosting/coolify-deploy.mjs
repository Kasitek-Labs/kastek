#!/usr/bin/env node
/**
 * Updates image references in a Coolify compose service and triggers a deploy.
 *
 * Environment:
 *   COOLIFY_BASE_URL          Coolify base URL (https://coolify.kasitek.co.za)
 *   COOLIFY_API_TOKEN         Coolify API token with write + deploy ability
 *   CF_ACCESS_CLIENT_ID       Optional Cloudflare Access service token id
 *   CF_ACCESS_CLIENT_SECRET   Optional Cloudflare Access service token secret
 *
 * Options:
 *   --environment staging|production  Target environment (default: production)
 *   --service-uuid <uuid>   Coolify service UUID (required)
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
    else if (arg === "--service-uuid") args.serviceUuid = argv[++i];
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

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  const serviceUuid = args.serviceUuid || process.env.COOLIFY_SERVICE_UUID;
  const tag = args.tag || process.env.GITHUB_SHA;
  const baseUrl = process.env.COOLIFY_BASE_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  const cfId = process.env.CF_ACCESS_CLIENT_ID;
  const cfSecret = process.env.CF_ACCESS_CLIENT_SECRET;
  if (!serviceUuid) throw new Error("--service-uuid or COOLIFY_SERVICE_UUID is required");
  if (!tag) throw new Error("--tag or GITHUB_SHA is required");
  if (!baseUrl || !token) {
    throw new Error("COOLIFY_BASE_URL and COOLIFY_API_TOKEN are required");
  }

  const requestedGroups = (args.groups || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const groups =
    requestedGroups.length > 0 ? requestedGroups : Object.keys(imageGroups);
  for (const name of groups) {
    if (!imageGroups[name]) throw new Error(`Unknown image group: ${name}`);
  }

  const service = await api(baseUrl, token, cfId, cfSecret, `/api/v1/services/${serviceUuid}`);
  const currentRaw = service.docker_compose_raw;
  if (!currentRaw) throw new Error("Coolify service has no docker_compose_raw");

  let nextRaw = currentRaw;
  const touched = [];
  const skipped = [];
  const deployedGroups = [];
  for (const name of groups) {
    const group = imageGroups[name];
    const override =
      args.environment === "staging" ? stagingOverrides[name] : undefined;
    if (args.environment === "staging" && !override) {
      skipped.push(name);
      continue;
    }
    const composeServices = override?.composeServices || group.composeServices;
    const reference = imageReference(name, tag);
    const updated = updateCompose(
      nextRaw,
      composeServices,
      reference,
      override?.removeVolumePatterns || [],
    );
    nextRaw = updated.raw;
    touched.push(...updated.updatedNames);
    deployedGroups.push(name);
  }

  if (nextRaw === currentRaw) {
    console.log(
      JSON.stringify(
        { environment: args.environment, changed: false, touched, deployedGroups, skipped },
        null,
        2,
      ),
    );
    return;
  }
  console.log(
    JSON.stringify(
      {
        dryRun: args.dryRun,
        environment: args.environment,
        changed: true,
        touched,
        deployedGroups,
        skipped,
        images: Object.fromEntries(
          deployedGroups.map((name) => [name, imageReference(name, tag)]),
        ),
      },
      null,
      2,
    ),
  );
  if (args.dryRun) return;

  await api(baseUrl, token, cfId, cfSecret, `/api/v1/services/${serviceUuid}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      docker_compose_raw: Buffer.from(nextRaw, "utf8").toString("base64"),
    }),
  });
  const deploy = await api(
    baseUrl,
    token,
    cfId,
    cfSecret,
    `/api/v1/deploy?uuid=${encodeURIComponent(serviceUuid)}`,
    { method: "POST" },
  );
  console.log(JSON.stringify({ deploy }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}
