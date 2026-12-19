---
title: Ripple troubleshooting
description: Recover failed sign-ins, channel connections, publishes, campaigns and Inbox problems.
---

# Ripple troubleshooting

## I cannot sign in or my workspace is missing

- Confirm you are using the email address that was invited or that owns the workspace.
- If you were invited, open the invitation link again; invitations can expire or be revoked.
- Ask a workspace owner to confirm your membership and role on **Workspace → Team**.
- For shared identity problems, see [Platform accounts and sign-in](/platform/accounts/).

## A channel will not connect

1. Confirm you are an owner or admin, or have permission to manage connections.
2. Check that pop-ups are allowed so the provider sign-in window can open.
3. Confirm the provider account has the required role or Page access.
4. Return to **Connections**, open the connection and inspect the access list.
5. Select **Grant access** or reconnect if a capability is missing.

For provider-specific requirements, see [Social connections](/ripple/operations/social-connections/).

## A post failed to publish

1. Open **Posts** and select the post.
2. Open the activity and read the provider error under **Provider recovery**.
3. Fix the cause: missing access, unsupported media, text limit, expired connection or provider rejection.
4. If the job is **Failed**, select **Retry**.
5. If the job is **Queued** or **Pending**, select **Run now** or **Cancel**.
6. If the outcome is **unconfirmed**, check the provider before retrying so you do not publish twice.

If only some destinations failed, already-published destinations are excluded from retry.

## "Unable to refresh post status"

Ripple could not reach the API to refresh publish jobs. Keep the page open and try again, or refresh the browser. The saved post is not lost. If the problem continues, check your network connection and the deployment status.

## Media is rejected before publishing

Open the review step and read the warning under **Media needs an adjustment before publishing**. Common causes are an unsupported file type, a platform-specific size or aspect ratio limit, or missing TikTok consent. Save the post as a draft, adjust the media, then schedule or publish again.

## A campaign will not launch

- Confirm the WhatsApp connection is healthy and the WABA, phone number and webhook are valid.
- Confirm the selected template is **Approved**.
- Confirm the contact list has selected recipients and that consent rules allow messaging them.
- Confirm a future time is chosen when scheduling.
- If recipients failed, open the campaign and use **Retry failed** after fixing the cause.

## A conversation is missing from Inbox

- Check the channel and account filters in Inbox.
- Confirm the connection has **Receive messages** access.
- For WhatsApp, confirm the WABA and webhook subscription.
- For email, confirm the mailbox connection is ready.
- If the conversation was routed to the Ripple assistant, check the assistant's channel routing.

## Calls will not start

- Confirm a business phone number is connected and ready.
- Allow microphone permission for Ripple in the browser.
- Confirm the workspace has a voice provider configured.

## API requests return 401, 403 or 429

- **401** — the credential is missing, expired or revoked. Create or rotate a key in **Developers → API Keys**.
- **403** — the credential is valid but lacks the required scope, workspace access or feature entitlement.
- **429** — the per-principal rate limit was reached. Wait for the `Retry-After` period and retry with the same request identity where applicable.

See [Public API v1](/ripple/api/public-v1/) and [Agent REST](/ripple/api/agent-rest/).
