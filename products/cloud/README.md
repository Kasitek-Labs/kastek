# Nexus

Commercial client and control plane for Nexus, the KasiTek AI Agents Platform (formerly KasiTek
Cloud). Public guides are at `https://docs.kasitek.co.za/nexus/` and source in
`apps/docs/src/content/docs/nexus/`.

- `web/`: React 19 + Vite hosted Nexus client (`@kasitek/cloud-web`). The Nexus screens live in `web/src/nexus-ui/`, migrated from the retired `@kasitek/agents-ui` package; the Agents repository now ships only the headless server/API/SDK.
- `api/`: control-plane backend (`@kasitek/cloud-api`) for accounts, workspaces, paired Agent Server connections, managed deployments, managed platform inference ("Nexus Default"), usage and billing entitlements. See [docs/managed-inference.md](docs/managed-inference.md) for inference setup, quotas, grants and rollback and [docs/secure-server-pairing.md](docs/secure-server-pairing.md) for pairing, DPoP, revocation and rotation.

## Local development

The Cloud API defaults to `CLOUD_STORE=memory` in development and listens on `http://127.0.0.1:4160`. The web client runs on `http://127.0.0.1:3160` and proxies `/api` and `/health` to the API.

```sh
pnpm dev:cloud-api
pnpm dev:cloud
```

Shared KasiTek Ory sign-in is required locally and in production. Set `CLOUD_ORY_ISSUER`, `CLOUD_ORY_CLIENT_ID`, `CLOUD_ORY_CLIENT_SECRET`, `CLOUD_ORY_REDIRECT_URI`, `CLOUD_FRONTEND_URL`, a 32+ character `CLOUD_SESSION_SECRET` (or a 32+ byte `CLOUD_SECRET_KEY`) and `CLOUD_PUBLIC_URL` (the token issuer). Production also requires `CLOUD_TOKEN_SIGNING_KEY` (ES256 private JWK JSON); `CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS` can publish previous keys during rotation. Startup fails closed if the Ory client or production signing key settings are missing. Nexus has no development identity mode, fallback header login or local sign-in bypass; requests carrying `x-cloud-account-*` identity headers are rejected. The local Hydra client is registered from `infra/identity-ory` as `nexus`.

## Backend commands

```sh
pnpm --filter @kasitek/cloud-api dev
pnpm --filter @kasitek/cloud-api test
pnpm --filter @kasitek/cloud-api build
pnpm --filter @kasitek/cloud-api migrate
```

For Postgres persistence, create a dedicated database, copy `api/.env.example` to `api/.env`, set `CLOUD_STORE=postgres`, `CLOUD_DATABASE_URL`, and a 32-byte `CLOUD_SECRET_KEY` (`openssl rand -hex 32`), then run the migration command. Migrations live in `api/schema/` and apply in filename order. Migration `004_host_pairing.sql` disables and clears credentials from legacy console links so they re-pair safely.

## Boundaries

- The control plane owns accounts, workspaces, memberships, paired server connection records, managed deployment records, usage aggregation and entitlement links.
- Agent configuration, conversations, runs, knowledge, memory, tools and channels stay in the Agent Server. The control plane talks to paired servers through short-lived Cloud-signed delegated tokens (direct browser DPoP or authenticated gateway) and never stores a permanent Agent Server API key for a paired link.
- `services/billing` remains the financial system of record. Cloud API calls it as the `agents` product with signed authority: plans, subscriptions, one-time credit packs, AI wallet (micro-USD), invoices and signed entitlement snapshots. Paid/free-credit managed models and `POST /v1/search` reserve and settle credits through the billing service; BYOK provider connections never debit the wallet.
- See [Secure server pairing](docs/secure-server-pairing.md), [Nexus MCP OAuth apps](docs/mcp-oauth-apps.md), [Persistent Chat](docs/architecture/persistent-chat.md) and [docs/architecture/control-plane.md](docs/architecture/control-plane.md) for the target shape and verification commands.

## Product planning

- [Nexus Conversations — observability and basic management](docs/conversations.md) covers the agreed first release and future Ripple and Spectra integration.
