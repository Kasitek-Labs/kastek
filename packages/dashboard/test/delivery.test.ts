import test from "node:test";
import assert from "node:assert/strict";
import { seedLab, parseLab, syncConnectionsToState } from "../src/shared/marketing/lab-state";
import { evaluateCommitments, evaluateDeliveryExceptions } from "../src/shared/marketing/agency-commitments-model";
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

test("Multi-destination publishing records independent receipts and retries only the failed destination", () => {
  const s = seedLab(Date.UTC(2026, 11, 15, 11), "growth:labs");
  const item = {
    id: "deliv_social_multi",
    campaignId: null,
    phaseKey: "standalone" as const,
    format: "social" as const,
    channelLabel: "Instagram · Facebook",
    title: "Weekend roast drop",
    headline: "Fresh weekend roast",
    body: "Fresh seasonal drop this weekend.",
    cta: "Order now",
    destinationUrl: "https://fieldwork.coffee/weekend",
    thumbnail: "/media/roast.jpg",
    owner: "Owner",
    status: "approved" as const,
    version: 1,
    updatedAt: "Today",
    scheduledDate: "2026-12-16",
    scheduledTime: "10:00",
    destinations: [
      { id: "dest_ig", provider: "instagram", label: "Instagram", account: "@fieldwork.coffee", accountId: "conn_instagram", health: "connected" as const },
      { id: "dest_fb", provider: "facebook", label: "Facebook", account: "Fieldwork Coffee Page", accountId: "conn_facebook", health: "connected" as const },
    ],
  };
  s.deliverables.push(item);
  s.delivery.destinationFailures["dest_fb"] = "fail";

  enqueue(s, item, s.now, 10);
  const attempts = s.delivery.attempts.filter((a) => a.deliverableId === item.id);
  assert.equal(attempts.length, 2);
  assert.deepEqual(
    attempts.map((a) => a.destinationId),
    ["dest_ig", "dest_fb"],
  );

  processDue(s);
  processDue(s);
  processDue(s);

  const ig = attempts.find((a) => a.destinationId === "dest_ig")!;
  const fb = attempts.find((a) => a.destinationId === "dest_fb")!;
  assert.equal(ig.status, "published");
  assert.ok(ig.providerRef && ig.providerRef.startsWith("rcpt_"));
  const originalIgReceipt = ig.providerRef;
  assert.equal(fb.status, "failed");
  assert.equal(item.status, "paused");

  // Retry ONLY the failed Facebook destination after clearing failure
  delete s.delivery.destinationFailures["dest_fb"];
  recover(s, [fb.id], "Retry failed");
  processDue(s);
  processDue(s);
  processDue(s);

  assert.equal(fb.status, "published");
  assert.ok(fb.providerRef && fb.providerRef.startsWith("rcpt_"));
  assert.equal(ig.providerRef, originalIgReceipt);
  assert.equal(ig.history.filter((h) => h.status === "published").length, 1);
  assert.equal(item.status, "published");
});

test("Per-destination unknown outcome requires explicit reconciliation, never blind retry", () => {
  const s = seedLab(Date.UTC(2026, 11, 15, 11), "growth:labs");
  const item = {
    id: "deliv_social_unknown",
    campaignId: null,
    phaseKey: "standalone" as const,
    format: "social" as const,
    channelLabel: "Instagram · Facebook",
    title: "Evening tasting reminder",
    headline: "Tasting tonight at 18:00",
    body: "Join us at 18:00.",
    cta: "Book seat",
    destinationUrl: "https://fieldwork.coffee/tasting",
    thumbnail: "/media/roast.jpg",
    owner: "Owner",
    status: "approved" as const,
    version: 1,
    updatedAt: "Today",
    scheduledDate: "2026-12-16",
    scheduledTime: "12:00",
    destinations: [
      { id: "dest_ig_u", provider: "instagram", label: "Instagram", account: "@fieldwork.coffee", accountId: "conn_instagram", health: "connected" as const },
      { id: "dest_fb_u", provider: "facebook", label: "Facebook", account: "Fieldwork Coffee Page", accountId: "conn_facebook", health: "connected" as const },
    ],
  };
  s.deliverables.push(item);
  s.delivery.destinationFailures["dest_fb_u"] = "unknown";

  enqueue(s, item, s.now, 10);
  processDue(s);
  processDue(s);
  processDue(s);

  const attempts = s.delivery.attempts.filter((a) => a.deliverableId === item.id);
  const fb = attempts.find((a) => a.destinationId === "dest_fb_u")!;
  assert.equal(fb.status, "unknown");
  assert.equal(item.status, "paused");

  // Blind retry does NOT change unknown status
  recover(s, [fb.id], "Retry failed");
  assert.equal(fb.status, "unknown");

  // Confirm failed -> then targeted retry succeeds
  recover(s, [fb.id], "Confirm failed");
  assert.equal(fb.status, "failed");
  delete s.delivery.destinationFailures["dest_fb_u"];
  recover(s, [fb.id], "Retry failed");
  processDue(s);
  processDue(s);
  processDue(s);
  assert.equal(fb.status, "published");
  assert.equal(item.status, "published");
});

test("Retainer commitments count multi-destination creatives once and separate delivery exceptions", () => {
  const s = seedLab(Date.UTC(2026, 11, 15, 11), "agency:harbor");
  s.deliverables = [
    {
      id: "d_multi_1",
      campaignId: null,
      phaseKey: "standalone",
      format: "social",
      channelLabel: "Instagram · Facebook",
      title: "Harbor summer drop",
      headline: "Summer collection",
      body: "Out now",
      cta: "Shop now",
      destinationUrl: "https://harborandco.co.za/summer",
    thumbnail: "/media/roast.jpg",
      owner: "Account lead",
      status: "approved",
      version: 1,
      updatedAt: "Today",
      scheduledDate: "2026-12-16",
      scheduledTime: "10:00",
      destinations: [
        { id: "h_ig", provider: "instagram", label: "Instagram", account: "@harborandco", accountId: "conn_instagram", health: "connected" },
        { id: "h_fb", provider: "facebook", label: "Facebook", account: "Harbor & Co Page", accountId: "conn_facebook", health: "connected" },
      ],
    },
    {
      id: "d_draft_2",
      campaignId: null,
      phaseKey: "standalone",
      format: "email",
      channelLabel: "Email",
      title: "Harbor newsletter draft",
      headline: "December notes",
      body: "Coming soon",
      owner: "Account lead",
      status: "draft",
      version: 1,
      updatedAt: "Today",
      scheduledDate: "",
      scheduledTime: "",
    },
  ];
  const progress = evaluateCommitments(s);
  const creativeCommitment = progress.find((p) => !/report/i.test(p.commitment.unit))!;
  assert.equal(creativeCommitment.accepted, 1);
  assert.equal(creativeCommitment.distinctMultiDestCount, 1);

  // Trigger a single-destination delivery failure and confirm delivery exceptions surface separately
  s.delivery.destinationFailures["h_fb"] = "fail";
  enqueue(s, s.deliverables[0], s.now, 10);
  processDue(s);
  processDue(s);
  processDue(s);
  const exceptions = evaluateDeliveryExceptions(s);
  assert.equal(exceptions.failedAttempts.length, 1);
  assert.ok(exceptions.expiredOrDisconnected.some((c) => c.provider === "linkedin"));
});

test("Tenant-scoped connection disconnect blocks only that client scope", () => {
  const harbor = seedLab(Date.UTC(2026, 11, 15, 11), "agency:harbor");
  const northwind = seedLab(Date.UTC(2026, 11, 15, 11), "agency:northwind");

  const harborIg = harbor.connections.find((c) => c.provider === "instagram")!;
  harborIg.status = "disconnected";
  syncConnectionsToState(harbor);

  const harborItem = {
    id: "h_post",
    campaignId: null,
    phaseKey: "standalone" as const,
    format: "social" as const,
    channelLabel: "Instagram",
    title: "Harbor post",
    headline: "Harbor update",
    body: "Hello Harbor",
    cta: "Learn more",
    destinationUrl: "https://harborandco.co.za",
    thumbnail: "/media/roast.jpg",
    owner: "Lead",
    status: "approved" as const,
    version: 1,
    updatedAt: "Today",
    scheduledDate: "2026-12-16",
    scheduledTime: "10:00",
    destinations: [
      { id: "h_ig", provider: "instagram", label: "Instagram", account: harborIg.selectedAccount, accountId: "conn_instagram", health: "disconnected" as const },
    ],
  };
  const northwindIg = northwind.connections.find((c) => c.provider === "instagram")!;
  const northwindItem = {
    ...harborItem,
    id: "n_post",
    title: "Northwind post",
    destinations: [
      { id: "n_ig", provider: "instagram", label: "Instagram", account: northwindIg.selectedAccount, accountId: "conn_instagram", health: "connected" as const },
    ],
  };

  assert.match(batchPreview(harbor, harborItem).issues.join(" "), /Connect Instagram/i);
  assert.equal(batchPreview(northwind, northwindItem).issues.length, 0);
  assert.equal(northwindIg.status, "connected");
});
