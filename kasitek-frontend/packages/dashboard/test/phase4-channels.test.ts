import { submissionError } from "../src/shared/marketing/editorial";
import test from "node:test";
import assert from "node:assert/strict";
import { seedLab } from "../src/shared/marketing/lab-state";
import { enqueue, processDue, recover } from "../src/shared/marketing/delivery-engine";
import {
  CHANNEL_CAPABILITY_MATRIX,
  destinationReady,
  evaluateChannelCapability,
  reuseFields,
  sourceFields,
} from "../src/shared/marketing/channel-capabilities";
import {
  batchReviewKey,
  snapshotHashFor,
  whatsappTemplateButtons,
} from "../src/shared/marketing/direct-preview";
import type { MarketingDeliverable } from "../src/shared/marketing/marketing-types";

function fixture(format: "ad" | "landing_page") {
  const state = seedLab(Date.UTC(2026, 11, 20, 9), "growth:labs");
  const item: MarketingDeliverable = {
    id: "promo",
    format,
    title: "Summer",
    channelLabel: "Website",
    status: "approved",
    headline: "Coffee",
    body: "Seasonal offer",
    scheduledDate: "",
    scheduledTime: "",
    scheduledDayLabel: "Unscheduled",
    version: 1,
    comments: [],
    owner: "owner",
    campaignId: null,
    destinationUrl: "https://example.com/summer",
    editorial: { placement: "Feed", targeting: "Local", mediaIds: ["med_1"] },
  };
  state.deliverables.push(item);
  state.offline = [];
  state.delivery.attempts = [];
  enqueue(state, item, state.now, 1);
  state.now += 6000;
  processDue(state);
  processDue(state);
  return { state, item, attempt: state.delivery.attempts[0] };
}

test("handoff stays unconfirmed until an owner verifies the same landing page", () => {
  const { state, item, attempt } = fixture("landing_page");
  assert.equal(attempt.status, "manual");
  assert.equal(attempt.providerRef, undefined);
  assert.notEqual(item.status, "published");
  const mark = () => recover(state, [attempt.id], "Mark completed");
  state.actor = "editor";
  assert.throws(mark, /Owner/);
  state.actor = "owner";
  const original = item.destinationUrl;
  item.destinationUrl = "https://example.com/changed";
  assert.throws(mark, /changed/);
  item.destinationUrl = original;
  mark();
  mark();
  assert.equal(attempt.status, "completed");
  assert.ok(attempt.providerRef);
  assert.equal(attempt.history.filter((event) => event.status === "completed").length, 1);
});

test("a paid creative ends as a paused export without spend", () => {
  const { state, item, attempt } = fixture("ad");
  processDue(state);
  assert.equal(attempt.status, "exported");
  assert.equal(attempt.costMinor, 0);
  assert.equal(item.status, "preloaded");
  assert.equal(state.delivery.attempts.length, 1);
});

test("repurposing copies only chosen creative fields and no recipients or review", () => {
  const { item } = fixture("ad");
  const source = { ...item, format: "social" as const, recipientSegment: "Customers" };
  const email = sourceFields(source, ["Copy", "Media"], "email");
  assert.deepEqual(email, {
    body: source.body,
    headline: undefined,
    ctaLabel: undefined,
    destinationUrl: undefined,
    mediaIds: ["med_1"],
  });
  email.mediaIds.pop();
  assert.deepEqual(source.editorial?.mediaIds, ["med_1"]);
  assert.deepEqual(sourceFields(source, reuseFields, "whatsapp").mediaIds, []);
  for (const bad of [
    "https://",
    "https://user:pass@example.com",
    "javascript:alert(1)",
    "https://bad host",
  ])
    assert.equal(destinationReady(bad), false);
});

test("each editor blocks incomplete submissions and accepts a corrected draft", () => {
  const { item } = fixture("landing_page");
  const cases: [
    MarketingDeliverable["format"],
    Partial<MarketingDeliverable>,
    Partial<MarketingDeliverable>,
    RegExp,
  ][] = [
    [
      "email",
      { editorial: { sender: "Coffee", replyTo: "invalid" } },
      { editorial: { sender: "Coffee", replyTo: "hello@example.test" } },
      /reply-to/,
    ],
    [
      "whatsapp",
      { templateName: "Pending" },
      { templateName: "Summer notice" },
      /approved WhatsApp/,
    ],
    [
      "ad",
      { editorial: { targeting: "Local" } },
      { editorial: { targeting: "Local", placement: "Feed" } },
      /placement/,
    ],
    [
      "blog",
      { editorial: { author: "Maya", slug: "Invalid slug" } },
      { editorial: { author: "Maya", slug: "summer-menu" } },
      /slug/,
    ],
    [
      "landing_page",
      { destinationUrl: "https://" },
      { destinationUrl: "https://example.test/summer" },
      /destination/,
    ],
    [
      "social",
      { channelLabel: "Instagram", editorial: { mediaIds: [] } },
      { editorial: { mediaIds: ["med_1"] } },
      /media/,
    ],
  ];
  for (const [format, invalid, correction, reason] of cases) {
    const draft = { ...item, format, ...invalid, status: "draft" as const };
    const validate = () =>
      submissionError(draft, [{ name: "Summer notice", status: "APPROVED" }]);
    assert.match(validate() ?? "", reason);
    Object.assign(draft, correction);
    assert.equal(validate(), undefined, format);
    assert.equal(draft.body, item.body);
  }
});

test("CHANNEL_CAPABILITY_MATRIX covers all required provider, account type, and format rows", () => {
  const requiredKeys = [
    "instagram:business:feed",
    "instagram:business:carousel",
    "instagram:business:reel",
    "instagram:business:story",
    "instagram:creator:feed",
    "instagram:creator:carousel",
    "instagram:creator:reel",
    "instagram:creator:story",
    "instagram:personal:feed",
    "facebook:page:post",
    "facebook:page:link card",
    "linkedin:company_page:post",
    "linkedin:company_page:document",
    "linkedin:member:post",
    "linkedin:member:document",
    "email:verified_sender:broadcast",
    "whatsapp:business_account:template",
    "blog:cms:article",
    "landing_page:handoff:handoff",
    "ad:ad_account:creative",
  ];
  const keys = new Set(CHANNEL_CAPABILITY_MATRIX.map((row) => row.key));
  for (const key of requiredKeys) {
    assert.ok(keys.has(key), `missing capability row: ${key}`);
  }
  for (const row of CHANNEL_CAPABILITY_MATRIX) {
    assert.ok(row.provider);
    assert.ok(row.accountType);
    assert.ok(row.format);
    assert.ok(row.requiredFields.length > 0);
    assert.ok(row.mediaRules);
    assert.ok(row.requiredPermissions.length > 0);
    assert.ok(row.previewFidelity);
    assert.ok(row.timingRules);
    assert.ok(row.outcomeSignals);
    assert.ok(row.supportedActions.length > 0);
    assert.ok(row.safeDraftNote);
  }
  const adRow = CHANNEL_CAPABILITY_MATRIX.find((row) => row.key === "ad:ad_account:creative")!;
  assert.match(adRow.outcomeSignals, /paused export only/i);
});

test("evaluateChannelCapability handles supported, missing permissions, and unsupported safe-draft paths", () => {
  const supported = evaluateChannelCapability("instagram", "business", "Carousel", [
    "instagram_basic",
    "instagram_content_publish",
    "pages_show_list",
  ]);
  assert.equal(supported.supported, true);
  assert.equal(supported.reason, undefined);
  assert.equal(supported.capability?.provider, "instagram");

  const missingPerm = evaluateChannelCapability("whatsapp", "business_account", "Template", [
    "whatsapp_business_messaging",
  ]);
  assert.equal(missingPerm.supported, false);
  assert.deepEqual(missingPerm.missingPermissions, ["whatsapp_business_management"]);
  assert.match(missingPerm.reason ?? "", /whatsapp_business_management/);
  assert.match(missingPerm.safeDraftNote, /draft/i);

  const personalIg = evaluateChannelCapability("instagram", "personal", "Feed");
  assert.equal(personalIg.supported, false);
  assert.match(personalIg.reason ?? "", /personal/i);
  assert.match(personalIg.safeDraftNote, /draft/i);

  const unknown = evaluateChannelCapability("threads", "personal", "Poll");
  assert.equal(unknown.supported, false);
  assert.match(unknown.reason ?? "", /unsupported/i);
  assert.match(unknown.safeDraftNote, /draft/i);
});

test("batchReviewKey is deterministic and invalidates on template, language, mapping, or snapshot change", () => {
  const baseItem = {
    format: "whatsapp" as const,
    templateName: "bfcm_vip_early_access",
    body: "Hi {{name}} from {{city}}",
    ctaLabel: "Shop now",
    recipientSegment: "VIP",
  };
  const baseConfig = {
    sender: "Business +27 00 000 0000",
    language: "English (ZA)",
    fields: {
      name: { field: "name" as const, fallback: "friend" },
      city: { field: "city" as const, fallback: "SA" },
    },
  };
  const snapA = snapshotHashFor(["demo-0|+27000000000", "demo-1|+27000000001"]);
  const snapB = snapshotHashFor(["demo-0|+27000000000"]);
  const baseKey = batchReviewKey(baseItem, baseConfig, snapA);

  // Same values (including reordered snapshot & fields) produce the same key.
  const reorderedSnap = snapshotHashFor(["demo-1|+27000000001", "demo-0|+27000000000"]);
  const reorderedConfig = {
    ...baseConfig,
    fields: {
      city: { field: "city" as const, fallback: "SA" },
      name: { field: "name" as const, fallback: "friend" },
    },
  };
  assert.equal(batchReviewKey(baseItem, reorderedConfig, reorderedSnap), baseKey);

  // Template change invalidates.
  assert.notEqual(
    batchReviewKey({ ...baseItem, templateName: "bfcm_last_call_6h" }, baseConfig, snapA),
    baseKey,
  );
  // Language change invalidates.
  assert.notEqual(
    batchReviewKey(baseItem, { ...baseConfig, language: "isiZulu (ZA)" }, snapA),
    baseKey,
  );
  // Mapping change invalidates.
  assert.notEqual(
    batchReviewKey(
      baseItem,
      {
        ...baseConfig,
        fields: {
          ...baseConfig.fields,
          city: { field: "literal", fallback: "Johannesburg" },
        },
      },
      snapA,
    ),
    baseKey,
  );
  // Audience snapshot change invalidates.
  assert.notEqual(batchReviewKey(baseItem, baseConfig, snapB), baseKey);

  const buttons = whatsappTemplateButtons({
    templateName: "Spring renewal",
    ctaLabel: "Renew now",
    destinationUrl: "https://example.com/renew",
    body: "Hi {{name}}, Reply YES to confirm.",
  });
  assert.deepEqual(buttons, [
    { type: "URL", label: "Renew now", url: "https://example.com/renew" },
    { type: "QUICK_REPLY", label: "Reply YES" },
  ]);
});
