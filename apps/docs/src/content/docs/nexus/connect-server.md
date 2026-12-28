---
title: Connect an Agent Server
description: Add, verify, inspect and remove an external Agent Server connection in Nexus.
---

# Connect an Agent Server

A Nexus connection records the location and credential for an Agent Server. Nexus uses the connection to check health, list agents and open the server's shared workspace.

## Prerequisites

- A Nexus workspace where you can manage connections.
- The Agent Server origin, for example `https://agents.example.com`.
- A bearer credential if the server protects `/health` or `/v1/agents`.

## Add a connection

1. Open **Settings → Connections** and select **Connect Nexus server**.
2. In **Existing server**, enter a name and the running Agent Server’s URL, then choose permissions.
3. Select **Check server**. If enrollment is supported, select **Generate connection command**.
4. Run the displayed CLI or Docker command on the server machine using its local administrator credential. This connects an existing server; it does not install or start one.
5. Return to Nexus, review the claimed server and permissions, then select **Confirm & connect**.

If an administrator has already supplied a single-use code, use **Pairing code** with the server URL instead. A reachable server without enrollment support offers that alternative. Failed checks keep the form open so you can correct the URL and retry. Pending enrollment links reopen the same **Existing server** tab.

## Check connection health

On the connection detail page, select **Check connection**. Nexus re-runs the health check and updates the status, version and last-checked time.

A healthy connection shows:

- **Connected** status.
- The endpoint origin.
- The reported server version, when available.
- **Stored encrypted** when a credential is present.
- Reported capabilities, when available.

## Load agents

Select **Load agents** to read the server's `/v1/agents` response. Each row shows the agent name, ID, state and latest version when reported. This list is a live read from the server; Nexus does not keep a separate agent catalogue.

## Open the shared workspace

When the connection has an endpoint, select **Open workspace**. The shared Agent Server workspace includes:

- Agents and individual agent views
- Activity and run details
- Approvals
- Applications
- Knowledge
- Workflows
- Evaluations
- Memory
- Usage
- Developers
- Settings

Use the breadcrumb or the server selector to return to the Nexus overview or switch servers.

## Remove a connection

Select **Delete** on the connection page and confirm. Nexus removes the connection record and its stored credential. **It does not stop the Agent Server itself.**

## Reuse in Spectra

Tool connections, accounts and grants configured on an Agent Server in Nexus are reused directly by Spectra profile installations without copying credentials or repeating provider sign-in. Revoking or reconnecting a tool on the Agent Server takes effect for installed agents and blocks pre-run launches in Spectra until repaired or rebound.

## Recovery

| Symptom | What to check |
| --- | --- |
| Connection check fails immediately | Confirm the URL includes `https://` or `http://` and is the server origin, not a product page or API path. |
| Server is unreachable | Confirm the server is running and that the Nexus control plane can reach it. Local-only URLs are not reachable from a hosted control plane. |
| Health works but agents fail | Confirm the credential has permission to call `/v1/agents`. A valid health endpoint does not guarantee agent access. |
| Credential was rotated | Delete and re-add the connection, or update it from the connection flow, using the new bearer token. |
| Agents changed on the server | Select **Load agents** again. The list is fetched on demand. |

See [Nexus troubleshooting](/nexus/troubleshooting/) for more failure cases.
