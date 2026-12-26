#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
export const releaseNotesRelativePath = "products/growth/docs/internal/operations/platform-release-notes.md";

export function releaseTag(version) {
  return `platform-v${version}`;
}

export function readPlatformVersion(root = repositoryRoot) {
  const versionPath = join(root, "VERSION");
  const version = readFileSync(versionPath, "utf8").trim();
  if (!semverPattern.test(version)) {
    throw new Error(`VERSION must contain a valid SemVer value; received ${JSON.stringify(version)}`);
  }
  return version;
}

export function findReleaseNotesEntry(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const headingPattern = /^## \[([^\]]+)\] - (\S+)\s*$/;
  const matches = [];
  let inFence = false;
  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = headingPattern.exec(line);
    if (match && match[1] === version) matches.push({ index, date: match[2] });
  }
  if (matches.length === 0) {
    throw new Error(
      `${releaseNotesRelativePath} is missing a release notes entry for ${version}: expected "## [${version}] - YYYY-MM-DD"`,
    );
  }
  if (matches.length > 1) {
    throw new Error(`${releaseNotesRelativePath} has more than one release notes entry for ${version}`);
  }
  const { index, date } = matches[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`release notes entry for ${version} must use YYYY-MM-DD date format; received ${JSON.stringify(date)}`);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error(`release notes entry for ${version} has an invalid calendar date: ${date}`);
  }
  let end = lines.length;
  let bodyFence = false;
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    if (/^\s*```/.test(lines[cursor])) {
      bodyFence = !bodyFence;
      continue;
    }
    if (!bodyFence && /^## /.test(lines[cursor])) {
      end = cursor;
      break;
    }
  }
  const body = lines.slice(index + 1, end).join("\n").trim();
  if (body.length === 0) {
    throw new Error(`release notes entry for ${version} (${date}) has no content`);
  }
  return { version, date, body };
}

export function validateTag(version, explicitTag) {
  const tagFromEnv =
    process.env.RELEASE_TAG ||
    (process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME || "" : "");
  const refName = explicitTag || tagFromEnv;
  if (refName && refName !== releaseTag(version)) {
    throw new Error(`release tag ${refName} does not match VERSION ${version}`);
  }
  return refName || null;
}

export function validateReleaseIdentity({ root = repositoryRoot, tag } = {}) {
  const version = readPlatformVersion(root);
  const providedTag = validateTag(version, tag);
  const notesPath = join(root, releaseNotesRelativePath);
  let markdown;
  try {
    markdown = readFileSync(notesPath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      throw new Error(`${releaseNotesRelativePath} is missing; add a release notes entry for ${version}`);
    }
    throw error;
  }
  const entry = findReleaseNotesEntry(markdown, version);
  return {
    version,
    releaseTag: releaseTag(version),
    providedTag,
    notesPath: releaseNotesRelativePath,
    notesDate: entry.date,
    notesBody: entry.body,
  };
}

function parseCli(argv) {
  let command = "check";
  let root = repositoryRoot;
  let tag;
  let commandSeen = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--root") root = resolve(argv[++index]);
    else if (arg === "--tag") tag = argv[++index];
    else if (!arg.startsWith("-") && !commandSeen) {
      command = arg;
      commandSeen = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { command, root, tag };
}

function main() {
  const { command, root, tag } = parseCli(process.argv.slice(2));
  const identity = validateReleaseIdentity({ root, tag });
  const version = identity.version;

  if (command === "check") {
    console.log(`platform_version=${version}`);
    console.log(`release_tag=${identity.releaseTag}`);
    console.log(`release_notes=${identity.notesPath}#${identity.notesDate}`);
    if (tag || process.env.RELEASE_TAG || process.env.GITHUB_REF_TYPE === "tag") {
      console.log(`validated_tag=${identity.providedTag || identity.releaseTag}`);
    }
  } else if (command === "tag") {
    console.log(identity.releaseTag);
  } else if (command === "metadata") {
    console.log(
      JSON.stringify(
        {
          schemaVersion: 1,
          platformVersion: version,
          releaseTag: identity.releaseTag,
          commitSha: process.env.GIT_SHA || process.env.GITHUB_SHA || null,
          service: process.env.SERVICE_NAME || null,
          environment: process.env.ENVIRONMENT || process.env.NODE_ENV || null,
          releaseNotesPath: identity.notesPath,
          releaseNotesDate: identity.notesDate,
          generatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
  } else {
    console.error("Usage: node scripts/release-version.mjs <check|tag|metadata> [--root <dir>] [--tag <tag>]");
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
