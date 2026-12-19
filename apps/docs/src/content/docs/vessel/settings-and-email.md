---
title: Settings and email sending
description: Manage Vessel portal domains, staff invitations, sender details and custom sending domains.
---

# Settings and email sending

Open the business workspace and select **Settings**. Owners and admins can manage the portal address, staff access and email sending.

## Portal address

The settings page shows:

- The hosted portal path, `/portal/{workspace_slug}`.
- The system-managed hosted domain, such as `{workspace_slug}.portal.kasitek.co.za`, which works immediately and remains available as a fallback.
- The expected DNS target host for custom domains.

Add a custom domain under **Custom Domain**, point it at the target host, then select **Verify**. A verified domain can be made **Primary** or removed. See [Business setup and branding](/vessel/business-setup/) for the DNS steps.

## Staff access

Use the staff invitation area to invite an agency staff member by email. When email delivery is unavailable, Vessel shows the activation link directly. Staff members can be removed from the same list where their role allows.

## Email sending

Vessel supports two sending modes:

- **KasiTek-managed shared sending** — the fastest start. You still control the sender name, reply-to email and shared sender local part. The address is generated on the shared KasiTek sending domain, such as `{workspaceSlug}-{localPart}@send.kasitek.co.za`.
- **Custom sending domain** — connect a subdomain such as `mail.clientbrand.com`. Keep the portal domain separate from the sending subdomain.

### Configure shared sending

1. Open **Settings → Email Sending**.
2. Set **Sender name**, **Reply-to email** and the shared sender local part.
3. Select **Save**.
4. Send a test email to confirm delivery.

### Connect a custom sending domain

1. Enter the sending domain, for example `mail.clientbrand.com`.
2. Vessel creates the domain with the email provider and returns DNS records.
3. Copy the DNS records into your DNS provider.
4. Return to Vessel and select **Verify**.
5. Once verified, select the domain as the custom sending domain and save.
6. Send a test email.

**Expected result:** the current sender preview shows the chosen sender name and address, and the domain status becomes verified.

### Which emails use this sender

Client invitation emails resolve the workspace sender automatically, so they send from either the shared KasiTek sending domain or your verified custom sending domain depending on your settings.

### Current limits

Vessel does not currently provide bounce or complaint history, delivery-event dashboards, provider health monitoring or bring-your-own provider support. The provider model is a KasiTek-managed account with per-workspace domains configured through the UI.

## Related

- [Business setup and branding](/vessel/business-setup/)
- [Clients and invitations](/vessel/clients-and-invitations/)
