import assert from "node:assert/strict";
import test from "node:test";
import { switchTargetFormat } from "../src/shared/marketing/editorial";
import { seedContentFixtureState } from "../src/shared/marketing/social-fixtures";
import { parseLab } from "../src/shared/marketing/lab-state";
import { makeSocialTarget, newSocialCreative, resolveSocialTarget, syncSocialDestinations } from "../src/shared/marketing/social-studio";

function setup(provider: "linkedin" | "instagram") {
  const state = seedContentFixtureState("ripple-coffee");
  const item = newSocialCreative(state, "owner");
  item.body = "Roastery notes";
  const target = makeSocialTarget(state.socialAccounts.find(account => account.provider === provider)!);
  item.editorial = {targets: [target]};
  state.deliverables.push(item);
  const preview = () => resolveSocialTarget(state, item, target);
  return {state, item, target, preview};
}

test("LinkedIn document pages retain order on reload and reject video", () => {
  const {state, item, target, preview} = setup("linkedin");
  target.overrides.format = "Document";
  assert.match(preview().blockers.join(), /image pages/);
  target.overrides.mediaIds = ["coffee_m4"];
  assert.match(preview().blockers.join(), /must be images/);
  target.overrides.mediaIds = ["coffee_m2", "coffee_m1"];
  assert.deepEqual(preview().blockers, []);
  syncSocialDestinations(state, item);
  assert.equal(item.channelLabel, "LinkedIn");
  const saved = parseLab(JSON.stringify(state), "growth:labs").deliverables.find(entry => entry.id === item.id)!;
  assert.deepEqual(saved.editorial?.targets?.[0].overrides.mediaIds, ["coffee_m2", "coffee_m1"]);
  target.overrides.format = "Post";
  assert.match(preview().blockers.join(), /multiple LinkedIn pages/);
});

test("Reel requires video and known duration while Story accepts a portrait image", () => {
  const {state, target, preview} = setup("instagram");
  target.overrides = {format: "Story", mediaIds: ["coffee_m1"]};
  assert.equal(preview().crop, "9:16");
  assert.deepEqual(preview().blockers, []);
  target.overrides.format = "Reel";
  assert.match(preview().blockers.join(), /video/);
  target.overrides.mediaIds = ["coffee_m4"];
  assert.deepEqual(preview().blockers, []);
  state.mediaMeta.coffee_m4.duration = "0:00";
  assert.match(preview().blockers.join(), /duration/);
});

test("format changes restore account edits independently and preserve scheduling", () => {
  const {state, item, target, preview} = setup("instagram");
  target.overrides = { caption: "Feed", time: "11:30", crop: "1:1" };
  switchTargetFormat(target, "Reel");
  assert.equal(preview().crop, "9:16");
  assert.equal(preview().caption, item.body);
  target.overrides.mediaIds = ["coffee_m4"];
  switchTargetFormat(target, "Story");
  assert.deepEqual(preview().mediaIds, []);
  target.overrides.caption = "Story";
  const saved = parseLab(JSON.stringify(state), "growth:labs").deliverables.find(entry => entry.id === item.id)!;
  const restored = saved.editorial!.targets![0];
  switchTargetFormat(restored, "Reel");
  assert.deepEqual(restored.overrides.mediaIds, ["coffee_m4"]);
  switchTargetFormat(restored, undefined);
  assert.equal(restored.overrides.caption, "Feed");
  assert.equal(restored.overrides.time, "11:30");
  assert.equal(restored.overrides.crop, "1:1");
});
