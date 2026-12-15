# Growth Lab

Local Growth marketing/customer UI prototype, split from the former combined
Product Lab under Plan 02 (Shared frontend architecture for Growth and Agency).
This app owns the Growth entry point only: its routes mirror production Growth
URLs at the origin root, and all data is simulated in the browser
(`localStorage` scoped to this app). Zero backend APIs, external requests,
live sends, ad spend, or real OAuth flows.

Campaigns screens are Lab-experimental only. Production campaigns remain
backend-only until a redesigned UI is promoted through the Plan 02 graduation
states (experimental → approved → integrated → stable).

## Run

```bash
pnpm install
pnpm dev:growth-lab        # http://127.0.0.1:3020
```

```bash
pnpm build:growth-lab
pnpm --filter @kasitek/growth-lab typecheck
pnpm --filter @kasitek/growth-lab test
pnpm --filter @kasitek/growth-lab test:e2e   # own Vite server on port 3021
pnpm verify:boundaries
```

The product switcher crosses to the Agency Lab origin
(`VITE_OTHER_LAB_URL` overrides the default `http://127.0.0.1:3022/`).

## Routes

- `/campaigns` — portfolio, guided creation (`?new=1`), workspace per campaign stage
- `/content` — editorial workspace (`?view=calendar|library|history|templates|series|…`)
- `/analytics`, `/templates`, `/connections` — marketing views
- `/workspace`, `/work`, `/tasks`, `/workspace/settings|team` — home and admin
- `/inbox`, `/contacts`, `/bookings`, `/calendar` — customer views
- `/developers`, `/catalog`, `/upgrade` — manage views

Legacy `/content/posts`, `/content/calendar`, `/content/media`, `/billing`,
`calls` and similar URLs redirect into the routes above.

## Fixtures and simulation scope

Seed data lives in `src/shared/marketing/marketing-fixtures.ts` and
`src/shared/marketing/lab-state.ts` (`seedLab`), with stable IDs across
reloads. Browser storage is scoped per environment + product + workspace:
`kasitek-lab:marketing:growth:<orgId>` in Lab builds and
`kasitek-lab:demo:marketing:growth:<orgId>` in Demo builds. Incompatible or
stale saved state is never silently overwritten (the store surfaces an error
and keeps the saved copy); another tab changing the scope blocks edits until
reload. Reset paths: LabPanel "Reset" (confirmed) for Lab, the demo bar
"Reset demo" button for Demo builds.

## Demo runbook

- Build: `pnpm --filter @kasitek/growth-lab build:demo` (Lab UI with
  simulation controls hidden, experimental routes redirected away, Demo
  identity bar shown).
- Build identity: record the git commit used for the build plus the scenario
  version (`DEMO_SCENARIO_VERSION` in `src/shared/demo.ts`, shown in the Demo
  bar). Rollback is rebuilding the previous recorded commit the same way.
- Bundle inspection (15 Dec 2026): demo dist contains no `sk_live`, Paystack
  or dev-client strings and makes no external requests (E2E asserts this).
  Example `*.kasitek.co.za` strings remain only as fictional fixture labels
  and a Developers-page code sample.
- Hosting access controls, allowlisted scenario URLs and auto-expiry are
  deferred to a separate external-demo publishing step.
