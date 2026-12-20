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
  });
}
