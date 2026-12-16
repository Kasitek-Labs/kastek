# KasiTek frontend

Growth, Agency and Demo run the recovered Product Lab dashboard from commit
`eed3478`. All three use the existing browser simulation. Each origin has
separate local storage. No production APIs, sign-in or credentials are required.

## Start

Use Node 24 and pnpm 10.30.1. Run `pnpm install --frozen-lockfile`, then
`pnpm dev:all`.

| Entry | Local address | Product routes |
| --- | --- | --- |
| Growth | http://127.0.0.1:3030 | /growth |
| Agency | http://127.0.0.1:3031 | /agency |
| Demo | http://127.0.0.1:3032 | /growth and /agency |

Direct links for the wrong product return to the host's home screen.
The product switcher opens the other local host in standalone mode.
Demo switches products on the same origin.

## Where to work

- `apps/` contains the three entry points. Keep screens out of these directories.
- `packages/dashboard/src` owns routing, providers, product screens, shell,
  simulation and styling. The recovered stores are still coupled to screens.
- `packages/ui` contains UI primitives. `packages/contracts` contains shared types.
- The [original Lab guide](packages/dashboard/README.md) documents simulated workflows.
  Use the root commands here for this workspace.

## Verification

Run `pnpm verify:boundaries`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.
The browser suite uses Chromium and starts a combined test host on port 3021.
With all three hosts running, run `node scripts/routes.mjs`.
For [visual checks](scripts/parity.md), run the unchanged sibling Product Lab
on port 3020 and run `node scripts/parity.mjs` here. Keep port 3020 reserved
for the reference during comparisons.

## Release impact

Local simulation only. Production rollout, migrations, analytics, logging,
metrics and operational changes are not applicable. The Git commit identifies
the local build. Stop the local hosts to return to the separate reference app.
