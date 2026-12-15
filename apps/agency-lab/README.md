# Agency Lab

Local Agency marketing UI prototype, split from the former combined Product
Lab under Plan 02 (Shared frontend architecture for Growth and Agency). This
app owns the Agency entry point only: routes are root-mounted, and all data is
simulated in the browser (`localStorage` scoped to this app, per client).
Zero backend APIs, external requests, live sends, ad spend, or real OAuth
flows.

Client-scoped campaign/content screens are Lab-experimental only; production
campaigns remain backend-only until a redesigned UI is promoted.

## Run

```bash
pnpm install
pnpm dev:agency-lab        # http://127.0.0.1:3022
```

```bash
pnpm build:agency-lab
pnpm --filter @kasitek/agency-lab typecheck
pnpm --filter @kasitek/agency-lab test
pnpm verify:boundaries
```

The product switcher crosses to the Growth Lab origin
(`VITE_OTHER_LAB_URL` overrides the default `http://127.0.0.1:3020/`).

## Routes

- `/overview` — cross-client portfolio (approvals, failures, retainer fulfilment)
- `/clients` — client list; `/clients/:clientId/overview` — client overview
- `/clients/:clientId/campaigns` (+ `/:campaignId`) — client-scoped campaigns
- `/clients/:clientId/content` — client editorial workspace and review
- `/clients/:clientId/templates|analytics|settings` — client-scoped views
- `/members`, `/catalog`, `/settings` — agency-level views

## Fixtures and simulation scope

Seed data lives in `src/shared/marketing/marketing-fixtures.ts` and
`src/shared/marketing/lab-state.ts` (`seedLab`), with stable IDs across
reloads. Browser storage is scoped per environment + product + workspace:
`kasitek-lab:marketing:agency:<clientId>` in Lab builds and
`kasitek-lab:demo:marketing:agency:<clientId>` in Demo builds. Incompatible or
stale saved state is never silently overwritten (the store surfaces an error
and keeps the saved copy); another tab changing the scope blocks edits until
reload. Reset paths: LabPanel "Reset" (confirmed) for Lab, the demo bar
"Reset demo" button for Demo builds.

## Demo runbook

- Build: `pnpm --filter @kasitek/agency-lab build:demo` (Lab UI with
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
