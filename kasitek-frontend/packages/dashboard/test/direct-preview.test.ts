import assert from "node:assert/strict";
import test from "node:test";
import { seedLab } from "../src/shared/marketing/lab-state";
import { defaultConfig } from "../src/shared/marketing/delivery-engine";
import { defaultRules, reviewedAudience } from "../src/shared/marketing/delivery-audience";
import { directPreview } from "../src/shared/marketing/direct-preview";

for (const format of ["email", "whatsapp"] as const) {
  test(format + " previews use actual values first and flag missing substitutions", () => {
    const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
    const item = { ...state.deliverables[0], format, campaignId: null, body: "Hi {{name}} from {{city}}" };
    const preview = directPreview(state, item)!;
    const contact = state.delivery.contacts.find(row => row.id === preview.samples[0].id)!;
    const config = defaultConfig();
    config.fields.city = { field: "city", fallback: "home" };
    contact.city = "Durban";
    assert.equal(directPreview(state, item, config)!.samples[0].body, "Hi " + contact.name + " from Durban");
    contact.city = "";
    assert.deepEqual(directPreview(state, item)!.missing, ["city"]);
    assert.equal(directPreview(state, item, config)!.samples[0].body, "Hi " + contact.name + " from home");
  });
  test(format + " preview respects opt-outs, purchases and reviewed membership", () => {
    const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
    const item = { ...state.deliverables[0], format, campaignId: null, suppressBuyers: true };
    state.delivery.audiences.standalone = reviewedAudience(state, undefined, defaultRules());
    const ids = directPreview(state, item)!.samples.map(r => r.id);
    const people = state.delivery.contacts.filter(row => ids.includes(row.id));
    people[0].consent = false;
    people[1].purchased = true;
    state.delivery.contacts.push({ ...people[2], id: "added", email: "new@example.test", phone: "+27000000999" });
    const preview = directPreview(state, item)!;
    assert.equal(preview.samples.length, ids.length - 2);
    for (const reason of ["No consent", "Buyer suppressed", "Needs audience review"])
      assert.ok(preview.reasons.has(reason));
    assert.ok(preview.edgeFlags.some(flag => flag.code === "opt_out_after_review"));
    assert.ok(preview.edgeFlags.some(flag => flag.code === "buyer_suppressed"));
    assert.deepEqual(preview.optedOutAfterReview, [people[0].name]);
  });
}

test("buyer purchased between sends is suppressed and flagged without channel fallback", () => {
  const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
  const item = {
    ...state.deliverables[0],
    format: "whatsapp" as const,
    templateName: "bfcm_vip_early_access",
    campaignId: null,
    suppressBuyers: true,
    body: "Hi {{name}}",
  };
  const before = directPreview(state, item)!;
  const firstBuyer = state.delivery.contacts.find(row => row.id === before.samples[0].id)!;
  firstBuyer.purchased = true;
  const after = directPreview(state, item)!;
  assert.equal(after.samples.length, before.samples.length - 1);
  assert.ok(after.reasons.has("Buyer suppressed"));
  assert.ok(after.edgeFlags.some(flag => flag.code === "buyer_suppressed" && flag.label === "Buyer suppressed"));
  assert.equal(after.fallbackChannel, null);
  assert.match(after.fallbackPolicy, /no silent fallback/i);
});

test("opt-out after review keeps No consent reason and surfaces Opted out after review flag", () => {
  const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
  const item = {
    ...state.deliverables[0],
    format: "email" as const,
    campaignId: null,
    body: "Hi {{name}}",
  };
  state.delivery.audiences.standalone = reviewedAudience(state, undefined, defaultRules());
  const baseline = directPreview(state, item)!;
  const target = state.delivery.contacts.find(row => row.id === baseline.samples[0].id)!;
  target.consent = false;
  const after = directPreview(state, item)!;
  assert.ok(after.reasons.has("No consent"));
  assert.deepEqual(after.optedOutAfterReview, [target.name]);
  const flag = after.edgeFlags.find(entry => entry.code === "opt_out_after_review");
  assert.equal(flag?.label, "Opted out after review");
  assert.equal(flag?.count, 1);
  assert.equal(after.fallbackChannel, null);
});

test("zero eligible recipients blocks scheduling for email and whatsapp with no silent fallback", () => {
  for (const format of ["email", "whatsapp"] as const) {
    const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
    const item = {
      ...state.deliverables[0],
      format,
      templateName: format === "whatsapp" ? "bfcm_vip_early_access" : undefined,
      campaignId: null,
      body: "Hi {{name}}",
    };
    for (const contact of state.delivery.contacts) contact.consent = false;
    const preview = directPreview(state, item)!;
    assert.equal(preview.samples.length, 0);
    assert.equal(preview.blockedReason, "No eligible recipients — scheduling blocked");
    assert.ok(preview.blockedReasons.includes("No eligible recipients — scheduling blocked"));
    assert.ok(preview.edgeFlags.some(flag => flag.code === "zero_eligible"));
    assert.equal(preview.fallbackChannel, null);
  }
});

test("unavailable WhatsApp template and disconnected or expired sender block scheduling without switching channels", () => {
  const state = seedLab(Date.UTC(2026, 11, 20), "growth:labs");
  const pendingTemplateItem = {
    ...state.deliverables[0],
    format: "whatsapp" as const,
    templateName: "Monthly digest",
    campaignId: null,
    body: "Hi {{name}}",
  };
  const rejectedTemplateItem = {
    ...pendingTemplateItem,
    templateName: "Referral invite",
  };
  const missingTemplateItem = {
    ...pendingTemplateItem,
    templateName: "",
  };
  for (const bad of [pendingTemplateItem, rejectedTemplateItem, missingTemplateItem]) {
    const preview = directPreview(state, bad)!;
    assert.equal(preview.blockedReason, "Template unavailable — scheduling blocked");
    assert.equal(preview.fallbackChannel, null);
    assert.match(preview.fallbackPolicy, /never switch channels/i);
  }

  const emailConn = state.connections.find(c => c.format === "email")!;
  emailConn.status = "expired";
  const emailItem = {
    ...state.deliverables[0],
    format: "email" as const,
    campaignId: null,
    body: "Hi {{name}}",
  };
  const expiredEmail = directPreview(state, emailItem)!;
  assert.equal(expiredEmail.senderHealth, "expired");
  assert.equal(expiredEmail.blockedReason, "Sender disconnected — scheduling blocked");
  assert.equal(expiredEmail.fallbackChannel, null);

  const waConn = state.connections.find(c => c.format === "whatsapp")!;
  waConn.status = "disconnected";
  const validWaItem = {
    ...pendingTemplateItem,
    templateName: "bfcm_vip_early_access",
  };
  const disconnectedWa = directPreview(state, validWaItem)!;
  assert.equal(disconnectedWa.senderHealth, "disconnected");
  assert.equal(disconnectedWa.blockedReason, "Sender disconnected — scheduling blocked");
  assert.equal(disconnectedWa.fallbackChannel, null);
});
