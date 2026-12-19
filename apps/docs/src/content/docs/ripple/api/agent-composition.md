---
title: Agent composition
description: How Ripple's assistants use the shared operation catalogue.
---

# Agent composition

Ripple owns its general assistant, Research, Content and Campaign feature definitions. These use the shared agent execution category with explicit configured capabilities and current Ripple resource permissions. Their names do not create separate runtime engines.

The standalone Nexus product owns customer-service agent setup, published website widgets, messaging deployments and the shared customer Inbox. See [Nexus](/nexus/) for that product.

External clients use the [Ripple Public API v1](/ripple/api/public-v1/) with scoped Developer API keys. Ripple [OAuth MCP](/ripple/api/mcp-integration/) and [canonical REST](/ripple/api/agent-rest/) use the same operation catalogue and exact-review execution as internal agents when enabled by the deployment. Retired installation-management endpoints remain unavailable.
