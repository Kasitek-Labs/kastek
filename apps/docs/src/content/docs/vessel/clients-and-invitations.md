---
title: Clients and invitations
description: Create Vessel client accounts, invite client users and activate client access.
---

# Clients and invitations

Vessel separates **agency staff** from **client users**. Client users are invited into a specific client account and only see data linked to that client.

## Create a client account

1. Open the business workspace and select **Clients**.
2. Select **Add Client**.
3. Enter:
   - **Client Name**, for example `Harbor Dental`.
   - **Client Admin Email**, optional but recommended so the first admin can be invited.
   - **External reference**, optional, for example a CRM ID.
4. Select **Create Client**.

**Expected result:** the client appears in the client directory with its generated slug. Open it to manage details and users.

## Invite a client user

1. Open the client account.
2. Under users, choose **Invite User**.
3. Enter the user's email and optional name.
4. Choose a role:
   - **Owner** — full access to this client account.
   - **Member** — day-to-day access to this client account.
5. Select **Send Invite**.

When an invite is created, any earlier pending invite for that user is revoked, an activation token is generated and an email is sent if workspace email delivery is configured. If email delivery is not configured, Vessel shows the activation link directly so you can pass it to the client securely.

**Expected result:** the client detail page shows **Invite Sent** or **Latest Invite Link**, and the user appears under invited users.

## Client activation

1. The client opens the activation link, which opens `/activate?token=...`.
2. Vessel shows the invited email and client account name.
3. The client sets a password (at least 8 characters) and confirms it.
4. Select **Activate client access**.
5. Vessel signs the client in and redirects to `/client`.

The activation link expires and can only be used once. If it expires, invite the user again.

## Client sign-in

Client users sign in from the portal sign-in page. Vessel routes client users to `/client` and agency staff to the workspace. Both audiences can use the same login screen; the backend decides which audience the credentials belong to.

## Access isolation

Client users only see records tied to their own `tenant_client_id`. This is enforced by the backend, not only by hiding screens in the UI. A client user cannot see another client's leads, conversations or portal data.

## Related

- [Roles and access](/vessel/roles-and-access/)
- [Client experience](/vessel/client-experience/)
- [Settings and email sending](/vessel/settings-and-email/)
