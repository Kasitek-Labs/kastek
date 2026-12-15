# KasiTek

Growth, Agency, shared platform services and the Labs websites live in one Git repository.
Each product keeps its own database, authorization, environment and deployment lifecycle.
The legacy in-repo Agents and Evals platform source has been retired; the independent Agents
platform owns its own console, execution services and evaluation tooling.
The GitHub repository is [`Kasitek-Labs/kastek`](https://github.com/Kasitek-Labs/kastek).
The unified development branch remains `rewrite`.

## Layout

| Location | Owns |
| --- | --- |
| `products/growth/web/`, `api/`, `database/` | Growth UI, API and workers, and database package |
| `products/agency/web/`, `api/`, `api-client/` | Agency portal, tenant API, and private React API client |
| `apps/labs-site/`, `apps/admin-site/`, `apps/growth-lab/`, `apps/agency-lab/` | Public website, central administration and local Growth and Agency Labs |
| `packages/contracts/`, `packages/server-support/`, `packages/ui/`, `packages/channel-providers/` | Explicit shared contracts, implementation, UI controls and provider adapters |
| `services/analytics/`, `services/billing/`, `services/channels/`, `services/operations/` | Shared platform services |
| `infra/identity-ory/`, `infra/observability/` | Shared identity and telemetry configuration |
| `designs/` | Design previews, storyboards and source references, outside runtime builds |
| `docs/` | Repository-wide operations, source provenance and imported program records |
| `scripts/` | Workspace tooling and boundary checks |

Backend source, migrations, tests and process scripts stay under their owning `api/` package.
Product documentation stays under each product's `docs/`. Root workspace files, `.github/`,
`.railway/`, `.agents/` and `.codex/` retain their existing roles. See the
[directory restructure record](docs/operations/directory-restructure.md) for the historical
old-to-new path mapping and the [retirement record](docs/operations/agents-evals-retirement.md)
for removed legacy paths.

## Local development

Use Node 24.15.0 and pnpm 10.30.1. From this repository root:

```sh
nvm use
pnpm install --frozen-lockfile
pnpm build:shared
pnpm verify:boundaries
```

Start one product with `pnpm dev:growth` or `pnpm dev:agency`.
Their APIs use `pnpm dev:growth-api` or `pnpm dev:agency-api`.
`pnpm dev:labs`, `pnpm dev:admin`, `pnpm dev:growth-lab` and `pnpm dev:agency-lab` start the standalone apps.
Each package retains its product-specific commands and environment template. Never copy a
production environment into a test run. Backend migrations and external dependencies remain
product-specific; a root install does not start databases or Ory.

Build a product with `pnpm build:growth` or `pnpm build:agency`.
`pnpm build:analytics` and `pnpm build:sites` cover platform applications. Shared packages build
before consumers; internal dependencies use `workspace:*` rather than archived tarballs.

Growth documentation sites remain isolated Node 22 installs under
`products/growth/docs/internal-site/` and `products/growth/docs/public/`. Their own frozen lockfiles
and build commands still apply. Use `pnpm --ignore-workspace install --frozen-lockfile` and
`pnpm --ignore-workspace build` from each documentation site so pnpm does not select the
application workspace. Railway IaC under `.railway/` retains its npm lockfile and separate
install. These are deliberate exceptions to the application workspace.

Read [the current architecture](ARCHITECTURE.md),
[Growth setup](products/growth/docs/internal/development/local-development.md),
[Agency setup](products/agency/README.md), and
[the hosting cutover record](docs/operations/hosting-cutover.md).

## Migration and source recovery

Original source histories remain reachable through non-squashed import commits.
[Import provenance](docs/source-repositories/imports.json) identifies the source checkpoints.
Local working changes were preserved before import. Credential files, runtime databases and
build output are excluded from the source tree.

A local source migration does not establish that hosting has switched. Keep the old repositories
and deployment artifacts until the cutover record proves no provider or consumer needs them.
Production decommissioning of retired Agents/Evals services, credentials, DNS and data remains a
separately approved operational activity.
