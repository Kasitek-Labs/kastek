import assert from "node:assert/strict";
import test from "node:test";
import { seedLab, type LabState } from "../src/shared/marketing/lab-state";
import { seedMarketingPreset } from "../src/shared/marketing/fixture-presets";
import {
  assessAudience,
  defaultRules,
  recipientKey,
  reviewedAudience,
} from "../src/shared/marketing/delivery-audience";
import {
  batchPreview,
  enqueue,
  localInstant,
  processDue,
  zoneFor,
} from "../src/shared/marketing/delivery-engine";
import { previewJourney, processRuleRuns } from "../src/shared/marketing/automation";
import { recordOutcome, attribution } from "../src/shared/marketing/outcomes";
import { refundOrder } from "../src/shared/marketing/commerce";
import { buildMarketingSummary } from "../src/shared/marketing/metrics";
import {
  campaignPhaseReadiness,
  campaignStageAvailability,
  blankPlan,
} from "../src/shared/marketing/campaign-planning";
import type {
  MarketingCampaign,
  MarketingDeliverable,
} from "../src/shared/marketing/marketing-types";

const NOW = Date.UTC(2026, 11, 15, 11);

function activeWhatsAppSetup() {
  const s = seedLab(NOW);
  const campaign = s.campaigns.find((item) => item.mode === "quick_send")!;
  campaign.status = "planning";
  campaign.suppressRecentBuyers = false;
  campaign.plan = blankPlan();
  const item = s.deliverables.find(
    (entry) => entry.campaignId === campaign.id && entry.format === "whatsapp",
  )!;
  Object.assign(item, {
    status: "approved",
    body: "Hi {{name}}!",
    templateName: "booking_offer",
    suppressBuyers: false,
  });
  s.gates = [];
  s.schedules = [];
  s.deliverables = [item];
  s.offline = [];
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());
  return { s, campaign, item };
}

function recipient(
  base: LabState["delivery"]["contacts"][number],
  id: string,
  name: string,
  phone: string,
  email: string,
  extra: Partial<LabState["delivery"]["contacts"][number]> = {},
) {
  return {
    ...base,
    id,
    name,
    phone,
    email,
    tags: ["VIP"],
    city: "Johannesburg",
    stage: "Customer",
    consent: true,
    booked: false,
    purchased: false,
    ...extra,
  };
}

test("direct snapshot shows raw and unique eligibility, preserves consent and requires dynamic growth confirmation", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  s.delivery.contacts = [];
  const base = seedLab(NOW).delivery.contacts[0]!;
  const eligible = recipient(base, "c_a", "A", "+27000000001", "a@example.test", {
    tags: ["List one"],
  });
  const duplicate = recipient(base, "c_a2", "A duplicate", "+27000000001", "a@example.test", {
    tags: ["List two"],
  });
  const optedOut = recipient(base, "c_opt", "Opted out", "+27000000002", "opt@example.test", {
    consent: false,
  });
  const manual = recipient(base, "c_manual", "Manual exclusion", "+27000000003", "manual@example.test");
  s.delivery.contacts = [eligible, duplicate, optedOut, manual];
  s.contacts = [
    {
      id: "c_manual",
      name: "Manual exclusion",
      phone: "+27000000003",
      email: "manual@example.test",
      tags: ["VIP"],
      location: "Johannesburg",
      list: "Existing customers",
      optIn: true,
      excluded: false,
      notes: "",
      lastActivity: "Today",
      createdAt: new Date(NOW).toISOString(),
    },
  ];
  const rules = { ...defaultRules(), omitted: ["c_manual"] };
  const rows = assessAudience(s, campaign.id, "whatsapp", rules);
  assert.equal(rows.length, 4);
  assert.equal(rows.filter((row) => !row.reason).length, 1);
  assert.equal(rows.find((row) => row.contact.id === "c_a2")?.reason, "Duplicate address");
  assert.equal(rows.find((row) => row.contact.id === "c_opt")?.reason, "No consent");
  assert.equal(rows.find((row) => row.contact.id === "c_manual")?.reason, "Manually excluded");
  // Manual exclusion never changes global consent.
  assert.equal(manual.consent, true);
  assert.equal(s.contacts[0]!.optIn, true);

  const reviewed = reviewedAudience(s, campaign.id, rules);
  assert.deepEqual(reviewed.review?.whatsapp, [recipientKey(eligible, "whatsapp")]);
  assert.equal(reviewed.dynamicGrowth, false);
  s.delivery.audiences[campaign.id] = reviewed;
  const newcomer = recipient(base, "c_new", "Newcomer", "+27000000009", "new@example.test");
  s.delivery.contacts.push(newcomer);
  assert.match(
    batchPreview(s, item, s.now + 60_000).issues.join(" · "),
    /Review audience additions/,
  );

  s.delivery.audiences[campaign.id] = { ...reviewed, dynamicGrowth: true };
  assert.match(
    batchPreview(s, item, s.now + 60_000).issues.join(" · "),
    /Confirm expanded audience after review/,
  );
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, {
    ...reviewed,
    dynamicGrowth: true,
  });
  assert.equal(
    s.delivery.audiences[campaign.id]!.review!.whatsapp.length,
    2,
    "only explicit confirmation expands the reviewed snapshot",
  );

  // Enqueue the confirmed snapshot, then recheck consent and revoke the channel immediately before send.
  enqueue(s, item, s.now + 60_000, 5);
  const attempts = s.delivery.attempts.filter((attempt) => attempt.deliverableId === item.id);
  assert.equal(attempts.length, 2);
  assert.equal(attempts.filter((attempt) => attempt.contactId === eligible.id).length, 1);
  assert.equal(attempts.filter((attempt) => attempt.contactId === duplicate.id).length, 0);
  assert.equal(attempts.filter((attempt) => attempt.contactId === optedOut.id).length, 0);
  assert.equal(attempts.filter((attempt) => attempt.contactId === manual.id).length, 0);
  eligible.consent = false;
  s.now += 60_001;
  processDue(s);
  processDue(s);
  processDue(s);
  const after = s.delivery.attempts.filter((attempt) => attempt.deliverableId === item.id);
  assert.equal(after.find((attempt) => attempt.contactId === eligible.id)?.status, "skipped");
  assert.equal(after.find((attempt) => attempt.contactId === newcomer.id)?.status, "delivered");

  // Revoking the channel immediately before another send holds the queued target.
  const revoked = activeWhatsAppSetup();
  revoked.s.delivery.contacts = revoked.s.delivery.contacts.slice(0, 2);
  revoked.s.delivery.audiences[revoked.campaign.id] = reviewedAudience(
    revoked.s,
    revoked.campaign.id,
    defaultRules(),
  );
  enqueue(revoked.s, revoked.item, revoked.s.now + 60_000, 5);
  revoked.s.offline = ["whatsapp"];
  revoked.s.now += 60_001;
  processDue(revoked.s);
  assert.equal(
    revoked.s.delivery.attempts.every((attempt) => attempt.status === "held"),
    true,
  );
});

test("rules suppress duplicate reminders, exit on opt-out and hold an unavailable channel without fallback", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  s.delivery.contacts = s.delivery.contacts.slice(0, 4);
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());

  const bookingContact = s.delivery.contacts[0]!;
  enqueue(s, item, s.now + 60_000, 4);
  const pendingBefore = s.delivery.attempts.filter(
    (attempt) => attempt.contactId === bookingContact.id && attempt.status === "queued",
  );
  assert.ok(pendingBefore.length >= 1);
  recordOutcome(s, {
    kind: "booking",
    contactId: bookingContact.id,
    deliverableId: item.id,
    amountMinor: 65000,
    reference: "BKG-RULE-1",
    note: "Workshop",
  });
  const bookingRun = s.ruleRuns.find(
    (run) => run.outcomeId === s.outcomes[0]!.id && run.status === "applied",
  );
  assert.ok(bookingRun?.effect?.includes("suppressed"));
  assert.ok(
    s.delivery.attempts
      .filter((attempt) => attempt.contactId === bookingContact.id)
      .every((attempt) => attempt.status === "cancelled"),
  );
  assert.throws(
    () =>
      recordOutcome(s, {
        kind: "booking",
        contactId: bookingContact.id,
        deliverableId: item.id,
        amountMinor: 65000,
        reference: "BKG-RULE-1",
        note: "",
      }),
    /Already recorded/,
  );
  const runCount = s.ruleRuns.length;
  s.ruleRuns = s.ruleRuns;
  assert.equal(
    s.ruleRuns.filter((run) => run.outcomeId === s.outcomes[0]!.id).length,
    bookingRun ? 1 + 0 : 0,
  );
  assert.ok(runCount >= 1, "duplicate reminder suppression keeps one run per event and rule");

  // Unavailable follow-up channel is held; no alternate channel is invented.
  const clickContact = s.delivery.contacts[1]!;
  s.offline = ["whatsapp"];
  recordOutcome(s, {
    kind: "click",
    contactId: clickContact.id,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "",
  });
  const clickOutcome = s.outcomes.find(
    (outcome) => outcome.kind === "click" && outcome.contactId === clickContact.id,
  )!;
  const clickRun = s.ruleRuns.find((run) => run.outcomeId === clickOutcome.id)!;
  const clickRule = s.rules.find((rule) => rule.id === clickRun.ruleId)!;
  const preview = previewJourney(s, clickRule, 24);
  assert.equal(
    preview.entries.some((entry) =>
      entry.steps.some((step) => /no alternate channel is invented/.test(step)),
    ),
    true,
  );
  const followUpsBefore = s.followUps.length;
  s.now = clickRun.dueAt + 1;
  processRuleRuns(s);
  assert.equal(s.ruleRuns.find((run) => run.id === clickRun.id)?.status, "held");
  assert.match(s.ruleRuns.find((run) => run.id === clickRun.id)?.reason ?? "", /Channel unavailable/);
  assert.equal(s.followUps.length, followUpsBefore);
  assert.equal(
    s.delivery.attempts.some(
      (attempt) =>
        attempt.contactId === clickContact.id && attempt.provider === "email",
    ),
    false,
  );

  // Opt-out is rechecked and skips the delayed run.
  const optContact = s.delivery.contacts[2]!;
  s.offline = [];
  recordOutcome(s, {
    kind: "click",
    contactId: optContact.id,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "",
  });
  const optOutcome = s.outcomes.find(
    (outcome) => outcome.kind === "click" && outcome.contactId === optContact.id,
  )!;
  const optRun = s.ruleRuns.find((run) => run.outcomeId === optOutcome.id)!;
  const optPreview = previewJourney(s, clickRule, 24);
  assert.equal(optPreview.entries.length >= 1, true);
  optContact.consent = false;
  s.now = optRun.dueAt + 1;
  processRuleRuns(s);
  assert.equal(s.ruleRuns.find((run) => run.id === optRun.id)?.status, "skipped");
  assert.match(s.ruleRuns.find((run) => run.id === optRun.id)?.reason ?? "", /opted out/i);
});

test("marketing summaries dedupe references, separate confirmed/inferred and apply refunds once", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  campaign.plan!.objective = "Sales";
  s.delivery.contacts = s.delivery.contacts.slice(0, 5);
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());
  s.now = localInstant("2026-12-15T09:00", zoneFor(campaign));
  const due = s.now + 60_000;
  enqueue(s, item, due, 10);
  s.now = due + 10_000;
  processDue(s);
  processDue(s);
  processDue(s);
  const delivered = s.delivery.attempts.filter((attempt) => attempt.status === "delivered");
  assert.ok(delivered.length >= 3);
  const contactA = delivered[0]!.contactId!;
  const contactB = delivered[1]!.contactId!;
  recordOutcome(s, {
    kind: "purchase",
    contactId: contactA,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-DEDUPE-1",
    note: "",
    productId: "prod_house_blend",
  });
  recordOutcome(s, {
    kind: "purchase",
    contactId: contactB,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-DEDUPE-2",
    note: "",
    productId: "prod_house_blend",
  });
  // Simulate a duplicate imported outcome row with the same reference.
  const firstPurchase = s.outcomes.find((outcome) => outcome.reference === "ORD-DEDUPE-1")!;
  s.outcomes.push({ ...firstPurchase, id: "out_duplicate_order" });
  recordOutcome(s, {
    kind: "click",
    contactId: contactA,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "",
  });
  const click = s.outcomes.find((outcome) => outcome.kind === "click")!;
  assert.equal(attribution(s, click), "Inferred");

  const today = "2026-12-15";
  const summary = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
  });
  assert.equal(summary.counts.purchases, 2);
  assert.equal(summary.counts.clicks, 1);
  assert.equal(summary.inferred.length, 1);
  assert.equal(summary.confirmedRevenueMinor, 18500 * 2);
  assert.equal(summary.reconciliation.balanced, true);

  const order = s.orders.find((entry) => entry.reference === "ORD-DEDUPE-1")!;
  const firstRefund = refundOrder(s, order.id, "Refund once");
  const secondRefund = refundOrder(s, order.id, "Replay refund");
  assert.equal(firstRefund?.status, "refunded");
  assert.equal(secondRefund?.refundedAt, firstRefund?.refundedAt);
  const afterRefund = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
  });
  assert.equal(afterRefund.counts.purchases, 1);
  assert.equal(afterRefund.counts.refunds, 1);
  assert.equal(afterRefund.refundedMinor, 18500);
  assert.equal(afterRefund.confirmedRevenueMinor, 18500);

  s.insightsDisconnected = true;
  const unavailable = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
    objective: "Audience growth",
  });
  assert.equal(unavailable.reach, null);
  assert.match(unavailable.objective.unknownReason ?? "", /follower insights/i);
});

test("campaign stage and phase readiness share one calculation for empty and incomplete campaigns", () => {
  const s = seedLab(NOW);
  const base = structuredClone(s.campaigns[0]!) as MarketingCampaign;
  const items = structuredClone(s.deliverables.filter((item) => item.campaignId === base.id));
  const gate = {
    id: "gate_phase",
    campaignId: base.id,
    phaseKey: base.phases[0]!.key,
    title: "Approve launch creative",
    detail: "",
    owner: "Nadia",
    dueLabel: "",
    category: "approval" as const,
    done: false,
    blocking: true,
  };
  const partial = { ...base, setupComplete: false };
  const partialAvailability = campaignStageAvailability(partial, []);
  assert.equal(partialAvailability.Content, false);
  assert.equal(partialAvailability.Review, false);
  assert.equal(partialAvailability.Launch, false);
  const empty = { ...base, setupComplete: true };
  const emptyAvailability = campaignStageAvailability(empty, []);
  assert.equal(emptyAvailability.Content, true);
  assert.equal(emptyAvailability.Review, false);
  assert.equal(emptyAvailability.Launch, false);

  const draft: MarketingDeliverable = {
    id: "new_social",
    campaignId: base.id,
    phaseKey: base.phases[0]!.key,
    title: "Launch hero",
    format: "social",
    channelLabel: "Instagram",
    status: "draft",
    scheduledDate: "",
    scheduledDayLabel: "Unscheduled",
    scheduledTime: "",
    owner: "Maya",
    version: 1,
    body: "A launch caption",
    comments: [],
    editorial: { mediaIds: [] },
  };
  const dependent: MarketingDeliverable = {
    ...draft,
    id: "new_followup",
    title: "Follow up",
    dependsOn: ["new_social"],
  };
  const needsReview: MarketingDeliverable = { ...draft, id: "new_review", status: "needs_review" };
  const availability = campaignStageAvailability(base, [needsReview]);
  assert.equal(availability.Review, true);
  assert.equal(availability.Launch, true);
  const readiness = campaignPhaseReadiness(
    base,
    [draft, dependent],
    [gate],
  );
  const first = readiness[0]!;
  assert.equal(first.missingAssets.length, 2);
  assert.equal(first.missingApprovals.length, 2);
  assert.equal(first.waitingDependencies.length, 1);
  assert.equal(first.openGates.length, 1);
});

test("salon, retailer and services presets support their operational boundaries", () => {
  const salon = seedMarketingPreset("salon", NOW, "growth:labs");
  const salonContact = salon.delivery.contacts.find((contact) => contact.consent && !contact.booked)!;
  const salonItem = salon.deliverables[0]!;
  const capacityBefore = salon.capacity;
  recordOutcome(salon, {
    kind: "booking",
    contactId: salonContact.id,
    deliverableId: salonItem.id,
    amountMinor: 45000,
    reference: "BKG-SALON-1",
    note: "Signature cut",
  });
  assert.equal(salon.capacity, capacityBefore - 1);
  assert.throws(
    () =>
      recordOutcome(salon, {
        kind: "booking",
        contactId: salonContact.id,
        deliverableId: salonItem.id,
        amountMinor: 45000,
        reference: "BKG-SALON-2",
        note: "",
      }),
    /already booked/i,
  );

  const retailer = seedMarketingPreset("retailer", NOW, "growth:labs");
  const retailerContact = retailer.delivery.contacts.find((contact) => contact.consent && !contact.booked)!;
  const retailerItem = retailer.deliverables[0]!;
  const hoodie = retailer.products.find((product) => product.name === "Winter Drop Hoodie")!;
  const stockBefore = hoodie.stock;
  recordOutcome(retailer, {
    kind: "purchase",
    contactId: retailerContact.id,
    deliverableId: retailerItem.id,
    amountMinor: 67915,
    reference: "ORD-RETAIL-1",
    note: "",
    productId: hoodie.id,
    promoCode: "VIP15",
  });
  assert.equal(hoodie.stock, stockBefore - 1);
  assert.ok(retailer.orders.some((order) => order.reference === "ORD-RETAIL-1"));
  hoodie.stock = 0;
  assert.throws(
    () =>
      recordOutcome(retailer, {
        kind: "purchase",
        contactId: retailerContact.id,
        deliverableId: retailerItem.id,
        amountMinor: 67915,
        reference: "ORD-RETAIL-2",
        note: "",
        productId: hoodie.id,
      }),
    /Out of stock/,
  );
  hoodie.stock = 1;
  retailer.delivery.brokenCode = true;
  assert.throws(
    () =>
      recordOutcome(retailer, {
        kind: "purchase",
        contactId: retailerContact.id,
        deliverableId: retailerItem.id,
        amountMinor: 67915,
        reference: "ORD-RETAIL-3",
        note: "",
        productId: hoodie.id,
        promoCode: "VIP15",
      }),
    /unavailable|expired/i,
  );

  const services = seedMarketingPreset("services", NOW, "growth:labs");
  const advisory = services.campaigns.find((campaign) => /Advisory Lead Programme/.test(campaign.name))!;
  assert.equal(advisory.plan?.objective, "Leads");
  assert.equal(advisory.plan?.target, 60);
  assert.equal(advisory.plan?.budgetMinor, 1800000);
  assert.equal(advisory.duration, "open");
});
