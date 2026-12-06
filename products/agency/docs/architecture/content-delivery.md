# Content repurposing, agency queue and delivery

The shared Content Studio is mounted in each client hub under `/clients/:id/content`. Agency staff
can create social posts, ad creatives, emails and blog drafts, schedule them, request approval and
publish approved social content through `services/channels`.

## Repurposing

Agency supports `POST /api/workspace/deliverables/:id/repurpose` with one or more targets:

```json
{ "targets": [{ "type": "email" }, { "type": "blog_post" }, { "type": "social_post", "platform": "linkedin" }] }
```

Each target creates a draft linked by `content_group_id`. The source receives a group ID when it
does not have one. Shared fields are adapted to the target contract; media and campaign stay
attached. The shared Content Studio exposes the same action through its Repurpose dialog and calls
this endpoint through the Agency adapter.

## Agency content queue

`/app/content` is the cross-client queue. It shows:

- content awaiting client approval, oldest first;
- scheduled content in the next 30 days;
- links back to each client hub's Content section.

The data comes from `GET /api/agency/content`, scoped to the signed-in agency's active client
workspaces.

## Delivery and export

`POST /api/workspace/deliverables/:id/deliver` accepts `kind: "email" | "blog" | "ad"` for an
approved, scheduled or published deliverable.

- Email returns an ESP-ready package with subject, preview text, Markdown and HTML.
- Blog returns Markdown, HTML, slug, excerpt and SEO fields.
- Ad returns a paused-draft payload. Spend is never activated.

The response is downloadable from the Content Studio. When
`CONTENT_DELIVERY_WEBHOOK_URL` is set, `deliver: true` posts the package to that hook. An optional
`CONTENT_DELIVERY_WEBHOOK_SECRET` is sent as `x-kasitek-delivery-secret`.

## Metrics

Social insight sync through `services/channels` writes an aggregate row into
`workspace_campaign_metrics` with source `integration`. Client Reports and campaign reports read
the same table, so published-post impressions and engagements appear without a separate reporting
path.

## Verification

- `pnpm build:agency`
- `pnpm test:agency`
- `pnpm build:growth`
- `pnpm test:growth`
- `pnpm verify:boundaries`

`products/agency/api/tests/channels.test.ts` covers repurpose, delivery packages, the agency
content queue and insight-to-campaign-metric sync against disposable PostgreSQL.
