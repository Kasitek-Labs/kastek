import { submissionError } from "../src/shared/marketing/editorial";
import test from "node:test";
import assert from "node:assert/strict";
import { seedLab } from "../src/shared/marketing/lab-state";
import { enqueue, processDue, recover } from "../src/shared/marketing/delivery-engine";
import {
  sourceFields,
  reuseFields,
  destinationReady,
} from "../src/shared/marketing/channel-capabilities";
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
