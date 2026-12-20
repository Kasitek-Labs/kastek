# Nexus control plane

Owner: Platform engineering. Status: scaffolded.

Nexus (formerly KasiTek Cloud) is the commercial control plane for Agent Servers. It supports servers KasiTek hosts and servers customers run themselves behind one workspace model.

## Ownership

| Area | Owner | Notes |
| --- | --- | --- |
| Accounts, workspaces, memberships | Cloud API | Development auth for now; Ory required before production |
| Agent Server connections (`hosts`) | Cloud API | External URL + encrypted credential, health, version, capabilities |
| Managed deployments | Cloud API | Deployment records now; provisioning worker later |
| Usage and audit | Cloud API | `cloud_control.usage_events` and `audit_events` |
| Managed platform inference | Cloud API | Module in `products/cloud/api/src/inference`; fixed free OpenRouter route, scoped workspace grants, durable bounded accounting. See [Managed inference](../managed-inference.md). |
| Billing and plans | `services/billing` | Cloud API verifies entitlements; never stores payment state |
| Agent runtime and configuration | Agent Server (`Kasitek-Labs/agents`) | Reached over HTTP; never copied into this backend |
| Commercial client | `products/cloud/web` | React/Vite app seeded from the Agents console UI |

## Connection model

A workspace has many hosts. A host is either:

- `external`: a customer-operated Agent Server at an origin URL with an optional encrypted bearer credential.
- `managed`: an Agent Server instance provisioned by KasiTek. Provisioning will create or attach a host record when the deployment becomes ready.

Connection checks call `GET /health` on the host origin. Listing agents calls `GET /v1/agents` with the stored credential. No agent data is persisted in the control-plane database; records hold connection metadata and stable references only.

## Data

Fresh schema: `cloud_control`. Migrations start at `schema/001_init.sql`.

- `accounts`, `workspaces`, `workspace_members`
- `hosts`
- `deployments`
- `usage_events`
- `audit_events`
- `schema_migrations`

Credentials are encrypted with AES-256-GCM using `CLOUD_SECRET_KEY`. The API never returns credential ciphertext or plaintext.

## Authentication

Development auth (`CLOUD_AUTH_MODE=development`) resolves an account from optional request headers. Production refuses development auth at startup; the Ory session adapter is the next auth milestone.

## Next steps

1. Wire Ory session verification and remove development auth.
2. Integrate `services/billing` signed entitlement snapshots and plan gates.
3. Add managed deployment provisioning and host handoff on completion.
4. Add member invitations/RBAC routes and UI.
5. Add background health checks and usage event ingestion.
