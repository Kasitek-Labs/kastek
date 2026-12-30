# Nexus and KasiTek Agent Server

## What is Nexus?

**Nexus** (formerly KasiTek Cloud) is KasiTek's AI Agents platform and commercial control plane for deploying, managing, and operating AI agents across connected Agent Servers. From a single workspace, teams inspect server health, manage agents and immutable versions, monitor live run activity, review pending approvals, configure tools and knowledge bases, manage channels, and track workspace usage and plan entitlements.

## What is the difference between Nexus and an Agent Server?

Nexus and the Agent Server have a strict, intentional separation of ownership:

- **Agent Server** executes agents and owns agent configuration, conversations, runs, transcripts, knowledge bases, memory, tool definitions, credentials, approvals, and channel endpoints. It runs completely standalone as a headless service with a versioned `/v1` HTTP API, SSE streams, and the official Apache-2.0 TypeScript SDK (`@kasitek/agents-client`).
- **Nexus** connects to one or more Agent Servers over HTTP (verifying `/health` and `/v1/agents`) and gives teams a unified web control plane and workspace view. Nexus stores the connection record and encrypted connection credential, and reads or manages the server through its API—it does not copy or take ownership of the Agent Server's agent data.

Deleting a connection in Nexus removes only the connection record and stored credential from Nexus; it does not stop the Agent Server or delete its data.

## Core AI agent capabilities

Agents running on a KasiTek Agent Server and managed through Nexus support practical production workflows:

- **Versioning and live deployments** — Author agent drafts safely, publish immutable versions, and pin live deployments so external visitors and users never see unfinished prompts or unapproved tool changes.
- **Knowledge and hybrid RAG** — Upload PDF, DOCX, PPTX, Markdown, HTML, CSV, and JSON documents for heading-aware hybrid retrieval with citations, alongside optional web search providers (Tavily, Brave, and Exa).
- **Tools, MCP servers, and HTTP actions** — Enable built-in tools (Web search, Web fetch, System health, Current time, Calculator, and JSON extract), connect curated or custom **MCP servers** (OAuth 2.1, bearer token, or no auth, with automatic tool discovery and staged diff reviews), and author custom **HTTP actions** backed by reusable named connections, OpenAPI 3.0/3.1 import, cURL import, HMAC-SHA256 request signing, and dry-run/live testing.
- **Human-in-the-loop approvals** — Configure approval policies so guarded actions pause before executing. Authorized reviewers inspect the proposed action, agent, and recorded context in Nexus and approve or reject it before the run continues or stops.
- **Multi-provider models** — Connect OpenAI, Anthropic, Google, DeepSeek, OpenRouter, or other OpenAI-compatible model endpoints without locking into a single model vendor.
- **Flexible execution modes** — Run agent workloads `inline` inside the API process, through a PostgreSQL `queue` worker, or in `engine` mode backed by KasiTek Execution for step-level crash recovery and durable waits.

## Deploying agents to website chat and messaging channels

Any live deployed agent on an Agent Server can be published directly to external customer channels, keeping drafts isolated from public traffic:

- **Website chat widget** — Embed an agent on any approved website with a single `<script>` tag. The lightweight Shadow DOM widget supports custom branding (light and dark themes, brand accent color, greeting, and launcher position with desktop/mobile preview in Nexus), allowed-domain origin enforcement, pause/resume controls, and strict visitor session isolation using channel-scoped visitor tokens that cannot access workspace APIs.
- **Safe public streaming** — Public conversation streams expose only assistant replies and safe status events (`text.delta`, `message.completed`, `run.completed`, `run.failed`). Internal traces, tool arguments, reasoning deltas, and credentials never reach visitors.
- **Messaging channels** — Connect live agents to **WhatsApp Cloud API** (including Facebook / Embedded Signup flow), **Instagram DM**, **Facebook Messenger** (unified Facebook OAuth setup), and **Telegram** using workspace or BYO credentials, with webhook signature verification, durable inbound/outbound delivery, and usage/spend guardrails.
- **Custom frontends** — Applications that want a custom interface can integrate directly against the public conversation API and browser SDK instead of using the default widget.

## Managed Cloud vs Self-Hosted Community and Enterprise

KasiTek offers Nexus and Agent Server in three editions:

- **Community (Free, Self-Hosted)** — Full headless Agent Server and Docker Compose stack under the Sustainable Use License v1.0 (`SUL-1.0`) for internal business, personal, and non-commercial use. The `@kasitek/agents-client` TypeScript SDK is licensed separately under Apache-2.0.
- **Enterprise** — Self-hosted deployment with enterprise governance, support, and commercial licensing (required for commercial redistribution, white-labeling, or offering Nexus as a hosted service). Contact [contact@kasitek.co.za](mailto:contact@kasitek.co.za).
- **Managed Cloud** — Fully managed Nexus hosted by KasiTek. Customer sign-in for hosted Nexus is currently rolling out; join the [waitlist](https://kasitek.co.za/waitlist) or email [contact@kasitek.co.za](mailto:contact@kasitek.co.za) for preview access.

## Further reading

- [Nexus overview](https://docs.kasitek.co.za/nexus/)
- [Tools and connections](https://docs.kasitek.co.za/nexus/tools/)
- [Approvals and reviews](https://docs.kasitek.co.za/nexus/approvals/)
- [Connect an Agent Server](https://docs.kasitek.co.za/nexus/connect-server/)
- [Nexus Agent Server on GitHub](https://github.com/Kasitek-Labs/agents)
