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

## Verification

Run `pnpm verify:boundaries`, `pnpm test`, `pnpm build` and `pnpm test:e2e`.
The browser suite starts local hosts on ports 3021-3024 for normal demo,
standalone Growth (including an ignored `--mode lab`), standalone Agency and
demo Lab mode.
With all three default hosts running, run `node scripts/routes.mjs`.
For [visual checks](scripts/parity.md), run the unchanged sibling Product Lab
on port 3020 and run `node scripts/parity.mjs` here. Keep port 3020 reserved
for the reference during comparisons.

## Release impact

Local simulation only. Production rollout, migrations, analytics, logging,
metrics and operational changes are not applicable. The Git commit identifies
the local build. Stop the local hosts to return to the separate reference app.
