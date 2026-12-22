import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultTargetCrop,
  defaultTargetFormat,
  resolveTarget,
  reviewKey,
  targetOverrides,
} from "../src/shared/marketing/editorial";
import { normalizeLab, parseLab } from "../src/shared/marketing/lab-state";
import {
  PROTOTYPE_NOW,
  seedContentFixtureState,
} from "../src/shared/marketing/social-fixtures";
import {
  fixtureTimeLabel,
  formatSocialSchedule,
  newSocialCreative,
  resolveSocialTarget,
  resolvedSocialTargets,
  socialAccountIdentityChanged,
  socialContentBlockers,
  socialMediaUsage,
  socialReviewNeedsRefresh,
  socialReviewStateLabel,
  socialScheduleBlockers,
  socialScheduleInstant,
  socialTargetBlockers,
} from "../src/shared/marketing/social-studio";

test("content fixtures are deterministic, isolated and distinct", () => {
  const coffee = seedContentFixtureState("ripple-coffee");
  const empty = seedContentFixtureState("ripple-empty");
  const harbor = seedContentFixtureState("vessel-harbor");
  const atelier = seedContentFixtureState("vessel-atelier");

  assert.equal(coffee.now, PROTOTYPE_NOW);
  assert.equal(fixtureTimeLabel(coffee), "Sat, 19 Dec 2026, 09:00");
  assert.equal(
    coffee.socialAccounts.filter(
      (account) => account.provider === "instagram" && account.status === "connected",
    ).length,
    2,
  );
  assert.ok(
    coffee.socialAccounts.some(
      (account) => account.provider === "facebook" && account.status === "connected",
    ),
  );
  assert.ok(coffee.socialAccounts.some((account) => account.status === "expired"));
  assert.equal(empty.deliverables.length, 0);
  assert.equal(empty.socialAccounts.length, 0);

  assert.equal(harbor.workspaceMeta?.reviewerName, "Aisha Patel");
  assert.equal(atelier.workspaceMeta?.reviewerName, "Naledi Mokoena");
  assert.notDeepEqual(
    harbor.socialAccounts.map((account) => account.handle),
    atelier.socialAccounts.map((account) => account.handle),
  );
  assert.notDeepEqual(
    harbor.media.map((asset) => asset.id),
    atelier.media.map((asset) => asset.id),
  );
  assert.equal(harbor.workspaceMeta?.timezone, "Africa/Johannesburg");
  assert.equal(atelier.workspaceMeta?.timezone, "Europe/London");
});

test("shared storage parsing rejects damaged data and normalizes valid snapshots", () => {
  assert.throws(() => parseLab("{broken"));
  const serialized = JSON.stringify(seedContentFixtureState("ripple-coffee"));
  const parsed = parseLab(serialized);
  assert.equal(parsed.workspaceMeta?.fixtureId, "ripple-coffee");
  assert.equal(parsed.deliverables.length, 5);
  const normalized = normalizeLab(parsed);
  assert.equal(normalized.actor, "owner");
  assert.equal(normalized.schema, 1);
});

test("targets resolve shared fields and per-account overrides independently", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const item = state.deliverables.find((entry) => entry.id === "coffee_review_festive")!;
  const ig = item.editorial!.targets!.find((target) => target.accountId === "acct_ig_fieldwork")!;
  const fb = item.editorial!.targets!.find((target) => target.accountId === "acct_fb_fieldwork")!;

  const igResolved = resolveSocialTarget(state, item, ig);
  assert.equal(igResolved.caption, item.body);
  assert.equal(igResolved.format, "Feed");
  assert.equal(igResolved.crop, "4:5");
  assert.deepEqual(igResolved.overrides, []);
  assert.deepEqual(igResolved.blockers, []);

  const fbResolved = resolveSocialTarget(state, item, fb);
  assert.equal(fbResolved.format, "Link card");
  assert.equal(fbResolved.crop, "1.91:1");
  assert.equal(fbResolved.link, "https://fieldwork.coffee/christmas");
  assert.match(fbResolved.caption, /Order by 18 December/);
  assert.deepEqual([...fbResolved.overrides].sort(), ["caption", "crop", "format", "link"]);
  assert.deepEqual(fbResolved.blockers, []);

  // Changing shared copy affects the non-overridden account only.
  const edited = structuredClone(item);
  edited.body = "Updated shared copy.";
  const editedIg = resolveSocialTarget(state, edited, edited.editorial!.targets![0]!);
  const editedFb = resolveSocialTarget(
    state,
    edited,
    edited.editorial!.targets!.find((target) => target.accountId === "acct_fb_fieldwork")!,
  );
  assert.equal(editedIg.caption, "Updated shared copy.");
  assert.match(editedFb.caption, /Order by 18 December/);

  // Resetting one override keeps the others and restores the shared/default value.
  const reset = structuredClone(fb);
  delete reset.overrides.crop;
  const resetResolved = resolveTarget(reset, item);
  assert.equal(resetResolved.crop, defaultTargetCrop("facebook", "Link card"));
  assert.notEqual(reset.overrides.caption, undefined);
  assert.deepEqual([...targetOverrides(reset)].sort(), ["caption", "format", "link"]);
});

test("per-account media, time and format overrides override defaults and shared values", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const item = state.deliverables.find((entry) => entry.id === "coffee_draft_cold_brew")!;
  const target = structuredClone(item.editorial!.targets![0]!);
  target.overrides = {
    format: "Story",
    crop: "1:1",
    caption: "Story-only caption",
    mediaIds: ["coffee_m1"],
    link: "https://fieldwork.coffee/story",
    time: "10:30",
  };
  const resolved = resolveTarget(target, item);
  assert.equal(resolved.format, "Story");
  assert.equal(resolved.crop, "1:1");
  assert.equal(resolved.caption, "Story-only caption");
  assert.deepEqual(resolved.mediaIds, ["coffee_m1"]);
  assert.equal(resolved.link, "https://fieldwork.coffee/story");
  assert.equal(resolved.time, "10:30");

  delete target.overrides.crop;
  assert.equal(resolveTarget(target, item).crop, "9:16");
  assert.equal(target.overrides.caption, "Story-only caption");
  assert.equal(defaultTargetFormat("instagram", "Story"), "Story");
  assert.equal(defaultTargetFormat("facebook", "Story"), "Page post");
});

test("target blockers flag missing content, unsupported crops and invalid link cards", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const item = state.deliverables.find((entry) => entry.id === "coffee_draft_cold_brew")!;
  const ig = item.editorial!.targets![0]!;
  const fb = item.editorial!.targets![1]!;
  const igBase = {
    format: "Feed",
    crop: "4:5",
    caption: "Caption",
    mediaIds: ["coffee_m1"],
    link: "",
    time: "09:00",
    target: ig,
  };
  assert.deepEqual(socialTargetBlockers(igBase), []);
  assert.ok(socialTargetBlockers({ ...igBase, caption: " " }).includes("Add a caption."));
  assert.ok(
    socialTargetBlockers({ ...igBase, mediaIds: [] }).includes("Attach media for Instagram."),
  );
  assert.ok(
    socialTargetBlockers({ ...igBase, format: "Carousel" }).includes(
      "Add at least two carousel images.",
    ),
  );
  assert.deepEqual(socialTargetBlockers({ ...igBase, format: "Carousel", mediaIds: ["a", "b"] }), []);
  assert.ok(
    socialTargetBlockers({ ...igBase, format: "Story", crop: "4:5" }).includes(
      "Story and Reel require a 9:16 crop.",
    ),
  );
  assert.ok(
    socialTargetBlockers({ ...igBase, crop: "9:16" }).includes(
      "Choose a 4:5 or 1:1 crop for Instagram feed.",
    ),
  );

  const fbBase = {
    format: "Link card",
    crop: "1.91:1",
    caption: "Caption",
    mediaIds: ["coffee_m1"],
    link: "https://fieldwork.coffee",
    time: "09:00",
    target: fb,
  };
  assert.deepEqual(socialTargetBlockers(fbBase), []);
  assert.ok(
    socialTargetBlockers({ ...fbBase, link: "" }).includes(
      "Add a link for the Facebook link card.",
    ),
  );
  assert.ok(
    socialTargetBlockers({ ...fbBase, crop: "4:5" }).includes(
      "Use a 1.91:1 crop for a Facebook link card.",
    ),
  );
  assert.ok(
    socialTargetBlockers({ ...fbBase, mediaIds: ["a", "b"] }).includes(
      "Use one image for a Facebook link card.",
    ),
  );
  assert.ok(
    socialTargetBlockers({
      ...fbBase,
      format: "Page post",
      crop: "4:5",
      mediaIds: ["a", "b"],
      link: "",
    }).includes("Use one image for a Facebook Page post."),
  );
  assert.deepEqual(
    socialTargetBlockers({
      ...fbBase,
      format: "Page post",
      crop: "1:1",
      mediaIds: ["a"],
      link: "",
    }),
    [],
  );
});

test("expired and renamed accounts block only their own destination", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const draft = state.deliverables.find((entry) => entry.id === "coffee_draft_archive")!;
  const resolved = resolvedSocialTargets(state, draft);
  const archive = resolved.find((entry) => entry.target.accountId === "acct_ig_archive")!;
  const coffee = resolved.find((entry) => entry.target.accountId === "acct_ig_fieldwork")!;
  assert.ok(archive.blockers.some((blocker) => /Access expired/.test(blocker)));
  assert.equal(coffee.blockers.length, 0);

  const account = state.socialAccounts.find((entry) => entry.id === "acct_ig_fieldwork")!;
  const target = coffee.target;
  assert.equal(socialAccountIdentityChanged(target, account), false);
  const renamed = { ...account, handle: "@fieldwork.coffee.moved", externalId: "ig_moved" };
  assert.equal(socialAccountIdentityChanged(target, renamed), true);
  const renamedState = structuredClone(state);
  renamedState.socialAccounts = renamedState.socialAccounts.map((entry) =>
    entry.id === account.id ? renamed : entry,
  );
  const coldBrew = renamedState.deliverables.find((entry) => entry.id === "coffee_draft_cold_brew")!;
  const renamedResolved = resolveSocialTarget(
    renamedState,
    coldBrew,
    coldBrew.editorial!.targets![0]!,
  );
  assert.equal(renamedResolved.identityChanged, true);
  assert.equal(renamedResolved.target.boundHandle, "@fieldwork.coffee");
  assert.ok(renamedResolved.blockers.some((blocker) => /Account identity changed/.test(blocker)));
  assert.equal(renamedResolved.blockers.some((blocker) => /Access expired/.test(blocker)), false);
});

test("social posts do not require an internal title for review or scheduling", () => {
  const coffee = seedContentFixtureState("ripple-coffee");
  const draft = structuredClone(
    coffee.deliverables.find((entry) => entry.id === "coffee_draft_cold_brew")!,
  );
  draft.title = "";
  assert.equal(socialContentBlockers(coffee, draft).includes("Add an internal title."), false);
  assert.equal(socialScheduleBlockers(coffee, draft).includes("Add an internal title."), false);
});

test("schedule timing uses the workspace timezone and reports review blockers", () => {
  const coffee = seedContentFixtureState("ripple-coffee");
  const scheduled = coffee.deliverables.find((entry) => entry.id === "coffee_scheduled_pour")!;
  assert.equal(socialScheduleInstant(coffee, scheduled), Date.parse("2026-12-21T07:00:00Z"));
  const formatted = formatSocialSchedule(coffee, scheduled);
  assert.match(formatted.label, /Mon 21 Dec, 09:00/);
  assert.equal(formatted.timezone, "Africa/Johannesburg");

  const atelier = seedContentFixtureState("vessel-atelier");
  const atelierItem = atelier.deliverables.find((entry) => entry.scheduledDate)!;
  assert.equal(formatSocialSchedule(atelier, atelierItem).timezone, "Europe/London");

  const harbor = seedContentFixtureState("vessel-harbor");
  const review = harbor.deliverables.find((entry) => entry.id === "harbor_review_holiday")!;
  assert.equal(socialReviewStateLabel(harbor, review), "Awaiting review");
  assert.ok(socialScheduleBlockers(harbor, review).includes("Awaiting review."));
  const draft = harbor.deliverables.find((entry) => entry.id === "harbor_draft_table")!;
  assert.ok(
    socialScheduleBlockers(harbor, draft).includes("Request review and approval before scheduling."),
  );
});

test("review keys detect target edits and media usage separates lifecycle states", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const item = structuredClone(
    state.deliverables.find((entry) => entry.id === "coffee_review_festive")!,
  );
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  const before = reviewKey(item, campaign);
  assert.equal(socialReviewNeedsRefresh(state, item), false);
  item.editorial!.targets![0]!.overrides.caption = "Changed after approval";
  const after = reviewKey(item, campaign);
  assert.notEqual(after, before);
  const editedState = structuredClone(state);
  editedState.deliverables = editedState.deliverables.map((entry) =>
    entry.id === item.id ? item : entry,
  );
  assert.equal(socialReviewNeedsRefresh(editedState, item), true);

  const media1 = socialMediaUsage(state, "coffee_m1");
  assert.equal(media1.total, 2);
  assert.equal(media1.drafts, 1);
  assert.equal(media1.scheduled, 1);
  assert.equal(media1.published, 0);
  const media3 = socialMediaUsage(state, "coffee_m3");
  assert.equal(media3.total, 2);
  assert.equal(media3.drafts, 1);
  assert.equal(media3.published, 1);
});

test("new content carries only selected context and starts without publication targets", () => {
  const state = seedContentFixtureState("ripple-coffee");
  const item = newSocialCreative(state, "owner", {
    date: "2026-12-22",
    seriesId: "series_monday_menu",
    campaignId: "camp_christmas_launch",
  });
  assert.equal(item.campaignId, "camp_christmas_launch");
  assert.equal(item.seriesId, "series_monday_menu");
  assert.equal(item.scheduledDate, "2026-12-22");
  assert.equal(item.scheduledTime, "09:00");
  assert.equal(item.editorial!.targets!.length, 0);
  assert.equal(item.editorial!.mediaIds!.length, 0);
  assert.equal(item.body, "");
});
