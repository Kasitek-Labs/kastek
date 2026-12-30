import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import type { TrialRecord } from "../src/types.js";

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !baseDatabaseUrl;

function databaseUrlFor(base: string, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

test("PostgreSQL per-job concurrency persists, defaults existing rows to 1, and claims atomically across workers", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_concurrency_pg_${randomBytes(6).toString("hex")}`;
  let createdDatabase = false;
  let pool: Pool | null = null;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    createdDatabase = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName), max: 20 });
    pool.on("error", () => undefined);
    await runMigrations(pool, schemaDirectory);
    await runMigrations(pool, schemaDirectory);

    const column = (
      await pool.query<{ data_type: string; is_nullable: string; column_default: string | null }>(
        `SELECT data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'spectra' AND table_name = 'runs' AND column_name = 'concurrency'`,
      )
    ).rows[0];
    assert.ok(column, "runs.concurrency column exists");
    assert.equal(column!.data_type, "integer");
    assert.equal(column!.is_nullable, "NO");
    assert.equal(column!.column_default, "1");

    const store = new PostgresSpectraStore(pool);
    const account = await store.ensureAccount({
      issuer: "https://issuer.concurrency-pg.test",
      subject: "concurrency-pg-owner",
      email: "concurrency-pg@example.com",
      displayName: "Concurrency PG",
    });
    const workspace = await store.ensurePersonalWorkspace(account.id);
    await store.updateWorkspace(workspace.id, {
      limits: { maxCasesPerRun: 100, maxConcurrentRuns: 20, maxCostUsd: 25, maxRunsPerDay: 200 },
    });
    const suite = await store.createSuite({
      workspaceId: workspace.id,
      name: "Concurrency PG suite",
      cases: Array.from({ length: 6 }, (_, index) => ({
        id: `case-${index}`,
        title: `Case ${index}`,
        input: `input-${index}`,
        expected: `output-${index}`,
        grader: { type: "equals" as const },
      })),
      createdBy: account.id,
    });
    const target = await store.createTarget({
      workspaceId: workspace.id,
      name: "Fixture",
      kind: "fixture",
      config: { variant: "good" },
      createdBy: account.id,
    });
    const createRun = (concurrency?: number) =>
      store.createRun({
        workspaceId: workspace.id,
        suiteId: suite.id,
        targetId: target.id,
        idempotencyKey: null,
        ...(concurrency !== undefined ? { concurrency } : {}),
        createdBy: account.id,
        createdByEmail: account.email,
        createdByName: account.displayName,
      });

    const complete = (trial: TrialRecord) =>
      store.completeTrial({
        trialId: trial.id,
        workerId: trial.workerId!,
        status: "passed",
        actual: "ok",
        grades: [],
        passed: true,
        latencyMs: 1,
        costUsd: 0,
        error: null,
        completedAt: new Date().toISOString(),
      });

    // Default new runs to 4; explicit limits persist across store instances.
    const defaultRun = (await createRun()).run;
    assert.equal(defaultRun.concurrency, 4);
    const oneRun = (await createRun(1)).run;
    const twoRun = (await createRun(2)).run;
    assert.equal(oneRun.concurrency, 1);
    assert.equal(twoRun.concurrency, 2);
    const reloaded = new PostgresSpectraStore(pool);
    assert.equal((await reloaded.getRun(workspace.id, defaultRun.id))?.concurrency, 4);
    assert.equal((await reloaded.getRun(workspace.id, oneRun.id))?.concurrency, 1);
    assert.equal((await reloaded.getRun(workspace.id, twoRun.id))?.concurrency, 2);

    // Existing rows and direct inserts without the column keep the migration default 1.
    const legacyId = randomUUID();
    await pool.query(
      `INSERT INTO spectra.runs (id, workspace_id, suite_id, suite_version, suite_snapshot, target_id, target_snapshot)
       SELECT $1, workspace_id, suite_id, suite_version, suite_snapshot, target_id, target_snapshot
       FROM spectra.runs WHERE id = $2`,
      [legacyId, defaultRun.id],
    );
    assert.equal((await reloaded.getRun(workspace.id, legacyId))?.concurrency, 1);
    await pool.query("DELETE FROM spectra.runs WHERE id = $1", [legacyId]);
    await store.cancelRun(workspace.id, defaultRun.id);
    await store.cancelRun(workspace.id, twoRun.id);

    // Parallel claims on a concurrency-1 job: exactly one winner, then one replacement.
    const parallelOne = await Promise.all(
      Array.from({ length: 8 }, (_, index) => store.claimNextTrial(`pg-one-${index}`, 30_000)),
    );
    const oneClaims = parallelOne.filter((trial): trial is TrialRecord => trial !== null);
    assert.equal(oneClaims.length, 1);
    assert.equal(oneClaims[0]!.runId, oneRun.id);
    assert.equal(oneClaims[0]!.attempt, 1);
    assert.equal(
      (await store.getTrials(oneRun.id)).filter((trial) => trial.status === "running").length,
      1,
    );
    assert.equal(await store.claimNextTrial("pg-one-extra", 30_000), null);
    await complete(oneClaims[0]!);
    const oneReplacement = await store.claimNextTrial("pg-one-replacement", 30_000);
    assert.ok(oneReplacement);
    assert.equal(oneReplacement!.runId, oneRun.id);
    assert.equal(await store.claimNextTrial("pg-one-extra-2", 30_000), null);
    await store.cancelRun(workspace.id, oneRun.id);

    // Parallel claims on a concurrency-2 job across 10 workers: exactly two winners.
    const parallelTwoRun = (await createRun(2)).run;
    const parallelTwo = await Promise.all(
      Array.from({ length: 10 }, (_, index) => store.claimNextTrial(`pg-two-${index}`, 30_000)),
    );
    const twoClaims = parallelTwo.filter((trial): trial is TrialRecord => trial !== null);
    assert.equal(twoClaims.length, 2);
    assert.equal(new Set(twoClaims.map((trial) => trial.id)).size, 2);
    assert.equal(new Set(twoClaims.map((trial) => trial.workerId)).size, 2);
    assert.ok(twoClaims.every((trial) => trial.runId === parallelTwoRun.id && trial.attempt === 1));
    assert.equal(
      (await store.getTrials(parallelTwoRun.id)).filter((trial) => trial.status === "running").length,
      2,
    );
    assert.equal(await store.claimNextTrial("pg-two-extra", 30_000), null);
    await complete(twoClaims[0]!);
    const twoReplacement = await store.claimNextTrial("pg-two-replacement", 30_000);
    assert.ok(twoReplacement);
    assert.equal(twoReplacement!.runId, parallelTwoRun.id);
    assert.ok(!twoClaims.some((trial) => trial.id === twoReplacement!.id), "a queued trial fills the freed slot");
    assert.equal(twoReplacement!.attempt, 1);
    assert.equal(
      (await store.getTrials(parallelTwoRun.id)).filter((trial) => trial.status === "running").length,
      2,
    );
    assert.equal(await store.claimNextTrial("pg-two-extra-2", 30_000), null);
    await store.cancelRun(workspace.id, parallelTwoRun.id);

    // Lease expiry retries before dispatch and fails closed after dispatch, freeing the slot.
    const retryRun = (await createRun(1)).run;
    const first = await store.claimNextTrial("pg-retry-a", 1000);
    assert.ok(first);
    assert.equal(first!.runId, retryRun.id);
    assert.equal(first!.attempt, 1);
    assert.equal(await store.claimNextTrial("pg-retry-b", 1000), null);
    assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 1);
    const requeued = (await store.getTrials(retryRun.id)).find((trial) => trial.id === first!.id)!;
    assert.equal(requeued.status, "queued");
    assert.equal(requeued.attempt, 1);
    const retried = await store.claimNextTrial("pg-retry-a", 1000);
    assert.equal(retried!.id, first!.id);
    assert.equal(retried!.attempt, 2);
    assert.equal(await store.claimNextTrial("pg-retry-b", 1000), null);
    await store.markDispatchAttempted(retried!.id, "pg-retry-a");
    assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 1);
    const failed = (await store.getTrials(retryRun.id)).find((trial) => trial.id === first!.id)!;
    assert.equal(failed.status, "error");
    assert.match(failed.error ?? "", /manual retry required/);
    assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 0);
    const next = await store.claimNextTrial("pg-retry-c", 1000);
    assert.ok(next);
    assert.notEqual(next!.id, first!.id);
    assert.equal(next!.attempt, 1);
    assert.equal(
      (await store.getTrials(retryRun.id)).filter((trial) => trial.status === "running").length,
      1,
    );
    await store.cancelRun(workspace.id, retryRun.id);

    // Cancellation clears running slots and late completion cannot overwrite cancelled trials.
    const cancelRun = (await createRun(2)).run;
    const cancelClaims = (
      await Promise.all([
        store.claimNextTrial("pg-cancel-a", 1000),
        store.claimNextTrial("pg-cancel-b", 1000),
        store.claimNextTrial("pg-cancel-c", 1000),
      ])
    ).filter((trial): trial is TrialRecord => trial !== null);
    assert.equal(cancelClaims.length, 2);
    const cancelled = await store.cancelRun(workspace.id, cancelRun.id);
    assert.equal(cancelled?.status, "cancelled");
    assert.ok((await store.getTrials(cancelRun.id)).every((trial) => trial.status === "cancelled"));
    assert.equal(await store.claimNextTrial("pg-cancel-d", 1000), null);
    const late = await store.completeTrial({
      trialId: cancelClaims[0]!.id,
      workerId: cancelClaims[0]!.workerId!,
      status: "passed",
      actual: "late",
      grades: [],
      passed: true,
      latencyMs: 1,
      costUsd: 0,
      error: null,
      completedAt: new Date().toISOString(),
    });
    assert.equal(late.trial.status, "cancelled");
    assert.equal(late.trial.actual, null);
    assert.equal(await store.expireLeases(new Date(Date.now() + 5000), 3), 0);
  } finally {
    if (pool) await pool.end().catch(() => undefined);
    if (createdDatabase) {
      assert.match(databaseName, /^spectra_concurrency_pg_[a-f0-9]{12}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});
