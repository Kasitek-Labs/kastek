# Nexus Assistant Corpus (Draft)

Version: **0.1.0-draft** · Status: **draft** · Audience: **product** (`nexus`)

Initial scaffold for the main in-app assistant embedded inside **Nexus**. It helps authenticated workspace members operate Agent Servers, agents, tools, approvals, channels, and run troubleshooting.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only.
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.

## Planned knowledge topics

- [x] `01-overview.md` — initial grounded scope overview
- [ ] `02-server-connections-and-pairing.md` — connecting Agent Servers, health checks, credentials, and pairing
- [ ] `03-agent-authoring-and-deployments.md` — drafts, immutable versions, live deployments, and rollbacks
- [ ] `04-tools-mcp-and-http-actions.md` — built-ins, MCP catalogue/custom servers, OpenAPI/cURL import, signing, and live testing
- [ ] `05-knowledge-bases.md` — document ingestion, parsing, chunking, citations, and web search
- [ ] `06-approvals.md` — guarded actions, review workflow, and decision recovery
- [ ] `07-channels-and-widgets.md` — website chat widget, allowed domains, WhatsApp/Instagram/Messenger/Telegram setup
- [ ] `08-usage-and-entitlements.md` — metered usage, limits, and plan snapshot boundaries
- [ ] `09-troubleshooting.md` — connection failures, missing tools, stalled runs, and safe diagnostics

## Authoritative sources

- `apps/docs/src/content/docs/nexus/` (`https://docs.kasitek.co.za/nexus/`)
- `agents` repository README and OpenAPI docs
