import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  findReleaseNotesEntry,
  releaseNotesRelativePath,
  validateReleaseIdentity,
} from "./release-version.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts", "release-version.mjs");

function fixture(version, notes) {
  const dir = mkdtempSync(join(tmpdir(), "release-version-test-"));
  writeFileSync(join(dir, "VERSION"), `${version}\n`, "utf8");
  const notesPath = join(dir, releaseNotesRelativePath);
  mkdirSync(dirname(notesPath), { recursive: true });
  if (notes !== null) writeFileSync(notesPath, notes, "utf8");
  return dir;
}

test("valid platform version, matching tag, and dated release entry pass", () => {
  const dir = fixture(
    "1.4.0",
    "# Notes\n\n## [1.4.0] - 2026-12-26\n\n### Summary\n- Test release.\n",
  );
  try {
    const identity = validateReleaseIdentity({ root: dir, tag: "platform-v1.4.0" });
    assert.equal(identity.version, "1.4.0");
    assert.equal(identity.releaseTag, "platform-v1.4.0");
    assert.equal(identity.notesDate, "2026-12-26");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mismatched platform tag fails validation", () => {
  const dir = fixture(
    "1.4.0",
    "## [1.4.0] - 2026-12-26\n\n- Test release.\n",
  );
  try {
    assert.throws(
      () => validateReleaseIdentity({ root: dir, tag: "platform-v1.4.1" }),
      /release tag platform-v1\.4\.1 does not match VERSION 1\.4\.0/,
    );
    const result = spawnSync(process.execPath, [script, "check", "--root", dir], {
      env: { ...process.env, RELEASE_TAG: "platform-v1.4.1" },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /does not match VERSION/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("missing, duplicate, empty, or invalid release entries fail validation", () => {
  const missingEntry = fixture("1.4.0", "## [1.3.0] - 2026-11-01\n\n- Old.\n");
  try {
    const result = spawnSync(process.execPath, [script, "check", "--root", missingEntry], {
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing a release notes entry for 1\.4\.0/);
  } finally {
    rmSync(missingEntry, { recursive: true, force: true });
  }

  const missingFile = fixture("1.4.0", null);
  try {
    assert.throws(
      () => validateReleaseIdentity({ root: missingFile }),
      /platform-release-notes\.md is missing/,
    );
  } finally {
    rmSync(missingFile, { recursive: true, force: true });
  }

  assert.throws(
    () => findReleaseNotesEntry("## [1.4.0] - 2026-02-30\n\n- Bad.\n", "1.4.0"),
    /invalid calendar date/,
  );
  assert.throws(
    () => findReleaseNotesEntry("## [1.4.0] - 2026-12-26\n\n## [1.3.0] - 2026-11-01\n", "1.4.0"),
    /has no content/,
  );
  assert.throws(
    () =>
      findReleaseNotesEntry(
        "## [1.4.0] - 2026-12-26\n\n- One.\n\n## [1.4.0] - 2026-12-27\n\n- Two.\n",
        "1.4.0",
      ),
    /more than one release notes entry/,
  );
});

test("current repository VERSION and release notes validate", () => {
  const identity = validateReleaseIdentity({ root });
  assert.match(identity.version, /^\d+\.\d+\.\d+/);
  assert.ok(identity.notesBody.length > 0);
});

test("release notes headings inside fenced examples are ignored", () => {
  const entry = findReleaseNotesEntry(
    [
      "# Notes",
      "",
      "```md",
      "## [1.4.0] - 2026-12-01",
      "- Example only.",
      "```",
      "",
      "## [1.4.0] - 2026-12-26",
      "",
      "- Real release.",
    ].join("\n"),
    "1.4.0",
  );
  assert.equal(entry.date, "2026-12-26");
  assert.match(entry.body, /Real release/);
});
