---
title: Content analytics
description: Review performance metrics synced from connected social accounts in Ripple.
---

# Content analytics

Open **Content → Analytics** to review performance data for connected social accounts and published posts.

## What the page shows

- Account-level and post-level performance metrics that the provider exposes.
- Sync status for each connected account.
- Metrics such as reach, engagement and audience data where the provider supports them.

Provider permissions determine which metrics are available. If a connection is missing **View analytics** access, grant it from [Connections](/ripple/operations/social-connections/) and wait for the next sync.

## Sync status

- **Synced** — the latest metrics were retrieved.
- **Retry scheduled** or **Retry later** — the provider or deployment reported a temporary problem. Ripple retries automatically where supported.
- **Permission required** — reconnect or grant analytics access for the account.

## If numbers look wrong or missing

- Confirm the account has analytics access and the connection is healthy.
- Wait for the next sync; provider metrics can arrive with a delay.
- Compare the date range and account filters.
- Some providers do not expose every metric for every post type.
