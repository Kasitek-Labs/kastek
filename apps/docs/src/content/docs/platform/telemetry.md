---
title: Product telemetry & privacy
description: Schema allowlist, opt-out precedence, debug audit mode, and privacy guarantees for anonymous KasiTek product telemetry.
---

# Product telemetry & privacy

KasiTek products (`agent-server`, `evals-cli`, `spectra-api`, and `nexus-api`) include optional, privacy-first anonymous product telemetry so maintainers can understand release adoption, coarse feature usage, performance, and scrubbed crash diagnostics.

This system is **strictly separate** from agent execution observability (ATIF trajectories, OpenTelemetry/OTLP traces, and evaluation evidence). They never share endpoints, storage, or consent settings.

## Current status

No default ingestion endpoint is configured yet. Products perform **zero outbound telemetry requests** unless an operator explicitly sets `KASITEK_TELEMETRY_ENDPOINT`. You can audit the exact JSON payload locally at any time with `KASITEK_TELEMETRY_DEBUG=1`.

## What may be collected (strict allowlist)

Every event is validated and stripped against a strict contract allowlist before leaving a process.

### Top-level fields
- `schemaVersion`: `"1"`
- `event`: coarse event name (for example `server.started`, `cli.command`, `run.completed`, `eval.run.completed`, `error.unhandled`)
- `installId`: random UUID stored locally per installation (never linked to accounts or Ory identities)
- `product`: `agent-server` | `evals-cli` | `spectra-api` | `nexus-api`
- `version`: package version
- `runtime`: `{ os, arch, nodeVersion }`
- `deployment`: `managed` | `self-hosted` | `local` | `docker`
- `properties`: allowlisted fields below

### Allowlisted properties
- **Coarse enums & counts:** `adapter`, `db`, `authMode`, `command`, `trialCountBucket`, `toolCountBucket`, `caseCountBucket`, `repeatCountBucket`, `durationBucket`, `providerType`, `modelFamily`, `ciProvider`, `verdict`, `success`, `errorCode`, `errorStage`
- **Feature booleans:** `usesMcp`, `usesApprovals`, `usesAtifV2`, `usesOtlp`, `usesGates`, `usesPrivateRunner`, `usesStreaming`
- **Optional usage totals:** `inputTokens`, `outputTokens`, `totalTokens`, `costUsd` (non-negative finite numbers; `costUsd` rounded to 6 decimal places)
- **Optional scrubbed error diagnostics:** `errorName`, `errorMessage` (<=300 chars), `errorStack` (<=12 lines / 1500 chars)

Before any `errorMessage` or `errorStack` is emitted, the sanitizer automatically redacts Bearer tokens, JWTs, API key prefixes, `key=value` secrets, URLs (stripping hostnames, credentials, and query strings), email addresses, and IPv4 addresses, and normalizes POSIX/Windows local filesystem paths to package-relative paths or `<path>/<basename>`.

### Never collected
Prompts, model outputs, tool arguments or results, agent/profile/workspace names, raw local file paths, repository URLs, API keys/tokens, emails, account or workspace IDs, hostnames, raw IP addresses, or customer content.

## Opt-out precedence

1. `DO_NOT_TRACK=1` (or `true`/`yes`/`on`) always disables telemetry.
2. `KASITEK_TELEMETRY=0` (or `false`/`off`/`no`) disables telemetry.
3. `CI=true` disables telemetry by default unless `KASITEK_TELEMETRY_ALLOW_CI=1` is set.
4. Local state `telemetry: false` (via `evals telemetry off`) disables telemetry unless `KASITEK_TELEMETRY=1` overrides it (still subject to `DO_NOT_TRACK` and CI).
5. Otherwise telemetry is active only when `KASITEK_TELEMETRY_ENDPOINT` or `KASITEK_TELEMETRY_DEBUG=1` is set.

## CLI and operator controls

| Control | Purpose |
| --- | --- |
| `evals telemetry status` | Show effective telemetry status and local state path |
| `evals telemetry off` | Persist `telemetry: false` in the local state file |
| `evals telemetry on` | Persist `telemetry: true` (still subject to env opt-outs) |
| `KASITEK_TELEMETRY_DEBUG=1` | Print exact sanitized payloads to stderr without sending |
| `KASITEK_TELEMETRY_ENDPOINT` | Explicit ingestion URL; unset means zero network requests |
| `GET /v1/telemetry`, `GET /api/telemetry`, `GET /api/v1/telemetry` | Read-only safe status summary (never returns `statePath`, `endpoint`, or `installId`) |

## Zero runtime impact

Delivery is fire-and-forget with a short timeout (1.5s default; 1s in the CLI), no retries, no disk spool, and silent failure on errors, redirects, or timeouts. Offline and air-gapped environments run without errors or startup delay.

## Related

- [Platform overview](/platform/)
- [Spectra overview](/spectra/)
- [Nexus overview](/nexus/)
