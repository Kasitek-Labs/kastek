import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  ContentCalendar,
  ContentComposer,
  ContentFeedList,
  ContentMediaLibrary,
  ContentStudio,
  ContentTemplateLibrary,
} from "../dist/content/index.js";

const noop = () => {};
const sampleItem = {
  id: "item-1",
  type: "social_post",
  title: "Spring launch post",
  campaignId: "camp-1",
  campaignLabel: "Spring Launch",
  workspaceId: "ws-1",
  contentGroupId: null,
  status: "scheduled",
  publishAt: "2026-12-26T10:00:00.000Z",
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
const sampleContext = {
  section: "content",
  view: "list",
  query: {},
  selected: sampleItem,
  capabilities: sampleAdapter.capabilities,
  channels: [],
};
const tiktokDraft = {
  type: "social_post",
  title: "TikTok launch",
  status: "draft",
  channels: ["tiktok", "instagram"],
  payload: {
    ...sampleItem.payload,
    channels: ["tiktok", "instagram"],
    platformOptions: {
      tiktokPrivacyLevel: "PUBLIC_TO_EVERYONE",
      tiktokMediaType: "VIDEO",
      tiktokConsent: false,
    },
  },
  media: sampleItem.media,
};

function renderPilot(child) {
  return renderToStaticMarkup(
    createElement(SharedDesignProvider, { accent: "ripple", theme: "light" }, child),
  );
}

test("Content Studio surfaces render canonical shared controls and semantics", () => {
  const studio = renderPilot(createElement(ContentStudio, { adapter: sampleAdapter }));
  assert.match(studio, /role="tablist"/);
  assert.match(studio, /data-slot="tabs"/);
  assert.match(studio, /aria-label="Content studio sections"/);
  assert.match(studio, /aria-label="Search content"/);
  assert.match(studio, /type="search"/);
  assert.match(studio, /aria-label="Filter status"/);
  assert.match(studio, /aria-label="Filter platform"/);
  assert.match(studio, /New content/);
  assert.match(studio, /kt-nav-tabs/);
  assert.match(studio, /kt-btn/);

  const composer = renderPilot(
    createElement(ContentComposer, {
      draft: tiktokDraft,
      channels: [],
      capabilities: sampleAdapter.capabilities,
      context: sampleContext,
      onChangeDraft: noop,
      onSave: noop,
      onCancel: noop,
    }),
  );
  assert.match(composer, /role="radiogroup"/);
  assert.match(composer, /aria-label="Caption preview platform"/);
  assert.match(composer, /Master caption/);
  assert.match(composer, /aria-label="TikTok privacy"/);
  assert.match(composer, /role="checkbox"/);
  assert.match(composer, /data-slot="checkbox"/);
  assert.match(composer, /Confirm direct publishing consent to TikTok/);
  assert.match(composer, /kt-segmented-control/);

  const media = renderPilot(
    createElement(ContentMediaLibrary, { mediaAdapter: sampleAdapter.media }),
  );
  assert.match(media, /aria-label="Search media library"/);
  assert.match(media, /role="checkbox"/);
  assert.match(media, /data-slot="checkbox"/);
  assert.match(media, /Archived/);
  assert.match(media, /kt-searchfield/);

  const templates = renderPilot(
    createElement(ContentTemplateLibrary, { templatesAdapter: sampleAdapter.templates }),
  );
  assert.match(templates, /aria-label="Search templates"/);
  assert.match(templates, /role="checkbox"/);
  assert.match(templates, /data-slot="checkbox"/);
  assert.match(templates, /Archived/);
  assert.match(templates, /kt-searchfield/);
});

test("pilot ContentStudio routes sections, search, filters and creation through shared adapters", () => {
  const adapterWithToolbar = {
    ...sampleAdapter,
    slots: {
      toolbar: { id: "toolbar", render: () => "Toolbar slot marker" },
    },
  };
  const html = renderPilot(createElement(ContentStudio, { adapter: adapterWithToolbar }));
  assert.match(html, /Content Studio/);
  assert.match(html, /New content/);
  assert.match(html, /Toolbar slot marker/);
  assert.match(html, /data-slot="tabs"/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /aria-label="Content studio sections"/);
  assert.match(html, /kt-nav-tabs|kt-tabs/);
  assert.match(html, /kt-nav-tab|kt-tab/);
  assert.match(html, /kt-btn/);
  assert.match(html, /kt-searchfield/);
  assert.match(html, /kt-form-select-trigger/);
  assert.match(html, /aria-label="Filter status"/);

  const customNav = renderPilot(
    createElement(ContentStudio, {
      adapter: {
        ...adapterWithToolbar,
        renderSectionNav: () => "Custom section nav marker",
      },
    }),
  );
  assert.match(customNav, /Custom section nav marker/);
  assert.match(customNav, /Toolbar slot marker/);
});

test("pilot ContentComposer adapts selects, checkboxes and platform controls", () => {
  const html = renderPilot(
    createElement(ContentComposer, {
      draft: tiktokDraft,
      channels: [],
      capabilities: sampleAdapter.capabilities,
      context: sampleContext,
      onChangeDraft: noop,
      onSave: noop,
      onCancel: noop,
    }),
  );
  assert.match(html, /kt-btn/);
  assert.match(html, /kt-form-select-trigger/);
  assert.match(html, /kt-form-label/);
  assert.match(html, /kt-segmented-control/);
  assert.match(html, /role="radiogroup"/);
  assert.match(html, /kt-form-checkbox/);
  assert.match(html, /data-slot="checkbox"/);
  assert.match(html, /aria-label="TikTok privacy"/);
  assert.match(html, /Confirm direct publishing consent to TikTok/);
  assert.match(html, /Master caption/);
});

test("pilot ContentFeedList uses canonical cards, selection checkboxes and segmented controls", () => {
  const baseProps = {
    items: [sampleItem],
    channels: [],
    selectedItem: sampleItem,
    context: sampleContext,
    onSelectItem: noop,
    onEditItem: noop,
    onDeleteItem: noop,
    onDuplicateItem: noop,
  };
  const table = renderPilot(
    createElement(ContentFeedList, {
      ...baseProps,
      onDisplayModeChange: noop,
    }),
  );
  assert.match(table, /role="radiogroup"/);
  assert.match(table, /aria-label="List display mode"/);
  assert.match(table, /kt-segmented-control/);
  assert.match(table, /data-slot="checkbox"/);
  assert.match(table, /kt-form-checkbox/);
  assert.match(table, /kt-btn/);
  assert.match(table, /kt-table/);
  assert.match(table, /Spring launch post/);
  assert.match(table, /aria-label="Preview platform"/);
  assert.match(table, /kt-badge/);

  const cards = renderPilot(
    createElement(ContentFeedList, {
      ...baseProps,
      displayMode: "cards",
      onDisplayModeChange: noop,
    }),
  );
  assert.match(cards, /kt-card/);
  assert.match(cards, /Spring launch post/);

  const empty = renderPilot(
    createElement(ContentFeedList, {
      ...baseProps,
      items: [],
      selectedItem: null,
      onDisplayModeChange: noop,
    }),
  );
  assert.match(empty, /data-slot="empty"/);
  assert.match(empty, /No content yet/);
});

test("pilot ContentCalendar adapts calendar cards and bespoke day actions", () => {
  const html = renderPilot(
    createElement(ContentCalendar, {
      items: [sampleItem],
      onSelectItem: noop,
      onCreateForDate: noop,
      onReschedule: async () => {},
    }),
  );
  assert.match(html, /kt-card/);
  assert.match(html, /kt-btn/);
  assert.match(html, /Month/);
  assert.match(html, /Week/);
  assert.match(html, /aria-label="Add content for /);
  assert.match(html, /Upcoming queue/);
});

test("pilot media and template libraries adapt search, filters, checkboxes and tiles", () => {
  const media = renderPilot(
    createElement(ContentMediaLibrary, { mediaAdapter: sampleAdapter.media }),
  );
  assert.match(media, /kt-searchfield/);
  assert.match(media, /kt-form-select-trigger/);
  assert.match(media, /data-slot="checkbox"/);
  assert.match(media, /kt-form-checkbox/);
  assert.match(media, /kt-btn/);
  assert.match(media, /aria-label="Search media library"/);
  assert.match(media, /aria-label="Media type"/);
  assert.match(media, /Archived/);

  const templates = renderPilot(
    createElement(ContentTemplateLibrary, {
      templatesAdapter: {
        ...sampleAdapter.templates,
        create: async () => sampleItem,
      },
    }),
  );
  assert.match(templates, /kt-searchfield/);
  assert.match(templates, /data-slot="checkbox"/);
  assert.match(templates, /kt-form-checkbox/);
  assert.match(templates, /kt-input/);
  assert.match(templates, /kt-btn/);
  assert.match(templates, /aria-label="Search templates"/);
  assert.match(templates, /New template/);
});

test("content adapters use shared adapters, tokenized states and no design runtime imports", async () => {
  const dir = new URL("../src/content/", import.meta.url);
  const files = await readdir(dir);
  for (const name of files) {
    if (!name.endsWith(".ts") && !name.endsWith(".tsx")) continue;
    const source = await readFile(join(dir.pathname, name), "utf8");
    assert.doesNotMatch(
      source,
      /from ["']@kasitek\/design/,
      `${name} must not import the design runtime directly`,
    );
    assert.doesNotMatch(
      source,
      /useDesignPilotKit|pilot-kit|\blegacyClassName\b|\bkit\./,
      `${name} must not branch on the pilot kit or legacy class props`,
    );
  }

  const controls = await readFile(join(dir.pathname, "content-controls.tsx"), "utf8");
  assert.match(controls, /from "\.\.\/fields\.js"/);
  assert.match(controls, /from "\.\.\/checkbox\.js"/);
  assert.match(controls, /from "\.\.\/label\.js"/);
  assert.match(controls, /from "\.\.\/button\.js"/);
  assert.match(controls, /<SearchField\b/);
  assert.match(controls, /<Checkbox\b/);
  assert.match(controls, /<Label\b/);
  assert.match(controls, /<Button\b/);
  assert.match(controls, /export function ContentSegmentedControl/);
  assert.match(controls, /role="radiogroup"/);
  assert.match(controls, /kt-segmented-control/);

  const studio = await readFile(join(dir.pathname, "content-studio.tsx"), "utf8");
  assert.match(studio, /from "\.\.\/feedback\.js"/);
  assert.match(studio, /from "\.\.\/tabs\.js"/);
  assert.match(studio, /<Callout\b/);
  assert.match(studio, /<Tabs\b/);
  assert.match(studio, /sectionToolbar/);

  const feed = await readFile(join(dir.pathname, "content-feed-list.tsx"), "utf8");
  assert.match(feed, /from "\.\.\/table\.js"/);
  assert.match(feed, /<Table\b/);
  assert.match(feed, /from "\.\.\/dropdown-menu\.js"/);
  assert.match(feed, /<Card\b/);
  assert.match(feed, /<Checkbox\b/);
  assert.match(feed, /<Empty\b/);
  assert.match(feed, /<ContentSegmentedControl\b/);

  const icons = await readFile(join(dir.pathname, "content-icons.tsx"), "utf8");
  assert.match(icons, /--kt-green/);
  assert.match(icons, /--kt-red/);
  assert.match(icons, /--kt-warning/);
  assert.match(icons, /--kt-info/);
  assert.match(icons, /--kt-accent/);
  assert.doesNotMatch(
    icons,
    /bg-status-|text-status-|border-status-|bg-primary\/|border-primary|text-destructive/,
  );
});
