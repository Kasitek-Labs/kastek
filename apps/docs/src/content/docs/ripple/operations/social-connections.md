---
title: Social connections
description: Connect social, messaging, calling and email accounts in Ripple, grant access and recover unhealthy connections.
---

# Social connections

Open **Connections** to add the accounts Ripple uses for publishing, messaging, analytics and calling. Each authorised account appears as a separate connection with its own status and access list.

## Connection health and access

Ripple separates **connection health** from **provider access**. A connection can be healthy while missing access for analytics, messaging, comments or deletion.

- **Connected** — the provider credential is valid.
- **Needs attention** — the connection needs reauthorisation or provider attention.
- **Connecting** — authorisation is still in progress.
- **Revoked** or **Disconnected** — the credential is no longer usable.

Open a connection to inspect its access by feature. Select **Grant access** to request additional permissions without removing drafts, published-post history or assignments.

## Facebook Pages

1. Select **Connect** under Facebook.
2. Choose the access Ripple should request, then continue to Meta.
3. Select the Pages this workspace may use and approve the connection.

Each authorised Page appears as its own connection. Publishing requests Page publishing and engagement-read permissions. Page tasks such as `CREATE_CONTENT` are account evidence and are not sent as OAuth permission names. Completing sign-in alone does not prove the Page can publish; check the returned Page and its permissions.

To add Pages later, choose **Connect** again and use **Edit settings** in Meta to review the Page selection. Pages without a usable Page access token cannot be imported.

### Editing published Facebook posts

Published Facebook-only posts have a separate text/caption editor with **Update on Facebook**. This updates the existing Facebook post. A single photo can be removed with **Remove photo**; **Undo** restores it before saving. Replacing or adding published media is unsupported, and the destination remains unchanged.

Threads does not support editing published posts; Ripple reports that limitation when an agent requests an edit. Threads drafts can still be edited. Other published platforms and processing posts cannot be edited here.

## Instagram

1. Select **Connect** under Instagram.
2. Choose **Instagram Login** for a direct Business or Creator account, or **Meta Login** for the Facebook Page-linked flow.
3. Review the requested access and continue.
4. Approve the connection in the provider.

Direct **Instagram Login** does not require a Facebook Page. It always includes basic account access and groups some feature permissions. Published-media deletion is unavailable through direct login. Ordinary personal accounts are not supported by this integration.

After returning, confirm the intended Instagram identity and granted permissions. A connected status alone does not establish that publishing, messages or analytics work.

## LinkedIn

Select **Connect** under LinkedIn. After one authorisation, Ripple imports the member profile. When organization access is enabled for the app, **Sync Pages** imports Company Pages for which that member has approved publishing access. Each Page appears as its own LinkedIn channel.

Requirements:

- **Profile connection:** OpenID and member publishing access.
- **Page connection:** Community Management API access, organization scopes, and an approved Page publishing role.

If no Pages appear, reconnect after confirming the member's Page role and the app's organization permissions. Ripple's LinkedIn adapter supports public text posts and one image per post. Member analytics and comment management may stay locked until the provider approves the app.

## Threads, TikTok, X and Bluesky

- **Threads** supports publishing and deleting posts owned by the connected account. Editing published Threads posts is unsupported.
- **TikTok** initially requests only `user.info.basic`. Request **Publish content**, **Use media** or **View analytics** during connection or later from the connection details when the app has matching approved scopes. Direct publishing uses `video.publish`; draft upload uses `video.upload`; profile statistics use `user.info.stats`.
- **X** supports text and up to four images per post, subject to account access.
- **Bluesky** supports publishing and deleting posts owned by the account, and image uploads when **Use media** is granted. Bluesky messaging is not supported.

## WhatsApp and email

WhatsApp uses Meta Embedded Signup for setup and reauthorisation. A successful token grant alone does not mean messaging is ready: the selected WABA, phone number and webhook subscription must also be valid.

Email connections power Inbox mailboxes. Open the connection to confirm the mailbox is ready before expecting conversations to appear in Inbox.

## Multi-destination publishing

A post can target multiple connected accounts. Ripple checks every selected account first and shows any missing access, unsupported capability, connection issue, content limit or media issue. Platform-specific variants must be prepared before publishing; Ripple does not silently rewrite an approved variant.

The publish result is tracked per account. After publishing, read the durable batch status for confirmed publications and every target that failed or needs attention. A provider timeout is shown as unconfirmed rather than as a safe retry; check the batch status or provider record before trying again. Accounts already confirmed as published are excluded from a later retry. For a confirmed failure, retry the failed destinations together. Unconfirmed outcomes require provider reconciliation first.

## Supported publishing formats

These formats are implemented by Ripple's current adapters, subject to account permissions and preflight. They do not describe every format a provider supports.

| Destination | Ripple formats |
| --- | --- |
| Facebook | Text; one image |
| Instagram | One image or a carousel of up to 20 images with caption |
| Threads | Text; one image |
| TikTok | Video or photo through the supported upload/HTTPS media flow |
| LinkedIn | Text; one image |
| X | Text; up to four images |
| Bluesky | Text; up to four images |

Use preflight for actual text/media limits and account readiness. A successful connection does not verify publication, analytics, comments or messages.

## Reconnect or remove a connection

- Select **Grant access** or **Reconnect** to reauthorise an existing connection. Reauthorisation preserves drafts, history and assignments.
- Select **Mark revoked** or **Remove** from the connection menu when an account should stop being used. Removing a connection in Ripple does not delete posts already published on the provider.

## Telegram and the Ripple assistant

Create a bot with `@BotFather` in Telegram, then open **Connections → Connect Telegram** and enter the bot name and token. The token is verified and stored by the agent service; Ripple keeps only the bot name, username and connection health. A bot can connect to one Ripple workspace.

To route messages to the Ripple assistant, open **Agents**, use the assistant card menu and choose **Channels**. Link the Telegram bot or an eligible WhatsApp number after confirming the warning. Inbound messages then go to the assistant instead of the Ripple Inbox. Unlink a channel to revoke the assistant route.

Owners and admins can connect and change channels. Members can view the channel list. If Telegram setup is unavailable, the deployment may be missing the channel webhook origin or connection vault configuration.

## Related

- [Ripple quickstart](/ripple/quickstart/)
- [Inbox and conversations](/ripple/operations/conversations/)
- [Ripple troubleshooting](/ripple/troubleshooting/)
