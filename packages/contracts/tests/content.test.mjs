import assert from "node:assert/strict";
import test from "node:test";
import {
  CHANNEL_PLATFORMS,
  ContentDraftSchema,
  ContentPayloadSchema,
  createEmptyPayload,
  getChannelCapabilities,
  normalizeChannelPlatform,
  validateContentDraft,
} from "../dist/content/index.js";

test("channel platform normalization handles legacy uppercase and aliases", () => {
  assert.equal(normalizeChannelPlatform("FACEBOOK"), "facebook");
  assert.equal(normalizeChannelPlatform("Instagram"), "instagram");
  assert.equal(normalizeChannelPlatform("linkedin_org"), "linkedin");
  assert.equal(normalizeChannelPlatform("twitter"), "x");
  assert.equal(normalizeChannelPlatform("unknown"), null);
  assert.equal(CHANNEL_PLATFORMS.length, 7);
});

test("content payloads validate each discriminated format cleanly", () => {
  for (const type of ["social_post", "ad_creative", "email", "blog_post"]) {
    const empty = createEmptyPayload(type);
    const parsed = ContentPayloadSchema.parse(empty);
    assert.equal(parsed.type, type);
  }
});

test("social post validation enforces character limits and required media", () => {
  const tooLongX = validateContentDraft({
    type: "social_post",
    payload: {
      type: "social_post",
      caption: "a".repeat(281),
      channels: ["x", "instagram"],
      variants: [],
    },
    media: [],
  });
  assert.equal(tooLongX.valid, false);
  assert.ok(tooLongX.issues.some((issue) => issue.platform === "x" && issue.code === "text_too_long"));
  assert.ok(tooLongX.issues.some((issue) => issue.platform === "instagram" && issue.code === "media_required"));

  const valid = validateContentDraft({
    type: "social_post",
    payload: {
      type: "social_post",
      caption: "Hello world",
      channels: ["instagram"],
      variants: [{ platform: "instagram", content: "IG caption", status: "draft", aiGenerated: false }],
    },
    media: [
      {
        assetId: "asset-1",
        kind: "image",
        mimeType: "image/png",
        sortOrder: 0,
      },
    ],
    channelSelections: { instagram: "conn-1" },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.readyToPublish, true);
});

test("ad_creative, email, and blog_post validation checks required fields", () => {
  const badEmail = validateContentDraft({
    type: "email",
    payload: { type: "email", subject: "", bodyMarkdown: "" },
  });
  assert.equal(badEmail.valid, false);
  assert.ok(badEmail.issues.some((i) => i.code === "missing_subject"));
  assert.ok(badEmail.issues.some((i) => i.code === "missing_email_body"));

  const goodAd = ContentDraftSchema.parse({
    title: "Spring launch ad",
    type: "ad_creative",
    payload: {
      type: "ad_creative",
      format: "single_image",
      adPlatform: "meta",
      primaryText: "Try it today",
      headline: "Spring Launch",
      destinationUrl: "https://example.com/offer",
    },
  });
  const adResult = validateContentDraft(goodAd);
  assert.equal(adResult.valid, true);
  assert.equal(getChannelCapabilities("threads").maxTextLength, 500);
});
