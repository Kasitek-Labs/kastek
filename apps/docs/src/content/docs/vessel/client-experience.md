---
title: Client experience
description: What invited client users see and can do in the Vessel client portal.
---

# Client experience

The client portal is a distinct audience inside the same Vessel web app. After activation and sign-in, a client user lands on `/client`.

## What a client user sees

The client portal includes:

- **Overview** — client home summary and quick links.
- **Leads** — the client-scoped lead register.
- **Conversations** — conversation list and detail.

## Client home

The client home shows:

- Total client users
- Total conversations
- Open conversations
- Total leads
- Total messages

It also links directly to the lead register and conversation hub.

## Lead register

Client users can:

- Search their leads
- View source and status
- See lead score
- See company and created date

Only leads linked to the authenticated client account are returned.

## Conversations

Client users can:

- Search conversations
- Open a conversation detail page
- Read the message timeline

The backend verifies that each requested conversation belongs to the authenticated client account before returning data.

## Access isolation

Client users only see data tied to their own client account (`tenant_client_id`). The isolation is enforced in the backend, not only by hiding screens in the UI.

## Branding

The portal uses the business's display name, colors and logo configured in [Business setup and branding](/vessel/business-setup/). The client sees the agency's brand rather than KasiTek branding.

## Related

- [Client help](/vessel/client-help/)
- [Clients and invitations](/vessel/clients-and-invitations/)
