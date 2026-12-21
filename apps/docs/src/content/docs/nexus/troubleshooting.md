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
