---
title: KasiTek Console
owner: engineering
last_reviewed: 2026-12-19
---

# KasiTek Console

`apps/console` is the customer access console and the first implementation of the approved
dark Geist console design. It manages an organisation and its product access without embedding
Nexus, Spectra, Ripple or Vessel dashboards.

## Modes and data boundaries

- **Demo**: `pnpm --filter @kasitek/console demo` runs Vite with `--mode demo`. The shell is
  labelled `Local demo`, uses sample people and events, and persists edits in browser
  `localStorage` under `kasitek.console.demo.v1`. Friendly resets use an in-app confirmation
  dialog. Demo state is only loaded by `src/demo/DemoApp.tsx`; production builds do not emit the
  demo chunk.
- **Development and production**: every other Vite mode is fail-closed. Sample data and demo
  storage are never loaded. Missing or unsafe OIDC configuration shows `Sign-in unavailable`
  with the missing variable names. A configured provider enables OIDC sign-in; after sign-in,
  the app shows `Console data unavailable` because no shared customer console API or
  cross-product permission API exists yet.

The console does not read product databases, product sessions or cross-product membership.
Organisation and product permissions remain owned by each product until a dedicated console
API is agreed. Shared login does not synchronize product permissions.

## Screens and behaviour

The desktop sidebar and mobile drawer group General, Members, Products & access, Connected
servers, API keys, Subscriptions, Usage, Invoices, Sessions and Audit log, with My account
reachable from the organisation and profile controls.

- Products & access shows the four product cards with official marks, generated SVG wave art,
  member counts and configurable outbound destinations.
- Manage access edits a product's members with the owner locked to every product.
- By member shows the membership matrix; owner checkboxes are locked and changes update the
  corresponding product card and recent activity.
- Search filters products or members. Invite validates email, role and duplicates, then adds a
  pending member in demo state.
- General validates the organisation name and exposes demo reset. All modal dialogs, alerts and
  toasts are React components or shared `@kasitek-labs/ui` primitives; the source has no HTML
  injection sinks or native browser dialogs.

## Public configuration

Vite exposes only `VITE_*` values to the browser. See `apps/console/.env.example`.

| Variable | Purpose |
| --- | --- |
| `VITE_CONSOLE_NEXUS_URL` | Nexus destination; defaults to `https://nexus.kasitek.co.za` |
| `VITE_CONSOLE_SPECTRA_URL` | Spectra destination; defaults to `https://spectra.kasitek.co.za` |
| `VITE_CONSOLE_RIPPLE_URL` | Ripple destination; defaults to `https://ripple.kasitek.co.za` |
| `VITE_CONSOLE_VESSEL_URL` | Vessel destination; defaults to `https://vessel.kasitek.co.za` |
| `VITE_OIDC_AUTHORITY` | Ory issuer, local `http://localhost:4444` or production `https://auth.kasitek.co.za` |
| `VITE_OIDC_CLIENT_ID` | Public OIDC client identifier |
| `VITE_OIDC_SCOPE` | Optional scope; defaults to `openid profile email` |
| `VITE_OIDC_REDIRECT_URI` | Optional callback URL; defaults to `<origin>/callback` |
| `VITE_OIDC_POST_LOGOUT_REDIRECT_URI` | Optional logout URL; defaults to `<origin>` |

Product URLs accept only HTTP(S) origins with no embedded credentials and no backslash. OIDC
uses `oidc-client-ts` with `response_type: 'code'` and `disablePKCE: false`; no client secret is
configured or read. Tokens and transaction state live in `sessionStorage`, not `localStorage`.
The browser callback is `/callback`; a production public Ory client must be registered with
the console origin before sign-in can be enabled. This change does not modify Hydra clients.

## Verification

Run from the repository root:

```sh
pnpm --filter @kasitek/console typecheck
pnpm --filter @kasitek/console test
pnpm --filter @kasitek/console build
pnpm --filter @kasitek/console test:e2e
pnpm verify:boundaries
node scripts/verify-internal-docs.mjs
```

Unit tests cover URL and OIDC fail-closed configuration, demo reducers and persistence, and
static safety checks. Playwright coverage runs desktop and mobile demo flows (access modal,
matrix, invitations, org rename, reset confirmation, search, navigation, local persistence)
plus production preview without OIDC config and a configured OIDC gate whose provider and
callback errors fail closed.

## Limitations

- No customer console API exists, so production sign-in cannot load or save real data.
- A live Hydra login round-trip is not verified until a console public client is registered.
- Demo actions are local previews: no invitation email is sent and no billing, server or API
  key change leaves the browser.

## Release record

Change: Initial KasiTek Console React 19 + TypeScript + Vite implementation with local demo and fail-closed OIDC gate.

Owner: engineering.

Risk: low. Local-only application; no existing identity, product or production service changes.

Affected services and user surfaces: `apps/console` browser UI only; no backend, identity, product or billing service.

Platform release version or release ID: not applicable. Package version `0.1.0` is not a production platform release; no deploy or tag.

API/schema/migration changes: none. No console API client is introduced because no console API exists.

Feature flag or rollout method: Vite `--mode demo` is the local demo switch. Production mode stays gated behind unset `VITE_OIDC_*` configuration and is not deployed.

Analytics events and success metrics: not applicable. No telemetry is emitted.

Logs, metrics, dashboards, and alerts: not applicable. No server-side service is added.

User, API, internal, and operational documentation: `apps/console/README.md`, `apps/console/.env.example`, this page and the internal documentation sidebar.

Validation evidence: `pnpm --filter @kasitek/console typecheck`, `test`, `build`, `test:e2e`; `pnpm verify:boundaries`; `node scripts/verify-internal-docs.mjs`. Playwright covers desktop and mobile demo, demo persistence, production config-unavailable, and configured OIDC/callback fail-closed behavior.

Rollback or disable plan: Not deployed. Remove the app or withhold `VITE_OIDC_*` configuration to keep the gate unavailable; no data migration or external state requires rollback.

Post-release review date: Not scheduled. Review when a customer console API and registered Ory public client are available.
