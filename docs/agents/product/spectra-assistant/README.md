# Spectra Assistant Corpus (Draft)

Version: **0.1.0-draft** · Status: **draft** · Audience: **product** (`spectra`)

Initial scaffold for the main in-app assistant embedded inside **Spectra**. It helps teams design evaluation suites and graders, configure agent targets and private runners, run regression plans against baselines, and inspect ATIF/OTLP evidence.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only.
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.

## Planned knowledge topics

- [x] `01-overview.md` — initial grounded scope overview
- [ ] `02-suites-and-graders.md` — YAML/JSON suite schemas, deterministic graders, reference solutions, and scoring thresholds
- [ ] `03-agent-profiles.md` — draft/publish immutable revisions, credential slots, preflight checks, and bundle import/export
- [ ] `04-regression-plans-and-baselines.md` — pinning inputs, promoting/rolling back baselines, and CI exit codes
- [ ] `05-targets-and-private-runners.md` — Nexus pinned targets, HTTP JSON, `codex`/`opencode`, model baselines, fixtures, and outbound runners
- [ ] `06-self-hosted-pairing.md` — `evals serve`, CORS, one-time pairing codes, and short-lived ES256 DPoP tokens
- [ ] `07-captures-and-triage.md` — ATIF v2.0 trajectories, OTLP imports, sanitized captures, and draft task promotion
- [ ] `08-troubleshooting.md` — stuck jobs, denied connections, revoked runners, and localhost access issues

## Authoritative sources

- `apps/docs/src/content/docs/spectra/` (`https://docs.kasitek.co.za/spectra/`)
- `evals` repository README and docs
