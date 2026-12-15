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
