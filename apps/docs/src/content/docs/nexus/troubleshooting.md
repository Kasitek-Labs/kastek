---
title: Nexus troubleshooting
description: Fix common Nexus connection, agent, run, approval and usage problems.
---

# Nexus troubleshooting

## I cannot sign in to Nexus

Nexus requires the shared KasiTek Ory sign-in locally and in hosted deployments; there is no development identity mode or identity-header fallback. Public documentation cannot issue accounts or credentials. Contact [contact@kasitek.co.za](mailto:contact@kasitek.co.za) for preview access.

## "Nexus API unavailable"

The Nexus web client could not reach the control-plane API. If you are running the product locally, confirm the control plane is running and retry. In a hosted environment, check the service status with your administrator.

## The connection check fails

1. Confirm the server URL is the origin, such as `https://agents.example.com`, with no trailing path.
2. Confirm the Agent Server is running and exposes `/health`.
3. Confirm the Nexus control plane can reach the server over the network. A server on `localhost` is not reachable from a hosted control plane.
4. If the server requires authentication, confirm the bearer credential is current.
5. Select **Check connection** again.

## Agents do not load

- Confirm the connection status is **Connected**.
- Select **Load agents** again.
- Confirm the credential has access to `/v1/agents`.
- Confirm the server actually has agents.

## The shared workspace opens but is empty

Nexus opens the server workspace directly from the Agent Server. If the workspace loads but data is missing, check the same data on the Agent Server itself and confirm the credential has the required permissions.

## Tools are missing or cannot be changed

- **HTTP tools unavailable / importers missing** — the Agent Server does not advertise the required `capabilities.tools` flags. Upgrade the Agent Server to a build that includes issue `#176` tool APIs. Existing connections and tool versions stay on the server.
- **Registry search unavailable or Explore disabled** — the server is in curated-only mode or the catalogue is disabled. Use **Recommended** or a custom MCP connection.
- **Built-in tool shows Setup required** — configure the prerequisite, such as a web search provider under **Providers → Web search**. Built-ins are selected per agent.
- **Controls are disabled** — read-only members cannot manage connections, edit or test actions, accept discovery changes or assign tools. Confirm your workspace role and tool permissions on the active Agent Server.
- **An MCP OAuth connection is pending** — complete sign-in in the opened tab, or use **Resume authorization** or **Cancel pending** in **Tools**. Check **Settings → OAuth apps** when a pre-registered provider requires a workspace OAuth app.
- **A tool warning appears before deployment** — review the tool and permission diff in the agent **Deploy** dialog. Changed MCP capabilities require review before acceptance.

See [Tools and connections](/nexus/tools/) for supported capabilities, managed credentials, import behavior, limits and rollback.

## A run failed

Open the run from **Activity** or the Overview. Read the last recorded event to find the failing agent, tool call or provider step. Nexus does not retry or edit runs. Fix the cause on the server and start a new run.

## An approval is missing or stuck

- Confirm the run is waiting for review on the Agent Server.
- Confirm you have permission to review approvals.
- Refresh the approval list.
- If a decision fails, the approval may already be resolved or expired. Open the run to see the current state.

## Usage or plan looks wrong

- **No usage recorded yet** — the period may have no metered events.
- **Plan: None / Billing not configured** — the billing service is not connected to this workspace.
- **Usage differs from the server** — confirm the server connection is healthy and check the server's own usage view.

See [Usage and entitlements](/nexus/usage/) and [Platform billing](/platform/billing/).
