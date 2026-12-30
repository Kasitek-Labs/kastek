# Hosting, Data Boundaries, Privacy, and Security

## Managed cloud vs self-hosting across KasiTek products

Hosting options vary by product and are documented per platform:

- **Nexus Agent Server** — Runs both as a self-hosted service (Docker Compose or Node.js 24 with PostgreSQL and `pgvector`) and behind managed Cloud Nexus. A self-hosted Agent Server can operate standalone through its HTTP API and TypeScript SDK, or connect to hosted Nexus as a control plane.
- **Spectra** — Supports three models: managed hosted workspaces on Spectra's hosted runner, managed workspaces connected to **private runners** inside your own network, and fully self-hosted `evals serve` servers backed by SQLite or PostgreSQL and S3-compatible storage.
- **Ripple and Vessel** — Commercial product workspaces provisioned per deployment. Teams needing specific hosting arrangements can confirm options with KasiTek through [contact@kasitek.co.za](mailto:contact@kasitek.co.za) or [kasitek.co.za/contact](https://kasitek.co.za/contact).

## Workspace isolation and data ownership

KasiTek's architecture separates data and credentials cleanly across products, servers, and user roles:

- **Separate product boundaries** — Nexus, Ripple, Vessel, and Spectra each maintain their own workspace, database, and authorization boundary. Using shared KasiTek Identity across products does not merge workspace data.
- **Agent Server retains data ownership** — Connecting a self-hosted Agent Server to Nexus does not copy or move agent configurations, conversations, runs, knowledge, memory, or tools into Nexus. Nexus stores only the connection metadata and encrypted connection credential.
- **Scoped visitor and client access** — Website chat widget visitors receive opaque, channel-scoped tokens isolated strictly to a single conversation, with no access to workspace APIs, internal traces, or tool arguments. Vessel client users are separated from agency staff and see only records linked to their own client account.
- **Secure server pairing and write-only secrets** — Connecting a hosted Spectra workspace to a self-hosted server uses an admin-approved one-time pairing code and short-lived ES256 DPoP-bound tokens—no static server key is placed in the browser, and hosted Spectra never routes backend requests to localhost. Stored API keys, signing secrets, and channel credentials are write-only and masked in responses.

## Product telemetry and privacy

KasiTek products (`agent-server`, `evals-cli`, `spectra-api`, and `nexus-api`) include optional, privacy-first anonymous product telemetry designed for release adoption, coarse feature usage, and scrubbed crash diagnostics. It is strictly separate from agent execution observability (ATIF trajectories, OpenTelemetry/OTLP traces, and evaluation evidence).

- **Zero outbound requests by default** — No default ingestion endpoint is configured, so products send zero outbound telemetry requests unless an operator explicitly configures `KASITEK_TELEMETRY_ENDPOINT`.
- **Strict allowlist** — Telemetry never collects prompts, model outputs, tool arguments or results, agent/profile/workspace names, raw file paths, repository URLs, API keys, tokens, emails, account or workspace IDs, hostnames, raw IP addresses, or customer content. Error diagnostics are redacted before emission.
- **Operator controls and auditability** — Disable telemetry via `DO_NOT_TRACK=1`, `KASITEK_TELEMETRY=0`, CI defaults (`CI=true`), or `evals telemetry off`. Inspect sanitized payloads locally without sending using `KASITEK_TELEMETRY_DEBUG=1`, and check safe status flags via `GET /v1/telemetry`, `GET /api/telemetry`, or `GET /api/v1/telemetry`. Delivery is fire-and-forget with short timeouts and zero runtime impact on air-gapped or offline environments.

## Compliance certifications, SLAs, and security documentation

KasiTek does not publish a blanket compliance certification, regulatory attestation, or uptime SLA across all products in its public documentation. Organizations evaluating KasiTek for specific security questionnaires, compliance requirements, data-residency questions, or Enterprise SLA terms can contact KasiTek directly at [kasitek.co.za/contact](https://kasitek.co.za/contact) or [contact@kasitek.co.za](mailto:contact@kasitek.co.za) for current documentation.

## Further reading

- [Product telemetry & privacy](https://docs.kasitek.co.za/platform/telemetry/)
- [Platform credentials](https://docs.kasitek.co.za/platform/credentials/)
- [Workspaces and access](https://docs.kasitek.co.za/platform/workspaces/)
- [Spectra connections and pairing](https://docs.kasitek.co.za/spectra/connections/)
