---
title: URL structure
description: Main Ripple application routes and API route groups.
---

# URL structure

## Application routes

| Path | Area |
| --- | --- |
| `/` | Public landing page when signed out; workspace overview when signed in |
| `/login`, `/signup` | Authentication |
| `/onboarding` | First-run workspace setup |
| `/workspace` | Overview dashboard |
| `/agents` | Ripple assistants |
| `/inbox` | Conversations |
| `/calls` | Calling and call history |
| `/contacts` | Contacts and lists |
| `/bookings` | Services and appointments |
| `/content` | Posts composer and library |
| `/content/posts` | Post history |
| `/content/calendar` | Scheduled post calendar |
| `/content/media` | Media library |
| `/content/templates` | Content templates |
| `/content/analytics` | Content analytics |
| `/campaigns` | Campaigns |
| `/templates` | WhatsApp templates |
| `/connections` | Connections |
| `/developers` | API keys, MCP, CLI, API reference and resources |
| `/workspace/team` | Team members and invitations |
| `/workspace/settings` | Profile, organization, appearance, notifications, billing and usage |
| `/workspace/notifications` | Notification preferences |
| `/workspace/profile` | Profile settings |
| `/billing` | Billing and usage |

## API route groups

- `/api/auth/*` — browser session and authentication
- `/api/orgs/*` — workspace and organization operations
- `/api/social/*` — social connections and publishing
- `/api/whatsapp/*` — WhatsApp connections, contacts and campaigns
- `/api/inbox/*` — Inbox conversations and messages
- `/v1/*` — Public API and canonical operations
- `/mcp` — OAuth-protected MCP endpoint
- `/health` — unauthenticated health check

## OpenAPI

- `/ripple/api/public-v1.openapi.json` — canonical public API document
- `/api/public-v1.openapi.json` — preserved legacy URL
