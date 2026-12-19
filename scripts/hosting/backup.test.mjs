import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "..", "infra", "backups", "backup-databases");

function fakeBin() {
  const dir = mkdtempSync(join(tmpdir(), "backup-test-bin-"));
  const write = (name, body) => {
    const path = join(dir, name);
    writeFileSync(path, body);
    chmodSync(path, 0o755);
  };
  write(
    "pg_dump",
    `#!/bin/sh
out=""
for arg in "$@"; do case "$arg" in --file=*) out="\${arg#--file=}" ;; esac; done
test -n "$out"
printf 'dump for %s\\n' "$*" > "$out"
`,
  );
  write(
    "pg_restore",
    `#!/bin/sh
test "$1" = "--list"
`,
  );
  write(
    "rclone",
    `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_RCLONE_LOG"
`,
  );
  return dir;
}

test("backup-databases dumps every configured database and uploads a manifest", () => {
  const bin = fakeBin();
  const log = join(bin, "rclone.log");
  try {
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_RCLONE_LOG: log,
      BACKUP_ENVIRONMENT: "staging",
      BACKUP_TIMESTAMP: "20261216T020000Z",
      R2_BUCKET: "kasitek-db-backups",
      R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
      R2_ACCESS_KEY_ID: "test-id",
      R2_SECRET_ACCESS_KEY: "test-secret",
      BACKUP_DB_GROWTH_URL: "postgresql://user:pass@growthdb:5432/growth",
      BACKUP_DB_AGENCY_URL: "postgresql://user:pass@agencydb:5432/agency",
    };
    delete env.BACKUP_DB_OPERATIONS_URL;
    const output = execFileSync("sh", [script], { env, encoding: "utf8" });
    assert.match(output, /backing up agency/);
    assert.match(output, /backing up growth/);
    assert.match(output, /backup complete: staging 20261216T020000Z/);
    const calls = readFileSync(log, "utf8").trim().split("\n");
    assert.equal(calls.length, 3);
    assert.match(calls[0], /postgres\/staging\/agency\/20261216T020000Z\.dump/);
    assert.match(calls[1], /postgres\/staging\/growth\/20261216T020000Z\.dump/);
    assert.match(calls[2], /postgres\/staging\/20261216T020000Z\/manifest\.txt/);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});

test("backup-databases fails when no database URLs are configured", () => {
  const bin = fakeBin();
  try {
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      BACKUP_ENVIRONMENT: "production",
      R2_BUCKET: "kasitek-db-backups",
      R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
      R2_ACCESS_KEY_ID: "test-id",
      R2_SECRET_ACCESS_KEY: "test-secret",
    };
    for (const key of Object.keys(env)) {
      if (/^BACKUP_DB_.*_URL$/.test(key)) delete env[key];
    }
    const result = spawnSync("sh", [script], { env, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /No BACKUP_DB_\*_URL variables configured/);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
