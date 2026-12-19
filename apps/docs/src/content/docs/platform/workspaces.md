---
title: Workspaces and access
description: Understand product workspaces, switching between them, and resolving missing access.
---

# Workspaces and access

## Workspaces are per product

Each KasiTek product keeps its own workspace boundary:

- **Ripple** uses organizations (workspaces) with Owners, Admins and Members.
- **Vessel** uses partner accounts that own one or more businesses; each business has agency staff roles and separate client users.
- **Nexus** groups server connections, deployments, usage and entitlements under a workspace.
- **Spectra** organises work under environments, datasets and jobs rather than a shared account workspace.

A person can belong to workspaces in more than one product. Access in one product does not grant access in another.

## Switch workspace

Use the workspace or business selector in the product's top bar or navigation. The pages you see follow the selected workspace. If a workspace is missing from the selector, your membership may have been removed or the invitation may not have been accepted yet.

## Why an action is unavailable

Check these in order:

1. **Membership** — are you a member of the workspace?
2. **Role** — does your role include the action? For example, only Ripple owners and admins can manage organization settings, and only Vessel owners and admins can manage workspace settings.
3. **Plan or feature** — does the workspace plan or feature flag enable the module?
4. **Connection access** — for connected providers, does the account grant the needed permission?
5. **Backend authorization** — hiding a screen is not the only control; the API also enforces access.

## Remove a member

Workspace owners or admins remove members from the product's team or staff settings. Removing a member does not delete the workspace's content or records. For Vessel client users, remove or revoke access from the client account.

## Related

- [Ripple roles and permissions](/ripple/getting-started/roles-and-permissions/)
- [Vessel roles and access](/vessel/roles-and-access/)
- [Nexus workspaces](/nexus/workspaces/)
