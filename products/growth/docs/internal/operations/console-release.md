---
title: KasiTek Console release record
owner: engineering
last_reviewed: 2026-12-19
---

# KasiTek Console release record

This record covers the initial local implementation of `apps/console`. Production deployment
and release tagging are not part of this change.

| Field | Decision |
| --- | --- |
| Change | React 19 + TypeScript + Vite customer access console matching the approved dark Geist design, with configurable product destinations, local sample-data demo and OIDC public PKCE gate. |
| Owner | engineering |
| Risk | low |
| Affected services and user surfaces | `apps/console` browser UI only. No identity, product, billing or production service changes. |
| Platform release version or release ID | not applicable; package `0.1.0` is not a platform release and nothing is deployed |
| API/schema/migration changes | none; no customer console API exists yet |
| Feature flag or rollout method | local `pnpm --filter @kasitek/console demo`; production builds stay unavailable unless `VITE_OIDC_*` is configured, and then report missing console API rather than sample data |
| Analytics events and success metrics | not applicable; no analytics emitted |
| Logs, metrics, dashboards, and alerts | not applicable; no server-side service or telemetry added |
| User, API, internal, and operational documentation | `apps/console/README.md`, `apps/console/.env.example`, [KasiTek Console](../development/console.md) |
| Validation evidence | console typecheck, unit tests, production build, and Playwright demo/mobile/persistence/fail-closed checks; repository boundary verification and internal documentation verification |
| Rollback or disable plan | not deployed; delete the app or withhold OIDC configuration to keep sign-in unavailable. No migration or external state to roll back. |
| Post-release review date | not scheduled; review when a console API and public OIDC client are registered |

## Follow-up conditions

- Register a public Ory client for the console origin and verify a live authorization code PKCE round-trip before enabling production sign-in.
- Agree a customer console API and cross-product permission authority before replacing the signed-in `Console data unavailable` state.
- Keep demo state under `kasitek.console.demo.v1` isolated to `--mode demo`; do not import demo code into production entry paths.
