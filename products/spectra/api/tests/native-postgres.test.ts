import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import type {
  AdmissionResult,
  CanonicalTask,
  ExecutionRecheck,
  PinnedResources,
  ReadinessResult,
  SkippedTaskRecord,
  SuiteRequirement,
} from "../src/types.js";

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = !baseDatabaseUrl;

function databaseUrlFor(base: string, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

const REQUIREMENTS: SuiteRequirement[] = [
  {
    id: "policy-kb",
    kind: "knowledge",
    label: "Policy knowledge",
    criteria: { knowledgeBaseId: "kb-policy", requiredIndexVersion: 2 },
  },
  {
    id: "tool-evidence",
    kind: "evidence_capability",
    label: "Tool call evidence",
    criteria: { capability: "tool_calls" },
  },
  {
    id: "missing-tool",
    kind: "tool",
    label: "Missing tool",
    criteria: { toolId: "tool-missing" },
  },
];

const TASKS: CanonicalTask[] = [
  {
    id: "ready-task",
    title: "Ready task",
    description: "Multi-turn task with an evidence-backed first grader.",
    tags: ["support", "policy"],
    turns: [
      { content: "What is the refund policy?" },
      { content: "Apply it to order A-1.", approvalPolicy: "ask" },
    ],
    graders: [
      { type: "text", op: "exact", value: "done", caseSensitive: false, label: "final answer" },
      { type: "tool_calls", op: "must_call", name: "lookup_account", requireSuccess: true, label: "lookup" },
    ],
    requirementIds: ["policy-kb", "tool-evidence"],
    referenceSolution: { finalOutput: "done" },
  },
  {
    id: "blocked-task",
    title: "Blocked task",
    turns: [{ content: "Use the missing tool." }],
    graders: [{ type: "text", op: "contains", value: "done", label: "contains done" }],
    requirementIds: ["missing-tool", "tool-evidence"],
  },
];

const UPDATED_TASKS: CanonicalTask[] = [
  {
    ...TASKS[0]!,
    graders: [
      ...TASKS[0]!.graders,
      { type: "transcript_limits", maxTurns: 4, maxCostUsd: 1, label: "execution budget" },
    ],
  },
  TASKS[1]!,
];

const UPDATED_REQUIREMENTS: SuiteRequirement[] = [
  ...REQUIREMENTS,
  {
    id: "refund-approval",
    kind: "approval_policy",
    label: "Refund approval",
    criteria: { toolName: "refund_order", action: "ask" },
  },
];

test("native schema migration and PostgresSpectraStore canonical requirements, admission and coverage roundtrip", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_native_pg_${randomBytes(6).toString("hex")}`;
  let createdDatabase = false;
  let pool: Pool | null = null;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    createdDatabase = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName) });
    await runMigrations(pool, schemaDirectory);
    // Migrations are idempotent, including the additive native-evaluation columns.
    await runMigrations(pool, schemaDirectory);

    const columnRows = (
      await pool.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
        `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'spectra'
           AND (
             (table_name = 'suites' AND column_name IN ('requirements', 'tasks')) OR
             (table_name = 'runs' AND column_name IN (
               'requested_task_ids', 'executed_task_ids', 'skipped_tasks', 'coverage',
               'admission', 'execution_recheck', 'pinned_resources'
             )) OR
             (table_name = 'trials' AND column_name IN ('error_kind', 'setup_error'))
           )
         ORDER BY table_name, column_name`,
      )
    ).rows;
    const columns = new Map(columnRows.map((row) => [`${row.table_name}.${row.column_name}`, row]));
    assert.equal(columns.size, 11);
    for (const name of ["suites.requirements", "suites.tasks"]) {
      const column = columns.get(name)!;
      assert.equal(column.data_type, "jsonb");
      assert.equal(column.is_nullable, "NO");
      assert.match(column.column_default ?? "", /'\[\]'::jsonb/);
    }
    for (const name of [
      "runs.requested_task_ids",
      "runs.executed_task_ids",
      "runs.skipped_tasks",
      "runs.coverage",
      "runs.admission",
      "runs.execution_recheck",
      "runs.pinned_resources",
      "trials.setup_error",
    ]) {
      const column = columns.get(name)!;
      assert.equal(column.data_type, "jsonb", name);
      assert.equal(column.is_nullable, "YES", name);
    }
    const errorKindColumn = columns.get("trials.error_kind")!;
    assert.equal(errorKindColumn.data_type, "text");
    assert.equal(errorKindColumn.is_nullable, "YES");

    const migrationRow = (
      await pool.query<{ filename: string }>(
        "SELECT filename FROM spectra.schema_migrations WHERE filename = '009_native_evaluations.sql'",
      )
    ).rows[0];
    assert.equal(migrationRow?.filename, "009_native_evaluations.sql");

    const store = new PostgresSpectraStore(pool);
    const account = await store.ensureAccount({
      issuer: "https://issuer.native-pg.test",
      subject: "native-pg-owner",
      email: "native-pg-owner@example.com",
      displayName: "Native PG Owner",
    });
    const workspace = await store.ensurePersonalWorkspace(account.id);

    // Canonical suite create/read/update roundtrip.
    const createdSuite = await store.createSuite({
      workspaceId: workspace.id,
      name: "Canonical native suite",
      description: "Requirements and tasks roundtrip",
      cases: [],
      requirements: REQUIREMENTS,
      tasks: TASKS,
      createdBy: account.id,
    });
    assert.equal(createdSuite.version, 1);
    assert.deepEqual(createdSuite.requirements, REQUIREMENTS);
    assert.deepEqual(createdSuite.tasks, TASKS);

    const fetchedSuite = await store.getSuite(workspace.id, createdSuite.id);
    assert.ok(fetchedSuite);
    assert.deepEqual(fetchedSuite.requirements, REQUIREMENTS);
    assert.deepEqual(fetchedSuite.tasks, TASKS);

    const updatedSuite = await store.updateSuite(workspace.id, createdSuite.id, {
      requirements: UPDATED_REQUIREMENTS,
      tasks: UPDATED_TASKS,
    });
    assert.ok(updatedSuite);
    assert.equal(updatedSuite.version, 2);
    assert.deepEqual(updatedSuite.requirements, UPDATED_REQUIREMENTS);
    assert.deepEqual(updatedSuite.tasks, UPDATED_TASKS);

    const renamedSuite = await store.updateSuite(workspace.id, createdSuite.id, { name: "Renamed native suite" });
    assert.ok(renamedSuite);
    assert.equal(renamedSuite.version, 2, "name-only update does not bump the suite content version");

    const rereadSuite = await store.getSuite(workspace.id, createdSuite.id);
    assert.ok(rereadSuite);
    assert.equal(rereadSuite.name, "Renamed native suite");
    assert.deepEqual(rereadSuite.requirements, UPDATED_REQUIREMENTS);
    assert.deepEqual(rereadSuite.tasks, UPDATED_TASKS);
    const rawSuite = (
      await pool.query<{ requirements: unknown; tasks: unknown }>(
        "SELECT requirements, tasks FROM spectra.suites WHERE workspace_id = $1 AND id = $2",
        [workspace.id, createdSuite.id],
      )
    ).rows[0]!;
    assert.deepEqual(rawSuite.requirements, UPDATED_REQUIREMENTS);
    assert.deepEqual(rawSuite.tasks, UPDATED_TASKS);

    // Legacy suites remain readable: raw base columns get JSON defaults and map
    // back to canonical tasks derived from their cases.
    const legacyCase = {
      id: "legacy-case",
      title: "Legacy case",
      input: "Legacy input",
      expected: "Legacy done",
      grader: { type: "contains" as const, value: "Legacy", ignoreCase: false },
    };
    const legacySuiteId = randomUUID();
    await pool.query(
      "INSERT INTO spectra.suites (id, workspace_id, name, cases) VALUES ($1, $2, $3, $4::jsonb)",
      [legacySuiteId, workspace.id, "Raw legacy suite", JSON.stringify([legacyCase])],
    );
    const legacySuite = await store.getSuite(workspace.id, legacySuiteId);
    assert.ok(legacySuite);
    assert.deepEqual(legacySuite.requirements, []);
    assert.equal(legacySuite.tasks.length, 1);
    assert.equal(legacySuite.tasks[0]!.id, "legacy-case");
    assert.deepEqual(legacySuite.tasks[0]!.graders[0], {
      label: "legacy-case:contains",
      type: "text",
      op: "contains",
      value: "Legacy",
      caseSensitive: true,
    });

    const target = await store.createTarget({
      workspaceId: workspace.id,
      name: "Fixture target",
      kind: "fixture",
      config: { variant: "good" },
      createdBy: account.id,
    });

    const deployment = {
      connectionId: "connection-native-pg",
      agentId: "agent-native-pg",
      versionId: "version-native-pg",
      deploymentId: "deployment-native-pg",
      agentName: "Native PG Agent",
      agentVersion: 3,
    };
    const skippedTasks: SkippedTaskRecord[] = [
      {
        taskId: "blocked-task",
        title: "Blocked task",
        status: "blocked",
        reasons: [
          {
            code: "REQUIREMENT_MISSING",
            message: "Missing tool tool-missing",
            requirementId: "missing-tool",
            kind: "tool",
          },
        ],
      },
    ];
    const readiness: ReadinessResult = {
      suiteId: createdSuite.id,
      suiteVersion: 2,
      targetId: target.id,
      deployment,
      status: "blocked",
      requirements: [
        {
          requirementId: "policy-kb",
          kind: "knowledge",
          label: "Policy knowledge",
          status: "ready",
          reason: "Knowledge base index matches",
          taskIds: ["ready-task"],
          observed: { knowledgeBaseId: "kb-policy", activeIndexVersion: 2 },
        },
        {
          requirementId: "tool-evidence",
          kind: "evidence_capability",
          label: "Tool call evidence",
          status: "ready",
          reason: "Tool call evidence is available",
          taskIds: ["ready-task", "blocked-task"],
        },
        {
          requirementId: "missing-tool",
          kind: "tool",
          label: "Missing tool",
          status: "missing",
          reason: "Tool tool-missing is not bound to the deployment",
          taskIds: ["blocked-task"],
        },
      ],
      tasks: [
        {
          taskId: "ready-task",
          title: "Ready task",
          status: "ready",
          requirementIds: ["policy-kb", "tool-evidence"],
          blockers: [],
        },
        {
          taskId: "blocked-task",
          title: "Blocked task",
          status: "blocked",
          requirementIds: ["missing-tool", "tool-evidence"],
          blockers: [
            {
              code: "REQUIREMENT_MISSING",
              message: "Missing tool tool-missing",
              requirementId: "missing-tool",
              kind: "tool",
            },
          ],
        },
      ],
      eligibleTaskIds: ["ready-task"],
      blockedTaskIds: ["blocked-task"],
      blockers: [
        {
          code: "REQUIREMENT_MISSING",
          message: "Missing tool tool-missing",
          taskIds: ["blocked-task"],
          requirementId: "missing-tool",
          kind: "tool",
        },
      ],
      warnings: [],
      observedAt: "2026-12-30T12:00:00.000Z",
      unverified: [],
    };
    const admission: AdmissionResult = {
      admitted: true,
      readiness,
      originalTaskIds: ["ready-task", "blocked-task"],
      executedTaskIds: ["ready-task"],
      skippedTasks,
      blockers: readiness.blockers,
    };
    const coverage = {
      selected: 2,
      executed: 1,
      skipped: 1,
      complete: false,
      skippedTaskIds: ["blocked-task"],
    };
    const pinnedResources: PinnedResources = {
      deployment,
      resources: {
        tools: [{ toolId: "tool-missing", name: "missing_tool" }],
        knowledge: [{ knowledgeBaseId: "kb-policy", activeIndexVersion: 2 }],
      },
      observedAt: "2026-12-30T12:00:00.000Z",
      limitations: ["Tool detail verified from deployment inspection"],
    };

    const runInput = {
      workspaceId: workspace.id,
      suiteId: createdSuite.id,
      targetId: target.id,
      idempotencyKey: "native-pg-run-1",
      createdBy: account.id,
      createdByEmail: account.email,
      createdByName: account.displayName,
      requestedTaskIds: ["ready-task", "blocked-task"],
      executedTaskIds: ["ready-task"],
      skippedTasks,
      coverage,
      admission,
      pinnedResources,
    };
    const createdRun = await store.createRun(runInput);
    assert.equal(createdRun.created, true);
    const run = createdRun.run;
    assert.deepEqual(run.requestedTaskIds, runInput.requestedTaskIds);
    assert.deepEqual(run.executedTaskIds, runInput.executedTaskIds);
    assert.deepEqual(run.skippedTasks, skippedTasks);
    assert.deepEqual(run.coverage, coverage);
    assert.deepEqual(run.admission, admission);
    assert.deepEqual(run.pinnedResources, pinnedResources);
    assert.equal(run.totalCases, 1);
    assert.equal(run.reservedCases, 1);
    assert.deepEqual(run.suiteSnapshot.requirements, UPDATED_REQUIREMENTS);
    assert.deepEqual(run.suiteSnapshot.tasks, UPDATED_TASKS);

    const duplicateRun = await store.createRun(runInput);
    assert.equal(duplicateRun.created, false);
    assert.equal(duplicateRun.run.id, run.id);
    assert.deepEqual(duplicateRun.run.admission, admission);
    assert.deepEqual(duplicateRun.run.coverage, coverage);

    const byId = await store.getRun(workspace.id, run.id);
    assert.deepEqual(byId?.admission, admission);
    assert.deepEqual(byId?.coverage, coverage);
    assert.deepEqual(byId?.pinnedResources, pinnedResources);
    const byIdempotency = await store.getRunByIdempotencyKey(workspace.id, "native-pg-run-1");
    assert.equal(byIdempotency?.id, run.id);
    assert.deepEqual(byIdempotency?.skippedTasks, skippedTasks);
    const globalById = await store.getRunById(run.id);
    assert.deepEqual(globalById?.requestedTaskIds, runInput.requestedTaskIds);
    const listed = await store.listRuns(workspace.id, 10);
    assert.equal(listed.length, 1);
    assert.deepEqual(listed[0]!.admission, admission);

    const rawRun = (
      await pool.query<Record<string, unknown>>(
        `SELECT requested_task_ids, executed_task_ids, skipped_tasks, coverage, admission, pinned_resources
         FROM spectra.runs WHERE workspace_id = $1 AND id = $2`,
        [workspace.id, run.id],
      )
    ).rows[0]!;
    assert.deepEqual(rawRun.requested_task_ids, runInput.requestedTaskIds);
    assert.deepEqual(rawRun.executed_task_ids, runInput.executedTaskIds);
    assert.deepEqual(rawRun.skipped_tasks, skippedTasks);
    assert.deepEqual(rawRun.coverage, coverage);
    assert.deepEqual(rawRun.admission, admission);
    assert.deepEqual(rawRun.pinned_resources, pinnedResources);

    // Only the executed canonical task becomes a trial, retaining task identity
    // and the compatibility projection from its first grader.
    const trials = await store.getTrials(run.id);
    assert.equal(trials.length, 1);
    const trial = trials[0]!;
    assert.equal(trial.taskId, "ready-task");
    assert.equal(trial.caseId, "ready-task");
    assert.equal(trial.caseTitle, "Ready task");
    assert.equal(trial.input, "What is the refund policy?");
    assert.equal(trial.expected, "done");
    assert.deepEqual(trial.grader, { type: "equals", ignoreCase: true });

    const recheck: ExecutionRecheck = {
      checkedAt: "2026-12-30T12:01:00.000Z",
      status: "changed",
      reasons: [{ code: "DEPLOYMENT_CHANGED", message: "Deployment moved to a new version" }],
      deployment: { ...deployment, versionId: "version-native-pg-2" },
      resources: { knowledge: [{ knowledgeBaseId: "kb-policy", activeIndexVersion: 3 }] },
    };
    const rechecked = await store.setRunExecutionRecheck(workspace.id, run.id, recheck);
    assert.deepEqual(rechecked?.executionRecheck, recheck);
    const rereadRecheck = await store.getRun(workspace.id, run.id);
    assert.deepEqual(rereadRecheck?.executionRecheck, recheck);
    const events = await store.listEvents(run.id, 0);
    assert.ok(events.some((event) => event.type === "run.execution_recheck"));

    const claimed = await store.claimNextTrial("native-pg-worker", 5_000);
    assert.ok(claimed);
    assert.equal(claimed.id, trial.id);
    const setupError = {
      code: "AGENT_SERVER_UNAVAILABLE",
      message: "Agent server health check failed before trial start",
      retryable: true,
    };
    const completed = await store.completeTrial({
      trialId: claimed.id,
      workerId: "native-pg-worker",
      status: "error",
      actual: null,
      grades: [],
      passed: false,
      latencyMs: 12,
      costUsd: 0,
      error: "setup failed",
      completedAt: "2026-12-30T12:02:00.000Z",
      errorKind: "setup",
      setupError,
    });
    assert.equal(completed.trial.errorKind, "setup");
    assert.deepEqual(completed.trial.setupError, setupError);
    // Recomputation after trial completion preserves admission, coverage and recheck evidence.
    assert.deepEqual(completed.run.admission, admission);
    assert.deepEqual(completed.run.coverage, coverage);
    assert.deepEqual(completed.run.executionRecheck, recheck);
    assert.equal(completed.run.status, "failed");

    const rawTrial = (
      await pool.query<{ error_kind: string; setup_error: unknown }>(
        "SELECT error_kind, setup_error FROM spectra.trials WHERE id = $1",
        [trial.id],
      )
    ).rows[0]!;
    assert.equal(rawTrial.error_kind, "setup");
    assert.deepEqual(rawTrial.setup_error, setupError);
  } finally {
    if (pool) await pool.end().catch(() => undefined);
    if (createdDatabase) {
      assert.match(databaseName, /^spectra_native_pg_[a-f0-9]{12}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});
