import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { accessSync, constants, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Client, Pool } from "pg";
import { buildSpectraApp } from "../src/app.js";
import { loadSpectraConfig } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { FileEvidenceStore } from "../src/evidence.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, session, TEST_SECRET_KEY } from "./helpers.js";

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !baseDatabaseUrl;

function databaseUrlFor(name: string): string {
  const url = new URL(baseDatabaseUrl!);
  url.pathname = `/${name}`;
  return url.toString();
}

async function adminConnection(): Promise<Client> {
  const client = new Client({ connectionString: baseDatabaseUrl });
  await client.connect();
  return client;
}

async function createDatabase(client: Client, prefix: string): Promise<{ name: string; url: string }> {
  const name = `${prefix}_${randomBytes(6).toString("hex")}`;
  await client.query(`CREATE DATABASE "${name}"`);
  return { name, url: databaseUrlFor(name) };
}

async function copyDirectory(source: string, target: string): Promise<void> {
  await cp(source, target, { recursive: true });
}

function findPgTool(name: "pg_dump" | "pg_restore", serverMajor: number): string | null {
  const candidates: string[] = [];
  if (process.env.SPECTRA_PG_BIN) candidates.push(join(process.env.SPECTRA_PG_BIN, name));
  candidates.push(`/usr/lib/postgresql/${serverMajor}/bin/${name}`);
  try {
    const versions = readdirSync("/usr/lib/postgresql").filter((entry) => /^\d+$/.test(entry));
    const withVersion = readdirSync("/usr/lib/postgresql")
      .map((entry) => ({ entry, major: Number(entry) }))
      .filter((item) => /^\d+$/.test(item.entry) && Number.isFinite(item.major) && item.major <= serverMajor)
      .sort((a, b) => b.major - a.major);
    for (const item of withVersion) candidates.push(`/usr/lib/postgresql/${item.entry}/bin/${name}`);
    if (versions.length === 0) candidates.push(name);
  } catch {
    // No distro PostgreSQL directories.
  }
  candidates.push(name);
  for (const candidate of candidates) {
    if (candidate === name) {
      const check = spawnSync(candidate, ["--version"], { encoding: "utf8" });
      if (check.status === 0) return candidate;
    } else {
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        // Try next candidate.
      }
    }
  }
  return null;
}

test("PostgreSQL backup, mutation, restore and evidence integrity", { skip }, async (t) => {
  const admin = await adminConnection();
  const versionRow = await admin.query<{ server_version_num: string }>("SHOW server_version_num");
  const serverMajor = Math.floor(Number(versionRow.rows[0]!.server_version_num) / 10000);
  const pgDump = findPgTool("pg_dump", serverMajor);
  const pgRestore = findPgTool("pg_restore", serverMajor);
  if (!pgDump || !pgRestore) {
    await admin.end().catch(() => undefined);
    t.skip("pg_dump/pg_restore are not installed in this environment");
    return;
  }
  const created: string[] = [];
  const work = await mkdtemp(join(tmpdir(), "spectra-release-pg-"));
  const artifacts = join(work, "artifacts");
  const artifactsBackup = join(work, "artifacts-backup");
  let app: Awaited<ReturnType<typeof buildSpectraApp>> | null = null;
  let restoredApp: Awaited<ReturnType<typeof buildSpectraApp>> | null = null;
  let pool: Pool | null = null;
  let restoredPool: Pool | null = null;
  try {
    const primary = await createDatabase(admin, "spectra_release");
    created.push(primary.name);
    pool = new Pool({ connectionString: primary.url });
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresSpectraStore(pool);
    const config = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "postgres",
      SPECTRA_DATABASE_URL: primary.url,
      SPECTRA_AUTH_MODE: "development",
      SPECTRA_ARTIFACT_DIR: artifacts,
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
    });
    const evidenceStore = new FileEvidenceStore(artifacts, Buffer.from(TEST_SECRET_KEY, "hex"));
    app = await buildSpectraApp({ config, store });
    await app.ready();
    const headers = as("backup@example.com", "Backup Owner");
    const { workspaceId } = await session(app, "backup@example.com", "Backup Owner");
    const base = `/api/workspaces/${workspaceId}`;
    const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
    const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
    const suiteId = suites[0].id;
    const goodId = targets.find((target: any) => target.config.variant === "good").id;
    const brokenId = targets.find((target: any) => target.config.variant === "broken").id;
    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };
    const drain = async () => {
      while (await runWorkerOnce({ store, policy, evidenceStore })) {
        // drain
      }
    };
    const submit = async (targetId: string) =>
      (await app!.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId } })).json().run;

    const baselineRun = await submit(goodId);
    await drain();
    const promoted = await app.inject({ method: "POST", url: `${base}/suites/${suiteId}/baselines`, headers, payload: { runId: baselineRun.id, label: "backup baseline" } });
    assert.equal(promoted.statusCode, 201, promoted.body);
    const baselineId = promoted.json().baseline.id;
    const brokenRun = await submit(brokenId);
    await drain();
    const ephemeralRun = await submit(goodId);
    await drain();

    // Deletion works on PostgreSQL: cascades payload rows and removes evidence files.
    const deleted = await app.inject({ method: "DELETE", url: `${base}/runs/${ephemeralRun.id}`, headers });
    assert.equal(deleted.statusCode, 200, deleted.body);
    assert.equal(deleted.json().artifactsDeleted, 1);
    assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${ephemeralRun.id}`, headers })).statusCode, 404);

    // Invite a member so membership must survive backup/restore.
    const invite = await app.inject({ method: "POST", url: `${base}/invitations`, headers, payload: { email: "member@example.com", role: "editor" } });
    assert.equal(invite.statusCode, 201, invite.body);
    await app.inject({ method: "GET", url: "/api/session", headers: as("member@example.com") });
    const accepted = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("member@example.com"), payload: { token: invite.json().token } });
    assert.equal(accepted.statusCode, 200, accepted.body);

    const artifactsBefore = (
      await app.inject({ method: "GET", url: `${base}/runs/${baselineRun.id}/artifacts`, headers })
    ).json().artifacts;
    assert.equal(artifactsBefore.length, 1);
    const evidenceBefore = await app.inject({ method: "GET", url: `${base}/artifacts/${artifactsBefore[0].id}/download`, headers });
    assert.equal(evidenceBefore.statusCode, 200);
    const brokenArtifacts = (
      await app.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}/artifacts`, headers })
    ).json().artifacts;
    const countsBefore = {
      runs: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.runs")).rows[0]!.count,
      trials: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.trials")).rows[0]!.count,
      baselines: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.baselines")).rows[0]!.count,
      artifacts: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.artifacts")).rows[0]!.count,
      audit: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.audit_events")).rows[0]!.count,
      members: (await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.workspace_members")).rows[0]!.count,
    };
    const eventsBefore = (await store.listEvents(baselineRun.id, 0)).length;

    // Backup: logical database dump plus artifact directory copy.
    const dumpPath = join(work, "spectra.dump");
    const dump = spawnSync(pgDump, ["--format=custom", "--no-owner", "--no-privileges", "--file", dumpPath, "--dbname", primary.url], { encoding: "utf8" });
    assert.equal(dump.status, 0, dump.stderr);
    await copyDirectory(artifacts, artifactsBackup);
    const artifactFilesBefore = (await readdir(artifactsBackup, { recursive: true })).length;

    // Mutate the live database and artifact directory after the backup.
    const mutateDelete = await app.inject({ method: "DELETE", url: `${base}/runs/${brokenRun.id}`, headers });
    assert.equal(mutateDelete.statusCode, 200, mutateDelete.body);
    const mutateName = await app.inject({ method: "PATCH", url: base, headers, payload: { name: "Mutated workspace" } });
    assert.equal(mutateName.statusCode, 200);
    const members = (await app.inject({ method: "GET", url: `${base}/members`, headers })).json().members;
    const member = members.find((entry: any) => entry.email === "member@example.com");
    const mutateRemove = await app.inject({ method: "DELETE", url: `${base}/members/${member.accountId}`, headers });
    assert.equal(mutateRemove.statusCode, 200);
    // Remove baseline evidence file from the live artifact directory too.
    await rm(join(artifacts, artifactsBefore[0].storageKey), { force: true });
    assert.equal((await app.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}`, headers })).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}`, headers: as("member@example.com") })).statusCode, 404);

    await app.close();
    app = null;
    await pool.end();
    pool = null;

    // Restore the dump into a fresh database and restore the artifact directory.
    const restored = await createDatabase(admin, "spectra_restored");
    created.push(restored.name);
    const restore = spawnSync(pgRestore, ["--no-owner", "--no-privileges", "--dbname", restored.url, dumpPath], { encoding: "utf8" });
    assert.equal(restore.status, 0, restore.stderr);
    const restoredArtifacts = join(work, "artifacts-restored");
    await copyDirectory(artifactsBackup, restoredArtifacts);
    restoredPool = new Pool({ connectionString: restored.url });
    const restoredConfig = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "postgres",
      SPECTRA_DATABASE_URL: restored.url,
      SPECTRA_AUTH_MODE: "development",
      SPECTRA_ARTIFACT_DIR: restoredArtifacts,
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
    });
    const restoredStore = new PostgresSpectraStore(restoredPool);
    restoredApp = await buildSpectraApp({ config: restoredConfig, store: restoredStore, evidenceStore: new FileEvidenceStore(restoredArtifacts, Buffer.from(TEST_SECRET_KEY, "hex")) });
    await restoredApp.ready();

    const countsAfter = {
      runs: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.runs")).rows[0]!.count,
      trials: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.trials")).rows[0]!.count,
      baselines: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.baselines")).rows[0]!.count,
      artifacts: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.artifacts")).rows[0]!.count,
      audit: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.audit_events")).rows[0]!.count,
      members: (await restoredPool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM spectra.workspace_members")).rows[0]!.count,
    };
    assert.deepEqual(countsAfter, countsBefore);
    const restoredWorkspace = await restoredApp.inject({ method: "GET", url: `/api/workspaces/${workspaceId}`, headers });
    assert.equal(restoredWorkspace.statusCode, 200);
    assert.notEqual(restoredWorkspace.json().workspace.name, "Mutated workspace");
    // Restored member can read again; deleted run is back; baseline and evidence verify.
    const restoredMember = await restoredApp.inject({ method: "GET", url: `/api/workspaces/${workspaceId}`, headers: as("member@example.com") });
    assert.equal(restoredMember.statusCode, 200);
    const restoredBroken = await restoredApp.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}`, headers });
    assert.equal(restoredBroken.statusCode, 200);
    assert.equal(restoredBroken.json().artifacts?.length ?? brokenArtifacts.length, brokenArtifacts.length);
    const restoredBaseline = await restoredApp.inject({ method: "GET", url: `${base}/suites/${suiteId}/baselines/active`, headers });
    assert.equal(restoredBaseline.json().active.id, baselineId);
    assert.equal(restoredBaseline.json().active.runId, baselineRun.id);
    const restoredArtifactsList = (await restoredApp.inject({ method: "GET", url: `${base}/runs/${baselineRun.id}/artifacts`, headers })).json().artifacts;
    assert.equal(restoredArtifactsList.length, 1);
    assert.equal(restoredArtifactsList[0].sha256, artifactsBefore[0].sha256);
    const evidenceAfter = await restoredApp.inject({ method: "GET", url: `${base}/artifacts/${restoredArtifactsList[0].id}/download`, headers });
    assert.equal(evidenceAfter.statusCode, 200);
    assert.equal(evidenceAfter.body, evidenceBefore.body);
    const restoredEvents = await restoredStore.listEvents(baselineRun.id, 0);
    assert.equal(restoredEvents.length, eventsBefore);
    const compare = (await restoredApp.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}/compare`, headers })).json().comparison;
    assert.equal(compare.summary.regressed, 1);
    const restoredAudit = (await restoredApp.inject({ method: "GET", url: `${base}/audit?limit=200`, headers })).json().events;
    assert.ok(restoredAudit.some((event: any) => event.action === "run.deleted"));
    assert.ok(restoredAudit.some((event: any) => event.action === "baseline.promoted"));
    const restoredFiles = (await readdir(restoredArtifacts, { recursive: true })).length;
    assert.equal(restoredFiles, artifactFilesBefore);
    await stat(dumpPath);
  } finally {
    if (app) await app.close().catch(() => undefined);
    if (restoredApp) await restoredApp.close().catch(() => undefined);
    if (pool) await pool.end().catch(() => undefined);
    if (restoredPool) await restoredPool.end().catch(() => undefined);
    for (const name of created.reverse()) {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
});
