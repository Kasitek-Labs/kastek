---
title: Roles and permissions
description: Understand workspace roles, connection access and feature limits in Ripple.
---

# Roles and permissions

Ripple checks permissions at several layers: workspace membership, subscription features, and the access granted to each connected account.

## Workspace roles

Ripple workspaces use three organization roles:

| Role | What it can do |
| --- | --- |
| **Owner** | Everything an admin can do, plus ownership transfer and owner-only billing actions. Every workspace has at least one owner. |
| **Admin** | Invite and manage members, update organization settings, manage connections and billing where permitted, and use workspace features. |
| **Member** | Use the workspace features enabled for the organization. Members cannot manage organization membership or organization settings. |

Owners and admins can change another member's role or remove them from **Workspace → Team**. A member cannot remove themselves if they are the only owner.

## Feature access

Some modules depend on your plan or workspace features:

- **Posts** requires content management access.
- **Content analytics** requires analytics access.
- Connections and campaign tools depend on the connected account's permissions and the workspace plan.

If a navigation item or action is unavailable, confirm with a workspace owner that your role and plan include it.

## Connected account access

Connecting an account does not automatically grant every capability. Ripple shows access per feature:

- **Receive messages** and **Reply to messages** for messaging.
- **Publish content** and **Use media** for publishing.
- **View analytics** for performance data.
- **Manage comments** where the provider supports it.
- **Delete published content** where the provider supports it.

Some permissions can be granted later from the connection details with **Grant access**. Provider restrictions still apply; for example, direct Instagram Login cannot grant published-media deletion, and LinkedIn member analytics or comment management may remain locked until the provider approves the app.

See [Social connections](/ripple/operations/social-connections/) for provider-specific requirements.
