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
