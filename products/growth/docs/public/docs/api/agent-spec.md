---
sidebar_position: 3
---

# Agent specification

Standalone Nexus agents use their own configuration and immutable versions. Their initial
configuration contains instructions, approved knowledge and bounded model settings. Delegation,
sandboxes, business-action tools, workflows and schedules are disabled. See the Nexus product
documentation and the independent [`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents)
repository for Agent Server setup and implementation limits.

The former `specVersion` request format and version-management endpoints on this page belonged to
the deleted backend and are no longer supported.

Growth product execution and standalone Nexus configuration are separate contracts. External
clients can use the supported [Growth REST API](./public-v1.md) or [OAuth MCP](./mcp-integration.md)
when enabled by the deployment. Both use Growth's canonical operation schemas and exact-review rules.
