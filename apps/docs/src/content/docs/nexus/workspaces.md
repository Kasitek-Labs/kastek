---
title: Workspaces and settings
description: Create or switch Nexus workspaces, update account settings, and understand workspace roles.
---

# Workspaces and settings

Nexus groups server connections, deployments, usage and entitlements under a workspace. Each product keeps its own database and authorization boundary, so a Nexus workspace is separate from a Ripple or Vessel workspace.

## Switch workspace

Use the workspace selector in the Nexus shell to choose another workspace you belong to. The Overview, Connections, Deployments and Usage pages follow the selected workspace.

## Create a workspace

1. Open **Settings**.
2. Use the workspace creation form and give the workspace a name.
3. Select **Create**. Nexus switches to the new workspace.

A fresh workspace has no server connections. Use [Connect an Agent Server](/nexus/connect-server/) to add one.

## Account settings

The **Settings** page also shows your account details, appearance/theme control and sign-out. In preview builds, sign-out clears the local preview session. Do not treat a preview session as production single sign-on.

## Workspace OAuth apps

For MCP tools that require a provider OAuth app (Google, Slack, GitHub, Asana, PayPal and Box), a workspace admin can open **Settings → OAuth apps** in the Agent Server workspace. The page shows whether each provider family uses a workspace app or the deployment default, the exact callback URL to register with the provider, and the connector scopes. Client secrets are write-only and are never shown again after saving.

- One Google app covers Gmail, Google Calendar and Google Drive.
- Removing a workspace app restores the deployment app if the deployment has one.
- Changing an OAuth app client ID, overriding the deployment app with a different client ID, or removing an override that falls back to a different client ID keeps existing tokens but requires users to reconnect that tool before it can refresh. Replacing only the client secret keeps existing connections working while the client ID is unchanged.
- Automatic MCP providers such as Linear do not need an OAuth app and continue connecting through their own automatic client registration.
- Custom MCP servers support OAuth only when they support automatic client registration; bearer and no-auth connections remain available.

## Workspace roles

Nexus shows the role attached to your workspace membership. Role names come from the control plane. If a page or action is unavailable, confirm with a workspace owner that your membership includes the needed permission.

## Related

- [Platform workspaces and access](/platform/workspaces/)
- [Platform credentials and API keys](/platform/credentials/)
- [Nexus troubleshooting](/nexus/troubleshooting/)
