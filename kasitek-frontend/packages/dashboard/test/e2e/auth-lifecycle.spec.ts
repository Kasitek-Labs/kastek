import { expect, test, type Page } from "@playwright/test";

import { SESSION_KEY } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";

const DEMO_PASSWORD = "kasi-demo-2026";
const SIM_STATE_KEY = "kasitek:sim-state:v2";

type SimStateSnapshot = {
  accounts: Array<{ id: string; email: string; emailVerified: boolean }>;
  workspaces: Array<{
    id: string;
    name: string;
    kind: "personal" | "organization";
    product: "growth" | "agency";
    ownerId?: string;
  }>;
  memberships: Array<{ id: string; userId: string; workspaceId: string; role: string }>;
  subscriptions: Array<{
    id: string;
    workspaceId: string;
    planId: string;
    cadence: string | null;
    status: string;
    version: number;
    cycleStart: number;
    cycleEnd: number;
  }>;
  invitations: Array<{
    id: string;
    workspaceId: string;
    email: string;
    role: string;
    status: string;
    acceptedByUserId?: string;
    invitedByUserId: string;
  }>;
  invoices: Array<{ id: string; workspaceId: string }>;
  quotes: Array<{
    id: string;
    workspaceId: string;
    fromPlanId: string;
    toPlanId: string;
    toCadence: string | null;
    status: string;
    dueNowMinor: number;
    kind: string;
  }>;
  operations: Array<{ id: string; workspaceId: string; status: string }>;
  challenges: Array<{
    token: string;
    purpose: string;
    expiresAt: number;
    usedAt: number | null;
  }>;
  pendingSignup: unknown;
};

async function readSimState(page: Page): Promise<SimStateSnapshot> {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), SIM_STATE_KEY);
  expect(raw, "the simulation state should be persisted").toBeTruthy();
  return JSON.parse(raw!) as SimStateSnapshot;
}

async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function useDemoAccountQuickFill(page: Page, name: string) {
  const details = page.locator("details", { hasText: "Demo accounts" });
  const isOpen = await details.evaluate((element) => (element as HTMLDetailsElement).open);
  if (!isOpen) await details.locator("summary").click();
  await details.getByRole("button", { name, exact: true }).click();
}

test("A02: annual signup, resend/verify, personal onboarding and review create one workspace without auto-purchasing", async ({
  page,
}) => {
  await page.goto(NORMAL_DEMO + "/growth/pricing");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plans for every stage.");
  await page.getByRole("button", { name: "Annual", exact: true }).click();

  const growthCard = page.locator('[data-plan="growth"]');
  const chooseGrowth = growthCard.getByRole("link", { name: /Choose Growth/ });
  await expect(chooseGrowth).toHaveAttribute(
    "href",
    "/growth/signup?plan=growth&cadence=annual",
  );
  await chooseGrowth.click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/signup" &&
      url.searchParams.get("plan") === "growth" &&
      url.searchParams.get("cadence") === "annual",
  );
  await expect(page.getByText("Selected offer: Growth · Annual")).toBeVisible();

  const email = "annual.buyer@example.com";
  const password = "AnnualDemo2026!";
  await page.getByLabel("Display name", { exact: true }).fill("Annual Buyer");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();

  await page.waitForURL(
    (url) => url.pathname === "/growth/verify" && url.searchParams.get("email") === email,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Verify your address." }),
  ).toBeVisible();

  const firstLink = page.getByRole("link", { name: "Open verification link" });
  await expect(firstLink).toBeVisible();
  const firstHref = await firstLink.getAttribute("href");
  expect(firstHref).toMatch(/^\/growth\/verify\?token=/);

  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByRole("status")).toContainText(
    "A new verification link is ready in the local demo inbox.",
  );
  await expect(firstLink).not.toHaveAttribute("href", firstHref!);
  const secondHref = await page
    .getByRole("link", { name: "Open verification link" })
    .getAttribute("href");
  expect(secondHref).toMatch(/^\/growth\/verify\?token=/);
  expect(secondHref).not.toBe(firstHref);

  // The superseded link is rejected and does not sign the account in.
  await page.goto(NORMAL_DEMO + firstHref!);
  await expect(
    page.getByRole("heading", { level: 1, name: "This link has already been used." }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Sign in instead, or request a new link.");
  await expect(page.getByRole("link", { name: "Request new link" })).toHaveAttribute(
    "href",
    "/growth/verify?email=annual.buyer%40example.com",
  );
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();

  await page.goto(NORMAL_DEMO + secondHref!);
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");
  await expect(
    page.getByRole("heading", { level: 1, name: "How will you use Growth?" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Continue with personal" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Set up your personal workspace." }),
  ).toBeVisible();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Annual Buyer");
  await page.getByRole("button", { name: "Create personal workspace" }).click();

  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/checkout" &&
      url.searchParams.get("plan") === "growth" &&
      url.searchParams.get("cadence") === "annual",
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Review subscription" }),
  ).toBeVisible();

  const cadenceGroup = page.getByRole("group", { name: "Checkout cadence" });
  await expect(cadenceGroup).toBeVisible();
  await expect(cadenceGroup.getByRole("button", { name: "annual", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(cadenceGroup.getByRole("button", { name: "monthly", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const summary = page.getByRole("complementary", { name: "Order summary" });
  await expect(summary).toContainText("Cadence");
  await expect(summary).toContainText("Annual");
  await expect(page.getByTestId("checkout-result")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Confirm change/ })).toBeDisabled();

  const state = await readSimState(page);
  const account = state.accounts.find((item) => item.email === email);
  expect(account).toBeTruthy();
  const ownedWorkspaces = state.workspaces.filter(
    (workspace) => workspace.ownerId === account!.id,
  );
  expect(ownedWorkspaces).toHaveLength(1);
  const workspace = ownedWorkspaces[0]!;
  expect(workspace).toMatchObject({
    product: "growth",
    kind: "personal",
    name: "Annual Buyer",
  });
  const workspaceMemberships = state.memberships.filter(
    (membership) => membership.workspaceId === workspace.id,
  );
  expect(workspaceMemberships).toHaveLength(1);
  expect(workspaceMemberships[0]).toMatchObject({
    userId: account!.id,
    role: "owner",
  });

  const subscriptions = state.subscriptions.filter(
    (subscription) => subscription.workspaceId === workspace.id,
  );
  expect(subscriptions).toHaveLength(1);
  expect(subscriptions[0]).toMatchObject({
    planId: "starter",
    cadence: null,
    status: "active",
  });
  expect(state.invoices.filter((invoice) => invoice.workspaceId === workspace.id)).toHaveLength(0);
  expect(state.operations.filter((operation) => operation.workspaceId === workspace.id)).toHaveLength(
    0,
  );
  const openQuotes = state.quotes.filter(
    (quote) => quote.workspaceId === workspace.id && quote.status === "open",
  );
  expect(openQuotes).toHaveLength(1);
  expect(openQuotes[0]).toMatchObject({
    fromPlanId: "starter",
    toPlanId: "growth",
    toCadence: "annual",
    kind: "new",
  });
  expect(openQuotes[0]!.dueNowMinor).toBe(499000);
  expect(state.pendingSignup).toBeNull();
});

test("A03: invalid login, neutral recovery, single-use password reset and new password sign-in", async ({
  page,
}) => {
  await page.goto(NORMAL_DEMO + "/growth/login");
  await expect(page.getByRole("link", { name: "Create account", exact: true })).toHaveCount(1);
  await fillSignIn(page, "iamenochchirima@gmail.com", "wrong-password-123");
  await expect(page.getByRole("alert")).toHaveText("Email or password is incorrect.");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/login");
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();

  await page.getByRole("link", { name: "Forgot password" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/forgot-password");
  await expect(
    page.getByRole("heading", { level: 1, name: "Reset your password." }),
  ).toBeVisible();

  // Unknown addresses and known addresses get the same neutral response.
  await page.getByLabel("Email", { exact: true }).fill("nobody@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText(
    "If an account exists for nobody@example.com, a reset link is ready.",
  );
  await expect(page.getByText("No local demo messages for that address.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open reset link" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to sign in", exact: true })).toHaveCount(1);

  await page.goto(NORMAL_DEMO + "/growth/forgot-password");
  await expect(
    page.getByRole("heading", { level: 1, name: "Reset your password." }),
  ).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("nomsa@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText(
    "If an account exists for nomsa@example.com, a reset link is ready.",
  );
  const resetLink = page.getByRole("link", { name: "Open reset link" });
  await expect(resetLink).toBeVisible();
  const resetHref = await resetLink.getAttribute("href");
  expect(resetHref).toMatch(/^\/growth\/reset-password\?token=/);

  await resetLink.click();
  await page.waitForURL(
    (url) => url.pathname === "/growth/reset-password" && url.searchParams.has("token"),
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a new password." }),
  ).toBeVisible();
  const newPassword = "ResetDemo2026!";
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Password updated." }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/growth/login?reset=1",
  );

  // The earlier reset link cannot be reused.
  await page.goto(NORMAL_DEMO + resetHref!);
  await expect(
    page.getByRole("heading", { level: 1, name: "This link has already been used." }),
  ).toBeVisible();
  await expect(page.getByText("Request a new demo reset link to continue.")).toBeVisible();

  await page.goto(NORMAL_DEMO + "/growth/login?reset=1");
  await expect(page.getByRole("status")).toContainText(
    "Password updated. Sign in with your new demo credential.",
  );
  await fillSignIn(page, "nomsa@example.com", newPassword);
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");
  await expect(
    page.getByRole("heading", { level: 1, name: "How will you use Growth?" }),
  ).toBeVisible();
  const sessionRaw = await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY);
  expect(sessionRaw).toBeTruthy();
  expect(JSON.parse(sessionRaw!)).toMatchObject({ userId: "invited" });
});

test("Expired verification links recover through the local demo inbox", async ({ page }) => {
  await page.goto(LAB_DEMO + "/");
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await page.getByLabel("Scenario preset").selectOption("failed-verification");
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/verify" && url.searchParams.get("email") === "ari@example.com",
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Verify your address." }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open verification link" })).toHaveCount(0);
  await expect(
    page.getByText("No active verification link. Resend below to create one."),
  ).toBeVisible();

  const state = await readSimState(page);
  const expiredToken = state.challenges.find(
    (challenge) => challenge.purpose === "verify" && challenge.usedAt === null,
  )?.token;
  expect(expiredToken).toBeTruthy();

  await page.goto(LAB_DEMO + `/growth/verify?token=${encodeURIComponent(expiredToken!)}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "This link has expired." }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "Request a new verification email to continue.",
  );
  const requestLink = page.getByRole("link", { name: "Request new link" });
  await expect(requestLink).toHaveAttribute(
    "href",
    "/growth/verify?email=ari%40example.com",
  );
  await requestLink.click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/verify" && url.searchParams.get("email") === "ari@example.com",
  );
  await expect(page.getByRole("link", { name: "Open verification link" })).toHaveCount(0);

  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByRole("status")).toContainText(
    "A new verification link is ready in the local demo inbox.",
  );
  await expect(page.getByRole("link", { name: "Open verification link" })).toBeVisible();
});

test("A03: sign out clears the session and browser Back cannot reopen the dashboard", async ({
  page,
}) => {
  await page.goto(NORMAL_DEMO + "/growth/login");
  await useDemoAccountQuickFill(page, "Enoch Chirima");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  await expect(page.locator(".lab-shell")).toBeVisible();

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog).toContainText("Sign out?");
  await confirmDialog.getByRole("button", { name: "Sign out", exact: true }).click();

  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();

  await page.goBack();
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(page.locator(".lab-shell")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();

  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(page.locator(".lab-shell")).toHaveCount(0);
});

test("A03: session expiry mid-onboarding redirects to sign in and restores the draft and return route", async ({
  page,
}) => {
  await page.goto(LAB_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();

  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  await page.getByLabel("Scenario preset").selectOption("blank-account");
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");
  await expect(
    page.getByRole("heading", { level: 1, name: "How will you use Growth?" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Continue with personal" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Set up your personal workspace." }),
  ).toBeVisible();
  await page.getByLabel("Display name", { exact: true }).fill("Draft Restore Person");
  await page.getByLabel("Timezone", { exact: true }).selectOption("Europe/London");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = window.localStorage.getItem(
          "kasitek:sim-draft:onboarding:growth:user_blank",
        );
        if (!raw) return null;
        const draft = JSON.parse(raw) as {
          step?: string;
          displayName?: string;
          timezone?: string;
        };
        return `${draft.step}:${draft.displayName}:${draft.timezone}`;
      }),
    )
    .toBe("personal:Draft Restore Person:Europe/London");

  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toBeVisible();
  const expireButton = page.getByRole("button", { name: "Expire session once" });
  await expect(expireButton).toHaveAttribute("aria-pressed", "false");
  await expireButton.click();
  await expect(expireButton).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/login" && url.searchParams.get("returnTo") === "/growth/onboarding",
  );
  await expect(page.getByRole("status")).toContainText(
    "Your session expired. Sign in again to continue.",
  );
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), SESSION_KEY))
    .toBeNull();

  await fillSignIn(page, "new@example.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");
  await expect(
    page.getByRole("heading", { level: 1, name: "Set up your personal workspace." }),
  ).toBeVisible();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue(
    "Draft Restore Person",
  );
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveValue("Europe/London");
  await expect(page.getByRole("button", { name: "Create personal workspace" })).toBeVisible();
});

test("A04: invitation states, wrong account, valid accept and repeated accept keep memberships unique", async ({
  page,
}) => {
  // Expired, revoked and already-accepted invitations render their terminal states.
  await page.goto(NORMAL_DEMO + "/growth/invite/invite_labs_expired");
  await expect(
    page.getByRole("heading", { level: 1, name: "This invitation has expired." }),
  ).toBeVisible();
  await expect(
    page.getByText("Ask Enoch Chirima to send a new invitation to LABS ORG."),
  ).toBeVisible();

  await page.goto(NORMAL_DEMO + "/growth/invite/invite_labs_revoked");
  await expect(
    page.getByRole("heading", { level: 1, name: "This invitation was revoked." }),
  ).toBeVisible();

  await page.goto(NORMAL_DEMO + "/growth/invite/invite_labs_accepted");
  await expect(
    page.getByRole("heading", { level: 1, name: "This invitation was already accepted." }),
  ).toBeVisible();
  await expect(page.getByText("This invitation to LABS ORG was already used.")).toBeVisible();

  // Wrong account is blocked and can switch to the invited account through sign in.
  await page.goto(NORMAL_DEMO + "/growth/login");
  await useDemoAccountQuickFill(page, "Enoch Chirima");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");

  await page.goto(NORMAL_DEMO + "/growth/invite/invite_e2e_nomsa");
  await expect(page.getByRole("alert")).toContainText(
    "You're signed in as iamenochchirima@gmail.com. This invitation is for nomsa@example.com.",
  );
  await page.getByRole("button", { name: "Sign in with the invited account" }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === "/growth/login" &&
      url.searchParams.get("returnTo") === "/growth/invite/invite_e2e_nomsa",
  );

  await useDemoAccountQuickFill(page, "Nomsa Khumalo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/growth/invite/invite_e2e_nomsa");
  await expect(
    page.getByRole("heading", { level: 1, name: "Join E2E Growth Second Workspace." }),
  ).toBeVisible();
  await expect(page.getByText("Signed in as nomsa@example.com")).toBeVisible();

  const before = await readSimState(page);
  const membershipsBefore = before.memberships.length;
  expect(before.memberships.filter((membership) => membership.workspaceId === "e2e")).toHaveLength(
    1,
  );

  await page.getByRole("button", { name: "Accept invitation" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");

  const after = await readSimState(page);
  expect(after.memberships).toHaveLength(membershipsBefore + 1);
  const e2eMemberships = after.memberships.filter(
    (membership) => membership.workspaceId === "e2e",
  );
  expect(e2eMemberships).toHaveLength(2);
  const nomsaMemberships = e2eMemberships.filter((membership) => membership.userId === "invited");
  expect(nomsaMemberships).toHaveLength(1);
  expect(nomsaMemberships[0]!.role).toBe("member");
  const acceptedInvitation = after.invitations.find(
    (invitation) => invitation.id === "invite_e2e_nomsa",
  );
  expect(acceptedInvitation?.status).toBe("accepted");
  expect(acceptedInvitation?.acceptedByUserId).toBe("invited");

  // Reopening the accepted invitation shows the accepted state without adding a seat or membership.
  await page.goto(NORMAL_DEMO + "/growth/invite/invite_e2e_nomsa");
  await expect(
    page.getByRole("heading", { level: 1, name: "You're already in this workspace." }),
  ).toBeVisible();
  await expect(
    page.getByText("E2E Growth Second Workspace is ready in your workspace menu."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);

  const afterRepeat = await readSimState(page);
  expect(afterRepeat.memberships).toHaveLength(membershipsBefore + 1);
  expect(
    afterRepeat.memberships.filter((membership) => membership.workspaceId === "e2e"),
  ).toHaveLength(2);

  await page.getByRole("link", { name: "Open workspace" }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
});

test("A05: personal workspace conversion from the Team invite flow preserves draft and workspace, then sends one invite", async ({
  page,
}) => {
  await page.goto(NORMAL_DEMO + "/growth/login");
  await useDemoAccountQuickFill(page, "Ari Smith");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");

  await page.getByRole("button", { name: "Switch organisation" }).click();
  await page.getByRole("menuitem", { name: /Ari Smith/ }).click();
  await expect(page.getByRole("button", { name: "Switch organisation" })).toContainText(
    "Ari Smith",
  );

  await page.goto(NORMAL_DEMO + "/growth/workspace/team");
  await expect(page.locator(".lab-content h1")).toHaveText("Team");
  await expect(page.getByText("Personal workspace", { exact: true })).toBeVisible();

  const before = await readSimState(page);
  const workspaceBefore = before.workspaces.find((workspace) => workspace.id === "personal-ari");
  expect(workspaceBefore?.kind).toBe("personal");
  const subscriptionBefore = before.subscriptions.find(
    (subscription) => subscription.workspaceId === "personal-ari",
  );
  expect(subscriptionBefore).toBeTruthy();
  const workspaceIdsBefore = before.workspaces.map((workspace) => workspace.id).sort();
  expect(
    before.memberships.filter((membership) => membership.workspaceId === "personal-ari"),
  ).toHaveLength(1);
  expect(before.invitations.filter((invitation) => invitation.workspaceId === "personal-ari")).toHaveLength(
    0,
  );

  await page.getByRole("button", { name: "Invite member" }).click();
  let inviteDialog = page.getByRole("dialog", { name: "Invite member" });
  await expect(inviteDialog).toBeVisible();
  await inviteDialog.getByLabel("Name", { exact: true }).fill("Taylor Teammate");
  await inviteDialog.getByLabel("Email", { exact: true }).fill("teammate@example.com");
  await inviteDialog.getByRole("button", { name: "Send invite" }).click();

  let conversionDialog = page.getByRole("dialog", { name: "Convert to organization?" });
  await expect(conversionDialog).toBeVisible();
  await expect(conversionDialog.getByLabel("Organization name")).toHaveValue(
    "Ari Smith organization",
  );

  // Cancelling conversion keeps the invite draft and creates no invitation.
  await conversionDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(conversionDialog).toHaveCount(0);
  inviteDialog = page.getByRole("dialog", { name: "Invite member" });
  await expect(inviteDialog).toBeVisible();
  await expect(inviteDialog.getByLabel("Name", { exact: true })).toHaveValue("Taylor Teammate");
  await expect(inviteDialog.getByLabel("Email", { exact: true })).toHaveValue(
    "teammate@example.com",
  );
  const draftRaw = await page.evaluate(() =>
    localStorage.getItem("kasitek:sim-draft:invite:personal-ari:creator"),
  );
  expect(draftRaw).toContain("teammate@example.com");

  const afterCancel = await readSimState(page);
  expect(afterCancel.workspaces.find((workspace) => workspace.id === "personal-ari")?.kind).toBe(
    "personal",
  );
  expect(
    afterCancel.invitations.filter((invitation) => invitation.workspaceId === "personal-ari"),
  ).toHaveLength(0);
  expect(afterCancel.workspaces.map((workspace) => workspace.id).sort()).toEqual(
    workspaceIdsBefore,
  );

  // Confirming conversion updates the same workspace in place without sending an invitation.
  await inviteDialog.getByRole("button", { name: "Send invite" }).click();
  conversionDialog = page.getByRole("dialog", { name: "Convert to organization?" });
  await expect(conversionDialog).toBeVisible();
  await conversionDialog.getByLabel("Organization name").fill("Ari Studio Org");
  await conversionDialog.getByRole("button", { name: "Convert workspace" }).click();
  await expect(conversionDialog).toHaveCount(0);
  inviteDialog = page.getByRole("dialog", { name: "Invite member" });
  await expect(inviteDialog).toBeVisible();
  await expect(inviteDialog.getByRole("status")).toContainText(
    "Workspace converted. Send the invitation when you're ready.",
  );
  await expect(inviteDialog.getByLabel("Name", { exact: true })).toHaveValue("Taylor Teammate");
  await expect(inviteDialog.getByLabel("Email", { exact: true })).toHaveValue(
    "teammate@example.com",
  );

  const afterConvert = await readSimState(page);
  const workspaceAfter = afterConvert.workspaces.find(
    (workspace) => workspace.id === "personal-ari",
  );
  expect(workspaceAfter?.kind).toBe("organization");
  expect(workspaceAfter?.name).toBe("Ari Studio Org");
  expect(afterConvert.workspaces.map((workspace) => workspace.id).sort()).toEqual(
    workspaceIdsBefore,
  );
  const subscriptionAfter = afterConvert.subscriptions.find(
    (subscription) => subscription.workspaceId === "personal-ari",
  );
  expect(subscriptionAfter).toEqual(subscriptionBefore);
  expect(
    afterConvert.invitations.filter((invitation) => invitation.workspaceId === "personal-ari"),
  ).toHaveLength(0);
  expect(
    afterConvert.memberships.filter((membership) => membership.workspaceId === "personal-ari"),
  ).toHaveLength(1);

  // The explicit Send invite action issues the invitation exactly once.
  await inviteDialog.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("dialog", { name: "Invite member" })).toHaveCount(0);

  const afterInvite = await readSimState(page);
  const personalInvitations = afterInvite.invitations.filter(
    (invitation) => invitation.workspaceId === "personal-ari",
  );
  expect(personalInvitations).toHaveLength(1);
  expect(personalInvitations[0]).toMatchObject({
    email: "teammate@example.com",
    role: "member",
    status: "pending",
    invitedByUserId: "creator",
  });
  expect(afterInvite.workspaces.map((workspace) => workspace.id).sort()).toEqual(
    workspaceIdsBefore,
  );
  expect(
    afterInvite.memberships.filter((membership) => membership.workspaceId === "personal-ari"),
  ).toHaveLength(1);
});
