import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SharedDesignProvider } from "../dist/design-provider.js";
import {
  ChannelPreview,
  ContentCalendar,
  ContentComposer,
  ContentFeedList,
  ContentMediaLibrary,
  ContentStudio,
  ContentTemplateLibrary,
} from "../dist/content/index.js";

const noop = () => {};
function provider(child) {
  return renderToStaticMarkup(
    createElement(SharedDesignProvider, { accent: "ripple", theme: "light" }, child),
  );
}
const sampleItem = {
  id: "item-1",
  type: "social_post",
  title: "Spring launch post",
  campaignId: "camp-1",
  campaignLabel: "Spring Launch",
  workspaceId: "ws-1",
  contentGroupId: null,
  status: "scheduled",
  publishAt: "2026-12-10T10:00:00.000Z",
  dueAt: null,
  publishedAt: null,
  timezone: "UTC",
  prompt: null,
  notes: null,
  createdByUserId: "user-1",
  createdAt: "2026-12-06T10:00:00.000Z",
  updatedAt: "2026-12-06T10:00:00.000Z",
  payload: {
    type: "social_post",
    caption: "Introducing our winter release #launch",
    channels: ["instagram", "linkedin"],
    variants: [
      {
        platform: "linkedin",
        content: "LinkedIn specific executive summary for our winter release.",
        status: "draft",
        aiGenerated: false,
      },
    ],
  },
  media: [
    {
      assetId: "asset-1",
      kind: "image",
      mimeType: "image/png",
      fileName: "launch.png",
      url: "https://example.org/launch.png",
      sortOrder: 0,
      altText: "Launch graphic",
      isCover: true,
    },
  ],
  publishJobs: [],
  capabilities: {
    canEdit: true,
    canDelete: true,
    canApprove: false,
    canPublish: true,
    canSchedule: true,
  },
};

const sampleAdapter = {
  config: {
    title: "Content Studio",
    views: ["list", "calendar"],
    defaultView: "list",
    sections: ["content", "calendar", "media", "templates"],
  },
  capabilities: {
    create: true,
    update: true,
    remove: true,
    move: true,
    approve: true,
    publish: true,
    mediaLibrary: true,
    templates: true,
    schedule: true,
    reschedule: true,
    multiFormat: true,
  },
  list: async () => ({ items: [sampleItem] }),
  channels: { list: async () => [] },
  media: { list: async () => ({ items: [] }), upload: async () => ({}) },
  templates: { list: async () => ({ items: [] }), instantiate: async () => sampleItem },
};

test("ContentStudio renders top-level navigation and filters", () => {
  const html = provider(createElement(ContentStudio, { adapter: sampleAdapter }));
  assert.match(html, /Content Studio/);
  assert.match(html, /New content/);
  assert.match(html, /Content/);
  assert.match(html, /Calendar/);
  assert.match(html, /Media/);
  assert.match(html, /Templates/);
});

test("ContentCalendar renders month/week controls and scheduled item badges", () => {
  const html = provider(
    createElement(ContentCalendar, {
      items: [sampleItem],
      onSelectItem: noop,
    }),
  );
  assert.match(html, /Month/);
  assert.match(html, /Week/);
  assert.match(html, /Upcoming queue/);
});

test("ContentFeedList renders items and slot hooks without crashing", () => {
  const html = provider(
    createElement(ContentFeedList, {
      items: [sampleItem],
      channels: [],
      selectedItem: sampleItem,
      context: {
        section: "content",
        view: "list",
        query: {},
        selected: sampleItem,
        capabilities: sampleAdapter.capabilities,
        channels: [],
      },
      slots: {
        approvalBar: {
          id: "approval",
          render: () => createElement("div", null, "Approval controls"),
        },
      },
      onSelectItem: noop,
    }),
  );
  assert.match(html, /Spring launch post/);
  assert.match(html, /Approval controls/);
  assert.match(html, /Scheduled/);
});

test("ChannelPreview renders social, email, blog_post, ad_creative, and TikTok cards", () => {
  const ig = provider(
    createElement(ChannelPreview, {
      payload: sampleItem.payload,
      media: sampleItem.media,
      platform: "instagram",
    }),
  );
  assert.match(ig, /data-preview-platform="instagram"/);

  const tiktok = provider(
    createElement(ChannelPreview, {
      payload: {
        type: "social_post",
        caption: "Vertical clip",
        channels: ["tiktok"],
        variants: [],
      },
      media: [],
      platform: "tiktok",
    }),
  );
  assert.match(tiktok, /data-preview-platform="tiktok"/);

  const email = provider(
    createElement(ChannelPreview, {
      payload: {
        type: "email",
        subject: "Monthly newsletter",
        bodyMarkdown: "Hello readers",
        ctaLabel: "Read more",
      },
    }),
  );
  assert.match(email, /Monthly newsletter/);
  assert.match(email, /Read more/);

  const blog = provider(
    createElement(ChannelPreview, {
      payload: {
        type: "blog_post",
        headline: "Architecture deep dive",
        bodyMarkdown: "Long-form article",
        seoTitle: "Architecture SEO",
      },
    }),
  );
  assert.match(blog, /Architecture deep dive/);
  assert.match(blog, /Search snippet/);

  const ad = provider(
    createElement(ChannelPreview, {
      payload: {
        type: "ad_creative",
        adPlatform: "meta",
        format: "single_image",
        primaryText: "Try Kasitek today",
        headline: "Cut production time in half",
        callToAction: "Start free",
      },
    }),
  );
  assert.match(ad, /Sponsored · META/);
  assert.match(ad, /Cut production time in half/);
});

test("ContentComposer renders multi-format editor, campaign slot, and live preview", () => {
  const html = provider(
    createElement(ContentComposer, {
      draft: {
        type: "social_post",
        title: "Launch draft",
        status: "draft",
        payload: sampleItem.payload,
        media: sampleItem.media,
      },
      channels: [],
      capabilities: sampleAdapter.capabilities,
      context: {
        section: "content",
        view: "list",
        query: {},
        capabilities: sampleAdapter.capabilities,
        channels: [],
      },
      slots: {
        campaignField: {
          id: "campaign",
          render: () => createElement("div", null, "Campaign selector slot"),
        },
      },
      onChangeDraft: noop,
      onSave: noop,
      onCancel: noop,
    }),
  );
  assert.match(html, /Campaign selector slot/);
  assert.match(html, /Live preview/);
  assert.match(html, /Master caption/);
});

test("ContentMediaLibrary and ContentTemplateLibrary render cleanly", () => {
  const mediaHtml = provider(
    createElement(ContentMediaLibrary, {
      mediaAdapter: sampleAdapter.media,
    }),
  );
  assert.match(mediaHtml, /Search media library/);

  const tplHtml = provider(
    createElement(ContentTemplateLibrary, {
      templatesAdapter: sampleAdapter.templates,
    }),
  );
  assert.match(tplHtml, /Search templates/);
});

test("packages/ui/src/content keeps strict boundaries and avoids browser native prompts", async () => {
  const dir = new URL("../src/content/", import.meta.url);
  const files = await readdir(dir);
  for (const name of files) {
    if (!name.endsWith(".ts") && !name.endsWith(".tsx")) continue;
    const source = await readFile(join(dir.pathname, name), "utf8");
    assert.doesNotMatch(source, /lucide-react/, `${name} must not import lucide-react`);
    assert.doesNotMatch(source, /products\//, `${name} must not reference product directories`);
    assert.doesNotMatch(source, /from ["']@\//, `${name} must not import app-local @/ paths`);
    assert.doesNotMatch(
      source,
      /\b(alert|confirm|prompt)\s*\(/,
      `${name} must not use native browser dialogs`,
    );
  }
});
