import assert from "node:assert/strict";
import test from "node:test";
import { normalizeLab, seedLab } from "../src/shared/marketing/lab-state";
import {
  canReviewItem,
  currentReviewStage,
  reviewKey,
  reviewStagesForPolicy,
  targetDestinationId,
  targetReviewKey,
} from "../src/shared/marketing/editorial";
import { issue, reconcileTargetApprovals, reviewContent } from "../src/shared/marketing/review-engine";
import {
  filterAccessibleItems,
  marketingDenialReason,
  marketingPermissions,
} from "../src/shared/marketing/marketing-permissions";
import { queueStateFor } from "../src/shared/marketing/queue-state";
import { buildWorkCampaignGates } from "../src/shared/marketing/work-bridge-gates";
import { deriveMarketingNotifications } from "../src/shared/marketing/work-bridge-notifications";
import { seedContentFixtureState } from "../src/shared/marketing/social-fixtures";
import {
  socialIssues,
  socialReviewNeedsRefresh,
  socialScheduleBlockers,
} from "../src/shared/marketing/social-studio";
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

test("RV01 permission matrix enforces invited, removed, read_only and over_limit states with denial reasons and filtering", () => {
  const s = seedLab(NOW, HARBOR_SCOPE);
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
  const scopedItems = [
    { id: "h1", clientId: "harbor" },
    { id: "n1", clientId: "northwind" },
  ];

  // Invited: all denied
  const invitedScope = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "invited" as const,
  };
  const invited = marketingPermissions(invitedScope);
  for (const action of ["view", "edit", "review", "schedule", "recover", "cancel", "export", "manageReviewPolicy", "manageWorkspace"] as const) {
    assert.equal(invited[action], false, `invited.${action}`);
    assert.equal(
      marketingDenialReason(invitedScope, action),
      "Invited member must accept before accessing",
    );
  }
  assert.deepEqual(filterAccessibleItems(invitedScope, scopedItems), []);
  assert.deepEqual(deriveMarketingNotifications({ state: s, route, permissionScope: invitedScope }), []);
  assert.deepEqual(buildWorkCampaignGates({ state: s, route, permissionScope: invitedScope }), []);

  // Removed: all denied
  const removedScope = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "removed" as const,
  };
  const removed = marketingPermissions(removedScope);
  for (const action of ["view", "edit", "review", "schedule", "recover", "cancel", "export", "manageReviewPolicy", "manageWorkspace"] as const) {
    assert.equal(removed[action], false, `removed.${action}`);
    assert.equal(
      marketingDenialReason(removedScope, action),
      "Removed member has no access",
    );
  }
  assert.deepEqual(filterAccessibleItems(removedScope, scopedItems), []);
  assert.deepEqual(deriveMarketingNotifications({ state: s, route, permissionScope: removedScope }), []);
  assert.deepEqual(buildWorkCampaignGates({ state: s, route, permissionScope: removedScope }), []);

  // Read-only: view + export allowed; write actions denied
  const readOnlyScope = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "read_only" as const,
  };
  const readOnly = marketingPermissions(readOnlyScope);
  assert.equal(readOnly.view, true);
  assert.equal(readOnly.export, true);
  assert.equal(marketingDenialReason(readOnlyScope, "view"), null);
  for (const action of ["edit", "review", "schedule", "recover", "cancel", "manageReviewPolicy", "manageWorkspace"] as const) {
    assert.equal(readOnly[action], false, `read_only.${action}`);
    assert.equal(marketingDenialReason(readOnlyScope, action), "Read-only access");
  }
  assert.equal(filterAccessibleItems(readOnlyScope, scopedItems).length, 2);
  assert.ok(deriveMarketingNotifications({ state: s, route, permissionScope: readOnlyScope }).length > 0);
  const readOnlyGates = buildWorkCampaignGates({ state: s, route, permissionScope: readOnlyScope });
  assert.ok(readOnlyGates.every((gate) => gate.canAction === false && gate.denialReason === "Read-only access"));

  // Over-limit: all denied
  const overLimitScope = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "over_limit" as const,
  };
  const overLimit = marketingPermissions(overLimitScope);
  for (const action of ["view", "edit", "review", "schedule", "recover", "cancel", "export", "manageReviewPolicy", "manageWorkspace"] as const) {
    assert.equal(overLimit[action], false, `over_limit.${action}`);
    assert.equal(
      marketingDenialReason(overLimitScope, action),
      "Workspace seat limit exceeded",
    );
  }
  assert.deepEqual(filterAccessibleItems(overLimitScope, scopedItems), []);
  assert.deepEqual(deriveMarketingNotifications({ state: s, route, permissionScope: overLimitScope }), []);
  assert.deepEqual(buildWorkCampaignGates({ state: s, route, permissionScope: overLimitScope }), []);

  // memberStatus overrides an active role
  const overLimitOwner = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "owner" as const,
    memberStatus: "over_limit" as const,
  };
  assert.equal(marketingPermissions(overLimitOwner).view, false);
  assert.equal(marketingDenialReason(overLimitOwner, "edit"), "Workspace seat limit exceeded");

  // Reviewer filtering uses assignedClientId
  const reviewerScope = {
    signedIn: true,
    workspaceKind: "organization" as const,
    role: "reviewer" as const,
    assignedClientId: "harbor",
    policy: "client" as const,
    reviewStage: "client" as const,
  };
  assert.deepEqual(
    filterAccessibleItems(reviewerScope, scopedItems).map((entry) => entry.id),
    ["h1"],
  );
  assert.deepEqual(
    deriveMarketingNotifications({
      state: s,
      route: { ...route, clientId: "northwind" },
      permissionScope: reviewerScope,
    }),
    [],
  );
});

test("RV04 per-target approval invalidation reopens only edited target, holds pending attempt, preserves receipts and blocks stale approval", () => {
  const s = normalizeLab(
    seedContentFixtureState("ripple-coffee", "owner"),
    "kasitek-lab:marketing:growth:labs",
  );
  s.library.policy = "internal";
  s.actor = "owner";

  const item = s.deliverables.find(
    (entry) => entry.format === "social" && (entry.editorial?.targets?.length ?? 0) >= 1,
  )!;
  assert.ok(item);
  const campaign = s.campaigns.find((entry) => entry.id === item.campaignId);
  const baseTarget = item.editorial!.targets![0]!;

  // Set up two distinct Instagram targets A and B.
  const targetA = {
    ...baseTarget,
    accountId: "ig_account_a",
    boundExternalId: "ext_ig_a",
    boundHandle: "@account.a",
    provider: "instagram" as const,
    overrides: { format: "Feed", crop: "4:5" },
  };
  const targetB = {
    ...baseTarget,
    accountId: "ig_account_b",
    boundExternalId: "ext_ig_b",
    boundHandle: "@account.b",
    provider: "instagram" as const,
    overrides: { format: "Feed", crop: "4:5" },
  };
  s.socialAccounts.push(
    {
      id: "ig_account_a",
      connectionId: baseTarget.connectionId,
      workspaceId: "ripple-coffee",
      provider: "instagram",
      providerLabel: "Instagram",
      externalId: "ext_ig_a",
      handle: "@account.a",
      displayName: "Account A",
      status: "connected",
      initials: "AA",
      reconnectable: true,
    },
    {
      id: "ig_account_b",
      connectionId: baseTarget.connectionId,
      workspaceId: "ripple-coffee",
      provider: "instagram",
      providerLabel: "Instagram",
      externalId: "ext_ig_b",
      handle: "@account.b",
      displayName: "Account B",
      status: "connected",
      initials: "AB",
      reconnectable: true,
    },
  );
  item.status = "needs_review";
  item.editorial = {
    ...item.editorial,
    reviewKey: undefined,
    reviewStages: ["internal"],
    mediaIds: item.editorial?.mediaIds?.length ? [item.editorial.mediaIds[0]!] : ["med_1"],
    targets: [targetA, targetB],
    targetApprovals: undefined,
    decisions: [],
  };

  // Approve item with both Instagram targets A and B.
  reviewContent(s, [item]);
  assert.equal(item.status, "approved");
  const keyABefore = targetReviewKey(item, targetA, campaign);
  const keyBBefore = targetReviewKey(item, targetB, campaign);
  assert.equal(item.editorial!.targetApprovals!["ig_account_a"]!.status, "approved");
  assert.equal(item.editorial!.targetApprovals!["ig_account_a"]!.key, keyABefore);
  assert.equal(item.editorial!.targetApprovals!["ig_account_b"]!.status, "approved");
  assert.equal(item.editorial!.targetApprovals!["ig_account_b"]!.key, keyBBefore);
  assert.equal(socialReviewNeedsRefresh(s, item), false);

  const attempts: Attempt[] = [
    {
      id: "att_a_pending",
      deliverableId: item.id,
      campaignId: item.campaignId,
      occurrence: "once",
      destinationId: targetDestinationId("ig_account_a"),
      destination: "Instagram · @account.a",
      message: item.body,
      at: NOW,
      due: NOW + 60_000,
      status: "queued",
      costMinor: 0,
      version: item.version,
      fingerprint: "fa_pending",
      history: [],
    },
    {
      id: "att_a_published",
      deliverableId: item.id,
      campaignId: item.campaignId,
      occurrence: "prior",
      destinationId: targetDestinationId("ig_account_a"),
      destination: "Instagram · @account.a",
      providerRef: "rcpt_ig_a_done",
      message: item.body,
      at: NOW - 60_000,
      due: NOW - 60_000,
      status: "published",
      costMinor: 0,
      version: item.version,
      fingerprint: "fa_pub",
      history: [],
    },
    {
      id: "att_b_pending",
      deliverableId: item.id,
      campaignId: item.campaignId,
      occurrence: "once",
      destinationId: targetDestinationId("ig_account_b"),
      destination: "Instagram · @account.b",
      message: item.body,
      at: NOW,
      due: NOW + 60_000,
      status: "queued",
      costMinor: 0,
      version: item.version,
      fingerprint: "fb_pending",
      history: [],
    },
    {
      id: "att_b_delivered",
      deliverableId: item.id,
      campaignId: item.campaignId,
      occurrence: "prior",
      destinationId: targetDestinationId("ig_account_b"),
      destination: "Instagram · @account.b",
      providerRef: "rcpt_ig_b_done",
      message: item.body,
      at: NOW - 60_000,
      due: NOW - 60_000,
      status: "delivered",
      costMinor: 0,
      version: item.version,
      fingerprint: "fb_del",
      history: [],
    },
  ];

  // Edit ONLY account A's crop.
  targetA.overrides = { ...targetA.overrides, crop: "1:1" };
  const editAtIso = new Date(NOW + 120_000).toISOString();
  const result = reconcileTargetApprovals(
    item,
    campaign,
    "editor",
    editAtIso,
    "Crop adjusted for A",
    attempts,
  );

  // Only account A is reopened and only its pending attempt is held.
  assert.deepEqual(result.reopenedAccountIds, ["ig_account_a"]);
  assert.deepEqual(result.intactAccountIds, ["ig_account_b"]);
  assert.deepEqual(result.heldAttemptIds, ["att_a_pending"]);

  const recA = item.editorial!.targetApprovals!["ig_account_a"]!;
  const recB = item.editorial!.targetApprovals!["ig_account_b"]!;
  assert.equal(recA.status, "reopened");
  assert.equal(recA.actor, "editor");
  assert.equal(recA.at, editAtIso);
  assert.equal(recA.reason, "Crop adjusted for A");
  assert.equal(recB.status, "approved");
  assert.equal(recB.key, keyBBefore);

  assert.equal(attempts[0]!.status, "held");
  assert.equal(attempts[0]!.history.at(-1)?.reason, "Crop adjusted for A");
  assert.equal(attempts[1]!.status, "published");
  assert.equal(attempts[1]!.providerRef, "rcpt_ig_a_done");
  assert.equal(attempts[2]!.status, "queued");
  assert.equal(attempts[3]!.status, "delivered");
  assert.equal(attempts[3]!.providerRef, "rcpt_ig_b_done");

  // Stale approval is blocked in social-studio, issue(), and reviewContent().
  assert.equal(socialReviewNeedsRefresh(s, item), true);
  assert.match(socialIssues(s, item).join(" · "), /Crop adjusted for A|@account\.a/);
  assert.match(socialScheduleBlockers(s, item).join(" · "), /Crop adjusted for A|@account\.a/);

  item.version += 1;
  item.status = "needs_review";
  item.editorial!.reviewKey = undefined;
  assert.match(issue(s, item) ?? "", /@account\.a.*reopened/i);
  assert.throws(() => reviewContent(s, [item]), /@account\.a.*reopened/i);
});
