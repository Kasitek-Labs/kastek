# Spectra API

Fastify API and worker for Spectra evaluations. This service owns workspaces, targets, suites, runs, trial results, readiness/admission records and evidence export.

## Native Agent Server evaluations

Native evaluations target the existing `kind: "nexus"` target (`connectionId`, `agentId`, pinned `versionId` and `deploymentId`). Non-native target kinds (`fixture`, `http-json`, `codex`, `opencode`) keep their existing behavior.

Key endpoints:

- `GET /api/workspaces/:workspaceId/targets/:targetId/resources` inspects the pinned deployment read-only through Agent Server GET endpoints. Secrets and tool config secrets are never returned.
- `POST /api/workspaces/:workspaceId/suites/:suiteId/readiness` evaluates a saved suite against a target deployment (`{ targetId, taskIds? }`).
- `POST /api/workspaces/:workspaceId/suites/readiness` evaluates an unsaved draft (`{ targetId, suite: { requirements, tasks, cases? }, taskIds? }`).
- `POST /api/workspaces/:workspaceId/runs` runs server-side readiness/admission for native suites with requirements or canonical multi-turn/multi-grader tasks. Blocked submissions return `409` with `{ error: { code, message, readiness, blockers } }`. Pass `allowPartial: true` to queue only eligible tasks; skipped tasks are recorded in `skippedTasks`/`coverage` and excluded from scoring.

Suites persist canonical `requirements` and `tasks` alongside a derived legacy `cases` view. Existing `cases`-only suites convert explicitly on read/write without losing grader type/value/ignoreCase settings. Suite revisions include canonical fields.

Runs pin suite revision, canonical tasks/requirements, deployment identity and inspected resources. Before invoking an agent on a queued native trial, the worker rechecks readiness against the pinned deployment/resources; changed or unavailable resources fail the trial with `errorKind: "setup"` and `setupError.code` of `readiness_changed` or `readiness_blocked`, without creating a session or sending messages.

Trial results retain the full canonical evals trial evidence and expose per-grader `grades` with status, score, type, label, weight, hard gate, required flag, evidence and blockers. Required graders whose prerequisites are unavailable fail with an explicit blocker rather than passing.

## Schema migration

Apply the additive migration:

```sql
-- schema/009_native_evaluations.sql
```

It adds `suites.requirements`, `suites.tasks`, run coverage/admission/recheck/pinned-resource columns and trial `error_kind`/`setup_error`. No destructive data rewrite is performed; existing suites and run snapshots remain readable. The memory store mirrors the same fields.

## Development

```sh
pnpm typecheck
pnpm test
# focused:
pnpm exec tsx --test tests/native-evaluations.test.ts tests/nexus-target.test.ts tests/api.test.ts
```

## Limitations

- Readiness is metadata-based. Agent Server does not expose per-collection content revisions or tool binding `grants`/`policy` columns; those checks are reported `unverified` unless pinned metadata supplies them.
- Native Agent Server capability negotiation does not advertise judge or outcome-state evidence; mandatory graders requiring them return explicit blockers.
- Legacy single-turn, no-requirement Nexus suites keep queue-then-fail behavior for compatibility; canonical suites with requirements or multi-turn/multi-grader tasks enforce submission admission and worker-start recheck.
- Text grader `trim` is supported by the installed evals runtime/types but not accepted by its JSON schema; API canonical validation follows the schema and legacy conversion does not emit `trim`.

## Evaluation resources

Native evaluations use the selected agent deployment's configured tools and knowledge, including service sandbox accounts and test data. Spectra does not provision or bind local task fixture environments. Imported tasks containing those settings are rejected explicitly. Cross-server resource mapping is deferred.

## Job concurrency

Run submission accepts `concurrency`, an integer from 1 to 50, defaulting to 4.
Each run persists its limit. Claims serialize on the run row before counting active
trials, so the limit applies across worker processes and private-runner claims.
The workspace active-job limit remains independent.

`SPECTRA_WORKER_CAPACITY` controls parallel execution slots per embedded or standalone
worker process. It defaults to 4 and accepts integers from 1 to 64. Actual execution
concurrency is bounded by available worker slots and the job limit.

Apply `schema/011_run_concurrency.sql` through the migration command before starting
the updated API and workers. It gives existing jobs concurrency 1. New submissions
default to 4. Stop old workers during rollout so their claims cannot bypass the
new limit. Roll back by stopping the new processes and restoring the previous
application version. The additive column can remain in place.
