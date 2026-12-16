#!/usr/bin/env node
/**
 * Renders and pushes the production Ory identity images.
 *
 * Production deploy only. Requires the `production` GitHub environment secrets:
 *   ORY_PUBLIC_ORIGIN
 *   ORY_KRATOS_COOKIE_SECRET
 *   ORY_KRATOS_CIPHER_SECRET
 *   ORY_HYDRA_SYSTEM_SECRET
 *   ORY_IDENTITY_EMAIL_SECRET
 *   ORY_GOOGLE_CLIENT_ID / ORY_GOOGLE_CLIENT_SECRET (optional)
 *
 * Options:
 *   --tag <tag>       Image tag (default: GITHUB_SHA)
 *   --groups a,b      Ory image groups to build (default: all)
 *   --dry-run         Render the contexts without building or pushing
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { imageGroups, imageReference } from "./deployment-images.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--tag") args.tag = argv[++i];
    else if (arg === "--groups") args.groups = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for Ory image builds`);
  return value;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const tag = args.tag || process.env.GITHUB_SHA;
  if (!tag) throw new Error("--tag or GITHUB_SHA is required");
  const allOryGroups = Object.keys(imageGroups).filter(
    (name) => imageGroups[name].ory,
  );
  const groups = (args.groups || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (groups.length === 0) groups.push(...allOryGroups);
  for (const name of groups) {
    if (!imageGroups[name]?.ory) {
      throw new Error(`Unknown or non-Ory image group: ${name}`);
    }
  }

  const renderDir = mkdtempSync(join(tmpdir(), "ory-production-"));
  try {
    const renderEnv = {
      ...process.env,
      PUBLIC_ORIGIN: requiredEnv("ORY_PUBLIC_ORIGIN"),
      KRATOS_COOKIE_SECRET: requiredEnv("ORY_KRATOS_COOKIE_SECRET"),
      KRATOS_CIPHER_SECRET: requiredEnv("ORY_KRATOS_CIPHER_SECRET"),
      HYDRA_SYSTEM_SECRET: requiredEnv("ORY_HYDRA_SYSTEM_SECRET"),
      IDENTITY_EMAIL_SECRET: requiredEnv("ORY_IDENTITY_EMAIL_SECRET"),
      OUT: renderDir,
    };
    if (process.env.ORY_GOOGLE_CLIENT_ID && process.env.ORY_GOOGLE_CLIENT_SECRET) {
      renderEnv.GOOGLE_CLIENT_ID = process.env.ORY_GOOGLE_CLIENT_ID;
      renderEnv.GOOGLE_CLIENT_SECRET = process.env.ORY_GOOGLE_CLIENT_SECRET;
    }
    execFileSync(
      process.execPath,
      [join(repoRoot, "infra", "identity-ory", "production", "render.mjs")],
      { cwd: repoRoot, env: renderEnv, stdio: ["ignore", "inherit", "inherit"] },
    );

    const images = [];
    for (const name of groups) {
      const group = imageGroups[name];
      const context = join(renderDir, group.renderContext);
      const reference = imageReference(name, tag);
      images.push(reference);
      if (args.dryRun) {
        console.log(`dry-run: would build ${reference} from ${context}`);
        continue;
      }
      execFileSync(
        "docker",
        ["buildx", "build", "--push", "--tag", reference, context],
        { cwd: repoRoot, stdio: "inherit" },
      );
    }
    console.log(JSON.stringify({ dryRun: args.dryRun, tag, groups, images }, null, 2));
  } finally {
    rmSync(renderDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
