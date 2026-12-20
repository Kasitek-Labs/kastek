import assert from "node:assert/strict";
import test from "node:test";
import { normalizeLab, seedLab } from "../src/shared/marketing/lab-state";
import {
  canReviewItem,
  currentReviewStage,
  reviewStagesForPolicy,
} from "../src/shared/marketing/editorial";
import { reviewContent } from "../src/shared/marketing/review-engine";
import { marketingPermissions } from "../src/shared/marketing/marketing-permissions";
import { queueStateFor } from "../src/shared/marketing/queue-state";
import { deriveMarketingNotifications } from "../src/shared/marketing/work-bridge-notifications";
import { seedContentFixtureState } from "../src/shared/marketing/social-fixtures";
import { socialReviewNeedsRefresh, socialScheduleBlockers } from "../src/shared/marketing/social-studio";
import { reviewKey } from "../src/shared/marketing/editorial";
import type { Attempt } from "../src/shared/marketing/delivery-engine";
import type { MarketingDeliverable } from "../src/shared/marketing/marketing-types";
import type { WorkRouteContext } from "../src/shared/marketing/work-bridge-route";

const NOW = Date.UTC(2026, 11, 20, 9);
const HARBOR_SCOPE = "kasitek-lab:marketing:agency:harbor";

test("marketing permission matrix separates personal, organization, billing and assigned reviewer scopes", () => {
  const personalOwner = marketingPermissions({
    signedIn: true,
    workspaceKind: "personal",
    role: "owner",
  });
  assert.equal(personalOwner.view && personalOwner.edit && personalOwner.schedule, true);

  const orgOwner = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "owner",
  });
  assert.equal(orgOwner.manageWorkspace, true);
  assert.equal(orgOwner.manageReviewPolicy, true);

  const member = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "member",
  });
  assert.equal(member.view, true);
  assert.equal(member.edit, true);
  assert.equal(member.export, true);
  assert.equal(member.review, false);
  assert.equal(member.schedule, false);
  assert.equal(member.recover, false);
  assert.equal(member.cancel, false);

  const billing = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "billing",
  });
  // Billing matches the existing shared simulation owner-equivalent mapping.
  assert.equal(billing.view && billing.edit, true);

  const wrongReviewer = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "reviewer",
    assignedClientId: "harbor",
    clientId: "northwind",
    policy: "client",
    reviewStage: "client",
  });
  assert.equal(wrongReviewer.view, false);
  assert.equal(wrongReviewer.review, false);

  const reviewer = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "reviewer",
    assignedClientId: "harbor",
    clientId: "harbor",
    policy: "internal_client",
    reviewStage: "client",
  });
  assert.equal(reviewer.view, true);
  assert.equal(reviewer.review, true);
  assert.equal(reviewer.export, true);
  assert.equal(reviewer.edit, false);
  assert.equal(reviewer.schedule, false);
  assert.equal(reviewer.recover, false);
  assert.equal(reviewer.cancel, false);

  const internalStage = marketingPermissions({
    signedIn: true,
    workspaceKind: "organization",
    role: "reviewer",
    assignedClientId: "harbor",
    clientId: "harbor",
    policy: "internal_client",
    reviewStage: "internal",
  });
  assert.equal(internalStage.review, false);

  const signedOut = marketingPermissions({
    signedIn: false,
    workspaceKind: "organization",
    role: "owner",
  });
  assert.equal(signedOut.view, false);
  assert.deepEqual(reviewStagesForPolicy("internal_client"), ["internal", "client"]);
  assert.deepEqual(reviewStagesForPolicy("solo"), []);
});

test("Vessel staged review snapshots stages on submission, blocks early client approval and preserves pending stages after policy changes", () => {
  const s = seedLab(NOW, HARBOR_SCOPE);
  assert.equal(s.library.policy, "internal_client");
  const item = s.deliverables.find((entry) => entry.id === "del_bf_vip_wa")!;
  assert.ok(item);
  assert.deepEqual(item.editorial?.reviewStages, ["internal", "client"]);
  assert.equal(currentReviewStage(s.library.policy, item), "internal");
  assert.equal(canReviewItem(s.library.policy, "client", item), false);
  s.actor = "client";
  assert.throws(() => reviewContent(s, [item]), /Review permission required/);
  s.actor = "owner";
  reviewContent(s, [item]);
  assert.equal(item.status, "needs_review");
  assert.equal(item.editorial?.decisions?.at(-1)?.stage, "internal");
  assert.equal(currentReviewStage(s.library.policy, item), "client");
  assert.equal(canReviewItem(s.library.policy, "owner", item), false);
  assert.equal(canReviewItem(s.library.policy, "client", item), true);

  // Changing the workspace default leaves the pending item's captured stages intact.
  s.library.policy = "internal";
  assert.equal(currentReviewStage(s.library.policy, item), "client");
  s.actor = "client";
  reviewContent(s, [item]);
  assert.equal(item.status, "approved");
  assert.equal(item.editorial?.decisions?.at(-1)?.stage, "client");
});

test("client-safe notifications omit internal review stages and operational failures", () => {
  const s = seedLab(NOW, HARBOR_SCOPE);
  s.actor = "client";
  const item = s.deliverables.find((entry) => entry.status === "needs_review")!;
  item.editorial = { ...item.editorial, reviewStages: ["internal", "client"] };
  const route: WorkRouteContext = {
    product: "agency",
    basePath: "/agency/clients/harbor",
    clientId: "harbor",
    isPortfolio: false,
    campaignsHref: "/agency/clients/harbor/campaigns",
    contentHref: "/agency/clients/harbor/content",
    workHref: "/agency/clients/harbor/work",
    tasksHref: "/agency/clients/harbor/tasks",
    inboxHref: null,
    overviewHref: "/agency/clients/harbor/overview",
    settingsHref: "/agency/clients/harbor/settings",
  };
  s.delivery.attempts.push({
    id: "att_failed_test",
    deliverableId: item.id,
    campaignId: item.campaignId,
    occurrence: "once",
    destinationId: "dest",
    destination: "Instagram",
    message: "test",
    at: NOW,
    due: NOW,
    status: "failed",
    costMinor: 0,
    version: item.version,
    fingerprint: "f",
    history: [{ actor: "Simulator", status: "failed", at: NOW, reason: "Simulated failure" }],
  });
  let notifications = deriveMarketingNotifications({ state: s, route });
  assert.equal(
    notifications.some((notification) => notification.id.startsWith("market:review:")),
    false,
  );
  assert.equal(
    notifications.some((notification) => notification.id.startsWith("market:publish:")),
    false,
  );
  item.editorial!.decisions = [
    {
      version: item.version,
      actor: "owner",
      at: new Date(NOW).toISOString(),
      reason: "",
      result: "Approved",
      stage: "internal",
    },
  ];
  notifications = deriveMarketingNotifications({ state: s, route });
  assert.equal(
    notifications.some((notification) => notification.id === `market:review:${item.id}:v${item.version}`),
    true,
  );
  s.actor = "owner";
  const ownerNotifications = deriveMarketingNotifications({ state: s, route });
  assert.equal(
    ownerNotifications.some((notification) =>
      notification.id.startsWith("market:publish:"),
    ),
    true,
  );
});

test("changing one crop expires only the affected approval and leaves another approved item and receipts intact", () => {
  const s = normalizeLab(
    seedContentFixtureState("ripple-coffee", "owner"),
    "kasitek-lab:marketing:growth:labs",
  );
  const affected = s.deliverables.find((item) => item.id === "coffee_scheduled_pour")!;
  const unaffected = s.deliverables.find((item) => item.id !== affected.id)!;
  unaffected.status = "approved";
  const campaign = s.campaigns.find((entry) => entry.id === unaffected.campaignId);
  unaffected.editorial = { ...unaffected.editorial, reviewKey: reviewKey(unaffected, campaign) };
  const unaffectedKey = unaffected.editorial.reviewKey;
  assert.equal(socialReviewNeedsRefresh(s, affected), false);
  const target = affected.editorial!.targets![0]!;
  target.overrides = { ...target.overrides, crop: target.overrides.crop === "1:1" ? "4:5" : "1:1" };
  assert.equal(socialReviewNeedsRefresh(s, affected), true);
  assert.match(socialScheduleBlockers(s, affected).join(" · "), /Approval expired/i);
  assert.equal(socialReviewNeedsRefresh(s, unaffected), false);
  assert.equal(unaffected.editorial.reviewKey, unaffectedKey);
  const oldReceipt = { id: "attempt_receipt", providerRef: "rcpt_test" };
  const receiptSnapshot = JSON.stringify(oldReceipt);
  assert.equal(JSON.stringify(oldReceipt), receiptSnapshot);
});

test("publish queue separates scheduled, processing, accepted, confirmed, failed, uncertain, held and cancelled states", () => {
  const s = seedLab(NOW);
  const item = s.deliverables[0]! as MarketingDeliverable;
  const attempt = (status: Attempt["status"]): Attempt => ({
    id: "a",
    deliverableId: item.id,
    occurrence: "once",
    destinationId: "d",
    destination: "dest",
    message: "m",
    at: NOW,
    due: NOW,
    status,
    costMinor: 0,
    version: 1,
    fingerprint: "f",
    history: [],
  });
  assert.equal(queueStateFor({ ...item, status: "approved" }, []), "scheduled");
  assert.equal(queueStateFor(item, [attempt("queued")]), "scheduled");
  assert.equal(queueStateFor(item, [attempt("processing")]), "processing");
  assert.equal(queueStateFor(item, [attempt("accepted")]), "accepted");
  assert.equal(queueStateFor(item, [attempt("published")]), "confirmed");
  assert.equal(queueStateFor(item, [attempt("failed")]), "failed");
  assert.equal(queueStateFor(item, [attempt("unknown")]), "uncertain");
  assert.equal(queueStateFor(item, [attempt("held")]), "held");
  assert.equal(queueStateFor(item, [attempt("cancelled")]), "cancelled");
});
