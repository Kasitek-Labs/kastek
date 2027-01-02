# Nexus control plane

Owner: Platform engineering. Status: scaffolded.

Nexus (formerly KasiTek Cloud) is the commercial control plane for Agent Servers. It supports servers KasiTek hosts and servers customers run themselves behind one workspace model.

## Ownership

| Area | Owner | Notes |
| --- | --- | --- |
| Accounts, workspaces, memberships | Cloud API | Shared KasiTek Ory login required locally and in production |
| Agent Server connections (`hosts`) | Cloud API | Paired external URL + server identity, workspace/issuer binding, local ceiling; no stored static credential. See [Secure server pairing](../secure-server-pairing.md). |
| Managed deployments | Cloud API | Deployment records now; provisioning worker later |
| Usage and audit | Cloud API | `cloud_control.usage_events` and `audit_events` |
| Managed platform inference & search | Cloud API | Module in `products/cloud/api/src/inference` and `src/search`; free OpenRouter models (default `openrouter/free`) plus billing-managed free-credit/paid tiers, scoped workspace grants, durable bounded accounting and managed web search. See [Managed inference](../managed-inference.md). |
| Managed Nexus entitlements | Cloud API | Workspace entitlement response returns the verified signed Billing snapshot and token; paired Agent Servers fetch it via server assertion from `/v1/entitlements/snapshot`. Delegated token issuance admits workspace seats through canonical Billing seats. See [Managed entitlements](../managed-entitlements.md). |
| Billing and plans | `services/billing` | Owns Paystack subscriptions/top-ups, VAT invoices, AI credit ledger, reservations and signed entitlement snapshots. Cloud API calls it for billing overview/checkout and settles managed usage. See [Billing](../../services/billing/README.md). |
| Agent runtime and configuration | Agent Server (`Kasitek-Labs/agents`) | Reached over HTTP; never copied into this backend |
| Commercial client | `products/cloud/web` | React/Vite app seeded from the Agents console UI |

## Connection model

A workspace has many hosts. A host is either:

- `external`: a customer-operated Agent Server connected through secure pairing. Its
  record binds the Agent Server's signed identity, the exact Cloud issuer/workspace,
  the paired server origin, the local permission ceiling and optional pending pairing
  state. No static Agent Server credential is stored.
- `managed`: an Agent Server instance provisioned by KasiTek. Provisioning will create or attach a host record when the deployment becomes ready.

A workspace owner/admin initiates pairing with a single-use code created by the Agent
Server administrator CLI. Local/private servers exchange directly from the browser with
DPoP-bound short-lived tokens; remote HTTPS servers exchange and proxy through the Cloud
gateway. Every issuance checks the shared KasiTek Ory session and live workspace
membership/role. No agent data is persisted in the control-plane database; records hold
connection metadata and stable references only.

Chat content, transcripts and Draft/Live history stay on the Agent Server; Nexus Chat reads and writes them only through the paired host transport. See [Persistent Chat](persistent-chat.md).

Legacy external links are migrated to `pairing_status = 'unpaired'` with their stored
credential cleared and remain visible as **Re-pair required**. Legacy `/hosts/test` and
`/hosts/external` credential writes return `410 PAIRING_REQUIRED`. See
[Secure server pairing](../secure-server-pairing.md).

## Data

Fresh schema: `cloud_control`. Migrations start at `schema/001_init.sql`.

- `accounts`, `workspaces`, `workspace_members`
- `hosts` (pairing fields added in `004_host_pairing.sql`; `credential_ciphertext` is cleared and unused for paired hosts)
- `pending_pairings`
- `deployments`
- `usage_events`
- `audit_events`
- `inference_*` and `billing_settlement_intents` (durable managed inference/search accounting and recovery, migrations `008_settlement_intents.sql` and `009_search_count_recovery.sql`)
- `schema_migrations`

Cloud signing keys are configured by `CLOUD_TOKEN_SIGNING_KEY` (ES256 private JWK, required
in production) and published at `/.well-known/nexus/jwks.json`. `CLOUD_SECRET_KEY` is no
longer used to store host credentials.

## Authentication

Nexus requires shared KasiTek Ory authorization-code login with PKCE locally and in production. The Ory callback verifies the ID token and sets an HttpOnly, SameSite=Lax signed session cookie (Secure in production and on HTTPS frontends). Sessions expire after 7 days of inactivity and never extend past 30 days from the original login: authenticated requests renew active sessions when half of the 7-day inactivity window remains, preserving the original login timestamp. Expired, tampered or overlong sessions are rejected. Legacy 12-hour session cookies without a login timestamp upgrade using a conservative anchor of expiry minus 12 hours and never resurrect expired cookies. Logout clears the session cookie in the browser. Startup fails closed without the configured Ory client and session secret. There is no development identity mode, header login, local sign-in fallback or bypass. Requests carrying `x-cloud-account-*` identity headers are rejected with `403 IMPERSONATION_NOT_ALLOWED`, while Agent Server connection credentials and workspace-scoped inference grants keep their separate authentication paths.

## Next steps

1. Add managed deployment provisioning and host handoff on completion.
2. Add member invitations/RBAC routes and UI.
3. Add background health checks and usage event ingestion.
