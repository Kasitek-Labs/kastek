import assert from "node:assert/strict";
import test from "node:test";
import { seedLab } from "../src/shared/marketing/lab-state";
import { seedMarketingPreset } from "../src/shared/marketing/fixture-presets";
import { dayAt } from "../src/shared/marketing/lab-state";
import {
  condition,
  evaluateSegment,
  group,
  previewSegmentRecalculation,
  recalculateSegment,
  segmentMembers,
  segmentUsage,
} from "../src/shared/marketing/segments";
import {
  previewJourney,
  processRuleRuns,
  queueRuleRuns,
} from "../src/shared/marketing/automation";
import { promoCodeCheck, refundOrder } from "../src/shared/marketing/commerce";
import { recordOutcome, attribution } from "../src/shared/marketing/outcomes";
import { buildMarketingSummary } from "../src/shared/marketing/metrics";
import { contactTimeline } from "../src/shared/marketing/timeline";
import {
  batchPreview,
  enqueue,
  localInstant,
  processDue,
  wallTime,
  zoneFor,
} from "../src/shared/marketing/delivery-engine";
import { advanceReviewDate, blankPlan, reviewCadenceSuffix } from "../src/shared/marketing/campaign-planning";
import { defaultRules, reviewedAudience } from "../src/shared/marketing/delivery-audience";

const NOW = Date.UTC(2026, 11, 15, 11);
const DAY = 86_400_000;

function activeWhatsAppSetup() {
  const s = seedLab(NOW);
  const campaign = s.campaigns.find((item) => item.mode === "quick_send")!;
  campaign.status = "planning";
  campaign.suppressRecentBuyers = false;
  campaign.plan = blankPlan();
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());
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
  return { s, campaign, item };
}

test("segments evaluate nested conditions, boundaries and exclusions with why-matched reasons", () => {
  const s = seedLab(NOW);
  const contact = s.delivery.contacts.find((item) => item.id === "contact_naledi")!;
  const deliverable = s.deliverables[0]!;
  const base = Date.parse("2026-12-15T09:00:00Z");
  const definition = group("all", [
    condition("purchase_count", "gte", 3, 90),
    condition("spend_minor", "gte", 100000, 90),
    condition("last_contact_days", "older_than_days", 7),
  ], [group("any", [condition("tag", "is", "vip")])]);
  const segment = {
    id: "segment_test",
    name: "High value dormant",
    owner: "Maya",
    mode: "dynamic" as const,
    definition,
    createdAt: base,
    lastSnapshotIds: [],
  };
  const first = evaluateSegment(s, segment);
  const row = first.rows.find((entry) => entry.contact.id === contact.id)!;
  assert.equal(row.matched, false);

  for (let i = 0; i < 3; i += 1) {
    s.outcomes.push({
      id: `out_${i}`,
      kind: "purchase",
      contactId: contact.id,
      deliverableId: deliverable.id,
      at: base - (10 + i * 8) * DAY,
      amountMinor: 40000,
      reference: `ORD-${i}`,
      note: "",
    });
  }
  // Exclusion removes the contact even though all include conditions now pass.
  assert.equal(
    evaluateSegment(s, segment).rows.find((entry) => entry.contact.id === contact.id)!.matched,
    false,
  );
  const withoutExclusion = { ...segment, definition: group("all", definition.children) };
  const matched = evaluateSegment(s, withoutExclusion).rows.find(
    (entry) => entry.contact.id === contact.id,
  )!;
  assert.equal(matched.matched, true);
  assert.ok(matched.reasons.some((reason) => reason.includes("3 purchases in")));
  assert.ok(matched.reasons.some((reason) => reason.includes("Spend R1200.00")));
  assert.ok(matched.reasons.some((reason) => reason.includes("Last contact")));

  // A 2-purchase / boundary spend contact does not match.
  const boundary = s.delivery.contacts.find((item) => item.id !== contact.id)!;
  s.outcomes.push(
    {
      id: "boundary_1",
      kind: "purchase",
      contactId: boundary.id,
      deliverableId: deliverable.id,
      at: base - 5 * DAY,
      amountMinor: 50000,
      reference: "B-1",
      note: "",
    },
    {
      id: "boundary_2",
      kind: "purchase",
      contactId: boundary.id,
      deliverableId: deliverable.id,
      at: base - 4 * DAY,
      amountMinor: 50000,
      reference: "B-2",
      note: "",
    },
  );
  assert.equal(
    evaluateSegment(s, withoutExclusion).rows.find((entry) => entry.contact.id === boundary.id)!
      .matched,
    false,
  );
});

test("fixed segments never expand silently and dynamic segments preview recalculation", () => {
  const s = seedLab(NOW);
  const vipDefinition = group("all", [condition("tag", "is", "vip")]);
  const matches = s.delivery.contacts
    .filter((contact) => contact.tags.some((tag) => tag.toLowerCase() === "vip"))
    .map((contact) => contact.id);
  const fixed = {
    id: "segment_fixed",
    name: "Fixed VIPs",
    owner: "Maya",
    mode: "fixed" as const,
    definition: vipDefinition,
    fixedContactIds: [matches[0]],
    lastEvaluatedAt: NOW,
    createdAt: NOW,
  };
  s.segments.push(fixed);
  assert.deepEqual(segmentMembers(s, fixed).map((contact) => contact.id), [matches[0]]);
  const preview = previewSegmentRecalculation(s, fixed);
  assert.ok(preview.added.length >= Math.max(0, matches.length - 1));
  assert.equal(segmentMembers(s, fixed).length, 1);
  recalculateSegment(s, fixed.id);
  assert.ok(s.segments.find((segment) => segment.id === fixed.id)?.lastEvaluatedAt);
  const dynamic = {
    id: "segment_dynamic",
    name: "Dynamic VIPs",
    owner: "Maya",
    mode: "dynamic" as const,
    definition: vipDefinition,
    lastSnapshotIds: [],
    createdAt: NOW,
  };
  assert.equal(segmentMembers(s, dynamic).length, matches.length);
  const dynamicPreview = previewSegmentRecalculation(s, dynamic);
  assert.equal(dynamicPreview.added.length, matches.length);
  s.delivery.audiences["camp_dynamic"] = {
    include: [],
    exclude: [],
    omitted: [],
    segmentIds: ["segment_vip"],
  };
  assert.equal(segmentUsage(s, "segment_vip"), 1);
});

test("automation rules suppress work, assign replies, schedule follow-up and skip rechecks", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  const contact = s.delivery.contacts[0]!;
  enqueue(s, item, s.now + 60_000, 4);
  const purchase = {
    kind: "purchase" as const,
    contactId: contact.id,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-RULE-1",
    note: "",
    productId: "prod_house_blend",
  };
  recordOutcome(s, purchase);
  const purchaseRun = s.ruleRuns.find((run) => run.outcomeId === s.outcomes[0]!.id);
  assert.equal(purchaseRun?.status, "applied");
  assert.ok(purchaseRun?.effect?.includes("stopped"));
  assert.ok(
    s.delivery.attempts.some(
      (attempt) => attempt.contactId === contact.id && attempt.status === "cancelled",
    ),
  );

  const replyContact = s.delivery.contacts[1]!;
  const reply = {
    kind: "reply" as const,
    contactId: replyContact.id,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "Please call me",
  };
  recordOutcome(s, reply);
  const replyOutcome = s.outcomes.find((outcome) => outcome.kind === "reply")!;
  assert.equal(s.inboxAssignments.length, 1);
  assert.equal(s.inboxAssignments[0]?.contactId, replyContact.id);
  queueRuleRuns(s, replyOutcome);
  assert.equal(s.inboxAssignments.length, 1, "duplicate run does not assign twice");

  const clickContact = s.delivery.contacts[2]!;
  recordOutcome(s, {
    kind: "click",
    contactId: clickContact.id,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "",
  });
  const clickOutcome = s.outcomes.find((outcome) => outcome.kind === "click")!;
  const clickRun = s.ruleRuns.find((run) => run.outcomeId === clickOutcome.id)!;
  assert.equal(clickRun.status, "pending");
  assert.equal(clickRun.dueAt, s.now + 24 * 3_600_000);
  const rule = s.rules.find((entry) => entry.id === clickRun.ruleId)!;
  const preview24 = previewJourney(s, rule, 24);
  const preview48 = previewJourney(s, rule, 48);
  assert.equal(preview24.entries.length >= 1, true);
  assert.equal(preview48.checkpoints.some((point) => point.hours === 48), true);
  s.now = clickRun.dueAt + 1;
  processDue(s);
  assert.equal(s.followUps.length, 1);
  assert.equal(s.followUps[0]?.contactId, clickContact.id);
  assert.equal(s.ruleRuns.find((run) => run.id === clickRun.id)?.status, "applied");

  // A purchase before the wait expires skips the click follow-up.
  const clickContact2 = s.delivery.contacts[3]!;
  recordOutcome(s, {
    kind: "click",
    contactId: clickContact2.id,
    deliverableId: item.id,
    amountMinor: 0,
    reference: "",
    note: "",
  });
  const clickOutcome2 = s.outcomes.find(
    (outcome) => outcome.kind === "click" && outcome.contactId === clickContact2.id,
  )!;
  const clickRun2 = s.ruleRuns.find((run) => run.outcomeId === clickOutcome2.id)!;
  recordOutcome(s, {
    kind: "purchase",
    contactId: clickContact2.id,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-RULE-2",
    note: "",
  });
  s.now = clickRun2.dueAt + 1;
  processRuleRuns(s);
  assert.equal(s.ruleRuns.find((run) => run.id === clickRun2.id)?.status, "skipped");
  assert.match(s.ruleRuns.find((run) => run.id === clickRun2.id)?.reason ?? "", /Purchased/);
  assert.equal(campaign.id, item.campaignId);
});

test("commerce quotes promo codes, tracks stock and refunds once", () => {
  const s = seedLab(NOW);
  const valid = promoCodeCheck(s, "prod_house_blend", "WELCOME10", 1);
  assert.equal(valid.valid, true);
  assert.equal(valid.subtotalMinor, 18500);
  assert.equal(valid.discountMinor, 1850);
  assert.equal(valid.totalMinor, 16650);
  assert.equal(promoCodeCheck(s, "prod_house_blend", "MISSING").valid, false);
  const expired = promoCodeCheck(s, "prod_house_blend", "EXPIRED5");
  assert.equal(expired.valid, false);
  assert.match(expired.reason ?? "", /expired/i);
  const minSpend = promoCodeCheck(s, "prod_house_blend", "SAVE50");
  assert.equal(minSpend.valid, false);
  s.delivery.brokenCode = true;
  assert.equal(promoCodeCheck(s, "prod_house_blend", "WELCOME10").valid, false);
  s.delivery.brokenCode = false;

  const contact = s.delivery.contacts[0]!;
  const item = s.deliverables[0]!;
  const product = s.products.find((entry) => entry.id === "prod_house_blend")!;
  const stockBefore = product.stock;
  recordOutcome(s, {
    kind: "purchase",
    contactId: contact.id,
    deliverableId: item.id,
    amountMinor: valid.totalMinor,
    reference: "ORD-COMM-1",
    note: "",
    productId: product.id,
    promoCode: "WELCOME10",
  });
  assert.equal(product.stock, stockBefore - 1);
  assert.equal(s.orders.length, 1);
  const order = s.orders[0]!;
  assert.equal(order.status, "paid");
  assert.equal(refundOrder(s, order.id, "Customer changed mind")?.status, "refunded");
  assert.equal(product.stock, stockBefore);
  assert.ok(s.outcomes.find((outcome) => outcome.reference === "ORD-COMM-1")?.refundedAt);
  const promo = s.promoCodes.find((entry) => entry.code === "WELCOME10")!;
  assert.equal(promo.used, 14);
});

test("marketing summary reconciles attempts, outcomes, refunds and objective metrics", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  campaign.plan!.objective = "Sales";
  s.delivery.contacts = s.delivery.contacts.slice(0, 6);
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());
  s.now = localInstant("2026-12-15T09:00", zoneFor(campaign));
  const due = s.now + 60_000;
  enqueue(s, item, due, 10);
  s.now = due + 10_000;
  processDue(s);
  processDue(s);
  processDue(s);
  assert.ok(s.delivery.attempts.filter((attempt) => attempt.status === "delivered").length >= 3);
  const delivered = s.delivery.attempts.filter((attempt) => attempt.status === "delivered");
  const contactA = delivered[0]!.contactId!;
  const contactB = delivered[1]!.contactId!;
  const contactC = delivered[2]!.contactId!;

  recordOutcome(s, {
    kind: "purchase",
    contactId: contactA,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-M-1",
    note: "",
    productId: "prod_house_blend",
  });
  const secondPurchase = {
    kind: "purchase" as const,
    contactId: contactB,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-M-2",
    note: "",
    productId: "prod_house_blend",
  };
  recordOutcome(s, secondPurchase);
  assert.throws(() => recordOutcome(s, secondPurchase), /Already recorded/);
  recordOutcome(s, {
    kind: "booking",
    contactId: contactC,
    deliverableId: item.id,
    amountMinor: 65000,
    reference: "BKG-M-1",
    note: "Workshop",
  });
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

  const today = dayAt(s.now, zoneFor(campaign));
  const summary = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
  });
  assert.equal(summary.reconciliation.balanced, true);
  assert.equal(summary.counts.purchases, 2);
  assert.equal(summary.counts.bookings, 1);
  assert.equal(summary.counts.clicks, 1);
  assert.equal(summary.inferred.length, 1);
  assert.equal(summary.confirmedRevenueMinor, 18500 * 2 + 65000);
  assert.equal(summary.previous.revenueMinor, 0);
  assert.equal(summary.comparison.previous, null);
  assert.equal(summary.objective.objective, "Sales");
  assert.equal(summary.objective.actual, 2);
  assert.equal(summary.reconciliation.outcomeCategories.confirmed + summary.reconciliation.outcomeCategories.inferred + summary.reconciliation.outcomeCategories.unattributed, summary.reconciliation.outcomeTotal);
  assert.equal(
    summary.channels.reduce((sum, row) => sum + row.delivered, 0),
    summary.counts.delivered,
  );

  const refund = s.orders.find((order) => order.reference === "ORD-M-1")!;
  refundOrder(s, refund.id, "Refund test");
  const afterRefund = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
  });
  assert.equal(afterRefund.counts.purchases, 1);
  assert.equal(afterRefund.counts.refunds, 1);
  assert.equal(afterRefund.confirmedRevenueMinor, 18500 + 65000);

  const growth = buildMarketingSummary(s, zoneFor(campaign), {
    campaignId: campaign.id,
    since: today,
    until: today,
    objective: "Audience growth",
  });
  assert.equal(growth.objective.actual, null);
  assert.match(growth.objective.unknownReason ?? "", /follower insights/i);
});


test("new workspaces start empty while seeded presets cover salon, retail and services", () => {
  const fresh = seedLab(NOW, "growth:new-workspace-id");
  assert.equal(fresh.campaigns.length, 0);
  assert.equal(fresh.deliverables.length, 0);
  assert.equal(fresh.delivery.contacts.length, 0);
  const freshAgencyClient = seedLab(NOW, "agency:new-client");
  assert.equal(freshAgencyClient.campaigns.length, 0);

  const salon = seedMarketingPreset("salon", NOW, "growth:labs");
  assert.equal(salon.capacity, 6);
  assert.ok(salon.campaigns.some((campaign) => /appointments/i.test(campaign.name)));
  assert.equal(salon.products[0]?.service, true);

  const retailer = seedMarketingPreset("retailer", NOW, "growth:labs");
  assert.ok(retailer.products.some((product) => product.stock <= 6));
  assert.ok(retailer.promoCodes.some((promo) => promo.code === "VIP15"));

  const services = seedMarketingPreset("services", NOW, "growth:labs");
  assert.ok(services.campaigns.some((campaign) => /Advisory Lead Programme/i.test(campaign.name)));

  const empty = seedMarketingPreset("empty", NOW, "growth:labs");
  assert.equal(empty.campaigns.length, 0);
  assert.equal(empty.deliverables.length, 0);
});


test("contact timeline links deliveries, outcomes, rules and linked records", () => {
  const { s, campaign, item } = activeWhatsAppSetup();
  s.delivery.contacts = s.delivery.contacts.slice(0, 2);
  s.delivery.audiences[campaign.id] = reviewedAudience(s, campaign.id, defaultRules());
  enqueue(s, item, s.now + 60_000, 10);
  s.now += 60_000;
  processDue(s);
  processDue(s);
  processDue(s);
  const contact = s.delivery.contacts.find((entry) => entry.purchased === false && entry.consent === true)!;
  recordOutcome(s, {
    kind: "purchase",
    contactId: contact.id,
    deliverableId: item.id,
    amountMinor: 18500,
    reference: "ORD-TIMELINE-1",
    note: "",
    productId: "prod_house_blend",
  });
  const timeline = contactTimeline(s, contact.id);
  assert.ok(timeline.some((event) => event.kind === "delivery" && event.deliverableId === item.id));
  const purchase = timeline.find((event) => event.kind === "purchase");
  assert.ok(purchase);
  assert.match(purchase?.href ?? "", /\/growth\/sales\?order=/);
  assert.match(purchase?.detail ?? "", /ORD-TIMELINE-1/);
  assert.ok(timeline.some((event) => event.kind === "suppression" && event.ruleRunId));
});


test("review cadence advances weekly, fortnightly and clamps month-end in campaign timezone", () => {
  const base = localInstant("2026-01-31T09:00", "Africa/Johannesburg");
  assert.equal(
    wallTime(advanceReviewDate(base, "weekly", "Africa/Johannesburg"), "Africa/Johannesburg"),
    "2026-02-07T09:00",
  );
  assert.equal(
    wallTime(
      advanceReviewDate(base, "fortnightly", "Africa/Johannesburg"),
      "Africa/Johannesburg",
    ),
    "2026-02-14T09:00",
  );
  assert.equal(
    wallTime(advanceReviewDate(base, "monthly", "Africa/Johannesburg"), "Africa/Johannesburg"),
    "2026-02-28T09:00",
  );
  const leap = localInstant("2028-01-31T09:00", "Africa/Johannesburg");
  assert.equal(
    wallTime(advanceReviewDate(leap, "monthly", "Africa/Johannesburg"), "Africa/Johannesburg"),
    "2028-02-29T09:00",
  );
  assert.equal(reviewCadenceSuffix("weekly"), "+7d");
  assert.equal(reviewCadenceSuffix("fortnightly"), "+14d");
  assert.equal(reviewCadenceSuffix("monthly"), "+1 month");
});
