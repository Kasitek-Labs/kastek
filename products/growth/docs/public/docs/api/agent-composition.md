---
sidebar_position: 4
---

# Agent composition

Growth owns its general assistant, Research, Content and Campaign feature definitions. These use
the shared Agents business execution category with explicit configured capabilities and current
Growth resource permissions. Their names do not create separate runtime engines.

Standalone Nexus deployments own customer-service agent setup, published website widgets,
messaging deployments and the shared customer Inbox. Agent Server capability support and setup are
documented in the Nexus documentation and the independent
[`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository.

External clients use the [Growth REST API](./public-v1.md) with scoped Developer API keys.
Growth [OAuth MCP](./mcp-integration.md) and [canonical REST](./agent-rest.md) use the same operation catalogue and exact-review execution as internal agents when enabled by the deployment. Retired installation-management endpoints remain unavailable.
