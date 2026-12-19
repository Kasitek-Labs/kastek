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

## Workspace roles

Nexus shows the role attached to your workspace membership. Role names come from the control plane. If a page or action is unavailable, confirm with a workspace owner that your membership includes the needed permission.

## Related

- [Platform workspaces and access](/platform/workspaces/)
- [Platform credentials and API keys](/platform/credentials/)
- [Nexus troubleshooting](/nexus/troubleshooting/)
