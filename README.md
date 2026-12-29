# KasiTek

Ripple (growth), Nexus (cloud), Vessel (agency), shared platform services and the Labs websites live in one Git repository.
Each product keeps its own database, authorization, environment and deployment lifecycle.
The GitHub repository is [`Kasitek-Labs/kastek`](https://github.com/Kasitek-Labs/kastek).
The unified development branch remains `rewrite`.

## Layout

| Location | Owns |
| --- | --- |
| `products/growth/web/`, `api/`, `database/` | Ripple UI, API and workers, and database package |
| `products/cloud/web/`, `api/` | Nexus commercial client and control-plane backend |
| `products/agency/web/`, `api/`, `api-client/` | Vessel portal, tenant API, and private React API client |
| `apps/docs/` | Public product documentation site (Astro Starlight) for `docs.kasitek.co.za` |
| `apps/labs-site/`, `apps/admin-site/` | Public website and central administration |
| `packages/contracts/`, `packages/server-support/` | Explicit shared TypeScript interfaces and implementation |
| `packages/docs-help/` | Shared in-app help topic map and public docs URL resolver |
| `services/analytics/` | Analytics API, workers, contracts registry and migrations |
| `infra/identity-ory/`, `infra/observability/` | Shared identity and telemetry configuration |
| `designs/` | Design previews, storyboards and source references, outside runtime builds |
| `docs/` | Repository-wide operations, source provenance and imported program records |
| `scripts/` | Workspace tooling and boundary checks |

Backend source, migrations, tests and process scripts stay under their owning `api/` package.
Product documentation stays under each product's `docs/`. Root workspace files, `.github/`,
`.railway/`, `.agents/` and `.codex/` retain their existing roles. The independent
[`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository owns Agent Server; the
retired standalone `products/agents/` source and `infra/agents-runtime/` configuration remain in
Git history. See the [directory restructure record](docs/operations/directory-restructure.md) for
the old-to-new path mapping.

## Local development

Use Node 24.15.0 and pnpm 10.30.1. From this repository root:

```sh
nvm use
pnpm install --frozen-lockfile
pnpm build:shared
pnpm verify:boundaries
```

Start one product with `pnpm dev:growth`, `pnpm dev:cloud`, or `pnpm dev:agency`; the public docs
site runs with `pnpm --filter @kasitek/docs dev`.
Their APIs use `pnpm dev:growth-api`, `pnpm dev:cloud-api`, or `pnpm dev:agency-api`.
The Cloud API development command defaults to an in-memory store for the scaffold; set
`CLOUD_STORE=postgres` and an isolated `CLOUD_DATABASE_URL` for persistence. `pnpm dev:labs`
and `pnpm dev:admin` start the standalone sites.
Each package retains its product-specific commands and environment template. Never copy a
production environment into a test run. Backend migrations and external dependencies remain
product-specific; a root install does not start databases, Temporal or Ory.

Build a product with `pnpm build:growth`, `pnpm build:cloud`, or `pnpm build:agency`.
`pnpm build:analytics` and `pnpm build:sites` cover platform applications. Shared packages build
before consumers; internal dependencies use `workspace:*` rather than archived tarballs.

Public product documentation lives in `apps/docs/` as a workspace package. Build it with
`pnpm --filter @kasitek/docs build` and verify routes, legacy redirects, search and in-app help with
`node scripts/verify-docs.mjs`. In-app Help entries use `@kasitek-labs/docs-help`.

Internal technical documentation lives in `products/growth/docs/internal/` and is published by the
Astro Starlight site in `products/growth/docs/internal-site/`, also a root workspace package. Build
it with `pnpm --filter @kasitek/internal-docs build` and verify routes, links, fragments, search and
branding with `node scripts/verify-internal-docs.mjs`.

The legacy Growth public Docusaurus site remains an isolated Node 22 install under
`products/growth/docs/public/` until migration is retired. Its own frozen lockfile and build
commands still apply. Use `pnpm --ignore-workspace install --frozen-lockfile` and
`pnpm --ignore-workspace build` from that documentation site so pnpm does not select the
application workspace. Railway IaC under `.railway/` retains its npm lockfile and separate install.
These are deliberate exceptions to the application workspace.

Read [the current architecture](ARCHITECTURE.md),
[Growth setup](products/growth/docs/internal/development/local-development.md),
[Cloud setup](products/cloud/README.md), [Agency setup](products/agency/README.md), and
[the hosting cutover record](docs/operations/hosting-cutover.md).

## Product telemetry & privacy

Self-hosted KasiTek products include optional, privacy-first anonymous product telemetry with strict allowlist sanitization, scrubbed error diagnostics, and zero outbound requests until `KASITEK_TELEMETRY_ENDPOINT` is configured. Disable with `KASITEK_TELEMETRY=0` or `DO_NOT_TRACK=1`, and audit payloads locally with `KASITEK_TELEMETRY_DEBUG=1`. See [docs/product-telemetry.md](docs/product-telemetry.md).

## Migration and source recovery

Original source histories remain reachable through non-squashed import commits.
[Import provenance](docs/source-repositories/imports.json) identifies the source checkpoints.
Local working changes were preserved before import. Credential files, runtime databases and
build output are excluded from the source tree.

A local source migration does not establish that hosting has switched. Keep the old repositories
and deployment artifacts until the cutover record proves no provider or consumer needs them.
