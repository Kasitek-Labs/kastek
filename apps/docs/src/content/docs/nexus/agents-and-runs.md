---
title: Agents and runs
description: Find an agent on a connected Agent Server, open a run, and read activity and failures.
---

# Agents and runs

Nexus reads agents and run activity from each connected Agent Server. Use it to find what happened without opening the server's own console.

## Prerequisites

- A connected and healthy Agent Server in the current workspace.
- The server must have recorded at least one agent run to show activity.

## Find an agent

1. Open the server connection or select the server in the workspace selector.
2. Select **Open workspace**.
3. Open **Agents** to see the server's agents, or select an agent from the Overview list.

Agent details, configuration, versions, knowledge, tools and memory remain owned by the Agent Server. Nexus displays them through the shared workspace.

## Create an agent

Select **New agent**, choose its name, model and tools, then select **Create agent**.
Nexus saves the configuration and publishes the first runnable version before opening chat.
This requires author and deploy access. Server validation still applies. If publishing fails,
Nexus opens the saved agent with an error so you can fix it and retry deployment without
creating another agent. Later edits retain the existing draft-and-deploy workflow.

## Choose a model in chat

Open the model picker beside the chat input to search models available through your connected
providers. The selection applies to that conversation. Reset it to use the agent's deployed
model again.

Models with supported reasoning controls show **Reasoning effort** in the picker.
Choose one of the levels returned by the Agent Server, or **Auto** to let the provider use its
default. Models without advertised effort levels show no effort controls. Changing to one of
those models clears an earlier effort selection.

A saved chat restores its model and effort when reopened. During a model update, wait for
the save to finish before choosing an effort. A failed update leaves the saved selection in place.

## Connect a website widget

Open an agent and select **Channels** to configure website chat for that agent. Channel
configuration, allowed origins, appearance, limits and readiness are owned by the Agent Server;
Nexus reads the channel catalogue and saved channel responses directly from it.

Select **Create channel** with one allowed origin per line to add a Website Widget channel.
A channel shows **Agent not deployed** until the agent has an active Live deployment. Other
readiness states come from the Agent Server, including a paused channel, missing origins or an
unset public URL.

The channel sections cover:

- **Appearance** groups Identity, Style and Launcher controls, with visual Light/Dark choices,
  accent presets and a custom color field. **Size and spacing** expands to show pixel dimensions.
  The centered preview shows unsaved changes using the real widget, with Desktop/Mobile views.
  **Save changes** writes the appearance and checks the channel revision. The live widget keeps
  its configured corner position.
- **Install** shows the server-generated embed snippet, script URL and a minimal HTML example.
  Copy the snippet into an allowed origin. The embed snippet is unavailable when the server
  public URL is unset.
- **Domains** manages exact allowed origins. Localhost HTTP origins are allowed; all others use
  HTTPS.
- **Settings** updates the channel name, active or paused status and usage limits, shows the
  current revision, and deletes the channel after confirmation.

Author access is required to create or change a channel. Read access can still view settings,
copy the install snippet and use the preview. A revision conflict asks you to reload the latest
channel before saving again.

## Connect a messaging channel

Select **Add channel** and choose a messaging provider from the catalogue: **WhatsApp Cloud API**,
**Facebook Messenger**, **Instagram DM**, or **Telegram Bot**. The Agent Server owns the available
providers, credential fields and routing requirements.

Enter the provider routing IDs for that channel. Routing fields follow the Agent Server contract:
phone number ID for WhatsApp, Page ID for Facebook, account and Page IDs plus login mode for
Instagram, and bot ID for Telegram. Author access is required to save routing or credentials.

Credentials are write-only. Enter the app secret, access token or bot token to store it; saved
values are never returned to the browser. After a read, saved credential fields show the masked
hint returned by the Agent Server, and blank inputs keep the stored value unchanged.

Each messaging channel shows a server-generated webhook URL to copy into the provider. Leave the
verify token field blank on create to generate a token, or enter your own. A generated verify
token is displayed only once after create or rotate; copy it before dismissing the panel. It is
not stored in browser storage and cannot be viewed again. **Rotate verify token** invalidates the
previous token and shows the new one once. Update the provider webhook configuration after
rotating.

Messaging settings also cover the channel name, active or paused status, usage limits, delete
confirmation, readiness and the last webhook event. Readiness comes from the Agent Server and
reports **Missing credentials** until the required credentials and verify token are stored.
Create and save actions check the channel revision and ask you to reload after a conflict.

## Open a run

1. From the server workspace, open **Activity**.
2. Select a run to open its detail view, or select a recent run from the Overview.
3. Review the run status, agent, timestamps and recorded events.

From a run you can trace which agent ran, whether it completed or failed, and what the Agent Server recorded. If a run is waiting for a person, check [Approvals](/nexus/approvals/).

## Read a failed run

When a run fails:

1. Open the run from **Activity** or the Overview.
2. Check the status and the last recorded event.
3. Identify the failing agent, tool call or external step in the run trace.
4. Fix the underlying cause on the Agent Server or its connected provider, then start a new run from the Agent Server.

Nexus is a control-plane view. It does not retry or rewrite agent runs on the server. For server-side recovery steps, use the Agent Server operator guide and your own runbook.

## What Nexus stores

| Data | Owner |
| --- | --- |
| Agent configuration, versions, knowledge, tools and memory | Agent Server |
| Runs, transcripts and activity | Agent Server |
| Server connection record, endpoint and encrypted credential | Nexus |
| Workspace, memberships, managed deployment records and usage aggregation | Nexus |
| Plan entitlements | Billing service via Nexus |

## Common questions

**Why is an agent missing?** Select **Load agents** on the connection page. The server may have no agents, or the credential may not have access to `/v1/agents`.

**Why is Activity empty?** The server may have no recorded runs, or the run history may be unavailable from the current credential.

**Why does the Overview show a different server?** The Overview uses the first connected server with an endpoint. Use the server selector to switch to another connection.
