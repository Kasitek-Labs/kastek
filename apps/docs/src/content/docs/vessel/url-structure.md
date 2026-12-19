---
title: URL structure
description: Main Vessel application routes, portal addresses and API route groups.
---

# URL structure

## Portal hosts

- Hosted path: `/portal/{workspace_slug}`
- Hosted subdomain: `{workspace_slug}.portal.kasitek.co.za`
- Mapped custom domain: for example `portal.clientbrand.com`

## Partner and agency routes

| Path | Area |
| --- | --- |
| `/` | Public landing page when signed out; workspace overview when signed in |
| `/register` | Create a partner account |
| `/login` | Partner or tenant sign-in; add `?audience=partner` for partner sign-in |
| `/onboarding` | Create a business after partner sign-up |
| `/app/businesses` | Partner business list |
| `/app/businesses/:id` | Business setup, branding and progress |
| `/app/appearance` | Partner appearance preferences |
| `/clients`, `/clients/:id` | Client accounts and invitations |
| `/leads` | Leads |
| `/content` | Content |
| `/reporting` | Reporting |
| `/nurturing` | Nurturing |
| `/aeo` | AEO |
| `/voice` | Voice |
| `/reviews` | Reputation |
| `/adcreative` | Ad creatives |
| `/billing` | Billing |
| `/settings` | Workspace settings, portal domains and email sending |
| `/activate?token=...` | Client invitation activation |

## Client routes

| Path | Area |
| --- | --- |
| `/client` | Client overview |
| `/client/leads` | Client lead register |
| `/client/conversations` | Client conversations |
| `/client/conversations/:id` | Conversation detail |

## API route groups

- `/api/auth/*` — agency staff session
- `/api/client-auth/*` — invite preview, invite acceptance and client sign-in
- `/api/partner/*` — partner account and businesses
- `/api/workspace/*` — workspace, branding, domains and email sending
- `/api/clients/*` — client accounts, users and invites
- `/api/client/*` — client-scoped overview, leads and conversations
- `/api/public/tenant-context` — public workspace and branding context
