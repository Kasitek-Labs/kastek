# Ripple Assistant Corpus (Draft)

Version: **0.1.0-draft** · Status: **draft** · Audience: **product** (`ripple`)

Initial scaffold for the main in-app assistant embedded inside **Ripple**. It helps business teams run digital marketing, social publishing, content analytics, WhatsApp campaigns, unified inbox handoffs, browser calling, bookings, and API/MCP automation.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only.
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.

## Planned knowledge topics

- [x] `01-overview.md` — initial grounded scope overview
- [ ] `02-content-and-templates.md` — multi-destination composer, platform variants, media library, and reusable templates
- [ ] `03-social-and-messaging-connections.md` — connecting channels, permissions, additive grants, and reconnect flows
- [ ] `04-content-analytics.md` — synced account/post metrics, sync states, and missing-permission recovery
- [ ] `05-whatsapp-campaigns.md` — approved templates, audience lists, scheduling, per-recipient status, and retry
- [ ] `06-inbox-and-human-handoff.md` — unified conversations, take-over, return, resume, and resolve
- [ ] `07-calls-contacts-and-bookings.md` — browser calling, contact CSV import/export, consent tracking, and appointments
- [ ] `08-developer-api-and-mcp.md` — scoped API keys (`growth:*`), previews, receipts, CLI, and OAuth MCP clients
- [ ] `09-troubleshooting.md` — failed publishes, disconnected channels, stalled campaigns, and inbox issues

## Authoritative sources

- `apps/docs/src/content/docs/ripple/` (`https://docs.kasitek.co.za/ripple/`)
