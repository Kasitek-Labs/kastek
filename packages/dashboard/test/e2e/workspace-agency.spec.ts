import { expect, test, type Page } from "@playwright/test";

import { SESSION_KEY, mockStandaloneAuth, signInSeeded } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const GROWTH = "http://127.0.0.1:3022";
const AGENCY = "http://127.0.0.1:3023";
const LAB_DEMO = "http://127.0.0.1:3024";

const DEMO_PASSWORD = "kasi-demo-2026";
const SIM_STATE_KEY = "kasitek:sim-state:v2";

type SimStateSnapshot = {
  accounts: Array<{ id: string; name: string; email: string; emailVerified: boolean }>;
  workspaces: Array<{
    id: string;
    name: string;
    product: "growth" | "agency";
    kind: "personal" | "organization";
    ownerId?: string;
  }>;
  memberships: Array<{
    id?: string;
    userId: string;
    workspaceId: string;
    role: string;
    clientId?: string;
  }>;
  subscriptions: Array<{
    id: string;
    workspaceId: string;
    product: string;
    planId: string;
    cadence: string | null;
    status: string;
    trialEndsAt?: number | null;
  }>;
  invoices: Array<{ id: string; workspaceId: string; number: string }>;
  clients: Array<{ id: string; name: string; workspaceId: string; status: string }>;
  quotes: Array<{ id: string; workspaceId: string; status: string }>;
  operations: Array<{ id: string; workspaceId: string }>;
  invitations: Array<{
    id: string;
    workspaceId: string;
    email: string;
    role: string;
    status: string;
    clientId?: string;
  }>;
  pendingSignup: unknown;
  clockOffsetMs: number;
  scenario: string;
  injections: {
    declineNextPayment: boolean;
    delayedNextOperation: boolean;
    failNextAction: boolean;
    expireSessionOnNextLoad: boolean;
  };
};

function watchRequests(page: Page) {
  const external: string[] = [];
  const api: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) external.push(request.url());
    if (url.pathname.startsWith("/api/")) api.push(request.url());
  });
  return { external, api };
}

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

async function signOutFromAccountMenu(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog).toContainText("Sign out?");
  await confirmDialog.getByRole("button", { name: "Sign out", exact: true }).click();
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readDesignScope(page: Page) {
  return page.evaluate(() => {
    const html = document.documentElement;
    const provider = document.querySelector<HTMLElement>(
      ".kt-design[data-dashboard-root]:not([data-shared-design-portal-root])",
    );
    const portal = document.querySelector<HTMLElement>("[data-shared-design-portal-root]");
    if (!provider || !portal) throw new Error("Missing design provider or portal root");
    const probeColor = (scope: HTMLElement, variable: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${variable})`;
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      scope.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const probeTailwindPrimary = (scope: HTMLElement) => {
      const probe = document.createElement("span");
      probe.className = "text-primary";
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      scope.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const providerStyle = getComputedStyle(provider);
    const portalStyle = getComputedStyle(portal);
    const token = (style: CSSStyleDeclaration, name: string) =>
      style.getPropertyValue(name).trim();
    return {
      tenantInlinePrimary: html.style.getPropertyValue("--primary").trim(),
      tenantPrimaryColor: probeColor(document.body, "--primary"),
      provider: {
        accent: provider.dataset.accent,
        mode: provider.dataset.mode,
        surface: provider.dataset.dashboardSurface,
        publicClass: provider.classList.contains("kasitek-design-public"),
        accentToken: token(providerStyle, "--kt-accent"),
        accentColor: probeColor(provider, "--kt-accent"),
        tailwindPrimaryColor: probeTailwindPrimary(provider),
        uiToken: token(providerStyle, "--kt-ui"),
        contentToken: token(providerStyle, "--kt-content"),
        codeToken: token(providerStyle, "--kt-code"),
      },
      portal: {
        className: portal.className,
        hasDashboardRoot: portal.hasAttribute("data-dashboard-root"),
        surface: portal.dataset.dashboardSurface,
        accent: portal.dataset.accent,
        mode: portal.dataset.mode,
        accentToken: token(portalStyle, "--kt-accent"),
        accentColor: probeColor(portal, "--kt-accent"),
        tailwindPrimaryColor: probeTailwindPrimary(portal),
        uiToken: token(portalStyle, "--kt-ui"),
        contentToken: token(portalStyle, "--kt-content"),
        codeToken: token(portalStyle, "--kt-code"),
      },
    };
  });
}

function expectVesselPrecedence(scope: Awaited<ReturnType<typeof readDesignScope>>) {
  expect(scope.tenantInlinePrimary).not.toBe("");
  expect(scope.provider.accent).toBe("vessel");
  expect(scope.provider.accentToken).not.toBe("");
  expect(scope.provider.accentColor).toBe(scope.provider.tailwindPrimaryColor);
  expect(scope.provider.accentColor).not.toBe(scope.tenantPrimaryColor);
  expect(scope.portal.accent).toBe("vessel");
  expect(scope.portal.mode).toBe(scope.provider.mode);
  expect(scope.portal.accentToken).toBe(scope.provider.accentToken);
  expect(scope.portal.accentColor).toBe(scope.provider.accentColor);
  expect(scope.portal.tailwindPrimaryColor).toBe(scope.provider.accentColor);
  expect(scope.portal.uiToken).toBe(scope.provider.uiToken);
  expect(scope.portal.contentToken).toBe(scope.provider.contentToken);
  expect(scope.portal.codeToken).toBe(scope.provider.codeToken);
  expect(scope.portal.hasDashboardRoot).toBe(true);
}

async function switchWorkspace(page: Page, name: string) {
  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await switcher.click();
  await page
    .getByRole("menuitem", { name: new RegExp(escapeRegExp(name)) })
    .first()
    .click();
  await expect(switcher).toContainText(name);
}

async function expectNoLabControls(page: Page) {
  const sidebar = page.locator(".kt-sidebar").first();
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Lab", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("link", { name: "Catalog", exact: true })).toHaveCount(0);
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);

  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  await page.keyboard.press("Control+K");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await expect(palette.getByText("Component catalog")).toHaveCount(0);
  await expect(palette.getByText("Catalog", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
}

test("A06: workspace switching during a slow load and user switching isolate records, billing and permissions", async ({
  page,
  context,
}) => {
  const requests = watchRequests(page);

  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "iamenochchirima@gmail.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toContainText("Campaigns");
  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await expect(switcher).toContainText("LABS ORG");

  // Seeded LABS ORG records and invoices.
  await page.goto(NORMAL_DEMO + "/growth/inbox");
  await expect(page.locator(".lab-content h1")).toContainText("Inbox");
  const inbox = page.locator(".lab-inbox-list");
  await expect(inbox).toContainText("Thandi Mokoena");
  await expect(inbox).not.toContainText("Nomsa Khumalo");

  // Start another tab load and hold its document while the owner switches workspace.
  const slowPage = await context.newPage();
  let releaseDocument!: () => void;
  const documentGate = new Promise<void>((resolve) => {
    releaseDocument = resolve;
  });
  let documentBlocked = false;
  await slowPage.route("**/growth/inbox", async (route) => {
    if (route.request().isNavigationRequest() && !documentBlocked) {
      documentBlocked = true;
      await documentGate;
    }
    await route.continue();
  });
  const slowNavigation = slowPage.goto(NORMAL_DEMO + "/growth/inbox");
  await expect.poll(() => documentBlocked).toBe(true);

  try {
    await switchWorkspace(page, "E2E Growth Second Workspace");
    await expect
      .poll(() =>
        page.evaluate(() => window.localStorage.getItem("kasitek:selection:v1:growth:user_enoch")),
      )
      .toBe("e2e");
    await expect(page.locator(".lab-inbox-list")).toContainText("Nomsa Khumalo");
    await expect(page.locator(".lab-inbox-list")).not.toContainText("Thandi Mokoena");
  } finally {
    releaseDocument();
    await slowNavigation.catch(() => undefined);
  }

  await expect(slowPage.locator(".lab-content h1")).toContainText("Inbox");
  await expect(slowPage.getByRole("button", { name: "Switch organisation" }).first()).toContainText(
    "E2E Growth Second Workspace",
  );
  await expect(slowPage.locator(".lab-inbox-list")).toContainText("Nomsa Khumalo");
  await expect(slowPage.locator(".lab-inbox-list")).not.toContainText("Thandi Mokoena");
  await slowPage.close();

  // Billing follows the selected workspace payer only.
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  const billing = page.locator(".lab-content");
  await expect(billing).toContainText("Payer");
  await expect(billing).toContainText("E2E Growth Second Workspace");
  await expect(billing).toContainText("No invoices yet. Your first paid invoice will appear here.");
  await expect(billing).not.toContainText("INV-2026-0112");
  await expect(billing).not.toContainText("LABS ORG");

  await switchWorkspace(page, "LABS ORG");
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(billing).toContainText("Payer");
  await expect(billing).toContainText("LABS ORG");
  await expect(billing).toContainText("INV-2026-0112");
  await expect(billing).toContainText("Demo Visa ending 4242");
  await expect(billing).not.toContainText("E2E Growth Second Workspace");

  // A different user only gets their own membership and role-restricted controls.
  await signOutFromAccountMenu(page);
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();

  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "sam@example.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await expect(page.getByRole("button", { name: "Workspace account" })).toContainText("Sam Hill");

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(billing).toContainText(
    "You're on Growth for LABS ORG. Payment details and invoices are managed by the workspace billing owner.",
  );
  await expect(billing).not.toContainText("INV-2026-0112");
  await expect(billing).not.toContainText("Demo Visa ending 4242");

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await expect(page.getByLabel("Workspace name")).toBeDisabled();
  await expect(page.locator(".lab-content")).toContainText(
    "Only the workspace owner or an admin can edit workspace settings.",
  );

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("A06: revocation in another tab syncs live, persists on reload and blocks unauthorized actions", async ({
  page,
  context,
}) => {
  const requests = watchRequests(page);
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  const billing = page.locator(".lab-content");
  await expect(billing).toContainText("Payer");
  await expect(billing).toContainText("LABS ORG");
  await expect(billing).toContainText("INV-2026-0112");
  await expect(billing).toContainText("Demo Visa ending 4242");

  // Another tab edits the persisted simulation state to revoke the owner role.
  const otherPage = await context.newPage();
  await otherPage.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(otherPage.locator(".lab-content")).toContainText("LABS ORG");
  await otherPage.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) throw new Error("Missing simulation state");
    const state = JSON.parse(raw) as {
      memberships: Array<{ userId: string; workspaceId: string; role: string }>;
    };
    const membership = state.memberships.find(
      (item) => item.userId === "user_enoch" && item.workspaceId === "labs",
    );
    if (!membership) throw new Error("Missing membership to revoke");
    membership.role = "member";
    window.localStorage.setItem(key, JSON.stringify(state));
  }, SIM_STATE_KEY);

  // The first tab reacts without a reload and removes billing/owner controls.
  await expect(billing).toContainText(
    "You're on Growth for LABS ORG. Payment details and invoices are managed by the workspace billing owner.",
  );
  await expect(billing).not.toContainText("INV-2026-0112");
  await expect(billing).not.toContainText("Demo Visa ending 4242");

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await expect(page.getByLabel("Workspace name")).toBeDisabled();
  await expect(page.locator(".lab-content")).toContainText(
    "Only the workspace owner or an admin can edit workspace settings.",
  );

  await page.goto(NORMAL_DEMO + "/growth/workspace/team");
  await expect(page.getByRole("button", { name: "Invite member" })).toBeDisabled();

  await page.goto(NORMAL_DEMO + "/growth/checkout?plan=growth&cadence=monthly");
  await expect(
    page.getByRole("heading", { name: "This change can't be reviewed." }),
  ).toBeVisible();
  await expect(page.locator(".lab-content")).toContainText(
    "Only the workspace billing owner can confirm a subscription change.",
  );
  expect((await readSimState(page)).quotes).toHaveLength(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "This change can't be reviewed." }),
  ).toBeVisible();
  expect((await readSimState(page)).quotes).toHaveLength(0);

  await page.goto(NORMAL_DEMO + "/growth/workspace/settings?section=billing");
  await expect(billing).toContainText(
    "You're on Growth for LABS ORG. Payment details and invoices are managed by the workspace billing owner.",
  );

  // Revoke the membership entirely in another tab.
  await otherPage.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) throw new Error("Missing simulation state");
    const state = JSON.parse(raw) as {
      memberships: Array<{ userId: string; workspaceId: string }>;
    };
    state.memberships = state.memberships.filter(
      (item) => !(item.userId === "user_enoch" && item.workspaceId === "labs"),
    );
    window.localStorage.setItem(key, JSON.stringify(state));
  }, SIM_STATE_KEY);

  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await expect(switcher).toContainText("E2E Growth Second Workspace");
  await expect(billing).toContainText("Payer");
  await expect(billing).toContainText("E2E Growth Second Workspace");
  await expect(billing).not.toContainText("LABS ORG");
  await expect(billing).not.toContainText("INV-2026-0112");

  // A stale stored selection cannot restore access to the revoked workspace.
  await otherPage.evaluate(() => {
    window.localStorage.setItem("kasitek:selection:v1:growth:user_enoch", "labs");
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch organisation" }).first()).toContainText(
    "E2E Growth Second Workspace",
  );
  await expect(page.locator(".lab-content")).not.toContainText("LABS ORG");

  await page.goto(NORMAL_DEMO + "/growth/billing/invoices/inv_labs_2026_11");
  await expect(page.getByRole("heading", { name: "Invoice not available." })).toBeVisible();
  await expect(page.locator(".lab-content")).toContainText(
    "This receipt doesn't exist for E2E Growth Second Workspace.",
  );

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("A07: new agency account onboards with first client, adds a second, isolates billing and client workspaces, and creates no Growth workspace", async ({
  page,
}) => {
  const requests = watchRequests(page);
  const email = "agency.owner@example.com";
  const password = "AgencyDemo2026!";

  await page.goto(NORMAL_DEMO + "/agency/signup");
  await expect(
    page.getByRole("heading", { level: 1, name: "Create your account" }),
  ).toBeVisible();
  await page.getByLabel("Display name", { exact: true }).fill("Nova Agency Owner");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.waitForURL(
    (url) => url.pathname === "/agency/verify" && url.searchParams.get("email") === email,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Verify your address." }),
  ).toBeVisible();
  const verifyLink = page.getByRole("link", { name: "Open verification link" });
  await expect(verifyLink).toBeVisible();
  await verifyLink.click();
  await page.waitForURL((url) => url.pathname === "/agency/onboarding");

  await expect(
    page.getByRole("heading", { level: 1, name: "Create your agency workspace." }),
  ).toBeVisible();
  await page.getByLabel("Agency name", { exact: true }).fill("Nova Creative");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Invite your team." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Add your first client." }),
  ).toBeVisible();
  await page.getByLabel("Client name", { exact: true }).fill("Lumina Dental");
  await page.getByLabel("Client contact (optional)", { exact: true }).fill("Dr Naidoo");
  await page.getByLabel("Contact email (optional)", { exact: true }).fill("hello@lumina.example");
  await page.getByRole("button", { name: "Create agency", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/agency/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Vessel Overview");
  await expect(page.getByRole("button", { name: "Switch organisation" }).first()).toContainText(
    "Nova Creative",
  );

  const state = await readSimState(page);
  const account = state.accounts.find((item) => item.email === email);
  expect(account).toBeTruthy();
  expect(account!.emailVerified).toBe(true);
  const ownedWorkspaces = state.workspaces.filter(
    (workspace) => workspace.ownerId === account!.id,
  );
  expect(ownedWorkspaces).toHaveLength(1);
  const agencyWorkspace = ownedWorkspaces[0]!;
  expect(agencyWorkspace).toMatchObject({
    product: "agency",
    kind: "organization",
    name: "Nova Creative",
  });
  expect(
    state.workspaces.some(
      (workspace) => workspace.ownerId === account!.id && workspace.product === "growth",
    ),
  ).toBe(false);
  expect(state.memberships.filter((membership) => membership.userId === account!.id)).toHaveLength(
    1,
  );
  expect(
    state.memberships.find((membership) => membership.userId === account!.id),
  ).toMatchObject({
    workspaceId: agencyWorkspace.id,
    role: "owner",
  });
  const subscriptions = state.subscriptions.filter(
    (subscription) => subscription.workspaceId === agencyWorkspace.id,
  );
  expect(subscriptions).toHaveLength(1);
  expect(subscriptions[0]).toMatchObject({
    product: "agency",
    planId: "studio",
    status: "trialing",
  });
  expect(
    state.invoices.filter((invoice) => invoice.workspaceId === agencyWorkspace.id),
  ).toHaveLength(0);
  const seededClients = state.clients.filter(
    (client) => client.workspaceId === agencyWorkspace.id,
  );
  expect(seededClients).toHaveLength(1);
  expect(seededClients[0]).toMatchObject({ name: "Lumina Dental", status: "onboarding" });

  // No Growth workspace was created for this account.
  await page.goto(NORMAL_DEMO + "/growth/campaigns");
  await page.waitForURL((url) => url.pathname === "/growth/onboarding");
  await expect(
    page.getByRole("heading", { level: 1, name: "How will you use Ripple?" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "For myself" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open personal workspace" })).toHaveCount(0);

  // Add a second client from the Clients page.
  await page.goto(NORMAL_DEMO + "/agency/clients");
  await expect(page.locator(".lab-content h1")).toHaveText("Clients");
  await expect(page.locator(".lab-content")).toContainText("Lumina Dental");
  await page.getByRole("button", { name: "New client" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add client" });
  await expect(addDialog).toBeVisible();
  await addDialog.getByLabel("Client name", { exact: true }).fill("Pineapple Bakery");
  await addDialog.getByLabel("Contact name (optional)", { exact: true }).fill("Mia Baker");
  await addDialog
    .getByLabel("Contact email (optional)", { exact: true })
    .fill("hello@pineapple.example");
  await addDialog.getByRole("button", { name: "Add client", exact: true }).click();
  await expect(addDialog).toHaveCount(0);
  await expect(page.locator(".lab-content")).toContainText("Pineapple Bakery");
  await expect(page.locator(".lab-content")).toContainText("Lumina Dental");
  const afterAdd = await readSimState(page);
  expect(
    afterAdd.clients
      .filter((client) => client.workspaceId === agencyWorkspace.id)
      .map((client) => client.name)
      .sort(),
  ).toEqual(["Lumina Dental", "Pineapple Bakery"]);

  // Agency billing belongs only to the new workspace; seeded agency billing is absent.
  await page.goto(NORMAL_DEMO + "/agency/settings?section=billing");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  const billing = page.locator(".lab-content");
  await expect(billing).toContainText("Payer");
  await expect(billing).toContainText("Nova Creative");
  await expect(billing).toContainText("No invoices yet. Your first paid invoice will appear here.");
  await expect(billing).not.toContainText("KasiTek Vessel");
  await expect(billing).not.toContainText("INV-2026-0113");
  await page.getByRole("button", { name: "Switch organisation" }).first().click();
  await expect(page.getByRole("menuitem", { name: /Nova Creative/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /KasiTek Vessel/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Switch between the new clients and keep seeded agency clients isolated.
  await page.goto(NORMAL_DEMO + "/agency/clients");
  await page.getByRole("button", { name: "Lumina Dental" }).click();
  await page.waitForURL((url) => url.pathname === "/agency/clients/lumina-dental/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Lumina Dental · Overview");
  const clientSwitcher = page.getByRole("button", { name: "Switch client" });
  await expect(clientSwitcher).toContainText("Lumina Dental");
  await clientSwitcher.click();
  await expect(page.getByRole("menuitem", { name: /Pineapple Bakery/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Harbor & Co/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Northwind Studio/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /LABS ORG/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Pineapple Bakery/ }).click();
  await page.waitForURL((url) => url.pathname === "/agency/clients/pineapple-bakery/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Pineapple Bakery · Overview");
  await expect(page.getByRole("button", { name: "Switch client" })).toContainText(
    "Pineapple Bakery",
  );
  const agencyScopes = await page.evaluate(() =>
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith("kasitek-lab:marketing:agency:"))
      .sort(),
  );
  expect(agencyScopes).toEqual([
    "kasitek-lab:marketing:agency:lumina-dental",
    "kasitek-lab:marketing:agency:pineapple-bakery",
    "kasitek-lab:marketing:agency:portfolio",
  ]);

  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await page.waitForURL((url) => url.pathname === "/agency/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Vessel Overview");
  await expect(page.locator(".lab-content")).not.toContainText("Harbor & Co");
  await expect(page.locator(".lab-content")).toContainText("Lumina Dental");
  await expect(page.locator(".lab-content")).toContainText("Pineapple Bakery");

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("A07: signed-in client reviewer lands on Harbor and is redirected away from other agency routes", async ({
  page,
}) => {
  const requests = watchRequests(page);
  await page.goto(NORMAL_DEMO + "/agency/login");
  await fillSignIn(page, "alex@example.com", DEMO_PASSWORD);
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Harbor & Co · Overview");

  const clientSwitcher = page.getByRole("button", { name: "Switch client" });
  await expect(clientSwitcher).toContainText("Harbor & Co");
  await clientSwitcher.click();
  await expect(page.getByRole("menuitem", { name: /Harbor & Co/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /LABS ORG/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Northwind Studio/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "All clients" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Client settings" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  for (const path of [
    "/agency/overview",
    "/agency/clients",
    "/agency/clients/labs/overview",
    "/agency/clients/northwind/overview",
    "/agency/settings?section=billing",
  ]) {
    await page.goto(NORMAL_DEMO + path);
    await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
    await expect(page.locator(".lab-content h1")).toHaveText("Harbor & Co · Overview");
  }

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("Agency portal slug entry stays public, captures the tenant slug and mirrors Vessel tokens", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { agency: "signed-out" });
  await page.addInitScript(() => {
    const state = window as unknown as { __dashboardSurfaces?: string[] };
    state.__dashboardSurfaces = [];
    const capture = () => {
      const root = document.querySelector<HTMLElement>(
        ".kt-design[data-dashboard-root]:not([data-shared-design-portal-root])",
      );
      const surface = root?.getAttribute("data-dashboard-surface");
      if (surface && !state.__dashboardSurfaces?.includes(surface)) {
        state.__dashboardSurfaces?.push(surface);
      }
    };
    new MutationObserver(capture).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-dashboard-surface"],
    });
  });
  const requests = watchRequests(page);

  await page.goto(AGENCY + "/portal/e2e-workspace");
  await expect(page).toHaveURL(AGENCY + "/agency/login?audience=tenant");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to E2E Workspace." }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("kasitek.agency.selected-workspace-slug"),
    ),
  ).toBe("e2e-workspace");
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __dashboardSurfaces?: string[] }).__dashboardSurfaces ?? [],
    ),
  ).toEqual(["public"]);

  const scope = await readDesignScope(page);
  expect(scope.provider.surface).toBe("public");
  expect(scope.provider.publicClass).toBe(true);
  expect(scope.provider.mode).not.toBeUndefined();
  expect(scope.portal.surface).toBe("public");
  expect(scope.portal.className.split(/\s+/)).toEqual(
    expect.arrayContaining(["kt-design", "kasitek-design-public"]),
  );
  expectVesselPrecedence(scope);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>(
        ".kt-design[data-dashboard-root]:not([data-shared-design-portal-root])",
      );
      return root ? getComputedStyle(root).overflowY : null;
    }),
  ).toBe("visible");
  await page.setViewportSize({ width: 390, height: 320 });
  const scrollState = await page.evaluate(() => {
    window.scrollTo(0, 300);
    return {
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollY: window.scrollY,
    };
  });
  expect(scrollState.scrollHeight).toBeGreaterThan(scrollState.innerHeight);
  expect(scrollState.scrollY).toBeGreaterThan(0);

  expect(requests.external).toEqual([]);
  expect(requests.api.every((url) => url.startsWith(AGENCY))).toBe(true);
});

test("Agency signed-in portal entry keeps Vessel accent over tenant branding and mirrors app tokens", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { agency: "signed-in" });
  const requests = watchRequests(page);

  await page.goto(AGENCY + "/portal/e2e-workspace");
  await expect(page).toHaveURL(AGENCY + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toHaveText("Vessel Overview");
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("kasitek.agency.selected-workspace-slug"),
    ),
  ).toBe("e2e-workspace");

  const scope = await readDesignScope(page);
  expect(scope.provider.surface).toBe("app");
  expect(scope.provider.publicClass).toBe(false);
  expect(scope.portal.surface).toBe("app");
  expect(scope.portal.className.split(/\s+/)).not.toContain("kasitek-design-public");
  expectVesselPrecedence(scope);

  expect(requests.external).toEqual([]);
  expect(requests.api.every((url) => url.startsWith(AGENCY))).toBe(true);
});

test("A14: ordinary Demo and standalone hosts hide Lab controls and Catalog and stay local", async ({
  page,
}) => {
  await mockStandaloneAuth(page);
  const requests = watchRequests(page);

  await page.goto(NORMAL_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  await page.goto(NORMAL_DEMO + "/growth/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();
  await page.goto(NORMAL_DEMO + "/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await page.getByRole("button", { name: "Try Ripple demo" }).click();
  await page.waitForURL(NORMAL_DEMO + "/growth/campaigns");
  await expectNoLabControls(page);

  await page.goto(NORMAL_DEMO + "/growth/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");
  await page.goto(NORMAL_DEMO + "/agency/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/overview");
  await page.goto(NORMAL_DEMO + "/catalog");
  await expect(page).toHaveURL(NORMAL_DEMO + "/growth/campaigns");

  await page.goto(GROWTH + "/");
  await expect(page).toHaveURL(GROWTH + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: /Grow your\s*business\./ }),
  ).toBeVisible();
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  await page.goto(GROWTH + "/growth/pricing");
  await expect(page).toHaveURL(GROWTH + "/growth/pricing");
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  const growthTryDemo = page.getByRole("link", { name: "Try demo" });
  await expect(growthTryDemo).toHaveAttribute("href", NORMAL_DEMO + "/");
  await growthTryDemo.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await page.getByRole("link", { name: "Resume Ripple" }).click();
  await page.waitForURL(NORMAL_DEMO + "/growth/campaigns");
  await expectNoLabControls(page);
  await page.goto(GROWTH + "/growth/catalog");
  await expect(page).toHaveURL(GROWTH + "/");
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await page.goto(GROWTH + "/catalog");
  await expect(page).toHaveURL(GROWTH + "/");
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await page.goto(GROWTH + "/agency/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);

  await page.goto(AGENCY + "/");
  await expect(page).toHaveURL(AGENCY + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: /Give clients\s*a place of\s*their own\./ }),
  ).toBeVisible();
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("heading", { name: "Lab controls" })).toHaveCount(0);

  await page.goto(AGENCY + "/agency/pricing");
  await expect(page).toHaveURL(AGENCY + "/agency/pricing");
  await expect(page.locator(".lab-panel-trigger")).toHaveCount(0);
  const agencyTryDemo = page.getByRole("link", { name: "Try demo" });
  await expect(agencyTryDemo).toHaveAttribute("href", NORMAL_DEMO + "/");
  await agencyTryDemo.click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/");
  await page.getByRole("link", { name: "Resume Vessel" }).click();
  await page.waitForURL(NORMAL_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await expectNoLabControls(page);
  await page.goto(AGENCY + "/agency/catalog");
  await expect(page).toHaveURL(AGENCY + "/");
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await page.goto(AGENCY + "/growth/catalog");
  await expect(page).toHaveURL(AGENCY + "/");
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);

  expect(requests.external).toEqual([]);
  expect(
    requests.api.every((url) => url.startsWith(GROWTH) || url.startsWith(AGENCY)),
  ).toBe(true);
});

test("A14: Demo Lab exposes scenarios, clock, injections and reset that preserves theme and restores fixtures", async ({
  page,
}) => {
  const requests = watchRequests(page);

  // Direct Catalog URLs are guarded for a signed-out visitor.
  await page.goto(LAB_DEMO + "/growth/catalog");
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Catalog" })).toHaveCount(0);
  await page.goto(LAB_DEMO + "/catalog");
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();

  await page.keyboard.press("Control+Shift+L");
  const labHeading = page.getByRole("heading", { name: "Lab controls" });
  await expect(labHeading).toBeVisible();
  const scenarioSelect = page.getByLabel("Scenario preset");
  await expect(scenarioSelect).toBeVisible();
  const scenarioLabels = await scenarioSelect.locator("option").allTextContents();
  expect(scenarioLabels).toEqual(
    expect.arrayContaining([
      "Seeded owner",
      "Visitor",
      "Blank account",
      "Trial ending",
      "Vessel at client capacity",
      "Missed payment",
    ]),
  );
  await expect(page.getByRole("button", { name: "+1 day", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "+7 days", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "+30 days", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Fail next payment/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Delay next operation/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Expire session once" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset simulation" })).toBeVisible();

  await scenarioSelect.selectOption("trial-ending");
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await page.waitForURL(
    (url) => url.pathname === "/agency/settings" && url.searchParams.get("section") === "billing",
  );
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  let state = await readSimState(page);
  expect(state.scenario).toBe("trial-ending");
  expect(state.subscriptions.find((item) => item.workspaceId === "agency-studio")).toMatchObject({
    planId: "studio",
    status: "trialing",
  });

  // Set appearance preferences, advance the clock and inject a payment failure.
  await page.keyboard.press("Control+Shift+L");
  await expect(labHeading).toBeVisible();
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "dark" }).click();
  await page.getByRole("group", { name: "Accent" }).getByRole("button", { name: "Nexus accent" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "nexus");
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-accent");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-theme")))
    .toBe("dark");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-accent")))
    .toBe("nexus");
  expect(await page.evaluate(() => window.localStorage.getItem("kasitek-lab-accent"))).toBeNull();

  const clockBefore = state.clockOffsetMs;
  await page.getByRole("button", { name: "+1 day", exact: true }).click();
  await expect.poll(async () => (await readSimState(page)).clockOffsetMs).toBe(
    clockBefore + 86_400_000,
  );
  await page.getByRole("button", { name: "Fail next payment: off" }).click();
  await expect(page.getByRole("button", { name: "Fail next payment: on" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  state = await readSimState(page);
  expect(state.injections.declineNextPayment).toBe(true);

  // Reset restores the fixture but keeps appearance keys.
  await page.getByRole("button", { name: "Reset simulation" }).click();
  const resetDialog = page.getByRole("alertdialog");
  await expect(resetDialog).toContainText("Reset simulation?");
  await resetDialog.getByRole("button", { name: "Reset simulation", exact: true }).click();
  await expect(page).toHaveURL(LAB_DEMO + "/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose a workspace." }),
  ).toBeVisible();

  const resetState = await readSimState(page);
  expect(resetState.scenario).toBe("baseline");
  expect(resetState.clockOffsetMs).toBe(0);
  expect(resetState.injections).toMatchObject({
    declineNextPayment: false,
    delayedNextOperation: false,
    expireSessionOnNextLoad: false,
  });
  expect(resetState.accounts).toHaveLength(7);
  expect(resetState.accounts.some((item) => item.id === "user_enoch")).toBe(true);
  expect(resetState.workspaces.map((workspace) => workspace.id).sort()).toEqual([
    "agency-studio",
    "e2e",
    "labs",
    "personal-ari",
  ]);
  expect(resetState.clients.map((client) => client.id).sort()).toEqual([
    "e2e",
    "harbor",
    "labs",
    "northwind",
  ]);
  expect(resetState.subscriptions.find((item) => item.workspaceId === "agency-studio")).toMatchObject({
    planId: "studio",
    status: "active",
    trialEndsAt: null,
  });
  expect(resetState.quotes).toHaveLength(0);
  expect(resetState.operations).toHaveLength(0);
  expect(resetState.pendingSignup).toBeNull();
  expect(await page.evaluate((key) => window.localStorage.getItem(key), SESSION_KEY)).toBe(
    "user_enoch",
  );

  expect(await page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-theme"))).toBe("dark");
  expect(await page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-accent"))).toBe("nexus");
  expect(await page.evaluate(() => window.localStorage.getItem("kasitek-lab-accent"))).toBeNull();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "nexus");
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-accent");

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("A15: campaign, content, inbox, appearance and agency review journeys work after auth, workspace and product switching", async ({
  page,
}) => {
  const requests = watchRequests(page);
  await page.goto(NORMAL_DEMO + "/growth/login");
  await fillSignIn(page, "iamenochchirima@gmail.com", DEMO_PASSWORD);
  await page.waitForURL((url) => url.pathname === "/growth/campaigns");
  await expect(page.locator(".lab-content h1")).toHaveText("Campaigns");
  const switcher = page.getByRole("button", { name: "Switch organisation" }).first();
  await expect(switcher).toContainText("LABS ORG");
  await switchWorkspace(page, "E2E Growth Second Workspace");
  await switchWorkspace(page, "LABS ORG");

  // Campaign journey.
  await page.getByRole("button", { name: /Black Friday & Cyber Monday 2026/ }).click();
  await page.waitForURL((url) => url.pathname === "/growth/campaigns/camp_bfcm_2026");
  await expect(page.locator(".lab-content h1")).toHaveText("Black Friday & Cyber Monday 2026");
  const stages = page.getByRole("navigation", { name: "Campaign workspace stages" });
  await stages.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.locator(".lab-content")).toContainText("VIP Early Access · WhatsApp Drop");

  // Content journey.
  await page.goto(NORMAL_DEMO + "/growth/content");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  const contentNav = page.locator(".lab-content-nav");
  await contentNav.getByRole("tab", { name: "All content", exact: true }).click();
  await expect(page.locator(".lab-content")).toContainText("A little ritual for warmer mornings");
  await page.getByRole("button", { name: "Create content" }).click();
  await expect(page.locator(".lab-content")).toContainText("Choose a format");
  await page.getByRole("button", { name: /Social post/ }).click();
  await expect(page.getByRole("region", { name: "Content composer" })).toBeVisible();
  await expect(page.getByLabel("Caption", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Back/ }).click();
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");

  // Inbox journey.
  await page.goto(NORMAL_DEMO + "/growth/inbox");
  await expect(page.locator(".lab-content h1")).toContainText("Inbox");
  const inbox = page.locator(".lab-content");
  const conversation = inbox.locator(".lab-conversation", { hasText: "Thandi Mokoena" }).first();
  await expect(conversation).toBeVisible();
  await conversation.locator(".lab-conversation-main").click();
  await expect(inbox.locator(".lab-thread-name")).toHaveText("Thandi Mokoena");
  const reply = "Thanks Thandi, we'll confirm your booking shortly.";
  await inbox.getByLabel("Reply message").fill(reply);
  await inbox.getByRole("button", { name: "Send message" }).click();
  await expect(inbox.locator(".lab-thread-body")).toContainText(reply);

  // Settings appearance controls use the shared AppearanceSettings surface and persist across reload.
  await page.evaluate(() => {
    window.localStorage.setItem("kasitek-lab-accent", "amber");
    window.localStorage.setItem("kasitek-lab-glass", "40");
    window.localStorage.setItem("kasitek-lab-page-transparency", "20");
    window.localStorage.setItem("kasitek-lab-gap", "16");
    window.localStorage.setItem("kasitek-lab-radius", "14");
    document.documentElement.dataset.labAccent = "amber";
    document.documentElement.setAttribute("data-reduce-motion", "");
    document.documentElement.style.setProperty("--lab-accent-override", "#fbbf24");
    document.documentElement.style.setProperty("--lab-glass-strength", "40");
  });
  await page.goto(NORMAL_DEMO + "/growth/workspace/settings");
  await expect(page.locator(".lab-content h1")).toHaveText("Settings");
  await page.getByRole("tab", { name: "Appearance" }).click();
  await expect(page).toHaveURL(/\/growth\/workspace\/settings\?section=appearance/);

  // Legacy keys and DOM overrides are retired on load.
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-accent");
  await expect(page.locator("html")).not.toHaveAttribute("data-reduce-motion");
  const legacyState = await page.evaluate(() => ({
    accent: window.localStorage.getItem("kasitek-lab-accent"),
    glass: window.localStorage.getItem("kasitek-lab-glass"),
    transparency: window.localStorage.getItem("kasitek-lab-page-transparency"),
    gap: window.localStorage.getItem("kasitek-lab-gap"),
    radius: window.localStorage.getItem("kasitek-lab-radius"),
    accentOverride: document.documentElement.style.getPropertyValue("--lab-accent-override"),
    glassStrength: document.documentElement.style.getPropertyValue("--lab-glass-strength"),
  }));
  expect(legacyState).toEqual({
    accent: null,
    glass: null,
    transparency: null,
    gap: null,
    radius: null,
    accentOverride: "",
    glassStrength: "",
  });

  const colourMode = page.getByRole("group", { name: "Colour mode" });
  await colourMode.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "ripple");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-theme")))
    .toBe("dark");

  const readAccentColors = () =>
    page.evaluate(() => {
      const probe = (selector: string) => {
        const host = document.querySelector<HTMLElement>(selector);
        if (!host) throw new Error(`Missing ${selector}`);
        const el = document.createElement("span");
        el.style.color = "var(--kt-accent)";
        el.style.position = "absolute";
        el.style.visibility = "hidden";
        host.appendChild(el);
        const color = getComputedStyle(el).color;
        el.remove();
        return color;
      };
      return {
        provider: probe(".kt-design[data-dashboard-root]:not([data-shared-design-portal-root])"),
        portal: probe("[data-shared-design-portal-root]"),
      };
    });

  const rippleDarkAccent = await readAccentColors();
  await page.getByRole("group", { name: "Accent" }).getByRole("button", { name: "Nexus", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-accent", "nexus");
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-accent");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-accent")))
    .toBe("nexus");
  const nexusDarkAccent = await readAccentColors();
  expect(nexusDarkAccent.portal).toBe(nexusDarkAccent.provider);
  expect(nexusDarkAccent.provider).not.toBe(rippleDarkAccent.provider);

  await page.getByRole("group", { name: "Density" }).getByRole("button", { name: "Compact", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-density")))
    .toBe("compact");

  const textSizes = page.getByRole("group", { name: "Text size" });
  const interfaceSizeGroup = textSizes.getByRole("group", { name: "Interface" });
  const initialUiSize = Number.parseInt(
    (await interfaceSizeGroup.locator("output").textContent()) ?? "",
    10,
  );
  await interfaceSizeGroup.getByRole("button", { name: "Increase interface size" }).click();
  await expect(interfaceSizeGroup.locator("output")).toHaveText(`${initialUiSize + 1} px`);
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-ui-size")))
    .toBe(String(initialUiSize + 1));

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "nexus");
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect(page.locator("html")).not.toHaveAttribute("data-lab-accent");
  await expect(
    page.getByRole("group", { name: "Interface" }).locator("output"),
  ).toHaveText(`${initialUiSize + 1} px`);
  expect((await readAccentColors()).provider).toBe(nexusDarkAccent.provider);

  await page.getByRole("button", { name: "Reset to defaults", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute("data-accent", "ripple");
  await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
  await expect(
    page.getByRole("group", { name: "Interface" }).locator("output"),
  ).toHaveText(`${initialUiSize} px`);
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("kasitek-dashboard-accent")))
    .toBeNull();

  // Product switch into Agency client review.
  await page.getByRole("button", { name: "Switch product, current Ripple" }).click();
  await page.getByRole("menuitem", { name: /Vessel/ }).click();
  await page.waitForURL(NORMAL_DEMO + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");

  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/content?view=reviews");
  await expect(page.locator(".lab-content h1")).toHaveText("Content Studio");
  await expect(page.locator(".lab-content")).toContainText("Reviews ·");
  const reviewRow = page
    .locator(".editorial-row", { hasText: "VIP Early Access · WhatsApp Drop" })
    .first();
  await expect(reviewRow).toBeVisible();
  await reviewRow.getByRole("button", { name: /VIP Early Access · WhatsApp Drop/ }).click();
  await expect(page.locator(".lab-content")).toContainText(
    "VIP Early Access · WhatsApp Drop · Version v3",
  );
  await page.locator(".lab-content").getByRole("button", { name: "Approve", exact: true }).click();
  const approveDialog = page.getByRole("alertdialog");
  await expect(approveDialog).toContainText("Approve exact version?");
  await approveDialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".lab-content")).toContainText("Approved");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = window.localStorage.getItem("kasitek-lab:marketing:agency:harbor");
        if (!raw) return null;
        const data = JSON.parse(raw) as {
          deliverables: Array<{ id: string; status: string }>;
        };
        return data.deliverables.find((item) => item.id === "del_bf_vip_wa")?.status ?? null;
      }),
    )
    .toBe("needs_review");

  expect(requests.external).toEqual([]);
  expect(requests.api).toEqual([]);
});

test("Growth onboarding presents two direct choices without internal step labels", async ({ page }) => {
  await signInSeeded(page);
  await page.goto(NORMAL_DEMO + "/growth/onboarding?new=1");
  const personal = page.getByRole("button", { name: "For myself", exact: true });
  const organization = page.getByRole("button", { name: "For an organization" });
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(personal).toBeVisible();
    await expect(organization).toBeVisible();
    await expect(page.getByText(/^(choice|welcome,.*)$/i)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await organization.click();
  await expect(page.getByLabel("Organization name")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await personal.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Display name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Simulate failure" })).toHaveCount(0);
});
