---
title: Roles and access
description: Vessel agency staff roles, client roles, route access and backend enforcement.
---

# Roles and access

Vessel has two separate audiences: agency staff (tenant users) and client users. Each has its own roles and route access.

## Agency staff roles

| Role | Typical access |
| --- | --- |
| `owner` | Full workspace access, including settings, clients, billing and team management. |
| `admin` | Workspace administration, clients, settings and operational modules. |
| `account_manager` | Clients, leads, content, reporting, nurturing, reputation and ad creatives. |
| `viewer` | Dashboard and reporting. |
| `support` | Leads, conversations, nurturing, voice and reputation. |
| `sales_manager` | Dashboard and leads. |
| `content_manager` | Content, AEO and ad creatives. |
| `automation_manager` | Nurturing, voice and automation-related areas. |

## Route access by module

| Module | Roles |
| --- | --- |
| Dashboard | All staff roles |
| Clients | owner, admin, account_manager |
| Leads | owner, admin, account_manager, sales_manager, support |
| Content | owner, admin, account_manager, content_manager |
| Reporting | owner, admin, account_manager, viewer |
| Nurturing | owner, admin, account_manager, automation_manager, support |
| AEO | owner, admin, account_manager, content_manager |
| Voice | owner, admin, automation_manager, support |
| Reputation | owner, admin, account_manager, support |
| Ad creatives | owner, admin, account_manager, content_manager |
| Settings and Billing | owner, admin |

Workspace feature flags can hide modules in addition to role checks.

## Client user roles

Client users have a separate auth audience and do not use the agency staff role system. The invite UI exposes:

- **Owner**
- **Member**

Client users are scoped to their own client account and can access only client routes such as `/client`, `/client/leads`, `/client/conversations` and `/client/conversations/[id]`.

## Enforcement

Role checks exist in both layers:

- Frontend route protection in the Vessel app.
- Backend permission checks on tenant and client API routes.

Hiding a screen in the UI is not the only control. Backend handlers validate access for sensitive operations such as managing workspace settings, inviting client users, creating leads and reading tenant summaries.

## Related

- [Clients and invitations](/vessel/clients-and-invitations/)
- [Client experience](/vessel/client-experience/)
