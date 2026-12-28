import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiJson } from "./artifacts";
import { signIn } from "./auth";
import { startProfileInstallationFixture } from "./profile-installation-fixture";
import { readSharedOptions, selectSharedOption } from "./shared-controls";

type JsonRecord = Record<string, any>;

async function apiOk<T>(page: Page, url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await apiJson<T>(page, url, init);
  expect(response.status, `${init?.method ?? "GET"} ${url}`).toBeLessThan(300);
  return response.body;
}

async function gotoProfile(page: Page, profileId: string, profileName: string): Promise<void> {
  await page.goto(`/profiles/${encodeURIComponent(profileId)}`);
  await page.getByRole("heading", { name: profileName, level: 1, exact: true }).waitFor();
  await page.getByRole("heading", { name: "Revisions", exact: true }).waitFor();
}

async function expectRunEvaluationHref(
  link: Locator,
  expected: { profileId: string; revision: number; installationId: string; forbidden: string[] },
): Promise<void> {
  const href = await link.getAttribute("href");
  expect(href).toBeTruthy();
  for (const value of expected.forbidden) expect(href).not.toContain(value);
  const url = new URL(href!, "http://127.0.0.1");
  expect(url.pathname).toBe("/plans");
  expect([...url.searchParams.keys()].sort()).toEqual(["installationId", "newFromProfile", "profileRevision"]);
  expect(url.searchParams.get("newFromProfile")).toBe(expected.profileId);
  expect(url.searchParams.get("profileRevision")).toBe(String(expected.revision));
  expect(url.searchParams.get("installationId")).toBe(expected.installationId);
}

async function fillPlanDialog(
  page: Page,
  dialog: Locator,
  input: {
    profileId: string;
    profileRevision: number;
    installationId: string;
    planId: string;
    name: string;
    suiteId: string;
    targetId: string;
  },
): Promise<void> {
  await expect(dialog.getByLabel("Profile ID (optional)", { exact: true })).toHaveValue(input.profileId);
  await expect(dialog.getByLabel("Profile revision (agent-change plans)")).toHaveValue(String(input.profileRevision));
  await expect(dialog.getByLabel("Installation ID (optional)")).toHaveValue(input.installationId);
  await selectSharedOption(dialog, "Preset", /Quick smoke/);
  await dialog.getByLabel("Plan ID (optional)", { exact: true }).fill(input.planId);
  await dialog.getByLabel("Name", { exact: true }).fill(input.name);
  await dialog.getByLabel("Suite IDs (comma-separated)", { exact: true }).fill(input.suiteId);
  await dialog.getByLabel("Target ID (optional)", { exact: true }).fill(input.targetId);
  await expect(dialog.getByRole("button", { name: "Create plan" })).toBeEnabled();
}

test("profile installation browser acceptance: accounts, access, cancellation, approvals, run linkage, mobile keyboard and secrets", async ({ page }) => {
  test.setTimeout(240_000);
  const fixture = await startProfileInstallationFixture();
  const capturedResponses: Array<Promise<string>> = [];
  const browserRequests: Array<{ method: string; url: string }> = [];
  page.on("response", (response) => {
    if (!response.url().includes("/api/")) return;
    capturedResponses.push(response.text().catch(() => ""));
  });
  page.on("request", (request) => {
    browserRequests.push({ method: request.method(), url: request.url() });
  });

  try {
    const stamp = Date.now();
    const profileId = `support-profile-${stamp}`;
    const setupProfileId = `setup-profile-${stamp}`;
    const existingBefore = fixture.existingAgentState();

    await signIn(page, `profile.install.${stamp}@example.com`, "Profile Install Browser");
    await page.waitForURL("**/overview");
    const session = await apiOk<{ workspaces: Array<{ id: string }> }>(page, "/api/session");
    const workspaceId = session.workspaces[0]!.id;
    const base = `/api/workspaces/${workspaceId}`;

    const tool = await apiOk<{ tool: { id: string } }>(page, `${base}/settings/tools`, {
      method: "POST",
      body: {
        name: "doc_search",
        kind: "http",
        description: "Documentation search",
        url: "https://tools.example.test/docs",
        inputSchema: { type: "object", properties: {} },
        config: { risk: "read" },
      },
    });
    const docsToolId = tool.tool.id;

    const supportDraft = {
      name: "Support profile",
      description: "Support installation browser acceptance",
      instructions: "Answer support questions using policy and ticket lookup.",
      model: { model: "gpt-4.1-mini" },
      toolRefs: ["ticket_lookup"],
      toolConfigIds: [docsToolId],
    };
    await apiOk(page, `${base}/profiles`, {
      method: "POST",
      body: { id: profileId, draft: supportDraft },
    });
    const published = await apiOk<{ revision: { revision: number } }>(page, `${base}/profiles/${profileId}/publish`, {
      method: "POST",
      body: {},
    });
    expect(published.revision.revision).toBe(1);

    const setupDraft = {
      name: "Setup recovery profile",
      description: "Canceled setup draft recovery",
      instructions: "Answer support questions using policy and ticket lookup.",
      model: { model: "gpt-4.1-mini" },
      toolRefs: ["ticket_lookup"],
      toolConfigIds: [docsToolId],
    };
    await apiOk(page, `${base}/profiles`, {
      method: "POST",
      body: { id: setupProfileId, draft: setupDraft },
    });
    await apiOk(page, `${base}/profiles/${setupProfileId}/publish`, { method: "POST", body: {} });

    const connected = await apiOk<{ connection: { id: string } }>(page, `${base}/connections/agent-servers`, {
      method: "POST",
      body: { baseUrl: fixture.baseUrl, apiKey: fixture.token, label: "Support destination" },
    });
    const connectionId = connected.connection.id;

    const suites = await apiOk<{ suites: Array<{ id: string }> }>(page, `${base}/suites`);
    const suiteId = suites.suites[0]!.id;

    const existingTarget = await apiOk<{ target: { id: string } }>(page, `${base}/targets`, {
      method: "POST",
      body: {
        name: "Existing support agent target",
        kind: "nexus",
        config: {
          connectionId,
          agentId: "agent-existing",
          versionId: "existing-version-1",
          deploymentId: "existing-deployment-1",
        },
      },
    });

    let installation: JsonRecord;
    let installedTargetId = "";
    let planId = "";
    let initialPlanSnapshot: JsonRecord;
    let upgraded: JsonRecord;
    let rebound: JsonRecord;

    await test.step("missing access blocks installation; ambiguous accounts require explicit choice; optional docs are deliberately skipped; cancel preserves draft and focus", async () => {
      await gotoProfile(page, profileId, "Support profile");
      fixture.setDenyToolCatalog(true);
      const installButton = page.getByRole("button", { name: "Install on server", exact: true }).first();
      await installButton.click();
      let dialog = page.getByRole("dialog", { name: "Install on server" });
      await dialog.waitFor();
      await selectSharedOption(dialog, "Destination server and workspace", /Support destination/);

      const ticketRow = dialog.getByTestId("install-requirement-toolRef:ticket_lookup");
      await expect(ticketRow).toContainText("Insufficient permission");
      await expect(dialog).toContainText("Destination tool catalog is inaccessible");
      await expect(dialog.getByRole("button", { name: "Install profile" })).toBeDisabled();

      fixture.setDenyToolCatalog(false);
      await dialog.getByRole("button", { name: "Refresh", exact: true }).click();
      const ticketSelect = ticketRow.getByRole("combobox", { name: "ticket_lookup account" });
      await expect(ticketSelect).toBeVisible();
      await expect(ticketRow).toContainText("Choose account");
      const accountOptions = await readSharedOptions(ticketRow, "ticket_lookup account");
      expect(accountOptions.some((option) => option.includes("Support account") && option.includes("tool-ticket-lookup-support"))).toBe(true);
      expect(accountOptions.some((option) => option.includes("Finance account") && option.includes("tool-ticket-lookup-billing"))).toBe(true);

      await selectSharedOption(ticketRow, "ticket_lookup account", /Support account/);
      await expect(ticketRow).toContainText("Support account");
      await expect(ticketRow).toContainText("Ready");

      const docsRow = dialog.getByTestId(`install-requirement-toolConfig:${docsToolId}`);
      const skipDocs = docsRow.getByLabel("Skip optional tool");
      await expect(docsRow).toContainText("Choose account");
      await expect(skipDocs).not.toBeChecked();
      await expect(dialog.getByRole("button", { name: "Install profile" })).toBeDisabled();

      await skipDocs.click();
      await expect(docsRow).toContainText("Skipped");
      await expect(dialog.getByRole("button", { name: "Install profile" })).toBeEnabled();

      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(installButton).toBeFocused();

      await installButton.click();
      dialog = page.getByRole("dialog", { name: "Install on server" });
      await dialog.waitFor();
      await expect(dialog.getByTestId("install-requirement-toolRef:ticket_lookup")).toContainText("Support account");
      await expect(dialog.getByTestId("install-requirement-toolRef:ticket_lookup")).toContainText("tool-ticket-lookup-support");
      await expect(dialog.getByTestId(`install-requirement-toolConfig:${docsToolId}`).getByLabel("Skip optional tool")).toBeChecked();
      await expect
        .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
        .toBe(true);
    });

    await test.step("install, verify result references, run-evaluation link contract, canonical plan request and immutable snapshot", async () => {
      let dialog = page.getByRole("dialog", { name: "Install on server" });
      await expect(dialog.getByRole("button", { name: "Install profile" })).toBeEnabled();
      await dialog.getByRole("button", { name: "Install profile" }).click();
      const result = dialog.getByTestId("profile-install-result");
      await result.waitFor();
      await expect(result).toContainText("Profile installed on server.");

      const listed = await apiOk<{ installations: JsonRecord[] }>(page, `${base}/profile-installations?profileId=${encodeURIComponent(profileId)}`);
      installation = listed.installations.find((entry) => entry.profileId === profileId && entry.profileRevision === 1)!;
      expect(installation).toBeTruthy();
      expect(installation.agentId).not.toBe("agent-existing");
      expect(installation.skippedToolConfigIds).toEqual([`toolConfig:${docsToolId}`]);
      expect(installation.references.agentId).toBe(installation.agentId);
      expect(installation.references.profileRevision).toBe(1);
      expect(fixture.existingAgentState()).toEqual(existingBefore);

      const installedVersion = fixture.latestAgentVersion(installation.agentId);
      expect(installedVersion).toBeTruthy();
      expect((installedVersion!.config as JsonRecord).toolIds).toEqual(["tool-ticket-lookup-support"]);
      expect((installedVersion!.config as JsonRecord).metadata).toMatchObject({
        spectraInstallationId: installation.id,
        evalProfileId: profileId,
      });

      await expect(result).toContainText("Support destination");
      await expect(result).toContainText("tenant-support");
      await expect(result).toContainText(installation.agentId);
      await expect(result).toContainText("r1");
      const manageLink = result.getByRole("link", { name: "Manage on server" });
      await expect(manageLink).toHaveAttribute("href", `${fixture.baseUrl}/app/agents/${encodeURIComponent(installation.agentId)}`);
      await expectRunEvaluationHref(result.getByRole("link", { name: "Run evaluation" }), {
        profileId,
        revision: 1,
        installationId: installation.id,
        forbidden: [fixture.baseUrl, fixture.token, "tenant-support", connectionId],
      });

      const installedTarget = await apiOk<{ target: { id: string } }>(page, `${base}/targets`, {
        method: "POST",
        body: {
          name: "Installed support agent target",
          kind: "nexus",
          config: {
            connectionId,
            agentId: installation.agentId,
            versionId: installation.versionId,
            deploymentId: installation.deploymentId,
          },
        },
      });
      installedTargetId = installedTarget.target.id;

      const mutationsBeforePlan = fixture.mutationCounts();
      const requestIndex = browserRequests.length;
      await result.getByRole("link", { name: "Run evaluation" }).click();
      await page.waitForURL((url) => url.pathname === "/plans");
      const planDialog = page.getByRole("dialog", { name: "New regression plan" });
      await planDialog.waitFor();
      planId = `installed-plan-${stamp}`;
      await fillPlanDialog(page, planDialog, {
        profileId,
        profileRevision: 1,
        installationId: installation.id,
        planId,
        name: "Installed support plan",
        suiteId,
        targetId: installedTargetId,
      });

      const planRequestPromise = page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname === `${base}/regression-plans`,
      );
      await planDialog.getByRole("button", { name: "Create plan" }).click();
      const planRequest = await planRequestPromise;
      const planRequestText = planRequest.postData() ?? "";
      const planBody = JSON.parse(planRequestText) as JsonRecord;
      expect(planBody).toMatchObject({
        profileId,
        profileRevision: 1,
        installation: { id: installation.id },
      });
      expect(planBody.installation).toEqual({ id: installation.id });
      expect(planBody).not.toHaveProperty("installationId");
      expect(planBody).not.toHaveProperty("connectionId");
      expect(planBody).not.toHaveProperty("agentId");
      expect(planBody).not.toHaveProperty("destinationId");
      expect(planBody).not.toHaveProperty("tenantId");
      for (const secret of fixture.secrets) expect(planRequestText).not.toContain(secret);

      await page.waitForURL((url) => url.pathname === `/plans/${planId}`);
      await expect(page.getByTestId("plan-builder-installation")).toContainText(installation.id);
      const planResponse = await apiOk<{ plan: JsonRecord }>(page, `${base}/regression-plans/${planId}`);
      const plan = planResponse.plan;
      expect(plan.config.profileId).toBe(profileId);
      expect(plan.config.profileRevision).toBe(1);
      initialPlanSnapshot = plan.config.installation;
      expect(initialPlanSnapshot).toMatchObject({
        id: installation.id,
        profileId,
        profileRevision: 1,
        connectionId,
        tenantId: "tenant-support",
        agentId: installation.agentId,
        versionId: installation.versionId,
        deploymentId: installation.deploymentId,
      });
      expect(initialPlanSnapshot.destinationId).toBeTruthy();
      expect(plan.pins.installation).toMatchObject({
        id: installation.id,
        profileId,
        profileRevision: 1,
        connectionId,
        tenantId: "tenant-support",
        agentId: installation.agentId,
        versionId: installation.versionId,
        deploymentId: installation.deploymentId,
      });

      await page.getByRole("button", { name: "Preview saved revision" }).click();
      await page.getByText("Plan is valid and ready to run.").waitFor();

      expect(fixture.mutationCounts()).toEqual(mutationsBeforePlan);
      const runRequests = browserRequests.slice(requestIndex);
      const forbiddenInstallRequests = runRequests.filter((request) => {
        if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return false;
        const path = new URL(request.url).pathname;
        return path.includes("/profile-installations") || /\/profiles\/[^/]+\/installations$/.test(path);
      });
      expect(forbiddenInstallRequests).toEqual([]);
    });

    await test.step("Profiles installation row exposes supported lifecycle actions and links to the same installation", async () => {
      await gotoProfile(page, profileId, "Support profile");
      const row = page.getByTestId(`profile-installation-${installation.id}`);
      await row.waitFor();
      await expect(row).toContainText("Support destination");
      await expect(row).toContainText("revision r1");
      await expect(row).toContainText("tenant-support");
      await expect(row).toContainText(installation.agentId);
      await expect(row).toContainText(`toolConfig:${docsToolId}`);
      await expect(row.getByRole("button", { name: "Upgrade", exact: true })).toBeVisible();
      await expect(row.getByRole("button", { name: "Rebind", exact: true })).toBeVisible();
      await expect(row.getByRole("button", { name: /Uninstall/i })).toHaveCount(0);
      await expectRunEvaluationHref(row.getByRole("link", { name: "Run evaluation" }), {
        profileId,
        revision: 1,
        installationId: installation.id,
        forbidden: [fixture.baseUrl, fixture.token, "tenant-support", connectionId],
      });
    });

    await test.step("publishing an un-installed revision fails plan creation with an actionable snapshot blocker", async () => {
      await apiOk(page, `${base}/profiles/${profileId}`, {
        method: "PUT",
        body: { draft: { ...supportDraft, description: "Added documentation search requirement", toolRefs: ["ticket_lookup", "doc_search"] } },
      });
      const revision2 = await apiOk<{ revision: { revision: number } }>(page, `${base}/profiles/${profileId}/publish`, {
        method: "POST",
        body: {},
      });
      expect(revision2.revision.revision).toBe(2);

      await page.goto(
        `/plans?newFromProfile=${encodeURIComponent(profileId)}&profileRevision=2&installationId=${encodeURIComponent(installation.id)}`,
      );
      const dialog = page.getByRole("dialog", { name: "New regression plan" });
      await dialog.waitFor();
      await fillPlanDialog(page, dialog, {
        profileId,
        profileRevision: 2,
        installationId: installation.id,
        planId: `missing-snapshot-${stamp}`,
        name: "Missing deployment snapshot plan",
        suiteId,
        targetId: installedTargetId,
      });
      const responsePromise = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === `${base}/regression-plans`,
      );
      await dialog.getByRole("button", { name: "Create plan" }).click();
      const response = await responsePromise;
      expect(response.status()).toBeGreaterThanOrEqual(400);
      const errorBody = (await response.json()) as { error?: { code?: string; message?: string } };
      const errorText = `${errorBody.error?.code ?? ""} ${errorBody.error?.message ?? ""}`;
      expect(errorText).toMatch(/installation|deployment|snapshot/i);
      await expect(dialog.getByRole("alert")).toContainText(/installation|deployment|snapshot/i);
      await expect(dialog).toBeVisible();
      expect(page.url()).toContain("/plans?");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    });

    await test.step("upgrade requires fresh approval for added access and rebind switches the bound account", async () => {
      await gotoProfile(page, profileId, "Support profile");
      await expect(page.getByText("published r2").first()).toBeVisible();
      const row = page.getByTestId(`profile-installation-${installation.id}`);
      await row.waitFor();

      await row.getByRole("button", { name: "Upgrade", exact: true }).click();
      let dialog = page.getByRole("dialog", { name: "Upgrade installation" });
      await dialog.waitFor();
      const docSearchRow = dialog.getByTestId("install-requirement-toolRef:doc_search");
      const docSearchSelect = docSearchRow.getByRole("combobox", { name: "doc_search account" });
      await expect(docSearchSelect).toBeVisible();
      await selectSharedOption(docSearchRow, "doc_search account", /tool-doc-search/);
      await expect(docSearchRow).toContainText("Ready");
      await expect(docSearchRow).toContainText("tool-doc-search");
      await expect(dialog).toContainText("Permission changes");
      await expect(dialog).toContainText("Added access");
      const approveUpgrade = dialog.getByLabel("Approve added access");
      const upgradeButton = dialog.getByRole("button", { name: "Approve and upgrade" });
      await expect(approveUpgrade).not.toBeChecked();
      await expect(upgradeButton).toBeDisabled();
      await approveUpgrade.click();
      await expect(upgradeButton).toBeEnabled();
      await upgradeButton.click();

      const upgradeResult = dialog.getByTestId("profile-install-result");
      await upgradeResult.waitFor();
      await expect(upgradeResult).toContainText("Installation upgraded.");
      const upgradedList = await apiOk<{ installations: JsonRecord[] }>(page, `${base}/profile-installations?profileId=${encodeURIComponent(profileId)}`);
      upgraded = upgradedList.installations.find((entry) => entry.id === installation.id)!;
      expect(upgraded.profileRevision).toBe(2);
      expect(upgraded.agentId).toBe(installation.agentId);
      expect(upgraded.skippedToolConfigIds).toEqual([`toolConfig:${docsToolId}`]);
      expect(upgraded.versionId).not.toBe(installation.versionId);
      await expectRunEvaluationHref(upgradeResult.getByRole("link", { name: "Run evaluation" }), {
        profileId,
        revision: 2,
        installationId: installation.id,
        forbidden: [fixture.baseUrl, fixture.token, "tenant-support", connectionId],
      });
      await upgradeResult.getByRole("button", { name: "Done", exact: true }).click();
      await expect(upgradeResult).toHaveCount(0);
      await expect(row).toContainText("revision r2");
      await expectRunEvaluationHref(row.getByRole("link", { name: "Run evaluation" }), {
        profileId,
        revision: 2,
        installationId: installation.id,
        forbidden: [fixture.baseUrl, fixture.token, "tenant-support", connectionId],
      });

      await row.getByRole("button", { name: "Rebind", exact: true }).click();
      dialog = page.getByRole("dialog", { name: "Rebind installation" });
      await dialog.waitFor();
      const ticketRow = dialog.getByTestId("install-requirement-toolRef:ticket_lookup");
      await expect(ticketRow).toContainText("Support account");
      await selectSharedOption(ticketRow, "ticket_lookup account", /Finance account/);
      await expect(ticketRow).toContainText("Finance account");
      await expect(dialog).toContainText("Permission changes");
      await expect(dialog).toContainText("Support account");
      const approveRebind = dialog.getByLabel("Approve added access");
      const rebindButton = dialog.getByRole("button", { name: "Rebind installation" });
      await expect(rebindButton).toBeDisabled();
      await approveRebind.click();
      await expect(rebindButton).toBeEnabled();
      await rebindButton.click();

      const rebindResult = dialog.getByTestId("profile-install-result");
      await rebindResult.waitFor();
      await expect(rebindResult).toContainText("Installation rebound.");
      const reboundList = await apiOk<{ installations: JsonRecord[] }>(page, `${base}/profile-installations?profileId=${encodeURIComponent(profileId)}`);
      rebound = reboundList.installations.find((entry) => entry.id === installation.id)!;
      expect(rebound.profileRevision).toBe(2);
      expect(rebound.agentId).toBe(installation.agentId);
      expect(rebound.skippedToolConfigIds).toEqual([`toolConfig:${docsToolId}`]);
      expect(rebound.versionId).not.toBe(upgraded.versionId);
      expect(rebound.permissions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ requirementId: "toolRef:ticket_lookup", destinationToolId: "tool-ticket-lookup-billing" }),
        ]),
      );
      const reboundVersion = fixture.latestAgentVersion(installation.agentId);
      expect((reboundVersion!.config as JsonRecord).toolIds).toEqual(
        expect.arrayContaining(["tool-ticket-lookup-billing", "tool-doc-search"]),
      );
      expect((reboundVersion!.config as JsonRecord).toolIds).not.toContain("tool-ticket-lookup-support");
      expect(fixture.existingAgentState()).toEqual(existingBefore);
      await rebindResult.getByRole("button", { name: "Done", exact: true }).click();
      await expect(rebindResult).toHaveCount(0);
      await expect(row).toContainText("revision r2");
      await expectRunEvaluationHref(row.getByRole("link", { name: "Run evaluation" }), {
        profileId,
        revision: 2,
        installationId: installation.id,
        forbidden: [fixture.baseUrl, fixture.token, "tenant-support", connectionId],
      });
    });

    await test.step("old pinned plan keeps its immutable deployment snapshot and existing agent evaluation is unaffected", async () => {
      const planAfter = await apiOk<{ plan: JsonRecord }>(page, `${base}/regression-plans/${planId}`);
      expect(planAfter.plan.config.installation).toEqual(initialPlanSnapshot);
      expect(planAfter.plan.config.installation).toMatchObject({
        id: installation.id,
        profileId,
        profileRevision: 1,
        versionId: installation.versionId,
        deploymentId: installation.deploymentId,
      });
      expect(planAfter.plan.pins.installation).toMatchObject({
        id: installation.id,
        profileRevision: 1,
        versionId: installation.versionId,
        deploymentId: installation.deploymentId,
      });
      expect(planAfter.plan.pins.installation.versionId).not.toBe(rebound.versionId);
      expect(planAfter.plan.pins.installation.deploymentId).not.toBe(rebound.deploymentId);

      await page.goto(`/plans/${planId}`);
      await expect(page.getByTestId("plan-builder-installation")).toContainText(installation.id);
      await page.getByRole("button", { name: "Preview saved revision" }).click();
      await page.getByText("Plan is valid and ready to run.").waitFor();

      await page.goto(`/targets/${existingTarget.target.id}`);
      await page.getByRole("button", { name: "Test target" }).click();
      const targetTest = page.locator(".test-result");
      await targetTest.waitFor();
      await expect(targetTest).toContainText("Reply received");
      await expect(targetTest).toContainText("Nexus agent Existing Support Agent revision 1 is deployed and reachable");

      await page.goto("/connections");
      await page.getByRole("tab", { name: "Agents", exact: true }).click();
      const connectionRow = page.locator(".revision-row", { hasText: "Support destination" });
      await connectionRow.waitFor();
      await connectionRow.getByRole("button", { name: "Agents", exact: true }).click();
      const agentsDialog = page.getByRole("dialog", { name: "Agents — Support destination" });
      await agentsDialog.getByText("Existing Support Agent", { exact: true }).waitFor();
      await expect(agentsDialog.getByText("Read-only", { exact: true })).toBeVisible();
      await expect(agentsDialog).toContainText("Evaluate");
      await expect(agentsDialog).toContainText("ticket_lookup");
      await expect(agentsDialog).toContainText("doc_search");
      await expect(agentsDialog).toContainText("Support profile");
      await agentsDialog.getByRole("button", { name: "Close", exact: true }).last().click();
      await expect(agentsDialog).toHaveCount(0);
      expect(fixture.existingAgentState()).toEqual(existingBefore);
    });

    await test.step("canceled setup preserves draft and focus; mobile dialog layout and keyboard remain usable", async () => {
      await gotoProfile(page, setupProfileId, "Setup recovery profile");
      fixture.setToolsUnavailable(true);
      const installButton = page.getByRole("button", { name: "Install on server", exact: true }).first();
      await installButton.click();
      let dialog = page.getByRole("dialog", { name: "Install on server" });
      await dialog.waitFor();
      await selectSharedOption(dialog, "Destination server and workspace", /Support destination/);

      const docsRow = dialog.getByTestId(`install-requirement-toolConfig:${docsToolId}`);
      const skipDocs = docsRow.getByLabel("Skip optional tool");
      await expect(skipDocs).toBeVisible();
      await skipDocs.click();
      await expect(docsRow).toContainText("Skipped");
      const reconnectButton = dialog.getByRole("button", { name: "Reconnect server" });
      await expect(reconnectButton).toBeVisible();

      const popupPromise = page.context().waitForEvent("page");
      await reconnectButton.click();
      const popup = await popupPromise;
      await popup.waitForLoadState("domcontentloaded");
      await popup.getByRole("heading", { name: "Authorize setup account" }).waitFor();
      const popupHtml = await popup.content();
      for (const secret of fixture.secrets) expect(popupHtml).not.toContain(secret);
      await popup.getByRole("button", { name: "Cancel authorization" }).click();
      await expect.poll(() => popup.isClosed()).toBe(true);
      await page.bringToFront();
      await expect(dialog).toBeVisible();
      await expect(docsRow.getByLabel("Skip optional tool")).toBeChecked();
      await expect
        .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
        .toBe(true);

      fixture.setToolsUnavailable(false);
      await dialog.getByRole("button", { name: "Refresh", exact: true }).click();
      const ticketRow = dialog.getByTestId("install-requirement-toolRef:ticket_lookup");
      await expect(ticketRow.getByRole("combobox", { name: "ticket_lookup account" })).toBeVisible();
      await expect(docsRow.getByLabel("Skip optional tool")).toBeChecked();

      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(installButton).toBeFocused();

      await page.setViewportSize({ width: 390, height: 844 });
      await installButton.click();
      dialog = page.getByRole("dialog", { name: "Install on server" });
      await dialog.waitFor();
      await expect(dialog.getByTestId("install-requirement-toolRef:ticket_lookup")).toBeVisible();
      const mobileLayout = await page.evaluate(() => {
        const doc = document.documentElement;
        const modal = document.querySelector('[role="dialog"]');
        const rect = modal?.getBoundingClientRect();
        const buttons = Array.from(modal?.querySelectorAll("button") ?? []).filter((button) => {
          const bounds = button.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0;
        });
        const offscreen = buttons.filter((button) => {
          const bounds = button.getBoundingClientRect();
          return bounds.right > doc.clientWidth + 1 || bounds.left < -1;
        });
        return {
          scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
          clientWidth: doc.clientWidth,
          left: rect?.left ?? -1,
          right: rect?.right ?? Number.POSITIVE_INFINITY,
          offscreen: offscreen.length,
        };
      });
      expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.clientWidth + 1);
      expect(mobileLayout.left).toBeGreaterThanOrEqual(-1);
      expect(mobileLayout.right).toBeLessThanOrEqual(mobileLayout.clientWidth + 1);
      expect(mobileLayout.offscreen).toBe(0);

      const mobileSkipDocs = dialog.getByTestId(`install-requirement-toolConfig:${docsToolId}`).getByLabel("Skip optional tool");
      await expect(mobileSkipDocs).toBeChecked();
      await expect(mobileSkipDocs).toBeEnabled();
      await mobileSkipDocs.focus();
      await page.keyboard.press("Space");
      await expect(mobileSkipDocs).not.toBeChecked();
      await expect(mobileSkipDocs).toBeEnabled();
      await page.keyboard.press("Space");
      await expect(mobileSkipDocs).toBeChecked();
      await expect(mobileSkipDocs).toBeEnabled();
      await page.keyboard.press("Tab");
      await expect
        .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
        .toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(installButton).toBeFocused();
      await page.setViewportSize({ width: 1360, height: 900 });
    });

    await test.step("browser payloads, storage and drafts contain no destination or provider secrets", async () => {
      const responseBodies = (await Promise.all(capturedResponses)).join("\n");
      const browserState = await page.evaluate(() => {
        const local = JSON.stringify({ ...localStorage });
        const session = JSON.stringify({ ...sessionStorage });
        const drafts = Object.entries(sessionStorage)
          .filter(([key]) => key.startsWith("spectra.profile-install-draft"))
          .map(([key, value]) => ({ key, value: JSON.parse(value) as Record<string, unknown> }));
        return { local, session, cookie: document.cookie, drafts };
      });
      const pageText = await page.locator("body").innerText();
      const pageHtml = await page.content();
      for (const secret of fixture.secrets) {
        expect(responseBodies, "browser API response payloads").not.toContain(secret);
        expect(`${browserState.local}\n${browserState.session}\n${browserState.cookie}`, "browser storage").not.toContain(secret);
        expect(pageText, "browser page text").not.toContain(secret);
        expect(pageHtml, "browser page HTML").not.toContain(secret);
      }
      for (const draft of browserState.drafts) {
        expect(draft.value).not.toHaveProperty("approvedPermissions");
      }
    });
  } finally {
    await fixture.close();
  }
});
