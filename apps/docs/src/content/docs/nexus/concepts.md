---
title: Nexus concepts
description: How Nexus relates to Agent Servers, agents, runs, deployments and workspaces.
---

# Nexus concepts

## Workspace

A workspace is the top-level container in Nexus for server connections, managed deployments, usage and plan entitlements. A person can belong to more than one workspace.

## Agent Server

An Agent Server runs agents and owns agent configuration, conversations, runs, knowledge, memory, tools and channels. Nexus connects to an Agent Server over HTTP:

- `GET /health` checks reachability and server health.
- `GET /v1/agents` lists agents.
- The shared workspace uses the server's own API for agents, activity, approvals, applications, knowledge, workflows, evaluations, memory, usage, developers and settings.

## Connection

A connection is Nexus's record of an Agent Server. It holds the display name, endpoint URL, optional encrypted credential, last-known status, version, capabilities and last-checked time.

Deleting a connection removes the record and credential from Nexus. It does not stop the server.

## Managed deployment

A deployment is a Nexus record for a KasiTek-hosted deployment. A managed deployment can receive an endpoint when provisioning completes; until then it has no endpoint to open.

## Agent and run

An **agent** is a configured assistant on an Agent Server with a stable ID and versions. A **run** is one execution of an agent. Runs and their traces stay on the Agent Server; Nexus reads and displays them.

## Approval

An approval is a pending decision requested by an agent before it performs a guarded action. Approvals are owned by the Agent Server and surfaced in the shared workspace.

## Usage and entitlement

Usage is a metered total reported to Nexus for a period. An entitlement describes which plan features are enabled for the workspace. The billing service remains the system of record; Nexus shows the current snapshot.

## Related products

- [Nexus overview](/nexus/)
- [Agents and runs](/nexus/agents-and-runs/)
- [Spectra concepts](/spectra/concepts/)
