#!/usr/bin/env node
/**
 * Selects the container image groups to build for a commit range and emits
 * GitHub Actions outputs (matrix, groups, any).
 *
 * Environment:
 *   EVENT_NAME   push | workflow_dispatch | ...
 *   BASE_SHA     base commit (push events)
 *   HEAD_SHA     checked-out commit (defaults to HEAD)
 *   FORCE_ALL    "true" builds every group
 *   SERVICES     comma-separated explicit group list (workflow_dispatch)
 */
import { execFileSync } from "node:child_process";
import { readFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { imageGroups, imageRegistry } from "./deployment-images.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

function segmentMatches(pattern, value) {
  if (pattern === "*") return value.length > 0;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(value);
}

export function matchesGlob(file, pattern) {
  const cleanFile = file.replace(/^\/+/, "");
  const cleanPattern = pattern.replace(/^\/+/, "");
  const fileParts = cleanFile.split("/").filter(Boolean);
  const patternParts = cleanPattern.split("/").filter(Boolean);
  const memo = new Map();
  const walk = (fi, pi) => {
    const key = `${fi}:${pi}`;
    if (memo.has(key)) return memo.get(key);
    let result;
    if (pi === patternParts.length) {
      result = fi === fileParts.length;
    } else if (patternParts[pi] === "**") {
      result =
        walk(fi, pi + 1) ||
        (fi < fileParts.length && walk(fi + 1, pi));
    } else {
      result =
        fi < fileParts.length &&
        segmentMatches(patternParts[pi], fileParts[fi]) &&
        walk(fi + 1, pi + 1);
    }
    memo.set(key, result);
    return result;
  };
  return walk(0, 0);
}

function readWatchPaths() {
  return JSON.parse(
    readFileSync(join(repoRoot, "infra", "railway", "watch-paths.json"), "utf8"),
  ).services;
}

function changedFiles(base, head) {
  const output = execFileSync(
    "git",
    ["diff", "--name-only", base, head],
    { cwd: repoRoot, encoding: "utf8" },
  );
  return output.split("\n").filter(Boolean);
}

export function expandSelection(selected, all = Object.keys(imageGroups)) {
  const expanded = new Set(selected);
  if (expanded.has("growth-api") || expanded.has("growth-migrate")) {
    expanded.add("growth-api");
    expanded.add("growth-migrate");
  }
  return all.filter((name) => expanded.has(name));
}

export function selectGroups({ base, head, forceAll, explicitServices, eventName }) {
  const all = Object.keys(imageGroups);
  const explicit = (explicitServices || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (explicit.length > 0) {
    const unknown = explicit.filter((name) => !imageGroups[name]);
    if (unknown.length > 0) {
      throw new Error(`Unknown image group(s): ${unknown.join(", ")}`);
    }
    return expandSelection([...new Set(explicit)], all);
  }
  if (forceAll) return expandSelection(all, all);
  if (eventName === "workflow_dispatch") return expandSelection(all, all);
  if (!base || /^0+$/.test(base)) return expandSelection(all, all);

  const watchPaths = readWatchPaths();
  const changed = changedFiles(base, head || "HEAD");
  const selected = [];
  for (const [name, group] of Object.entries(imageGroups)) {
    const patterns = group.watchPaths
      ? group.watchPaths
      : (group.watchServices || []).flatMap(
          (service) => watchPaths[service] || [],
        );
    if (changed.some((file) => patterns.some((pattern) => matchesGlob(file, pattern)))) {
      selected.push(name);
    }
  }
  return expandSelection(selected, all);
}

export function buildSelectionOutputs(selected) {
  const buildable = selected.filter(
    (name) => !imageGroups[name].buildInDeployJob,
  );
  const matrix = {
    include: buildable.map((name) => {
      const group = imageGroups[name];
      return {
        name,
        image_name: `${imageRegistry}/${group.image}`,
        context: group.context,
        dockerfile: group.dockerfile,
        build_args: Object.entries(group.buildArgs)
          .map(([key, value]) => `${key}=${value}`)
          .join("\n"),
      };
    }),
  };
  const productionSelected = selected.filter(
    (name) => !imageGroups[name].stagingOnly,
  );
  const productionOryGroups = productionSelected.filter(
    (name) => imageGroups[name].ory,
  );
  return {
    any: String(buildable.length > 0),
    groups: buildable.join(","),
    production_any: String(productionSelected.length > 0),
    production_groups: productionSelected.join(","),
    production_ory_groups: productionOryGroups.join(","),
    matrix: JSON.stringify(matrix),
  };
}

function main() {
  const eventName = process.env.EVENT_NAME || "";
  const base = process.env.BASE_SHA || "";
  const head = process.env.HEAD_SHA || "HEAD";
  const forceAll = process.env.FORCE_ALL === "true";
  const explicitServices = process.env.SERVICES || "";

  const selected = selectGroups({
    base,
    head,
    forceAll,
    explicitServices,
    eventName,
  });
  const outputs = buildSelectionOutputs(selected);
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    appendFileSync(
      outputFile,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    );
  }
  console.log(JSON.stringify({ selected, outputs }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
