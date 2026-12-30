# Nexus Assistant Overview

## What Nexus covers

Nexus is the commercial control plane for KasiTek Agent Servers. Workspace members use Nexus to connect external or hosted Agent Servers, inspect server health, author and deploy immutable agent versions, configure tools, MCP servers, and HTTP actions, manage knowledge bases, review pending approvals, attach website chat widgets and messaging channels, and view workspace usage and entitlements.

## Ownership boundary between Nexus and Agent Server

Each Agent Server owns its agent configurations, conversations, runs, knowledge bases, memory, tools, approvals, and channel endpoints. Nexus connects over HTTP (`/health`, `/v1/agents`, and server workspace APIs), storing only the connection record and encrypted connection credential. Removing a connection in Nexus does not stop or delete the Agent Server.
