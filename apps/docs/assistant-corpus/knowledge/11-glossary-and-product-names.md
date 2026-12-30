# KasiTek Product Names, Former Names, and Glossary

## Current and former product names

Several KasiTek products were renamed without breaking existing workspaces, APIs, or package names. Some folders, API routes, scopes, and older references still carry the earlier labels:

| Current name | Earlier / related name | What it is | Legacy identifier you may still see |
| --- | --- | --- | --- |
| **Nexus** | KasiTek Cloud | Commercial AI Agents control plane connected to Agent Servers | `cloud` in some folders, packages, and routes |
| **Ripple** | KasiTek Growth | Business growth workspace for publishing, campaigns, contacts, bookings, and inbox | `growth` in some APIs, scopes, and plan tiers |
| **Vessel** | KasiTek Agency | White-label agency platform with branded workspaces and client portals | `agency` or `tenant` in some packages and routes |
| **Spectra** | KasiTek Evals | Agent evaluation platform built on the open-source `Kasitek-Labs/evals` harness and CLI | `evals` in CLI commands (`evals serve`) and repo name |

## Key KasiTek and AI terms

- **KasiTek Labs** — The applied AI company and engineering studio behind Nexus, Ripple, Vessel, Spectra, the open-source AI stack, and custom client delivery.
- **Agent Server** — The self-hostable operational server (`Kasitek-Labs/agents`) that executes AI agents and owns their configurations, conversations, runs, knowledge, memory, tools, approvals, and channels. It can run standalone or connect to Nexus.
- **MCP (Model Context Protocol)** — An open protocol supported across Nexus, Ripple, and Spectra for connecting AI agents and clients to external tools and services with structured permissions and authentication (including OAuth 2.1 and bearer tokens).
- **Human-in-the-loop approval** — A safeguard in Nexus and Agent Server where a guarded tool call or action pauses until an authorized human reviewer inspects the context and approves or rejects it.
- **Durable execution** — Crash-resilient workflow execution powered by **KasiTek Execution**, using time-bounded worker leases, fencing tokens, and a committed step journal so long-running tasks and waits survive restarts.
- **ATIF (Agent Trajectory Interchange Format)** — The structured trajectory evidence format (ATIF v2.0) persisted by Nexus and Spectra to inspect agent steps, tool calls, and verifier outcomes during debugging and evaluation.
- **SUL-1.0 (Sustainable Use License v1.0)** — The fair-code license used for Nexus Agent Server Community: free to self-host and modify for internal business, personal, and non-commercial use, with a commercial license required for hosted resale, white-labeling, or commercial redistribution.
- **DPoP-bound token pairing** — The secure server-pairing method used by hosted Spectra to connect to a self-hosted evaluation server using an admin-approved one-time code and short-lived ES256 tokens instead of static browser API keys.
- **KasiTek Identity** — Shared authentication service supporting email, Google, and passkeys where customer sign-in is enabled. Product workspaces and data remain isolated per product.

## Further reading

- [KasiTek Labs documentation hub](https://docs.kasitek.co.za/)
- [Nexus concepts](https://docs.kasitek.co.za/nexus/concepts/)
- [Platform overview](https://docs.kasitek.co.za/platform/)
