# Social channels and publishing

Agency uses `services/channels` as the authority for provider apps, OAuth connections, tokens,
publish jobs, webhooks and post insights. Agency does not store provider credentials for
service-managed connections.

## Surfaces

- **Agency Settings → Channel apps** configures optional BYOA credentials per provider. Unset
  providers use the KasiTek platform application.
- **Client Hub → Settings → Social channels** connects Facebook, Instagram, Threads, LinkedIn,
  TikTok, X and Bluesky accounts for the selected client. LinkedIn connections can switch between
  a member profile and an organisation page.
- **Client Hub → Content** shows the publish panel for approved and scheduled items. Publishing a
  scheduled item enqueues a channels job. Outcomes update the deliverable status, live URL and
  published timestamp.
- **Client Hub → Settings** shows connected channels and their token health. Disconnecting removes
  the agency connection.

## Configuration

Agency reads three optional values:

- `CHANNELS_SERVICE_URL` — internal channels service origin.
- `CHANNELS_SERVICE_SECRET` — shared authority secret.
- `CHANNELS_WEBHOOK_SECRET` — callback signing secret.

When they are absent, social channel controls are hidden and publishing is unavailable. Content
drafting, approval and scheduling continue to work.

## Integration

Agency calls the service through `@kasitek-labs/server-support/channels-client`. Signed product
callbacks land on `/api/webhooks/channels`; the handler verifies the signature before updating a
deliverable. Agency request routes live under `/api/agency/channels` and
`/api/workspace/channels`.

Provider apps created in Agency Settings are scoped to `agency:<agencyId>`. Client workspace OAuth
flows pass that scope as `appTenantId`, so a partner-level override is used without sharing the
credential with the client workspace.

## Verification

- `pnpm build:channels`
- `pnpm test:channels`
- `pnpm build:agency`
- `pnpm test:agency`
- `pnpm verify:boundaries`

The Agency channels integration test covers BYOA app CRUD, OAuth start and callback, preflight,
publish, signed webhooks, insights sync and disconnect against a disposable PostgreSQL schema.
