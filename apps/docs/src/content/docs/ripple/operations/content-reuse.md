---
title: Posts, media and templates
description: Compose, schedule and publish Ripple posts; manage the media library and reusable templates.
---

# Posts, media and templates

Open **Posts** from the Content section of the navigation. The workspace has four steps in the post composer: choose destinations, write the post and add media, tailor versions, then review and publish.

## Create a post

1. Open **Posts** and select **New post**.
2. On **Choose destinations**, select one or more platforms that support manual publishing and choose a connected account for each. You can also choose **Draft** for a platform to prepare a draft without a connected account yet.
3. Select **Continue**.
4. Write the post text, add media from the media library or upload new media, and optionally select **Draft with agent**.
5. Select **Continue**.
6. On **Tailor versions**, adjust the text for each destination and set each variant's status to **Draft**, **Approved** or **Needs edits**. Select **Continue**.
7. On **Review and publish**, check the preview and any warnings. Then choose one of:
   - **Save draft** — save without publishing or scheduling.
   - **Schedule post** — choose a future date and time under **Schedule for** and save it as scheduled.
   - **Post now** — publish immediately.

**Expected result:** Ripple saves the post and shows it in the posts list with its status and per-destination publish jobs.

## Check a post's status

Open **Posts** and find the post. The list and post detail show the overall status and each destination's publish job.

- **Draft** — saved but not scheduled or published.
- **Scheduled** — waiting for its scheduled time.
- **Published** — the provider confirmed publication.
- **Failed** — the provider rejected the publish; the error and **Retry** action appear on the job.
- **Queued** or **Pending** — waiting to be sent; you can select **Run now** or **Cancel**.

The posts view refreshes pending jobs automatically. If a status refresh fails, Ripple shows **Unable to refresh post status** and keeps the last known data; refresh the page or try again.

## Edit a post

- For a **draft** or **scheduled** post, choose **Edit post**, update the text, media or schedule, and select **Save changes**.
- For a confirmed **Facebook-only published** post, choose **Edit post** to open the Facebook text/caption editor. You can remove a single photo before saving. Replacing or adding published media is unsupported.
- Published posts on other platforms cannot be edited in Ripple. Threads drafts can still be edited.

## Retry or cancel a publish job

Open the post's activity and find **Provider recovery**. Failed jobs show **Retry**; queued or pending jobs show **Run now** and **Cancel**.

Do not retry an **unconfirmed** provider timeout until you have checked the provider. Publishing again can create a duplicate post.

## Media library

Open **Posts → Media** to find images and videos uploaded through Ripple content workflows. Search by file or display name, filter by type or tags, and select an asset to inspect its details and usage. The library includes retained uploads from drafts and previous posts; it does not import all the media on a connected social account.

Choose **Media library** in the composer to attach an existing asset. Order and alt text belong to the new post. Renaming a file or changing its default alt text does not rewrite published content.

**Archive** hides an asset from normal selection while retaining existing post references and bytes. Workspace administrators can restore archived assets.

## Templates

Open **Posts → Templates** to save recurring captions and platform versions. Declare fields such as `{{offer}}`, enter their values, preview the rendered copy, then choose **Create draft**. This creates a separate unscheduled draft for normal editing and publication checks. Fields replace caption text; they do not edit text embedded in an image.

WhatsApp message templates remain under **Templates** in the Campaigns section of the navigation.

Use **Save as template** on an existing post to retain reusable copy and media. Use **Duplicate** to create a new draft directly. Both preserve the original publication history. Neither publishes the new content automatically. Replace or remove unavailable template media before creating a draft.

## Agent access

MCP, REST and internal Ripple agents use the same operations:

| Purpose | Operations |
| --- | --- |
| Browse and inspect media | `content.media.list`, `content.media.get`, `content.media.preview`, `content.media.usage` |
| Upload and organize media | `content.media.transfer.prepare`, `content.media.upload`, `content.media.update`, `content.media.archive`, `content.media.restore` |
| Browse templates | `content.templates.list`, `content.templates.get` |
| Save and edit templates | `content.templates.create`, `content.templates.update`, `content.templates.archive`, `content.templates.restore` |
| Preview and reuse | `content.templates.render`, `content.templates.instantiate`, `content.posts.duplicate` |

Reads require `growth:read`; saves, draft creation and metadata changes require `growth:draft`. Archive/restore require `growth:manage` and workspace administration. Supply the current `expectedRevision` when changing a media/template record or rendering/materializing a template. Use a stable `_requestId` for every write and retain it if the response is uncertain.

For example, POST to `/v1/operations/content.templates.instantiate` with an authorised credential:

```json
{
  "templateId": "saved-template-id",
  "expectedRevision": 1,
  "values": { "offer": "This week's offer" },
  "_requestId": "offer-draft-001"
}
```

Rendering never publishes or creates a draft. Creating a draft still requires the normal selected account and provider format checks before publication. See [MCP integration](/ripple/api/mcp-integration/) and [Agent REST](/ripple/api/agent-rest/) for authentication, response continuations and receipt recovery.

Revision conflicts require reloading the record before a new edit. Archived or missing template media requires explicit replacement, removal or restoration. `template_render_invalid` reports resolved platform text/media incompatibility; render returns the corresponding validation errors. `delivery_media_invalid` blocks a stale or foreign per-platform media selection before publication. An uncertain write requires receipt reconciliation with its original request identity.

## Related

- [Social connections](/ripple/operations/social-connections/)
- [Campaigns](/ripple/operations/campaigns/)
- [Content analytics](/ripple/operations/analytics/)
