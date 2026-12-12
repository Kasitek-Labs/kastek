import test from "node:test";
import assert from "node:assert/strict";
import { seedLab, parseLab } from "../src/shared/marketing/lab-state";
import {
  blankPlan,
  applyScheduleDates,
  dateRange,
} from "../src/shared/marketing/campaign-planning";
import { reviewKey } from "../src/shared/marketing/editorial";
import { recordOutcome, attribution } from "../src/shared/marketing/outcomes";
import {
  assessAudience,
  importRecipients,
  reviewedAudience,
  defaultRules,
} from "../src/shared/marketing/delivery-audience";
import {
  enqueue,
  localInstant,
  batchPreview,
  processDue,
  recover,
  wallTime,
  zoneFor,
} from "../src/shared/marketing/delivery-engine";

function setup() {
  const s = seedLab(Date.UTC(2026, 11, 15, 11));
  const c = s.campaigns.find((c) => c.mode === "quick_send")!;
  c.status = "planning";
  c.suppressRecentBuyers = false;
  c.plan = blankPlan();
  s.delivery.contacts = s.delivery.contacts.slice(0, 12);
  s.delivery.audiences[c.id] = reviewedAudience(s, c.id, defaultRules());
  const item = s.deliverables.find((i) => i.campaignId === c.id && i.format === "whatsapp")!;
  Object.assign(item, {
    status: "approved",
    body: "Hi {{name}}!",
    templateName: "booking_offer",
    suppressBuyers: false,
  });
  s.gates = [];
  s.schedules = [];
  s.deliverables = [item];
  return { s, c, item };
}
test("Audience eligibility, deduplication, import, and consent defaults", () => {
  const { s, c } = setup();
  const rows = assessAudience(s, c.id, "whatsapp");
  assert.equal(rows.filter((r) => !r.reason).length, 8);
  assert.deepEqual(rows.map((r) => r.reason).filter(Boolean), [
    "Excluded · Booked",
    "No consent",
    "Invalid address",
    "Duplicate address",
  ]);
  assert.throws(
    () => importRecipients("name,email\nTest,ama@example.test", s.delivery.contacts),
    /Duplicate/,
  );
  assert.equal(importRecipients("email,name\na@example.test,A", [])[0].consent, false);
});
test("Recipient changes after review and failed launch leave the same draft", () => {
  const { s, c, item } = setup();
  s.delivery.contacts[4].consent = true;
  assert.throws(() => enqueue(s, item, s.now, 10), /Review audience/);
  assert.equal(s.delivery.attempts.length, 0);
  s.delivery.audiences[c.id] = reviewedAudience(s, c.id, defaultRules());
  s.actor = "editor";
  assert.throws(() => enqueue(s, item, s.now, 1), /Owner/);
  s.actor = "owner";
  item.status = "draft";
  assert.throws(() => enqueue(s, item, s.now, 1), /Approval/);
  item.status = "approved";
  c.plan!.budgetMinor = 34;
  assert.throws(() => enqueue(s, item, s.now, 1), /Budget/);
  c.plan!.budgetMinor = 35;
  enqueue(s, item, s.now, 1);
  assert.equal(s.delivery.attempts[0].message, "Hi Ama!");
});
test("Cold-start reconciliation skips opt-outs, never retries delivered recipients", () => {
  const { s, item } = setup();
  enqueue(s, item, s.now + 60000, 3);
  const restored = parseLab(JSON.stringify(s));
  restored.now += 120000;
  restored.delivery.contacts[0].consent = false;
  processDue(restored);
  processDue(restored);
  const attempts = restored.delivery.attempts;
  assert.deepEqual(
    attempts.map((a) => a.status),
    ["skipped", "delivered", "delivered"],
  );
  restored.delivery.failures.whatsapp = "fail";
  enqueue(restored, restored.deliverables[0], restored.now, 99);
  processDue(restored);
  processDue(restored);
  assert.equal(attempts.filter((a) => a.status === "failed").length, 5);
  delete restored.delivery.failures.whatsapp;
  recover(
    restored,
    attempts.map((a) => a.id),
    "Retry failed",
  );
  processDue(restored);
  processDue(restored);
  processDue(restored);
  assert.equal(attempts.filter((a) => a.status === "delivered").length, 7);
  assert.equal(new Set(attempts.map((a) => a.destination)).size, 8);
  assert.equal(attempts[1].history.filter((h) => h.status === "accepted").length, 1);
  assert.throws(() => enqueue(restored, restored.deliverables[0], restored.now, 1), /remaining/);
});
test("Pause, incident, stale revisions and uncertain outcomes require intervention", () => {
  const { s, item } = setup();
  enqueue(s, item, s.now, 1);
  const a = s.delivery.attempts[0];
  recover(s, [a.id], "Pause");
  processDue(s);
  assert.equal(a.status, "held");
  s.delivery.brokenCode = true;
  assert.throws(() => recover(s, [a.id], "Resume"), /Promo/);
  s.delivery.brokenCode = false;
  recover(s, [a.id], "Resume");
  item.version++;
  processDue(s);
  assert.equal(a.status, "held");
  recover(s, [a.id], "Resume");
  s.delivery.failures.whatsapp = "unknown";
  processDue(s);
  processDue(s);
  recover(s, [a.id], "Retry failed");
  assert.equal(a.status, "unknown");
  recover(s, [a.id], "Confirm delivery");
  processDue(s);
  assert.equal(a.status, "delivered");
});
test("Time zones, booking capacity and missed recurrence", () => {
  const { s, item, c } = setup();
  c.plan!.objective = "Bookings";
  s.capacity = 0;
  assert.match(batchPreview(s, item).issues.join(), /booked/);
  assert.equal(
    wallTime(localInstant("2027-02-01T12:15", "Africa/Johannesburg"), "UTC"),
    "2027-02-01T10:15",
  );
  assert.ok(Number.isNaN(localInstant("2027-03-14T02:30", "America/New_York")));
  s.schedules.push({
    id: "sch",
    campaignId: c.id,
    deliverableId: item.id,
    nextAt: s.now - 2 * 86400000,
    everyDays: 1,
    kind: "recurring_send",
    active: true,
    channel: "WhatsApp",
    owner: "Owner",
    title: "Reminder",
    cadence: "Daily",
    nextRunLabel: "Due",
  });
  s.capacity = 1;
  processDue(s);
  assert.equal(s.schedules[0].active, false);
  assert.equal(s.delivery.attempts.length, 0);
});
test("A scheduled quick message keeps its review and moves the campaign window", () => {
  const { s, c, item } = setup();
  const day = "2026-12-16";
  Object.assign(item, { scheduledDate: day, scheduledTime: "09:00" });
  applyScheduleDates(c, day, item.phaseKey);
  c.brief.windowLabel = c.dateRange;
  item.editorial = { ...item.editorial, reviewKey: reviewKey(item, c) };
  assert.equal(c.dateRange, "16 Dec 2026");
  s.now = localInstant(day + "T08:00", zoneFor(c));
  enqueue(s, item, localInstant(day + "T09:00", zoneFor(c)), 10);
  s.now = localInstant(day + "T09:00", zoneFor(c));
  processDue(s);
  processDue(s);
  processDue(s);
  assert.equal(s.delivery.attempts.filter((a) => a.status === "delivered").length, 8);
  assert.ok(s.delivery.attempts.every((a) => a.status !== "held"));
});
test("Clicks stay visible and orders deduplicate by reference", () => {
  const { s, item } = setup();
  enqueue(s, item, s.now, 10);
  processDue(s);
  processDue(s);
  processDue(s);
  const contact = s.delivery.contacts[0];
  const base = { deliverableId: item.id, contactId: contact.id, amountMinor: 0 };
  recordOutcome(s, { ...base, kind: "click", reference: "", note: "" });
  recordOutcome(s, { ...base, kind: "click", reference: "", note: "" });
  const purchase = {
    ...base,
    kind: "purchase" as const,
    reference: "ORD-1",
    amountMinor: 25000,
    note: "",
  };
  recordOutcome(s, purchase);
  assert.equal(s.outcomes.filter((o) => o.kind === "click").length, 2);
  assert.equal(s.outcomes.filter((o) => o.kind === "purchase").length, 1);
  assert.throws(() => recordOutcome(s, { ...purchase, note: "duplicate" }), /Already recorded/);
  const saved = s.outcomes.find((o) => o.kind === "purchase")!;
  assert.equal(attribution(s, saved), "Confirmed");
  const booked = s.delivery.contacts.find((c) => c.booked)!;
  const click = { ...base, contactId: booked.id, kind: "click" as const, reference: "", note: "" };
  recordOutcome(s, click);
  assert.equal(attribution(s, s.outcomes[0]), "Unattributed");
});
test("Campaign date ranges are human readable and preserve single days", () => {
  assert.equal(dateRange("2026-12-13", "2026-12-13"), "13 Dec 2026");
  assert.equal(dateRange("2026-12-13", "2026-12-15"), "13 Dec 2026 – 15 Dec 2026");
  assert.equal(dateRange("", ""), "Undated");
});
