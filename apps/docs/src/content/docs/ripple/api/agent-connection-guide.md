---
title: Agent connection guide
description: Choose between OAuth MCP, Agent REST and Developer API keys for Ripple integrations.
---

# Agent connection guide

For an OAuth-capable MCP client, add the endpoint shown in **Developers → MCP**, sign in and approve a workspace and permissions. See [MCP integration](/ripple/api/mcp-integration/) for token lifecycle, scopes and exact-review execution.

For REST automation, use the same Ripple OAuth connection or create a workspace Developer API key in **Developers → API Keys**. See [Agent REST](/ripple/api/agent-rest/) and [Public API v1](/ripple/api/public-v1/). All transports share canonical operation schemas, authorization and review policy. Internal Ripple agents call those operations directly without an MCP network hop.

Connections remain scoped to Ripple. A standalone Nexus account is not required for embedded Ripple agents. Nexus retains its separate workspace, configuration and deployment journey, documented in [Nexus](/nexus/). Retired installation, local bridge and Studio callback instructions are unsupported.
