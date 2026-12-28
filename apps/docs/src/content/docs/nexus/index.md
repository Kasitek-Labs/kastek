---
title: Nexus
description: Nexus AI Agents Platform documentation. Formerly KasiTek Cloud.
---

<span class="product-kicker">Nexus by KasiTek · AI Agents Platform</span>

# Nexus

Nexus is the commercial control plane for KasiTek Agent Servers. Use it to keep one workspace view of the Agent Servers you connect, the agents they expose, recent run activity, pending approvals, and the usage and entitlements attached to the workspace.

Nexus does not store agent configuration, conversations, runs, knowledge or tools itself. Those stay on each Agent Server. Nexus checks the server's `/health` and `/v1/agents` endpoints and stores connection credentials encrypted.

<div class="product-links">
  <a class="product-link" href="/nexus/quickstart/"><strong>Quickstart</strong><span>Connect a server and confirm it is healthy.</span></a>
  <a class="product-link" href="/nexus/connect-server/"><strong>Connect an Agent Server</strong><span>Endpoint, credential and health checks.</span></a>
  <a class="product-link" href="/nexus/agents-and-runs/"><strong>Agents and runs</strong><span>Find an agent, open a run and read activity.</span></a>
  <a class="product-link" href="/nexus/approvals/"><strong>Approvals</strong><span>Review actions that need a decision.</span></a>
  <a class="product-link" href="/nexus/tools/"><strong>Tools and connections</strong><span>Built-ins, MCP servers, HTTP actions, credentials and tests.</span></a>
  <a class="product-link" href="/nexus/usage/"><strong>Usage and entitlements</strong><span>Check metered usage and plan features.</span></a>
  <a class="product-link" href="/nexus/troubleshooting/"><strong>Troubleshooting</strong><span>Recover failed connections and missing data.</span></a>
</div>

## What you can do in Nexus

- **Manage workspaces.** Create or switch workspaces in **Settings**, and keep servers scoped to the workspace that owns them.
- **Connect external Agent Servers.** Add a server URL and optional bearer credential. Nexus verifies the server before saving the connection.
- **Open the shared Agent Server workspace.** From a connected server, open the full workspace for agents, activity, approvals, tools, applications, knowledge, workflows, evaluations, memory, usage, developers and settings.
- **Configure tools and connections.** Discover and connect MCP servers, manage reusable HTTP credentials, author or import HTTP actions and assign tools to agents through the [Tools and connections](/nexus/tools/) workspace.
- **Inspect the overview.** See server health, deployments, agents, recent runs, pending approvals and usage at a glance.
- **Review usage and plan features.** Usage shows metered totals for the current period; the plan panel shows whether billing is connected and which features the workspace has.

## Before you start

You need:

- A Nexus workspace. If you do not have one yet, ask your KasiTek contact for preview access. Hosted and local Nexus both use the shared KasiTek Ory sign-in; there is no separate development identity or fallback login. Local development points at the local Ory stack using the deployment instructions in the product repository, not production credentials in this public guide.
- The origin of an Agent Server you are allowed to connect, for example `https://agents.example.com`.
- A bearer credential for that server if it requires authentication. Keep it in a secret manager; never paste credentials into docs, tickets or chat.

<aside class="starlight-aside starlight-aside--note">
<p class="starlight-aside__title">Formerly KasiTek Cloud</p>
<p class="starlight-aside__content">Nexus was previously called KasiTek Cloud. Folder names, packages, routes and API names that still use <code>cloud</code> are unchanged.</p>
</aside>

## Related products

- [Ripple](/ripple/) is the business growth workspace for content, channels, leads and conversations.
- [Platform](/platform/) covers shared account, workspace, credential and billing questions.
- [Product telemetry & privacy](/platform/telemetry/) documents optional anonymous product telemetry and opt-out controls.
