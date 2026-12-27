import assert from "node:assert/strict";
import test from "node:test";
import {
  captionCharacterCount,
  captionContextSummary,
  captionLimitFor,
  captionLimitLabel,
  generateLocalCaptionDrafts,
  type CaptionAssistRequest,
} from "../src/shared/marketing/caption-assistant";

const accounts: NonNullable<CaptionAssistRequest["accounts"]> = [
  {
    accountId: "ig_coffee",
    handle: "@fieldwork.coffee",
    platform: "INSTAGRAM",
    format: "Carousel",
  },
  {
    accountId: "li_enoch",
    handle: "Enock Chirima",
    platform: "LINKEDIN",
    format: "Post",
  },
  {
    accountId: "x_enoch",
    handle: "@iamenochchirima",
    platform: "X",
    format: "Post",
  },
];

function request(overrides: Partial<CaptionAssistRequest> = {}): CaptionAssistRequest {
  return {
    mode: "tailor",
    direction: "friendly launch post, mention free delivery",
    baseCaption: "Cold brew season starts Monday.",
    media: [{ assetId: "media_1", name: "Iced coffee", altText: "Cold brew over ice" }],
    accounts,
    link: "https://fieldwork.coffee/cold-brew",
    campaign: { name: "Summer launch", offer: "Free delivery this week" },
    ...overrides,
  };
}

test("base caption generation uses direction, media and campaign context", () => {
  const drafts = generateLocalCaptionDrafts(request({ mode: "base" }));
  assert.equal(drafts.length, 1);
  const caption = drafts[0]!.caption;
  assert.match(caption, /friendly launch post/i);
  assert.match(caption, /fieldwork\.coffee/i);
  assert.ok(captionCharacterCount(caption) > 20);
  assert.match(captionContextSummary(request()), /2 images|1 media item/i);
});

test("tailoring returns one platform-aware caption per selected account", () => {
  const drafts = generateLocalCaptionDrafts(request());
  assert.equal(drafts.length, 3);
  assert.deepEqual(
    drafts.map((draft) => draft.accountId),
    ["ig_coffee", "li_enoch", "x_enoch"],
  );
  assert.match(drafts[0]!.caption, /Swipe for more/);
  assert.match(drafts[1]!.caption, /\n\n/);
  assert.ok(captionCharacterCount(drafts[2]!.caption) <= 280);
});

test("single-account tailoring only generates the requested account", () => {
  const drafts = generateLocalCaptionDrafts(
    request({ targetAccountId: "li_enoch", direction: "professional announcement" }),
  );
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0]!.accountId, "li_enoch");
  assert.match(drafts[0]!.caption, /professional announcement/i);
});

test("platform limits are exposed consistently", () => {
  assert.equal(captionLimitFor("X"), 280);
  assert.equal(captionLimitFor("THREADS"), 500);
  assert.equal(captionLimitFor("LINKEDIN"), 3000);
  assert.equal(captionLimitFor("TIKTOK", "Photo"), 4000);
  assert.equal(captionLimitFor("TIKTOK", "Video"), 2200);
  assert.equal(captionLimitLabel("X"), "280 character limit");
});
