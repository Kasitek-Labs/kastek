# Channels service cutover

Growth uses `services/channels` as the authority for provider apps, OAuth connections, tokens,
publish jobs, webhooks and post insights. The local Growth connection and publish tables remain as
product projections so existing Inbox, agent-channel and social-post references keep working.

## Behavior

- OAuth start, callback completion and account selection go through the channels service when
  `CHANNELS_SERVICE_URL` and `CHANNELS_SERVICE_SECRET` are configured.
- Connected-channel reads sync service summaries into `SocialChannelConnection`. Service-managed
  rows store `managedByChannelsService: true` and `channelsConnectionId`, and clear local tokens.
- Publishing and insights call the channels service for service-managed connections. Legacy local
  connections keep using the existing Growth provider path until they are reconnected.
- `/api/webhooks/channels` verifies the signed service callback before updating publish jobs.
- Growth BYOA app selection uses the service's `appTenantId` scope, so an organisation-level
  provider app applies to its workspace connections without moving credentials into Growth.

When the service is not configured, Growth keeps its existing local provider behavior. This keeps
local and single-product deployments usable without a channels service.

## Configuration

- `CHANNELS_SERVICE_URL`
- `CHANNELS_SERVICE_SECRET`
- `CHANNELS_WEBHOOK_SECRET`

## Verification

- `pnpm build:channels`
- `pnpm test:channels`
- `pnpm build:growth`
- `pnpm test:growth`
- `pnpm verify:boundaries`

`tests/channels-cutover.test.ts` runs the real Growth routes against an isolated PostgreSQL schema
and a mock channels HTTP service. It covers OAuth, connection sync, preflight, publishing,
webhooks, insights, edit and delete without storing provider credentials in Growth.
