# KasiTek frontend

Growth, Agency and Demo run the recovered Product Lab dashboard from commit
`eed3478`. All three use the existing browser simulation. Each origin has
separate local data. No production APIs, sign-in or credentials are required.

## Start

Use Node 24 and pnpm 10.30.1. Run `pnpm install --frozen-lockfile`, then
`pnpm dev:all`.

| Entry | Command | Local address | Product routes |
| --- | --- | --- | --- |
| Growth | `pnpm dev:growth` | http://127.0.0.1:3030 | /growth |
| Agency | `pnpm dev:agency` | http://127.0.0.1:3031 | /agency |
| Demo | `pnpm dev:demo` | http://127.0.0.1:3032 | /growth and /agency |
| Demo Lab mode | `pnpm dev:lab` | http://127.0.0.1:3033 | /growth and /agency |

Direct links for the wrong product return to the host's home screen.
The product switcher opens the other local host in standalone mode.
Demo switches products on the same origin.

## Public entry

Fresh origins open signed out:

- Growth `/growth` and Agency `/agency` show the product landing pages. `/`
  redirects to the host product landing when signed out.
- Growth `/growth/pricing` and Agency `/agency/pricing` show the shared
  simulation catalog with a Monthly / Annual selector. The chosen plan and
  cadence are carried in the signup link.
- Demo `/` shows the product chooser with Growth and Agency previews.
- `Try demo` opens the seeded owner session stored under
  `kasitek:sim-session:v1`. Dashboard routes are guarded and signed-out deep
  links return to the public entry. Entering the demo never clears existing
  workspace selections or marketing records.
- When a demo session exists, the chooser offers `Resume <product>`.
  Demo Lab mode also exposes a `Fresh visitor` control that ends only the
  session and returns to the chooser.
- `/pricing`, `/login`, `/signup` and `/register` are standalone aliases for
  the host product routes; `/growth/register` and `/agency/register` alias
  signup.
- `/growth/login`, `/growth/signup`, `/agency/login` and `/agency/signup`
  are public account entry placeholders until the account lifecycle slice.

## Demo Lab mode

The default Demo is public and matches standalone: no Lab panel, no
`Ctrl+Shift+L` listener, and no Component Catalog link, shortcut, command
palette entry or direct route. Growth and Agency standalone builds always
compile Lab mode off, even if Vite is started with `--mode lab`.

Lab mode is a local, demo-only Vite build flag:

- `pnpm dev:lab` runs `apps/demo` with Vite mode `lab` on port 3033.
- Only `apps/demo/vite.config.ts` maps `mode === "lab"` to the compile-time
  `__KASITEK_DEMO_LAB__` flag. It is `false` in the default demo build and in
  the Growth, Agency and dashboard configs.
- In Lab mode, `Ctrl+Shift+L` opens the existing Lab controls panel.
  **Component catalog** opens `/growth/catalog` or `/agency/catalog` for the
  active product. The Catalog page stays intact and is not added back to any
  main sidebar or the command palette.
- Lab mode also adds a `Fresh visitor` action to the public chooser and Lab
  panel. It ends the seeded demo session without erasing workspace records.
- A static lab build can be produced with
  `pnpm --filter @kasitek/demo exec vite build --mode lab`.

Lab mode is not authentication and does not hide or protect anything. Anyone
who can reach a Lab-mode dev server or static build can open the panel and
Catalog. Do not present it as access control or deploy it as a restricted
production surface.

## Where to work

- `apps/` contains the three entry points. Keep screens out of these directories.
- `packages/dashboard/src` owns routing, providers, product screens, shell,
  simulation and styling. The recovered stores are still coupled to screens.
- `packages/ui` contains UI primitives. `packages/contracts` contains shared types.
- The [original Lab guide](packages/dashboard/README.md) documents simulated workflows.
  Use the root commands here for this workspace.

## Simulation foundation

Use the tracked `kastek/kasitek-frontend` directory for all changes. The sibling
checkout does not follow these commits. The [baseline](scripts/baseline.md)
records the earlier dashboard and public design references.

Public entry opens signed out; `Try demo` opens the seeded owner session.
The demo store exposes the session and a read-only subscription for the
active Growth workspace or Agency organization. Selecting a client never
transfers billing ownership. Synthetic plans, memberships and the fixed
billing clock live in `packages/dashboard/src/shared/simulation`. Amounts are
ZAR cents. Public pricing reads this catalog; the signed-in Upgrade and
Settings screens still contain their original display fixtures until the
billing UI phase. No plan selection changes access yet.

Growth remembers an eligible workspace per user and product under
`kasitek:selection:v1:<product>:<user>`. The old global preference is ignored.
When storage is blocked the selection lasts only for this session.
Agency portfolio storage is separate from client and Growth marketing data.
The Growth Lab records reset restores only the active workspace's in-memory
campaigns and conversations after confirmation. Marketing and calendar
have their own stores and resets. These browser fixtures do not provide
authentication or enforce server-side access.

## Verification

Run `pnpm verify:boundaries`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.
The browser suite starts local hosts on ports 3021-3024 for normal demo,
standalone Growth (including an ignored `--mode lab`), standalone Agency and
demo Lab mode. Dashboard browser suites sign in through
`test/e2e/helpers.ts`; `public-entry.spec.ts` covers the signed-out public
routes and guards.
With all three default hosts running, run `node scripts/routes.mjs`.
For [visual checks](scripts/parity.md), run the unchanged sibling Product Lab
on port 3020 and run `node scripts/parity.mjs` here. Keep port 3020 reserved
for the reference during comparisons.

For a same-checkout comparison, run `node scripts/baseline.mjs` before edits
and `node scripts/baseline.mjs --candidate` afterwards. Compare using
`diff -qr .playwright/baseline/screenshots .playwright/candidate/screenshots`.
Both commands launch isolated Growth and Agency hosts and seed the dashboard
session. The baseline command replaces the previous local baseline.

## Release impact

Local simulation only. Production rollout, migrations, analytics, logging,
metrics and operational changes are not applicable. The Git commit identifies
the local build. Stop the local hosts to return to the separate reference app.
