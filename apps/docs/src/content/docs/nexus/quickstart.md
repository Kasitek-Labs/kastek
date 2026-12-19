---
title: Nexus quickstart
description: Connect an Agent Server to Nexus and confirm agents and run activity are visible.
---

# Nexus quickstart

**Goal:** connect one Agent Server to a Nexus workspace and confirm that Nexus can read its health and agents.

**Prerequisites**

- A Nexus workspace you can sign in to.
- An Agent Server origin that is reachable from the Nexus control plane.
- A bearer credential for the server, if the server requires one.

**Required role:** workspace member with permission to manage server connections.

## 1. Open Connections

In Nexus, open **Settings → Connections**. If the workspace has no servers yet, the Overview also shows **Connect Agent Server**.

## 2. Enter the server details

Select **Connect Agent Server** and fill in:

| Field | What to enter |
| --- | --- |
| **Name** | A short label shown in this workspace, for example `Production Agent Server`. |
| **Server URL** | The origin only, for example `https://agents.example.com`. Do not append `/v1`. |
| **API credential** | Optional bearer token used for health checks and agent requests. Nexus stores it encrypted. |

Select **Connect**. Nexus checks the server health endpoint and saves the connection only after the check succeeds.

**Expected result:** Nexus opens the connection detail page, the server shows **Connected**, and the endpoint and version are listed under **Connection**.

## 3. Load the server's agents

On the connection page, select **Load agents**. Nexus calls the server's `/v1/agents` endpoint.

**Expected result:** the **Agents on this server** panel lists each agent with its ID and latest version when reported.

## 4. Open the server workspace

Select **Open workspace**. The shared Agent Server workspace opens inside Nexus, with navigation for Agents, Activity, Approvals, Applications, Knowledge, Workflows, Evaluations, Memory, Usage, Developers and Settings.

If the workspace Overview shows a server, select **Overview** from the main navigation to see agents, recent runs, pending approvals and usage for the first connected server.

## If something does not work

- **"Name and server URL are required"** — fill in both fields before selecting Connect.
- **Connection is unreachable or unhealthy** — confirm the URL is the server origin, the server is running, and the Nexus control plane can reach it over the network. Then select **Check connection** on the detail page.
- **Agents list is empty or unauthorized** — confirm the bearer credential is valid and has access to `/v1/agents`. Update the connection if the credential changed.
- **Run details are missing** — Nexus reads run data from the Agent Server. Check that the server is connected and the agent actually recorded a run.

For more detail, see [Connect an Agent Server](/nexus/connect-server/) and [Troubleshooting](/nexus/troubleshooting/).
