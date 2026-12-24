---
owner: platform-engineering
status: current
last_reviewed: 2026-12-24
---

# Nexus MCP OAuth apps

Nexus exposes the Agent Server's workspace-scoped OAuth app settings under
**Settings → OAuth apps** for workspace admins/owners (or callers with
`providers:manage`). The official pre-registered provider families are Google
(shared by Gmail, Calendar and Drive), Slack, GitHub, Asana, PayPal and Box.
Automatic providers such as Linear continue to use SDK DCR/CIMD with no OAuth app
card or setup requirement.

## UI behavior

- **Settings → OAuth apps** lists one card per official family with status
  (`Configured by workspace`, `Configured by deployment`, `Not configured`),
  masked client ID with reveal/copy, read-only callback URL with copy, read-only
  scopes, setup note/docs link, and Configure/Edit/Replace secret/Remove actions.
  Client secrets are write-only and cleared from the UI after save.
- Editing a client ID requires a new client secret. The edit modal and remove
  confirmation warn that connections using the previous client ID keep their
  tokens but must reconnect before they can refresh. Secret-only rotation keeps
  the same client ID and does not require reconnect.
- The Tools Connect modal no longer asks for OAuth client credentials or
  catalogue scopes. Pre-registered providers show `Uses workspace/deployment
  <provider> OAuth app`; missing apps show the provider setup note, callback URL
  and admin link instead of allowing OAuth connect. Non-admin members receive
  only member-readable status from `/v1/mcp/catalogue`; client IDs are limited to
  admin `/v1/mcp/oauth-apps`.
- The per-connection OAuth client button/modal and custom MCP client ID/secret
  inputs are removed. Custom MCP OAuth uses DCR/CIMD (or bearer/none) with an
  optional non-secret scope hint when discovery does not advertise scopes.
- Fixture preview mode does not show the live-only OAuth apps tab or fake secrets.

The Agent Server endpoint contract, token binding/rotation rules, pending-flow
binding, cleanup command and Google setup guide live in the Agents repository
`docs/operations/mcp-oauth-apps.md`.

## Verification

- `pnpm --filter @kasitek/cloud-web typecheck`
- `pnpm --filter @kasitek/cloud-web test` (includes `tests/oauth-apps.test.ts`)
- `pnpm --filter @kasitek/cloud-web build`
- `pnpm verify:boundaries`
- Live/browser verification requires an isolated Agent Server with deployment or
  workspace OAuth app configuration and a local mock pre-registered OAuth
  provider; never put real provider secrets in browser storage or test artifacts.

## Release record

```text
Change: Nexus Settings → OAuth apps management and Connect-flow OAuth status for Agent Server workspace/deployment OAuth apps; per-connection OAuth client UI removed.
Owner: Platform engineering.
Risk: high (credential configuration UI and cross-product contract change).
Affected services and user surfaces: Nexus web Settings and Tools Connect/custom MCP modals; Agent Server `/v1/mcp/oauth-apps` and catalogue status APIs.
Platform release version or release ID: not set by this change; commit and Agent Server migration 0074 are identifiers.
API/schema/migration changes: consumes Agent Server GET/PUT/DELETE `/v1/mcp/oauth-apps` and member-readable catalogue `oauthApp`; removes `/v1/mcp/connections/{id}/oauth/client` usage.
Feature flag or rollout method: no flag; deploy Agent Server + Nexus UI together (or gate on server capability), then configure apps and run server cleanup.
Analytics events and success metrics: Agent Server audit actions mcp.oauth_app.update/delete; UI success is safe secret-free save/rotation/remove and blocked Connect guidance.
Logs, metrics, dashboards, and alerts: no new browser metrics or secret logging; existing request errors/audit only.
User, API, internal, and operational documentation: apps/docs/src/content/docs/nexus/workspaces.md, products/cloud/docs/mcp-oauth-apps.md, products/cloud/web/README.md, products/cloud/README.md.
Validation evidence: cloud-web typecheck, unit tests, production build, workspace boundaries; Agent Server integration tests cover API permissions/status and token lifecycle.
Rollback or disable plan: hide/disable the OAuth apps tab and restore the previous Connect UI together with an Agent Server rollback; existing connections/tokens remain on the server. Never reintroduce per-connection client credentials.
Post-release review date: 2027-01-24 (or before production promotion).
```
