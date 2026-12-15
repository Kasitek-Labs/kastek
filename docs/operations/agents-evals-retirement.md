# Agents and Evals retirement record

Date: 2026-12-15
Plan: [01 — Retire the legacy Agents platform and clean up the KasiTek monorepo](https://linear.app/kasitek/document/01-retire-the-legacy-agents-platform-and-clean-up-the-kasitek-monorepo-032c9cfd1c79)

This is the source cleanup record. Production teardown, data deletion, credential revocation, DNS
changes and deployment rollback remain separate operational work requiring explicit approval.

## Baseline

- Working branch: `feat/shared-content-management` at `1760bea9c` after merging `main` at
  `b6111c9b8`.
- Primary checkout `main`: clean, `b6111c9b8`.
- Supporting worktrees: `kastek-marketing-suite` on `feat/shared-content-management`, and the
  separate `/tmp/opencode/kastek-main` worktree left untouched.
- No production deployment or provider identity was changed while recording this inventory.
- Deployed Railway/Coolify/Vercel identities are represented by the repository manifests below.
  Live environment inspection and decommissioning approval are out of scope for this change.

## Classification

| Path or capability | Decision | Evidence and treatment |
| --- | --- | --- |
| `products/agents/api/` | Remove | Legacy Agents backend, schema, Restate worker and fixtures. Independent Agents repository owns the platform. |
| `products/agents/web/` | Remove | Legacy Agents console and browser tests. Remove navigation links and client configuration. |
| `products/agents/docs/`, `design/`, `examples/`, `evaluation-adapters/` | Remove | Belong to the independent Agents product and evaluation repository. |
| `apps/evals/` | Remove | Client prototype for the retired evaluation control plane. |
| `services/evals/` | Remove | Evaluation control plane, datasets and templates; independent evaluation repository owns this capability. |
| `infra/agents-runtime/` | Remove | Pinned Restate runtime and recovery scripts exclusive to in-repo Agents workers. |
| Growth agent screens and API routes | Remove | Agent workspace, provisioning, channel routing, action/tool routes, assistant channel links, MCP/operations bindings and agent-only workers. Preserve manual Growth marketing, inbox, booking, contacts, billing, analytics and reporting. |
| Agency agent capabilities and execution | Remove | Agent execution routes, capability manifests, workspace metadata and client agent screen. Preserve client switching, deliverables, internal notes, review, and permissions. |
| Admin Agents reporting and customer navigation | Remove Agents source | Keep Growth/Agency reporting and shared Analytics/Billing generic contracts. Remove Agents-source routing and execution mapping where it depends on retired Agents APIs. |
| `packages/contracts/` agent contracts | Remove | Growth/Agency agent provisioning, gateway, channels, resources, runtime, memory and agency-agent contracts have no surviving consumer. |
| `packages/server-support/` agents reporting helpers | Remove | Admin reporting contracts that enumerate retired Agents sources are narrowed to surviving products. Generic shared helpers remain. |
| `packages/ui/` agent and assistant surfaces | Remove | Agent state/model components and shared agent assistant panels are legacy-only. Shared generic controls, theme, appearance and content studio remain. |
| `services/analytics/` | Retain | Generic ingestion, storage, reporting and event contract registry remain for surviving products; no in-repo Agents producer remains. |
| `services/billing/` | Retain | Financial system of record and generic catalog remain. Agents plans/features remain billing catalog data, not an Agents runtime dependency. |
| `services/channels/` | Retain | Required by Growth and Agency publishing and connections. |
| `services/operations/` | Retain | Independent Labs operations service; remove Agents source assumptions in admin reporting where required. |
| `infra/identity-ory/` | Retain | Shared Ory identity stack used by Growth and Agency. Keycloak purge already merged. |
| `apps/product-lab/` | Narrow | Keep Growth and Agency marketing prototype; remove the retired Agents product shell and links. |
| `apps/labs-site/` | Narrow | Keep the public site and product positioning, but remove links/widgets that depend on the retired in-repo Agents console. |

## Build, CI and deployment inventory

- Workspace members removed from `pnpm-workspace.yaml`: `products/agents/api`,
  `products/agents/web`, `apps/evals`, `services/evals`.
- Root scripts and filters removed: Agents dev/build/test scripts, Evals dev/build/start/migrate/test
  scripts, release-gate script and Agents boundary check.
- CI workflows removed: `.github/workflows/agents.yml`,
  `.github/workflows/agent-platform-ui.yml`. Surviving workflows no longer select Agents or Evals.
- Deployment manifests updated: `scripts/hosting/deployment-images.mjs` (remove `agents-api` and
  `restate` groups and Agents staging watch path), `deployment-frontends.mjs` and
  `vercel-output.mjs` (remove Agents frontend), `infra/railway/watch-paths.json` (remove Agents
  API/worker/runtime watchers and Agents database image-only service), `infra/staging-web` (remove
  Agents static output), and `.github/workflows/deploy-frontends.yml` (remove Agents project env
  and input option).
- Root scripts removed: `local-stack.mjs` Agents stack and `local-dev` Agents startup are removed;
  remaining local startup covers surviving products. `check-railway-watch-paths.mjs` verifies only
  surviving service paths.

## Data and operational boundary

- No database schema is dropped by this source change. Existing production tables and receipts
  remain untouched until a separately approved decommissioning.
- Growth and Agency keep independent databases, sessions and permissions.
- Existing accepted/queued work on retired Agents/Evals services must be drained, transferred or
  retired under the separate operational approval. This change prevents the monorepo from building
  or starting the retired services; it does not stop remote processes.
- Future standalone Agents integration remains open and deferred. No new adapters, provisioning
  contracts, runtime bindings or evaluation integrations are added.

## Verification and rollback

- Verify with clean frozen install, `pnpm build:shared`, `pnpm typecheck:all`, focused
  Growth/Agency/shared/service tests, Product Lab build/tests, `pnpm verify:boundaries`, reference
  scans and workflow/manifest checks.
- Roll back source by reverting the retirement commits; no customer-data migration is required.
  Operational rollback uses retained images and configuration under the separate decommissioning
  plan.

## Release record decisions

- Documentation: repository map, README, development instructions, architecture, feature maps and
  retired references are updated in this branch.
- Analytics and logs: no new telemetry or logging is introduced. Existing analytics and billing
  services remain compatible; removed Agents sources are no longer queried by admin reporting.
- Release identity: source commits on `feat/shared-content-management`; no production release or
  tag is created here.
- Validation: listed in the verification section and Linear checklist evidence.
- Rollout/rollback: local source cleanup only; production teardown explicitly deferred.
