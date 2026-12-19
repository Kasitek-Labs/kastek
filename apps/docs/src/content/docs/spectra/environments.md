---
title: Spectra environments
description: Create sandboxes, connect API environments, update or restart runtimes, and delete environments safely.
---

# Spectra environments

**Environments** lists sandboxes and deployed API environments recorded by the evaluation service. Each environment has a detail page with tabs for overview, agents, published agents, sessions and outcomes where applicable.

## Prerequisites

- Access to Spectra.
- For **Create sandbox**, a deployment with the local provisioner configured: database access, S3/MinIO credentials, a running Restate admin endpoint, Docker socket access, signed Growth/Agents keys and a non-production billing service with sandbox plans. If these are missing, the dialog returns an error.
- For **Connect API**, a deployed product base URL and either a connected sandbox owner session for the same base URL (Create test org) or an application credential with `agents:read`, `agents:manage`, `agents:publish`, `runs:start` and `runs:read` (Use existing credential).

## Create a sandbox

1. Open **Environments** and select **Create sandbox**.
2. Choose the **Product**:
   - **Agents** creates one Nexus/Agents sandbox.
   - **Growth** creates a Ripple/Growth sandbox with a paired Agents runtime.
3. Enter the **Workspace name** (or **Business name** for Ripple).
4. Optionally enter a **Sandbox label**. The label is used only in the client.
5. Select **Create sandbox**.

The dialog creates a real isolated environment, not a record-only entry. Spectra opens the detail page and shows provisioning progress.

**Expected result:** the sandbox becomes active/ready and shows its version, workspace references, agent count, session count and outcome count.

### Sandbox detail tabs

- **Overview** — version, provisioning progress, workspace references and the paired sandbox link.
- **Agents** — create and apply versioned agent configurations. You can create the platform Assistant, customer-service agents or custom agents with advanced overrides. Channels are excluded.
- **Published** — agents currently published in the product workspace; open one to chat.
- **Sessions** — interactive conversations recorded for this sandbox.
- **Outcomes** — saved business results linked to the sandbox.

### Update, restart or delete

- **Update sandbox** applies the current code and schema and records a new sandbox version.
- **Restart runtime** restarts the recorded runtime. The service also checks and self-heals stopped runtimes every 10 seconds.
- **Delete** stops the runtime processes, drops product databases and removes local sandbox files. Deleting either half of a Growth pair deletes both.
- **Delete all** deletes every sandbox and requires typing `DELETE`.

Deletion cannot be undone.

## Connect an API environment

Select **Connect API** to record a deployed product.

### Create test org

Use this when a connected sandbox has an owner session for the same base URL. Enter:

- **Name**
- **Base URL**
- Optional **Organization name** (defaults to the environment name)

Spectra creates an organization, agent and application with the required scopes in the deployment, then connects the environment.

### Use existing credential

Use this when the deployment has already issued an application credential. Enter:

- **Name**
- **Base URL**
- **Organization ID**
- **Application ID**
- **Credential**

Spectra validates the credential with `GET /v1/agents` and stores the secret server-side. The secret is never returned to the browser. The credential needs `agents:read`, `agents:manage`, `agents:publish`, `runs:start` and `runs:read`.

## API environment detail

An API environment uses the same detail page. **Open** runs the agent through `POST /v1/runs` and records the turn in Spectra. The **Activity** panel reads the run trace from `GET /v1/runs/:taskId/activity`. Deleting an API environment removes the stored credential and retires the record; it does not change the deployment or its agents.

## Recovery

| Symptom | What to check |
| --- | --- |
| Create sandbox fails | Provisioner configuration, database privileges, S3/MinIO, Restate admin endpoint, Docker access, signing keys and non-production billing settings. |
| Sandbox stays provisioning | Open the Overview tab for progress and errors. Restart the runtime if it stopped; use Update sandbox after a deployment change. |
| Connect API fails | Confirm the base URL is reachable, the credential is current and has all required scopes, and the organization/application IDs match. |
| Published agent chat fails | Confirm the product workspace and agent are available, then open the session for recorded turns. |
| Delete fails | A paired runtime or database may still be running. Retry; if one half of a Growth pair remains, delete the paired environment too. |

See [Spectra troubleshooting](/spectra/troubleshooting/).
