#!/usr/bin/env node
/**
 * Selects Vercel frontend apps to build and deploy for a commit range.
 *
 * Environment:
 *   EVENT_NAME  push | workflow_dispatch | ...
 *   BASE_SHA    base commit (push events)
 *   HEAD_SHA    checked-out commit (defaults to HEAD)
 *   APPS        comma-separated explicit app list (workflow_dispatch)
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  frontendApps,
  sharedFrontendPaths,
} from "./deployment-frontends.mjs";
import { matchesGlob } from "./select-images.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

function changedFiles(base, head) {
  const output = execFileSync(
    "git",
    ["diff", "--name-only", base, head],
    { cwd: repoRoot, encoding: "utf8" },
  );
  return output.split("\n").filter(Boolean);
}

export function selectApps({ base, head, explicitApps, eventName }) {
  const all = Object.keys(frontendApps);
  const explicit = (explicitApps || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (explicit.length > 0) {
    const unknown = explicit.filter((name) => !frontendApps[name]);
    if (unknown.length > 0) {
      throw new Error(`Unknown frontend app(s): ${unknown.join(", ")}`);
    }
    return [...new Set(explicit)];
  }
  if (eventName === "workflow_dispatch") return all;
  if (!base || /^0+$/.test(base)) return all;

  const changed = changedFiles(base, head || "HEAD");
  const selected = [];
  for (const [name, app] of Object.entries(frontendApps)) {
    const patterns = [...sharedFrontendPaths, ...app.watchPaths];
    if (changed.some((file) => patterns.some((pattern) => matchesGlob(file, pattern)))) {
      selected.push(name);
    }
  }
  return selected;
}

function main() {
  const selected = selectApps({
    base: process.env.BASE_SHA || "",
    head: process.env.HEAD_SHA || "HEAD",
    explicitApps: process.env.APPS || "",
    eventName: process.env.EVENT_NAME || "",
  });
  const matrix = {
    include: selected.map((name) => {
      const app = frontendApps[name];
      return {
        app: name,
        project_name: app.projectName,
        project_env: app.projectEnv,
        directory: app.directory,
      };
    }),
  };
  const outputs = {
    any: String(selected.length > 0),
    apps: selected.join(","),
    matrix: JSON.stringify(matrix),
  };
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    appendFileSync(
      outputFile,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    );
  }
  console.log(JSON.stringify({ selected, matrix }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
