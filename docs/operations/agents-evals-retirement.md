# Agents and Evals retirement record

Date: 2026-12-15
Plan: [01 — Retire the legacy Agents platform and clean up the KasiTek monorepo](https://linear.app/kasitek/document/01-retire-the-legacy-agents-platform-and-clean-up-the-kasitek-monorepo-032c9cfd1c79)
Branch: `feat/shared-content-management`

This is the source cleanup record. Production teardown, data deletion, credential revocation, DNS
changes, deployment promotion and operational rollback remain separate activities requiring
explicit approval.

## Baseline and commits

- Baseline branch: `feat/shared-content-management` at `1760bea9c` after merging `main` at
  `b6111c9b8`.
- Primary checkout `main`: `b6111c9b8`, kept clean and not pushed.
- Commits on the branch:
  - `96b5a0a49` — inventory, classification and rollback boundary.
  - `0338b5e8e` — removal of in-repo Agents/Evals services, Agent UI/contracts, product agent
    routes/workers, hosting/CI manifests and workspace/lockfile entries.
  - `83dcc7546` — removal of Agents from admin reporting, diagnostics and customer operations.
  - `6e996ae13` — Growth/Agency product integration cleanup, public transport/contract cleanup,
    tests/fixtures updates, documentation and runbook updates.
  - `061d38bbc` — retirement verification record.
  - `7ebd7264a` — unused legacy UI import cleanup after lint verification.
- No production deployment, provider identity, credential, DNS record, database or customer data
  was changed while performing this cleanup.

## Classification

| Path or capability | Decision | Evidence and treatment |
| --- | --- | --- |
| `products/agents/api/` | Removed | Legacy Agents backend, schema, Restate worker, fixtures and docs. Independent Agents repository owns the platform. |
| `products/agents/web/` | Removed | Legacy Agents console, browser tests and public assets. |
| `products/agents/docs/`, `design/`, `examples/`, `evaluation-adapters/` | Removed | Belong to the independent Agents product and evaluation repository. |
| `apps/evals/` | Removed | Client prototype for the retired evaluation control plane. |
| `services/evals/` | Removed | Evaluation control plane, datasets and templates; owned outside this repository. |
| `infra/agents-runtime/` | Removed | Pinned Restate runtime and recovery scripts exclusive to in-repo Agents workers. |
| Growth agent screens, assistant surfaces, provisioning/channel/action routes and workers | Removed | Agent workspace, assistant launcher/context actions, provisioning, channel routing, comments-agent dialog, Telegram connection card/provider, contact Agent Platform activity, agent analytics/billing UI labels, operation-review SPA page and all agent-only workers. Manual Growth inbox, contacts, campaigns, content, bookings, calls, billing, analytics and public REST operations remain. |
| Growth MCP, delegated agent OAuth and internal agent execution | Removed | Removed `operations/mcp*`, `operations/internal.ts`, `read-access`, `agent-read-projection`, operation manifests, `oauth/`, internal action/execution platform and public adapter. Removed Growth agent OAuth proxy/vercel routes and `@modelcontextprotocol/sdk`. Kept Growth public REST `/v1` and operation handlers used by Content Studio and Developer API keys, without agent transports. |
| Growth developer web surfaces | Narrowed | Removed `/developers/mcp`, `/oauth/consent`, `/operations/reviews/:id`, MCP nav/resource links, OAuth consent component and operation-review route. Kept Developers API keys, REST reference, CLI and resources. |
| Agency agent capabilities and execution | Removed | Removed agent/execution/capability controllers and manifests, client Assistant screen/route, conversations controller and client-portal conversation endpoints, dashboard active-agent/conversation fields, and agent capability billing checks. Preserved client switching, deliverables, internal notes, review, permissions, leads, portal and content workflows. |
| Admin Agents reporting and customer operations | Removed Agents source | Removed Agents report source, diagnostic source, customer-operation actions (`task.cancel`, `ingress.retry`) and Agents relationship links. Growth and Agency reporting plus shared Analytics/Billing contracts remain. |
| `packages/contracts/` agent contracts | Removed | Deleted Growth/Agency agent provisioning, gateway, channel, runtime, memory, product capability and channel-admin contracts. Shared billing, analytics, operations and public Growth operation contracts remain. |
| `packages/server-support/` agents reporting helpers | Narrowed | Admin customer/diagnostic/reporting helpers are limited to Growth/Agency. Generic shared helpers remain. |
| `packages/ui/` agent/assistant surfaces | Removed | Removed agent state/model components, agent CSS and assistant panel exports. Shared generic controls, theme, appearance and content studio remain. |
| `services/analytics/` | Retained | Generic ingestion, storage, reporting and registry remain. Historical agents event schemas, metrics and additive migrations remain as retained historical/shared-platform data; no in-repo Agents producer remains. |
| `services/billing/` | Retained | Financial system of record and generic catalog remain. Legacy Agents plans/features/meters remain in the shared catalog as historical data; no in-repo Agents service consumes them. |
| `services/channels/` | Retained | Required by Growth and Agency publishing and connections. |
| `services/operations/` | Retained | Independent Labs operations service; source labels for historical snapshots remain compatible while admin reporting/customer surfaces no longer query Agents. |
| `infra/identity-ory/` | Retained | Shared Ory identity stack used by Growth and Agency. Keycloak purge already merged. |
| `apps/admin-site/` | Narrowed | Removes Agents reporting/diagnostics/customer links and env configuration. Retains Growth commercial operations, Agency administration, Growth/Agency reporting and Analytics diagnostics. |
| `apps/product-lab/` | Narrowed | Growth and Agency marketing prototype retained; Agents shell, routes, nav and catalog/tooling links removed. |
| `apps/labs-site/` | Narrowed | Retained public website and product positioning; removed retired Agents website widget component/config/env and updated marketing demo Playwright paths. Public Agents marketing page remains product positioning for Plan 02 review. |

## Build, CI and deployment inventory

- Workspace members removed from `pnpm-workspace.yaml`: `products/agents/api`,
  `products/agents/web`, `apps/evals`, `services/evals`; current workspace has 19 packages.
- Root scripts and filters removed: Agents/Evals dev/build/test/migrate/release-gate scripts, Agents
  boundary check and local Agents stack launcher/dev profile.
- CI workflows removed: `.github/workflows/agents.yml`,
  `.github/workflows/agent-platform-ui.yml`. Surviving workflows select only surviving products.
- Deployment manifests updated: `scripts/hosting/deployment-images.mjs`,
  `deployment-frontends.mjs`, `select-*`, `vercel-output.mjs` and tests,
  `infra/railway/watch-paths.json`, `infra/staging-web/*`, `.github/workflows/deploy-frontends.yml`,
  `scripts/check-railway-watch-paths.mjs`, `scripts/reporting-dev.mjs` and
  `scripts/customer-operations-smoke.mjs`. Growth frontend proxies `/api` and `/v1`; MCP/OAuth
  discovery and retired agent paths are no longer forwarded or rewritten.
- Package/workspace lockfile entries were refreshed; `@modelcontextprotocol/sdk` was removed from
  Growth API dependencies. No Agents/Evals workspace entries remain in `pnpm-lock.yaml`.

## Retained intentional references

These references are retained deliberately and do not represent active legacy integrations:

- **Analytics history:** `services/analytics/contracts/events/agent/*`,
  `metrics/domains/agents/*`, historical migrations and source-service enum entries preserve
  historical analytics contracts/data. Admin reporting no longer queries an Agents source.
- **Billing history:** `services/billing` and `packages/contracts` retain the `agents` product key
  and legacy Agents plan/feature/meter catalog rows as shared billing data. Growth's fallback
  capability/meter metadata retains compatibility keys; no current Growth/Agency guard or UI uses
  an Agents feature.
- **Operations history:** `packages/contracts/src/operations.ts`, `services/operations` and shared
  operations helpers still accept the historical `agents` source label for old incidents/audits.
  Admin reporting diagnostics and customer operations no longer route to an Agents service.
- **Historical database receipts:** Growth database columns and metadata keys such as
  `agentReviewRevision`, `_kasitek_agent_*` and operation review rows remain for receipt replay,
  reconciliation and historical evidence. No schema-dropping migration was added.
- **Public Growth REST operations:** `products/growth/api/src/operations/` remains for the
  Growth public REST API and Content Studio `/v1/operations`; MCP, delegated OAuth, internal
  agent manifests and agent capability execution were removed.
- **Synthetic test fixture:** `products/growth/web/e2e/fixtures/growth-fixture-api.mjs` is the
  renamed shared synthetic Growth API fixture for surviving migration/inbox/performance tests.
- **Public marketing positioning:** `apps/labs-site` still contains the public Agents marketing
  product page as product positioning; the in-repo Agents widget/configuration and console links
  were removed. Plan 02 owns the next shared frontend/Lab/demo architecture pass.
- **Superseded documentation:** Growth internal/public agent docs retained for historical evidence
  carry a superseded banner or retired notice. Archived plans under `docs/archive`, `plans/` and
  historical design prompts may still mention old paths; they are not live guidance.

## Verification evidence

Verified locally on `feat/shared-content-management` at `6e996ae13` (plus docs-only follow-up):

- `pnpm install --lockfile-only` and `pnpm install --frozen-lockfile` — passed; 19 workspace
  projects, lockfile up to date.
- `pnpm build:shared` — passed (contracts, server-support, channel-providers, ui).
- `pnpm typecheck:all` — passed across all workspaces.
- `pnpm verify:boundaries` — passed for 1,551 source/script files.
- `pnpm test:shared` — server-support 61 tests (58 passed, 3 database-gated skipped),
  channel-providers 6 passed, ui 15 passed; 0 failures.
- `pnpm --filter @kasitek/growth-core test` — 211 tests, 128 passed, 83 database-gated skipped,
  0 failures. Focused route census (`322` registered routes), principal, operations and delivery
  media tests passed. Contract/OpenAPI checks passed (`contracts:check`, `openapi:check`).
- `pnpm --filter @kasitek/agency-tenants test` — 38 tests, 17 passed, 21 database-gated skipped,
  0 failures. Agency route fixture matches 125 routes.
- Growth web: `pnpm --filter client build` passed; `pnpm --filter client test:frontend` 37/37
  passed; canonical route check passed for the 48-route map; `workspace-bootstrap` passed 5/5;
  `pnpm --filter client lint` passed after unused-import cleanup (`7ebd7264a`).
- Product Lab: `pnpm --filter @kasitek/product-lab test` 12/12 passed; build passed;
  `pnpm --filter @kasitek/product-lab test:e2e` passed 13/13 Playwright journeys covering Growth
  manual campaign/content/recovery, Agency two-client isolation and sign-off, role restrictions,
  scoped reload/reset, disconnected provider recovery and phone/tablet layouts. The synthetic
  fixture is local-only with no legacy network requests or missing modules.
- Lint: `pnpm --filter tenant-portal lint` and `pnpm --filter labs lint` passed; Admin lint reports
  one pre-existing `@next/next/no-html-link-for-pages` error in the untouched
  `apps/admin-site/src/app/(auth)/login/page.tsx` (29 problems, 1 error; unchanged by Plan 01).
- Other checks: `pnpm --filter @kasitek/growth-core build`,
  `pnpm --filter @kasitek/agency-tenants build`, `pnpm --filter tenant-portal build`,
  `pnpm --filter client build`, Admin build, Labs build, `pnpm --filter labs test`,
  `node scripts/check-railway-watch-paths.mjs`, `node --test scripts/hosting/*.test.mjs
  scripts/reporting-dev.test.mjs` (13/13), `git diff --check` — all passed.
- Reference scan: no removed Agents/Evals package/path references remain in active source,
  manifests, workflows or scripts. Remaining references are the intentional retained categories
  above and historical/superseded documentation.
- Source revert rehearsal: a clean detached worktree at baseline `1760bea9c` ran
  `pnpm install --frozen-lockfile && pnpm build:shared` successfully; the temporary worktree was
  removed afterward. No customer data or database was touched. This proves the pre-retirement
  shared source build can be restored by reverting the retirement commits.

## Exclusions, skipped verification and owner review

- Database-backed integration suites skipped without configured disposable database URLs
  (Growth 83, Agency 21, server-support 3); live provider and production staging/browser journeys
  were not run. Local Product Lab Playwright journeys (13/13) and frontend/build tests passed.
  Admin lint retains one pre-existing login-page lint error outside Plan 01 changes.
- Production decommissioning remains outside this source change: no live services were stopped,
  no credentials/OAuth connections were revoked, no DNS changed, and no data was deleted.
  Existing accepted or queued work on legacy deployments must be drained, transferred or retired
  under a separately approved operational decommissioning plan.
- Owner review of the remaining gaps before scheduling any production integration or cutover is
  still required. Future standalone Agents integration remains explicitly deferred; no adapters
  or new integration contracts were added.

## Separate decommissioning boundary

The following work is not completed by this source cleanup and requires explicit operational
approval and resource-level evidence:

- Confirm serving API/worker/UI/channel/widget inventory, outstanding work, customer impact, data
  retention, backups and restore evidence.
- Agree cutover, fallback, drain and monitoring windows; verify replacement or intentional
  retirement for every active consumer before stopping services.
- Obtain separate approval for infrastructure teardown, credential revocation, DNS changes or
  database removal. Never delete independent source repositories or customer data from this
  source change.

## Release record decisions

- **Documentation:** repository map, README, architecture, AGENTS guidance, Growth/Agency/Admin
  feature maps and runbooks updated; obsolete agent docs marked superseded; historical plans and
  receipts preserved.
- **Analytics and logs:** no new telemetry or logging is introduced. Agents OAuth recovery export
  was removed; historical analytics schemas/metrics remain compatible; admin reporting no longer
  queries Agents sources. Operations diagnostics retain only Growth/Agency/Analytics observations.
- **Release identity:** local commits on `feat/shared-content-management`; no push, tag, hosted
  production release or deployment identity change was made.
- **Validation:** commands and results above; skipped DB-gated suites and separate operational
  verification are stated explicitly.
- **Rollout/rollback:** source-only cleanup. Revert the retirement commits to restore the prior
  source; `1760bea9c` shared build rehearsal passed with no data migration. Production rollback and
  teardown remain separate operational decisions using retained artifacts/configuration.

## Addendum — Plan 02 Lab split (supersedes Product Lab paths above)

The combined `apps/product-lab/` has been split into separate applications
under Plan 02: `apps/growth-lab/` (port 3020) and `apps/agency-lab/`
(port 3022), each root-mounted with browser-scoped simulation storage. The
verification commands above that reference `@kasitek/product-lab` are
historical for the retirement state; use `@kasitek/growth-lab` and
`@kasitek/agency-lab` for current Lab builds and tests.
