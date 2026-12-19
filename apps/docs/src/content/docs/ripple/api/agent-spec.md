---
title: Agent specification
description: How Ripple product agents relate to standalone Nexus agents.
---

# Agent specification

Standalone Nexus agents use their own configuration and immutable versions. Their initial configuration contains instructions, approved knowledge and bounded model settings. Delegation, sandboxes, business-action tools, workflows and schedules are disabled. See [Nexus](/nexus/) for the standalone product.

Ripple product execution and standalone Nexus configuration are separate contracts. External clients can use the supported [Ripple Public API v1](/ripple/api/public-v1/) or [OAuth MCP](/ripple/api/mcp-integration/) when enabled by the deployment. Both use Ripple's canonical operation schemas and exact-review rules. Retired `specVersion` request formats and version-management endpoints on this page belonged to a deleted backend and are no longer supported.
