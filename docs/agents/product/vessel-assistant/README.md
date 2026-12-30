# Vessel Assistant Corpus (Draft)

Version: **0.1.0-draft** · Status: **draft** · Audience: **product** (`vessel`)

Initial scaffold for the main in-app assistant embedded inside **Vessel**. It helps agency staff configure branded workspaces and custom domains, manage multi-business accounts, invite clients into scoped portals, and troubleshoot access.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only.
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.

## Planned knowledge topics

- [x] `01-overview.md` — initial grounded scope overview
- [ ] `02-business-setup-and-branding.md` — name, logo, colors, portal preview, and multi-business switching
- [ ] `03-custom-domains-and-email.md` — custom portal domains and invitation email configuration
- [ ] `04-clients-and-invitations.md` — creating client accounts, `/activate?token=...` links, and expired-link recovery
- [ ] `05-roles-and-access.md` — agency staff roles, client user isolation, and route access
- [ ] `06-client-portal-experience.md` — what invited clients see and agency-first support workflow
- [ ] `07-troubleshooting.md` — invitation delivery, wrong workspace, and branding preview issues

## Authoritative sources

- `apps/docs/src/content/docs/vessel/` (`https://docs.kasitek.co.za/vessel/`)
