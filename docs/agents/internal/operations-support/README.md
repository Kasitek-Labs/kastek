# Operations & Support Assistant Corpus (Draft — Internal Only)

Version: **0.1.0-draft** · Status: **draft** · Audience: **internal** (`kasitek-internal`)

> **Internal only — never attach this corpus or prompt to a public website widget or external customer channel.**

Initial scaffold for KasiTek staff handling cross-product support triage, incident intake, secret-redaction hygiene, and escalation routing.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only (into an **internal-only** Knowledge Base).
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.

## Planned knowledge topics

- [x] `01-overview.md` — initial grounded scope overview
- [ ] `02-product-boundary-triage.md` — mapping tickets to Nexus, Agent Server, Ripple, Vessel, Spectra, Billing, or Identity
- [ ] `03-secret-redaction-and-intake.md` — sanitizing inbound reports, safe record IDs, and handling accidental credential disclosure
- [ ] `04-escalation-paths.md` — owner routing, incident response handoffs, and severity criteria
- [ ] `05-vessel-agency-first-policy.md` — handling direct enquiries from invited client portal users
- [ ] `06-telemetry-and-billing-lookups.md` — billing system-of-record boundaries and anonymous telemetry verification

## Authoritative internal sources

- `docs/operations/` and `docs/product-reliability-catalogue.md`
- `ARCHITECTURE.md` (source ownership and billing boundaries)
