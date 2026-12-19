---
title: Vessel troubleshooting
description: Recover partner sign-in, business setup, client invitations, portal domains and email sending problems.
---

# Vessel troubleshooting

## I cannot sign in as a partner

- Partner sign-in uses KasiTek Identity. Use the same email or passkey you registered with.
- If you were invited as a client user, open the activation link instead of registering a partner account.
- For account-wide sign-in problems, see [Platform accounts and sign-in](/platform/accounts/).

## A client did not receive the invitation email

1. Confirm the email address is correct on the client record.
2. Open the client and check whether Vessel shows **Invite Sent** or **Latest Invite Link**.
3. If email delivery is not configured, copy the activation link and send it through a secure channel.
4. If the link expired, invite the user again; a new invite revokes the old pending token.

Never send activation links in public channels.

## A client sees no data or the wrong data

- Confirm the lead or conversation is linked to the correct client account.
- Client users only see records tied to their own client account. If data belongs to another client, it will not appear.
- Confirm the client signed in through the correct business portal. Each business has its own portal address.

## The portal branding does not update

1. Save branding again from the business settings page.
2. Confirm the logo URL is publicly reachable and uses HTTPS.
3. Reload the portal preview or portal page.
4. If a custom domain was recently connected, confirm DNS is verified and the domain is primary.

## A custom portal domain will not verify

- Confirm the domain resolves to the configured portal target host. A typical record is `CNAME portal.kasitek.co.za`.
- Wait for DNS propagation; verification can fail while records are still propagating.
- Confirm there is no conflicting A, AAAA or CNAME record.
- After DNS is correct, select **Verify** again.

## Email sending fails or the sender looks wrong

- Check the **Current sender** preview in **Settings → Email Sending**.
- Confirm the sender name, reply-to email and local part are saved.
- For a custom domain, confirm the domain status is **verified** and all DNS records were added.
- Send a test email to confirm delivery.
- If email delivery is unavailable in the deployment, invitations still expose activation links you can share securely.

## Staff cannot see a module

- Confirm the staff member's role includes access to that module. See [Roles and access](/vessel/roles-and-access/).
- Confirm the workspace feature flag has not hidden the module.
- Hiding a screen is not the only control; backend permission checks also apply.

## Related

- [Clients and invitations](/vessel/clients-and-invitations/)
- [Settings and email sending](/vessel/settings-and-email/)
