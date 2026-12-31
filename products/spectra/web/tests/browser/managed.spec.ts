import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { apiJson, artifactPath, shot } from "./artifacts";
import { signIn } from "./auth";
import { startDirectFixture } from "./direct-fixture";
import { pairFixture } from "./direct-pairing";
import { readSharedOptions, selectSharedOption } from "./shared-controls";

interface ManagedContext {
  workspaceId: string;
  accountId: string;
  suiteId: string;
  suiteName: string;
  goodTargetId: string;
  brokenTargetId: string;
}

async function saveDownload(download: Download, filename: string): Promise<string> {
  const target = artifactPath(filename);
  await download.saveAs(target);
  return target;
}

async function managedContext(page: Page): Promise<ManagedContext> {
  const session = await apiJson<{ workspaces: Array<{ id: string; name: string }>; account: { id: string } }>(page, "/api/session");
  const workspace = session.body.workspaces[0]!;
  let suites = await apiJson<{ suites: Array<{ id: string; name: string }> }>(page, `/api/workspaces/${workspace.id}/suites`);
  if (suites.body.suites.length === 0) {
    const createdSuite = await apiJson<{ suite: { id: string; name: string } }>(page, `/api/workspaces/${workspace.id}/suites`, {
      method: "POST",
      body: {
        name: "Sample: support replies",
        description: "Test starter suite for browser verification.",
        cases: [
          { id: "greeting", title: "Greets the customer", input: "Say hello to a customer.", expected: "Hello! How can I help?", grader: { type: "equals", ignoreCase: true } },
          { id: "refund-window", title: "States the refund window", input: "What is your refund window?", expected: "Refunds are available within 30 days.", grader: { type: "contains", value: "30 days", ignoreCase: true } },
          { id: "support-hours", title: "States support hours", input: "When are you open?", expected: "We are open Monday to Friday.", grader: { type: "contains", value: "Monday to Friday", ignoreCase: true } },
        ],
      },
    });
    expect(createdSuite.status).toBe(201);
    suites = { status: 200, body: { suites: [createdSuite.body.suite] } } as typeof suites;
  }
  let targets = await apiJson<{ targets: Array<{ id: string; name: string; config?: { variant?: string } }> }>(
    page,
    `/api/workspaces/${workspace.id}/targets`,
  );
  if (targets.body.targets.length === 0) {
    const goodResponses = {
      "Say hello to a customer.": "Hello! How can I help?",
      "What is your refund window?": "Refunds are available within 30 days.",
      "When are you open?": "We are open Monday to Friday.",
    };
    const brokenResponses = {
      ...goodResponses,
      "What is your refund window?": "Refunds are available within 14 days.",
    };
    const goodCreated = await apiJson<{ target: { id: string; name: string; config?: { variant?: string } } }>(
      page,
      `/api/workspaces/${workspace.id}/targets`,
      { method: "POST", body: { name: "Sample agent (good)", kind: "fixture", config: { variant: "good", responses: goodResponses } } },
    );
    const brokenCreated = await apiJson<{ target: { id: string; name: string; config?: { variant?: string } } }>(
      page,
      `/api/workspaces/${workspace.id}/targets`,
      { method: "POST", body: { name: "Sample agent (broken variant)", kind: "fixture", config: { variant: "broken", responses: brokenResponses } } },
    );
    expect(goodCreated.status).toBe(201);
    expect(brokenCreated.status).toBe(201);
    targets = { status: 200, body: { targets: [goodCreated.body.target, brokenCreated.body.target] } } as typeof targets;
  }
  const good = targets.body.targets.find((target) => target.config?.variant === "good")!;
  const broken = targets.body.targets.find((target) => target.config?.variant === "broken")!;
  return {
    workspaceId: workspace.id,
    accountId: session.body.account.id,
    suiteId: suites.body.suites[0]!.id,
    suiteName: suites.body.suites[0]!.name,
    goodTargetId: good.id,
    brokenTargetId: broken.id,
  };
}

async function waitForExecution(page: Page, workspaceId: string, planId: string): Promise<Record<string, any>> {
  await expect
    .poll(
      async () => {
        const response = await apiJson<{ executions: Array<Record<string, any>> }>(
          page,
          `/api/workspaces/${workspaceId}/plan-executions?plan=${encodeURIComponent(planId)}`,
        );
        return response.body.executions?.[0]?.status ?? "missing";
      },
      { timeout: 45_000, intervals: [500, 750, 1000, 1500] },
    )
    .toMatch(/^(completed|failed|cancelled)$/);
  const response = await apiJson<{ executions: Array<Record<string, any>> }>(
    page,
    `/api/workspaces/${workspaceId}/plan-executions?plan=${encodeURIComponent(planId)}`,
  );
  return response.body.executions[0]!;
}

test("managed UI completes profile, plan, baseline, regression, triage, capture, library, runner journey", async ({ page }) => {
  const stamp = Date.now();
  const email = `managed.browser.${stamp}@example.com`;
  const profileId = `browser-support-${stamp}`;

  await test.step("sign in, search palette, deep-link reload", async () => {
    await signIn(page, email, "Managed Browser");
    await page.waitForURL("**/overview");
    await page.getByText(/Managed workspace ·/).waitFor();
    await managedContext(page);
    await shot(page, "managed-01-overview");

    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Search Spectra" });
    await palette.waitFor();
    await palette.getByLabel("Search pages, profiles, plans, suites, targets, datasets, connections and regressions").fill("Regression plans");
    await palette.getByRole("option", { name: /Regression plans/ }).first().click();
    await page.waitForURL("**/plans");
    await page.reload();
    await page.getByRole("heading", { name: "Regression plans", exact: true }).waitFor();

    await page.keyboard.press("Control+k");
    const resourcePalette = page.getByRole("dialog", { name: "Search Spectra" });
    await resourcePalette.waitFor();
    await resourcePalette.getByLabel("Search pages, profiles, plans, suites, targets, datasets, connections and regressions").fill("Sample: support replies");
    await resourcePalette.getByRole("option", { name: /Sample: support replies.*Suite/ }).first().click();
    await page.waitForURL(/\/suites\/[0-9a-f-]+$/);
    await page.getByRole("heading", { name: /Sample: support replies/, level: 1 }).waitFor();
  });

  const context = await managedContext(page);
  expect(context.suiteName).toContain("Sample");
  const goodTargetName = "Sample agent (good)";
  const brokenTargetName = "Sample agent (broken variant)";

  await test.step("managed suites: validate, publish revision, history, revert and stale edit conflict", async () => {
    await page.getByRole("link", { name: "Suites", exact: true }).click();
    await page.waitForURL("**/suites");
    await page.getByRole("heading", { name: "Suites", level: 1, exact: true }).waitFor();
    await page.getByText(context.suiteName).first().waitFor();
    await shot(page, "managed-01a-suites-list");
    await page.getByRole("link", { name: new RegExp(context.suiteName) }).click();
    await page.waitForURL(new RegExp(`/suites/${context.suiteId}$`));
    await page.getByRole("heading", { name: new RegExp(context.suiteName), level: 1 }).waitFor();
    await page.getByRole("button", { name: "Validate", exact: true }).click();
    await page.getByText("Validation passed · 3 planned trials").waitFor();
    await shot(page, "managed-01b-suite-validated");

    await page.getByLabel("Description", { exact: true }).fill("Managed browser suite revision");
    await page.getByRole("button", { name: "Publish revision" }).click();
    const publishDialog = page.getByRole("alertdialog", { name: "Publish suite revision?" });
    await publishDialog.waitFor();
    await publishDialog.getByRole("button", { name: "Publish revision" }).click();
    await page.getByText("Suite published at version 2.").waitFor();
    await page.getByRole("heading", { name: /v2/ }).waitFor();
    await page.getByText("Revision history").waitFor();
    const historyBefore = page.locator("section.panel", { hasText: "Revision history" });
    expect(await historyBefore.locator("li").count()).toBe(2);

    const v1Row = page.locator("section.panel", { hasText: "Revision history" }).locator("li", { hasText: "v1" }).last();
    await v1Row.getByRole("button", { name: "Restore this revision" }).click();
    const revertDialog = page.getByRole("alertdialog", { name: "Restore this revision?" });
    await revertDialog.waitFor();
    await revertDialog.getByRole("button", { name: "Restore revision" }).click();
    await page.getByText(/Restored revision v1\./).waitFor();
    await page.getByRole("heading", { name: /v3/ }).waitFor();
    const historyAfter = page.locator("section.panel", { hasText: "Revision history" });
    expect(await historyAfter.locator("li").count()).toBe(3);
    expect(await historyAfter.innerText()).toContain("restored from v1");
    await shot(page, "managed-01c-suite-reverted");

    const current = await apiJson<{ suite: { version: number; cases: unknown[] } }>(
      page,
      `/api/workspaces/${context.workspaceId}/suites/${context.suiteId}`,
    );
    expect(current.body.suite.version).toBe(3);
    const serverEdit = await apiJson(page, `/api/workspaces/${context.workspaceId}/suites/${context.suiteId}`, {
      method: "PUT",
      body: { expectedVersion: 3, description: "Edited by another tab", cases: current.body.suite.cases },
    });
    expect(serverEdit.status).toBe(200);
    await page.getByLabel("Description", { exact: true }).fill("Stale browser edit");
    await page.getByRole("button", { name: "Publish revision" }).click();
    const staleDialog = page.getByRole("alertdialog", { name: "Publish suite revision?" });
    await staleDialog.waitFor();
    await staleDialog.getByRole("button", { name: "Publish revision" }).click();
    await page.getByText(/Suite changed since it was loaded/).waitFor();
    await shot(page, "managed-01d-suite-stale-edit");
    await page.getByRole("button", { name: "Reload latest revision" }).click();
    await page.getByRole("heading", { name: /v4/ }).waitFor();
    await expect(page.getByLabel("Description", { exact: true })).toHaveValue("Edited by another tab");
    const afterAudit = await apiJson<{ events: Array<{ action: string }> }>(page, `/api/workspaces/${context.workspaceId}/audit?limit=50`);
    expect(afterAudit.body.events.some((event) => event.action === "suite.reverted")).toBe(true);
    expect(afterAudit.body.events.some((event) => event.action === "suite.updated")).toBe(true);
  });

  await test.step("managed targets: create HTTP JSON target, test, use-in-run and persist", async () => {
    const echoServer = createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ reply: "Hello! How can I help?" }));
    });
    await new Promise<void>((resolve) => echoServer.listen(0, "127.0.0.1", () => resolve()));
    const address = echoServer.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      await page.getByRole("link", { name: "Targets", exact: true }).click();
      await page.waitForURL("**/targets");
      await page.getByRole("heading", { name: "Targets", level: 1, exact: true }).waitFor();
      await page.getByRole("link", { name: "New target" }).click();
      await page.waitForURL("**/targets/new");
      await page.getByRole("heading", { name: "Connect an HTTP agent" }).waitFor();
      await page.getByLabel("Name", { exact: true }).fill("Browser HTTP target");
      await expect(page.getByRole("option", { name: /Deterministic fixture/ })).toHaveCount(0);
      await page.getByLabel("Endpoint URL").fill(`http://127.0.0.1:${port}/respond`);
      await page.getByLabel("Reply output path").fill("reply");
      await page.getByRole("button", { name: "Create target" }).click();
      await page.waitForURL(/\/targets\/[0-9a-f-]+$/);
      await page.getByRole("heading", { name: "Browser HTTP target" }).waitFor();
      await page.getByRole("button", { name: "Test target" }).click();
      await page.getByText("Reply received").waitFor();
      await page.getByText(/Latency \d+ ms/).waitFor();
      await shot(page, "managed-01e-target-authored");
      await page.getByRole("link", { name: "Use in job", exact: true }).click();
      await page.waitForURL("**/runs?target=*");
      const runDialog = page.getByRole("dialog", { name: "New job" });
      await runDialog.waitFor();
      await expect(runDialog.getByLabel("Run target")).toContainText("Browser HTTP target");
      await runDialog.getByText(/Ready: 3 planned trial\(s\)/).waitFor();
      await shot(page, "managed-01f-run-target-preselected");
      await runDialog.getByRole("button", { name: "Close" }).click();
      await page.getByRole("link", { name: "Suites", exact: true }).click();
      await page.waitForURL("**/suites");
    } finally {
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
    }
  });

  await test.step("agent profile create, validate, publish, diff, dirty guard, link, export, duplicate, archive", async () => {
    await page.getByRole("link", { name: "Agent profiles" }).click();
    await page.waitForURL("**/profiles");
    await page.getByRole("button", { name: "New profile" }).click();
    const dialog = page.getByRole("dialog", { name: "New agent profile" });
    await dialog.getByLabel("Profile ID (optional)").fill(profileId);
    await dialog
      .getByLabel("Profile draft (managed schema)")
      .fill(
        JSON.stringify(
          {
            name: "Browser support agent",
            description: "Managed browser journey profile",
            instructions: "Answer support questions using policy.",
            model: { model: "openrouter/free" },
          },
          null,
          2,
        ),
      );
    await expect(dialog.getByLabel("Publish immediately")).toBeChecked();
    await dialog.getByRole("button", { name: "Create profile" }).click();
    await page.waitForURL(new RegExp(`/profiles/${profileId}$`));
    await page.getByRole("heading", { name: "Browser support agent" }).waitFor();

    await page.getByRole("button", { name: "Validate", exact: true }).click();
    await page.getByText("Draft validation passed.").waitFor();

    const editor = page.getByLabel("Profile draft (managed schema)");
    await editor.fill(
      JSON.stringify(
        {
          name: "Browser support agent",
          description: "Managed browser journey profile",
          instructions: "Answer support questions using policy. Be concise.",
          model: { model: "openrouter/free" },
        },
        null,
        2,
      ),
    );
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByText("Draft saved.").waitFor();
    await page.getByLabel("Publish note (optional)").fill("Clarified instructions");
    await page.getByRole("button", { name: "Publish revision" }).click();
    await page.getByText("Published an immutable revision.").waitFor();
    await page.getByText("published r2").waitFor();

    await page.getByRole("button", { name: "Diff", exact: true }).first().click();
    const diffDialog = page.getByRole("dialog", { name: /Diff r\d+ → current editor/ });
    await diffDialog.waitFor();
    await diffDialog.getByRole("button", { name: "Close" }).click();

    // Unsaved editor changes must trigger the application ConfirmDialog on navigation.
    await editor.fill(
      JSON.stringify(
        {
          name: "Browser support agent",
          description: "Unsaved browser edit",
          instructions: "This must not be saved.",
          model: { model: "openrouter/free" },
        },
        null,
        2,
      ),
    );
    await page.getByRole("link", { name: "Regression plans" }).click();
    const discardNav = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
    await discardNav.waitFor();
    await discardNav.getByRole("button", { name: "Cancel" }).click();
    expect(page.url()).toContain(`/profiles/${profileId}`);
    await page.getByRole("button", { name: "Reset local edits" }).click();

    await page.getByLabel("Suite ID").fill(context.suiteId);
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await page.getByText("Suite linked.").waitFor();
    await page.locator(".chip-row .chip", { hasText: context.suiteId }).waitFor();

    const [exportDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export", exact: true }).click(),
    ]);
    const exportPath = await saveDownload(exportDownload, "managed-profile-export.json");
    expect(readFileSync(exportPath, "utf8").length).toBeGreaterThan(20);

    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    const duplicateDialog = page.getByRole("dialog", { name: "Duplicate profile" });
    await duplicateDialog.getByLabel("New profile ID").fill(`${profileId}-copy`);
    await duplicateDialog.getByRole("button", { name: "Duplicate", exact: true }).click();
    await page.waitForURL(new RegExp(`/profiles/${profileId}-copy$`));
    await page.getByRole("heading", { name: /Browser support agent/ }).waitFor();
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    const archiveDialog = page.getByRole("alertdialog", { name: "Archive profile?" });
    await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
    await page.getByText("Profile archived.").waitFor();
    await page.getByRole("button", { name: "Unarchive", exact: true }).click();
    await page.getByText("Profile restored.").waitFor();
    await shot(page, "managed-02-profile-duplicate");

    await page.goto(`/profiles/${profileId}`);
    await page.reload();
    await page.getByRole("heading", { name: "Browser support agent" }).waitFor();
    await page.getByText("published r2").waitFor();
    await shot(page, "managed-03-profile-revisions");
  });

  await test.step("regression plan from preset, preview, launch and baseline promotion", async () => {
    await page.getByRole("link", { name: "Regression plans" }).click();
    await page.waitForURL("**/plans");
    const planId = `browser-plan-${stamp}`;
    await page.getByRole("button", { name: "New plan" }).click();
    const dialog = page.getByRole("dialog", { name: "New regression plan" });
    await dialog.getByLabel("Plan ID (optional)").fill(planId);
    await dialog.getByLabel("Name", { exact: true }).fill("Browser regression plan");
    await dialog.getByLabel("Description").fill("Managed browser journey plan");
    await dialog.getByLabel("Profile ID (optional)").fill(profileId);
    await dialog.getByLabel("Profile revision (agent-change plans)").fill("2");
    await dialog.getByLabel("Suite IDs (comma-separated)").fill(context.suiteId);
    await dialog.getByLabel("Target ID (optional)").fill(context.goodTargetId);
    await dialog.getByRole("button", { name: "Create plan" }).click();
    await page.waitForURL(new RegExp(`/plans/${planId}$`));
    await page.getByRole("heading", { name: "Browser regression plan" }).waitFor();
    const builder = page.getByTestId("plan-builder");
    await builder.getByLabel("Plan max regressed").fill("1");
    await builder.getByLabel("Plan max trials").fill("40");
    await selectSharedOption(builder, "Plan baseline mode", { label: "No baseline", exact: true });
    const builderJson = JSON.parse(await page.getByLabel("Plan definition JSON").inputValue()) as Record<string, any>;
    expect(builderJson.thresholds.maxRegressed).toBe(1);
    expect(builderJson.trialBudget.maxTrials).toBe(40);
    expect(builderJson.baselineMode).toBe("none");
    await page.getByRole("button", { name: "Reset local edits" }).click();
    const resetJson = JSON.parse(await page.getByLabel("Plan definition JSON").inputValue()) as Record<string, any>;
    expect(resetJson.baselineMode).toBe("active");
    expect(resetJson.trialBudget.maxTrials).toBe(25);
    await builder.getByLabel("Plan max trials").fill("40");
    await page.getByRole("button", { name: "Save plan revision" }).click();
    const saveBuilderDialog = page.getByRole("alertdialog", { name: "Save plan revision?" });
    await saveBuilderDialog.waitFor();
    await saveBuilderDialog.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Plan revision saved.").waitFor();
    await page.locator(".version-badge", { hasText: "r2" }).first().waitFor();

    await page.getByRole("button", { name: "Preview saved revision" }).click();
    await page.getByText("Plan is valid and ready to run.").waitFor();
    await page.getByRole("button", { name: "Launch plan job" }).click();
    await page.getByText("Plan job queued.").waitFor();
    const execution = await waitForExecution(page, context.workspaceId, planId);
    expect(execution.status).toBe("completed");
    expect(execution.verdict).toBe("missing_baseline");
    expect(Array.isArray(execution.runIds) && execution.runIds.length > 0).toBe(true);
    const runId = String(execution.runIds[0]);

    const executionDialog = page.getByRole("dialog", { name: new RegExp(`Plan job ${String(execution.id)}`) });
    if (await executionDialog.isVisible().catch(() => false)) {
      await executionDialog.getByRole("button", { name: "Close" }).click();
    }
    await page.reload();
    await page.getByText(String(execution.id).slice(0, 10)).first().waitFor();
    await shot(page, "managed-04-plan-executions");

    await page.goto(`/runs/${runId}`);
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
    await page.locator(".run-progress").getByText("3/3", { exact: true }).waitFor();
    await page.locator(".run-progress").getByText("Running", { exact: true }).waitFor();
    await page.locator(".run-progress").getByText("Queued", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Job actions" }).click();
    await page.getByRole("menuitem", { name: "Promote to baseline" }).click();
    const promoteDialog = page.getByRole("dialog", { name: "Promote job to baseline?" });
    await promoteDialog.waitFor();
    await promoteDialog.getByLabel("Baseline label").fill("browser good baseline");
    await promoteDialog.getByRole("button", { name: "Promote to baseline" }).click();
    await page.getByText("Baseline saved: browser good baseline").waitFor();
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.getByText("Active baseline for this suite: browser good baseline").waitFor();
    await page.reload();
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.getByText("Active baseline for this suite: browser good baseline").waitFor();
    await shot(page, "managed-05-baseline-promoted");

    await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
    await page.waitForURL("**/profiles");
    await selectSharedOption(page, "Plan filter", new RegExp(`\\(${planId}\\)`));
    await selectSharedOption(page, "Suite filter", new RegExp(`\\(${context.suiteId}\\)`));
    await selectSharedOption(page, "Baseline filter", { label: "Active", exact: true });
    await page.locator(".data-table tbody tr", { hasText: "Browser support agent" }).waitFor();
    await selectSharedOption(page, "Baseline filter", { label: "Missing", exact: true });
    await expect.poll(async () => page.locator(".data-table tbody tr", { hasText: "Browser support agent" }).count()).toBe(0);
    await selectSharedOption(page, "Baseline filter", { label: "Any baseline", exact: true });
    await selectSharedOption(page, "Plan filter", { label: "Any plan", exact: true });
    await selectSharedOption(page, "Suite filter", { label: "Any suite", exact: true });
  });

  let brokenRunId = "";
  await test.step("rerun broken variant, compare regression, evidence artifact export", async () => {
    // Reopen the baseline run and rerun the same suite against the broken variant.
    await page.getByRole("link", { name: "Jobs", exact: true }).click();
    await page.waitForURL("**/runs");
    await page.getByRole("heading", { name: "Jobs", level: 1, exact: true }).waitFor();
    await page.getByRole("button", { name: "New job" }).click();
    const runDialog = page.getByRole("dialog", { name: "New job" });
    await runDialog.waitFor();
    await runDialog.getByRole("tab", { name: /Regression plan/ }).waitFor();
    await runDialog.getByRole("tab", { name: "Quick job" }).click();
    await expect(runDialog.getByLabel("Concurrency", { exact: true })).toHaveValue("4");
    await runDialog.getByRole("button", { name: "Close" }).click();
    await page.locator(".data-table tbody tr a").first().click();
    await page.waitForURL(/\/runs\/[0-9a-f-]+$/);
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Rerun" }).click();
    const rerunDialog = page.getByRole("dialog", { name: "Rerun suite" });
    await rerunDialog.waitFor();
    await expect(rerunDialog.getByLabel("Concurrency", { exact: true })).toHaveValue("4");
    await rerunDialog.getByLabel("Concurrency", { exact: true }).fill("2");
    await selectSharedOption(rerunDialog, "Rerun target", { label: brokenTargetName, exact: true });
    const previousUrl = page.url();
    await rerunDialog.getByRole("button", { name: "Rerun with selected target" }).click();
    await page.waitForURL((url) => /\/runs\/[0-9a-f-]+$/.test(url.pathname) && url.toString() !== previousUrl, { timeout: 20_000 });
    brokenRunId = page.url().split("/").pop()!;
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Rerun" }).click();
    const preservedRerunDialog = page.getByRole("dialog", { name: "Rerun suite" });
    await expect(preservedRerunDialog.getByLabel("Concurrency", { exact: true })).toHaveValue("2");
    await preservedRerunDialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("Completed with failures: 1 of 3 task(s) did not pass.").waitFor();
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.locator(".compare-case.cmp-regressed").waitFor({ timeout: 20_000 });
    await expect(page.locator(".compare-case.cmp-regressed")).toHaveCount(1);
    const comparisonText = await page.locator(".compare-case.cmp-regressed").innerText();
    expect(comparisonText).toContain("States the refund window");
    expect(comparisonText).toContain("Refunds are available within 14 days.");
    await page.getByText("1 regressed").first().waitFor();
    const [compareDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export comparison JSON" }).click(),
    ]);
    const comparePath = await saveDownload(compareDownload, "managed-compare-export.json");
    const compareExport = JSON.parse(readFileSync(comparePath, "utf8")) as { compatible: boolean; summary: { regressed: number } };
    expect(compareExport.compatible).toBe(true);
    expect(compareExport.summary.regressed).toBe(1);
    await page.getByRole("tab", { name: /Evidence & CI/ }).click();
    await page.getByText("Retention & privacy").waitFor();
    await page.getByText("Copy CI command").waitFor();
    await page.getByRole("button", { name: "Preview evidence report" }).click();
    const evidencePreviewDialog = page.getByRole("dialog", { name: "Evidence report preview" });
    await evidencePreviewDialog.waitFor();
    await evidencePreviewDialog.getByText(/spectra.evidence.v1 · immutable/).waitFor();
    await evidencePreviewDialog.getByText(/private object\(s\) with SHA-256 checksums/).waitFor();
    await evidencePreviewDialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await shot(page, "managed-06-regression-compare");

    const [evidenceDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download evidence" }).click(),
    ]);
    const evidencePath = await saveDownload(evidenceDownload, "managed-fixed-evidence-v1.json");
    const evidence = JSON.parse(readFileSync(evidencePath, "utf8")) as { schemaVersion: string; run: { status: string; passedCases: number }; trials: unknown[] };
    expect(evidence.schemaVersion).toBe("spectra.evidence.v1");
    expect(evidence.run.status).toBe("completed");
    expect(evidence.run.passedCases).toBe(2);
    expect(evidence.trials).toHaveLength(3);

    await page.getByRole("button", { name: "Store evidence artifact" }).click();
    await page.getByText(/Evidence stored privately \(sha256/).waitFor();
    const artifactRow = page.locator(".artifact-row").first();
    await artifactRow.waitFor();
    const [artifactDownload] = await Promise.all([
      page.waitForEvent("download"),
      artifactRow.getByRole("button", { name: "Download" }).click(),
    ]);
    const artifactPath = await saveDownload(artifactDownload, "managed-evidence-artifact.json");
    expect(JSON.parse(readFileSync(artifactPath, "utf8")).schemaVersion).toBe("spectra.evidence.v1");

    await page.reload();
    await page.getByText("Completed with failures: 1 of 3 task(s) did not pass.").waitFor();
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.locator(".compare-case.cmp-regressed").waitFor();
    await page.getByRole("tab", { name: /Evidence & CI/ }).click();
    await page.locator(".artifact-row").first().waitFor();
    await shot(page, "managed-07-run-reloaded");
  });

  await test.step("triage sync, assign, confirm, note, waive with history and unchanged result", async () => {
    const before = await apiJson<{ run: { passedCases: number; status: string }; trials: Array<{ caseId: string; status: string; canonical?: { trialFingerprint?: string } }> }>(
      page,
      `/api/workspaces/${context.workspaceId}/runs/${brokenRunId}`,
    );
    const beforeTrials = before.body.trials.map((trial) => [trial.caseId, trial.status, trial.canonical?.trialFingerprint]);
    expect(before.body.run.passedCases).toBe(2);

    await page.getByRole("link", { name: "Regressions & triage" }).click();
    await page.waitForURL("**/triage");
    await page.getByRole("button", { name: "Sync from job" }).click();
    await page.getByLabel("Job ID").fill(brokenRunId);
    await page.getByRole("button", { name: "Sync regressions" }).click();
    await page.getByText("Regressions synced from job.").waitFor();
    const row = page.locator(".data-table tbody tr").first();
    await row.waitFor();
    await row.getByRole("link").first().click();
    await page.waitForURL(/\/triage\/[^/]+$/);
    await page.getByRole("heading", { name: "Record a transition" }).waitFor();

    const transition = async (action: string, extras: { assignee?: string; reason?: string; note?: string }) => {
      await selectSharedOption(page, "Action", { label: action, exact: true });
      if (extras.assignee !== undefined) await page.getByLabel("Assignee / owner ID").fill(extras.assignee);
      if (extras.reason !== undefined) await page.locator("label.field", { hasText: /^Reason/ }).locator("textarea").fill(extras.reason);
      if (extras.note !== undefined) await page.getByLabel("Note (optional)").fill(extras.note);
      await page.getByRole("button", { name: "Apply transition" }).click();
      await page.getByText(/Transition ".+" recorded\./).waitFor();
    };

    await transition("Assign owner", { assignee: context.accountId });
    await page.getByText(context.accountId).first().waitFor();
    await transition("Confirm regression", {});
    await page.locator(".status-pill", { hasText: "confirmed" }).first().waitFor();
    await transition("Add note", { note: "Reproduced in browser rehearsal" });
    await page.getByText("Reproduced in browser rehearsal").first().waitFor();
    await selectSharedOption(page, "Action", { label: "Waive (reason required)", exact: true });
    await expect(page.getByRole("button", { name: "Apply transition" })).toBeDisabled();
    await transition("Waive (reason required)", { reason: "Accepted known regression in browser rehearsal" });
    await page.getByText("This regression has a recorded waiver.").waitFor();
    await page.getByText("Accepted known regression in browser rehearsal").first().waitFor();
    const historyText = await page.locator(".data-table").last().innerText();
    expect(historyText).toMatch(/assign/i);
    expect(historyText).toMatch(/confirm/i);
    expect(historyText).toMatch(/note/i);
    expect(historyText).toMatch(/waive/i);
    await page.reload();
    await page.getByText("This regression has a recorded waiver.").waitFor();
    await shot(page, "managed-08-triage-history");

    const after = await apiJson<{ run: { passedCases: number; status: string }; trials: Array<{ caseId: string; status: string; canonical?: { trialFingerprint?: string } }> }>(
      page,
      `/api/workspaces/${context.workspaceId}/runs/${brokenRunId}`,
    );
    const afterTrials = after.body.trials.map((trial) => [trial.caseId, trial.status, trial.canonical?.trialFingerprint]);
    expect(after.body.run.passedCases).toBe(before.body.run.passedCases);
    expect(after.body.run.status).toBe(before.body.run.status);
    expect(afterTrials).toEqual(beforeTrials);

    await page.goto(`/runs/${brokenRunId}`);
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.getByRole("heading", { name: "Linked regressions" }).waitFor();
    await expect(page.locator(".evidence-regressions")).toContainText("States the refund window");
    await expect(page.locator(".evidence-regressions")).toContainText("waived");
  });

  await test.step("capture redacted failing trial, draft/publish with confirmation, rerun captured case", async () => {
    await page.getByRole("link", { name: "Captures & evidence" }).click();
    await page.waitForURL("**/captures");
    await page.getByLabel("Job ID").fill(brokenRunId);
    await page.getByLabel("Task ID").fill("refund-window");
    await page.getByRole("button", { name: "Preview capture" }).click();
    await page.getByText(/Redactions applied|No redactions were applied/).waitFor();
    await page.getByText("Refunds are available within 14 days.").first().waitFor();
    await shot(page, "managed-09-capture-preview");
    await page.getByRole("button", { name: "Create capture record" }).click();
    const captureDialog = page.getByRole("dialog", { name: /Capture / });
    await captureDialog.waitFor();
    const caseId = `captured-refund-${stamp}`;
    await captureDialog.getByLabel("Destination suite ID").fill(context.suiteId);
    await captureDialog.getByLabel("New task ID (optional)").fill(caseId);
    await captureDialog.getByRole("button", { name: "Create draft task" }).click();
    await captureDialog.getByRole("button", { name: "Publish to suite…" }).waitFor();
    await captureDialog.getByRole("button", { name: "Publish to suite…" }).click();
    const publishDialog = page.getByRole("alertdialog", { name: "Publish captured task to suite?" });
    await publishDialog.waitFor();
    await publishDialog.getByRole("button", { name: "Publish task" }).click();
    await captureDialog.getByRole("heading", { name: "Published task" }).waitFor();
    await captureDialog.getByRole("button", { name: "Rerun captured task" }).click();
    await captureDialog.getByText(/Rerun queued as/).waitFor();
    await shot(page, "managed-10-capture-published");
    await captureDialog.getByRole("button", { name: "Close" }).click();
    await page.reload();
    const captureRow = page.locator(".data-table tbody tr", { hasText: "refund-window" }).first();
    await captureRow.waitFor();
    await captureRow.getByText("published").waitFor();
  });

  await test.step("library dataset revision, grader qualification, target trust check", async () => {
    await page.getByRole("link", { name: "Library" }).click();
    await page.waitForURL("**/library");
    await page.getByLabel("Dataset name").fill("browser-support-dataset");
    await page.getByLabel("Version", { exact: true }).fill("1");
    await page.getByLabel("Dataset content").fill(
      [
        '{"id":"order-status","input":"Where is my order?","expected":"Look up the order status"}',
        '{"id":"refund-policy","input":"What is the refund window?","expected":"Within 30 days"}',
      ].join("\n"),
    );
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await page.getByText(/Preview valid: 2 rows/).waitFor();
    await page.getByRole("button", { name: "Publish revision" }).click();
    await page.getByText("Dataset revision published.").waitFor();
    await page.getByText("browser-support-dataset").first().waitFor();
    const datasetRow = page.locator(".data-table tbody tr", { hasText: "browser-support-dataset" }).first();
    await datasetRow.waitFor();
    await datasetRow.getByRole("button", { name: "Pin" }).click();
    const pinDialog = page.getByRole("alertdialog", { name: "Pin dataset revision?" });
    await pinDialog.getByRole("button", { name: "Pin", exact: true }).click();
    await page.getByText("Dataset pinned.").waitFor();
    const [datasetDownload] = await Promise.all([
      page.waitForEvent("download"),
      datasetRow.getByRole("button", { name: "Download" }).click(),
    ]);
    await saveDownload(datasetDownload, "managed-dataset.jsonl");
    await shot(page, "managed-11-library-datasets");

    await page.getByRole("tab", { name: /Graders/ }).click();
    await page.getByRole("button", { name: "New grader" }).click();
    const graderDialog = page.getByRole("dialog", { name: "New grader" });
    await graderDialog.getByLabel("Name", { exact: true }).fill("Refund 30 days");
    await selectSharedOption(graderDialog, "Type", { label: "contains", exact: true });
    await graderDialog.getByLabel("Description").fill("Checks the refund window text");
    await graderDialog.getByLabel("Value").fill("30 days");
    await graderDialog
      .getByLabel("Qualification samples (JSON array)")
      .fill(JSON.stringify([{ actual: "Refund within 30 days", expected: "30 days", shouldPass: true }]));
    await graderDialog.getByRole("button", { name: "Create grader" }).click();
    await page.getByText("Grader created.").waitFor();
    const graderRow = page.locator(".data-table tbody tr", { hasText: "Refund 30 days" });
    await graderRow.waitFor();
    await graderRow.getByRole("button", { name: "Qualify", exact: true }).click();
    const qualifyDialog = page.getByRole("dialog", { name: /Qualify Refund 30 days/ });
    await qualifyDialog.getByRole("button", { name: "Qualify grader" }).click();
    await page.getByText("Grader qualified.").waitFor();
    await graderRow.locator(".status-pill", { hasText: "qualified" }).waitFor();
    await shot(page, "managed-12-library-graders");

    await page.getByRole("tab", { name: "Targets & trust" }).click();
    await page.getByRole("button", { name: "Trust check" }).first().click();
    await page.getByText(/checked /).first().waitFor();
    await shot(page, "managed-13-library-trust");
  });

  await test.step("connections distinguish server, targets, agent OAuth, providers, runners and integrations", async () => {
    await page.getByRole("link", { name: "Connections & runners" }).click();
    await page.waitForURL("**/connections");
    await page.getByRole("heading", { name: "Spectra server" }).waitFor();
    await page.getByRole("heading", { name: "Agent targets", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Agent servers & OAuth" }).waitFor();
    await page.getByRole("heading", { name: "Connect with OAuth" }).waitFor();
    await page.getByRole("heading", { name: "Private runners", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Tools, MCP & web search" }).waitFor();
    await page.getByRole("heading", { name: "Tools", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Web search", exact: true }).waitFor();
    await page.getByRole("heading", { name: "MCP connections", exact: true }).waitFor();

    await page.getByRole("button", { name: "Add provider" }).click();
    const providerDialog = page.getByRole("dialog", { name: "Add provider connection" });
    await providerDialog.getByLabel("Connection ID (optional)").fill("browser-local-provider");
    await providerDialog.getByLabel("Name", { exact: true }).fill("Browser local provider");
    await selectSharedOption(providerDialog, "Preset", /Local development endpoint/);
    await providerDialog.getByLabel("Base URL").fill("http://127.0.0.1:4180");
    await selectSharedOption(providerDialog, "Auth mode", /None \(local\/development endpoint\)/);
    await providerDialog.getByRole("button", { name: "Save provider" }).click();
    await page.getByText("Provider connection saved.").waitFor();
    const providerRow = page.locator(".data-table tbody tr", { hasText: "Browser local provider" });
    await providerRow.waitFor();
    await providerRow.getByRole("button", { name: "Test", exact: true }).click();
    await expect.poll(async () => (await providerRow.innerText()).includes("last test"), { timeout: 15_000 }).toBe(true);

    await page.getByRole("button", { name: "New private runner" }).click();
    const runnerDialog = page.getByRole("dialog", { name: "New private runner" });
    await runnerDialog.getByLabel("Runner ID (optional)").fill("browser-runner");
    await runnerDialog.getByLabel("Name (optional)").fill("Browser CI runner");
    await runnerDialog.getByRole("button", { name: "Create runner & pairing token" }).click();
    const pairDialog = page.getByRole("dialog", { name: "Pair private runner" });
    await pairDialog.waitFor();
    await pairDialog.getByText("Server ID").waitFor();
    await pairDialog.getByText("pairing token").first().waitFor();
    await shot(page, "managed-14-runner-pairing");
    await pairDialog.getByRole("button", { name: "Done" }).click();
    const runnerRow = page.locator(".data-table tbody tr", { hasText: "browser-runner" });
    await runnerRow.waitFor();
    await runnerRow.getByRole("button", { name: "Pairing token" }).click();
    const reissueDialog = page.getByRole("dialog", { name: "Pair private runner" });
    await reissueDialog.getByRole("button", { name: "Done" }).click();
    await runnerRow.getByRole("button", { name: "Revoke" }).click();
    const revokeDialog = page.getByRole("dialog", { name: "Revoke Browser CI runner" });
    await revokeDialog.getByLabel("Reason (optional)").fill("Browser rehearsal completed");
    await revokeDialog.getByRole("button", { name: "Revoke runner" }).click();
    await page.getByText("Runner revoked.").waitFor();
    await runnerRow.getByText(/revoked /).waitFor();
    await shot(page, "managed-15-connections");
  });

  await test.step("baselines page rollback requires a reason, audits the change and keeps history", async () => {
    const history = await apiJson<{ active: { id: string; label: string } }>(
      page,
      `/api/workspaces/${context.workspaceId}/suites/${context.suiteId}/baselines/history`,
    );
    const goodBaselineId = history.body.active.id;
    expect(history.body.active.label).toBe("browser good baseline");
    const promoted = await apiJson(page, `/api/workspaces/${context.workspaceId}/suites/${context.suiteId}/baselines`, {
      method: "POST",
      body: { runId: brokenRunId, label: "browser broken baseline", expectedActiveId: goodBaselineId },
    });
    expect(promoted.status).toBe(201);

    await page.getByRole("link", { name: "Baselines", exact: true }).click();
    await page.waitForURL("**/baselines");
    await page.getByRole("heading", { name: "Baselines", level: 1 }).waitFor();
    await page.locator(".baseline-active").getByText("browser broken baseline").waitFor();
    const goodRow = page.locator(".simple-list li", { hasText: "browser good baseline" }).first();
    await goodRow.getByRole("button", { name: "Roll back to this baseline" }).click();
    const rollbackDialog = page.getByRole("dialog", { name: "Roll back baseline?" });
    await rollbackDialog.waitFor();
    await expect(rollbackDialog.getByRole("button", { name: "Roll back baseline" })).toBeDisabled();
    await rollbackDialog.getByLabel("Rollback reason").fill("Broken variant regressed a known case");
    await rollbackDialog.getByRole("button", { name: "Roll back baseline" }).click();
    await page.getByText(/Rolled back .*browser good baseline.*Prior evidence was preserved/).waitFor();
    await page.locator(".baseline-active").getByText("browser good baseline").waitFor();
    const auditText = await page.locator(".baseline-audit").first().innerText();
    expect(auditText).toContain("Broken variant regressed a known case");
    await shot(page, "managed-15a-baseline-rollback");
    await page.getByLabel("Resolve job ID for Sample: support replies").fill(brokenRunId);
    await page.getByRole("button", { name: "Resolve baseline" }).click();
    await page.getByText("Resolution: resolved").waitFor();
    await expect(page.getByRole("button", { name: "Approve job as baseline" })).toBeVisible();

    await page.goto(`/runs/${brokenRunId}`);
    await page.getByRole("tab", { name: /Compare & regressions/ }).click();
    await page.getByLabel("Compare baseline job").waitFor();
    expect((await readSharedOptions(page, "Compare baseline job")).length).toBeGreaterThan(1);

    const disposable = await apiJson<{ run: { id: string } }>(page, `/api/workspaces/${context.workspaceId}/runs`, {
      method: "POST",
      body: { suiteId: context.suiteId, targetId: context.goodTargetId, idempotencyKey: `browser-delete-${stamp}` },
    });
    expect([200, 201]).toContain(disposable.status);
    const disposableRunId = disposable.body.run.id;
    await expect
      .poll(
        async () => {
          const response = await apiJson<{ run: { status: string } }>(
            page,
            `/api/workspaces/${context.workspaceId}/runs/${disposableRunId}`,
          );
          return response.body.run.status;
        },
        { timeout: 30_000, intervals: [400, 700, 1000] },
      )
      .toBe("completed");
    await page.goto(`/runs/${disposableRunId}`);
    await page.getByRole("button", { name: "Job actions" }).click();
    await page.getByRole("menuitem", { name: "Delete job" }).click();
    const deleteDialog = page.getByRole("alertdialog", { name: "Delete this job?" });
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Delete job" }).click();
    await page.waitForURL("**/runs");
    const deleteAudit = await apiJson<{ events: Array<{ action: string; targetId: string }> }>(
      page,
      `/api/workspaces/${context.workspaceId}/audit?limit=100`,
    );
    expect(deleteAudit.body.events.some((event) => event.action === "run.deleted" && event.targetId === disposableRunId)).toBe(true);
  });

  await test.step("settings/audit has recorded workflow activity", async () => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.waitForURL("**/settings");
    await page.getByRole("tab", { name: "Audit" }).click();
    await page.getByRole("heading", { name: "Audit events", exact: true }).waitFor();
    await page.locator(".data-table tbody tr").first().waitFor();
    const audit = await page.locator(".data-table").innerText();
    expect(audit).toMatch(/run|profile|plan|baseline|regression|capture|connection|runner/i);
    await shot(page, "managed-16-audit", ".data-table");
  });
});

test("managed UI enforces viewer read-only permissions and surfaces server rejection", async ({ browser }) => {
  const ownerContext = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const viewerContext = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const owner = await ownerContext.newPage();
  const viewer = await viewerContext.newPage();
  try {
    const stamp = Date.now();
    const ownerEmail = `viewer-owner.${stamp}@example.com`;
    const viewerEmail = `viewer-member.${stamp}@example.com`;
    await signIn(owner, ownerEmail, "Owner Browser");
    await owner.waitForURL("**/overview");
    await owner.goto("/settings");
    await owner.getByRole("tab", { name: "Members & invitations" }).click();
    await owner.getByLabel("Email").fill(viewerEmail);
    await selectSharedOption(owner.locator("section.panel", { hasText: "Invite a teammate" }), "Role", { label: "viewer", exact: true });
    await owner.getByRole("button", { name: "Create invitation" }).click();
    await owner.getByText(`Invitation created for ${viewerEmail}`).waitFor();
    const token = await owner.locator(".invite-result .copy-field code").first().innerText();
    expect(token.length).toBeGreaterThan(10);

    const returnTo = `/settings?invite=${encodeURIComponent(token)}&tab=members`;
    await signIn(viewer, viewerEmail, "Viewer Browser", returnTo);
    await viewer.waitForURL("**/settings?invite=*");
    await viewer.getByLabel("Invitation token").waitFor();
    await viewer.getByRole("button", { name: "Accept invitation" }).click();
    await viewer.waitForURL("**/overview");
    await viewer.locator(".workspace-meta").getByText("viewer", { exact: true }).waitFor();
    await expect(viewer.getByRole("button", { name: "New job", exact: true })).toBeDisabled();
    await shot(viewer, "managed-viewer-01-overview");

    await viewer.getByRole("link", { name: "Agent profiles" }).click();
    await viewer.waitForURL("**/profiles");
    await viewer.getByText(/You are signed in as/).waitFor();
    await expect(viewer.getByRole("button", { name: "New profile" })).toHaveCount(0);
    await expect(viewer.getByRole("button", { name: "Import", exact: true })).toHaveCount(0);
    await shot(viewer, "managed-viewer-02-profiles");

    await viewer.getByRole("link", { name: "Regression plans" }).click();
    await viewer.waitForURL("**/plans");
    await expect(viewer.getByRole("button", { name: "New plan" })).toHaveCount(0);

    await viewer.getByRole("link", { name: "Connections & runners" }).click();
    await viewer.waitForURL("**/connections");
    await expect(viewer.getByRole("button", { name: "Add provider" })).toHaveCount(0);
    await expect(viewer.getByRole("button", { name: "New private runner" })).toHaveCount(0);

    const bypass = await viewer.evaluate(async () => {
      const session = await fetch("/api/session").then((response) => response.json());
      const workspace = session.workspaces.find((item: { role: string }) => item.role === "viewer");
      const suites = await fetch(`/api/workspaces/${workspace.id}/suites`).then((response) => response.json());
      const targets = await fetch(`/api/workspaces/${workspace.id}/targets`).then((response) => response.json());
      if (!suites.suites?.[0] || !targets.targets?.[0]) {
        return { status: -1, role: workspace.role, body: { suites, targets } };
      }
      const attempt = await fetch(`/api/workspaces/${workspace.id}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          suiteId: suites.suites[0].id,
          targetId: targets.targets[0].id,
          idempotencyKey: `viewer-bypass-${Date.now()}`,
        }),
      });
      return { status: attempt.status, role: workspace.role, body: await attempt.json() };
    });
    expect(bypass.role).toBe("viewer");
    expect(bypass.status).toBe(403);
    await shot(viewer, "managed-viewer-03-forbidden-connection");
  } finally {
    await ownerContext.close();
    await viewerContext.close();
  }
});

test("managed UI connects agent servers with API key and OAuth, lists provider models and configures tools, web search and MCP", async ({ page, context }) => {
  let origin = "";
  const stub = createServer((request, response) => {
    const url = new URL(request.url ?? "/", origin || "http://127.0.0.1");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      const send = (status: number, payload?: unknown, headers: Record<string, string> = {}) => {
        response.writeHead(status, { "content-type": "application/json", ...headers });
        response.end(payload === undefined ? "" : JSON.stringify(payload));
      };
      const auth = request.headers.authorization ?? "";
      const authorized = auth === "Bearer agent-api-key" || auth === "Bearer oauth-agent-token";
      if (url.pathname === "/health") return send(200, { ok: true });
      if (url.pathname === "/v1/auth/me") {
        if (!authorized) return send(401, { error: "unauthorized" });
        return send(200, { tenantId: "browser-tenant", principalId: "browser-principal", role: "admin" });
      }
      if (url.pathname === "/v1/agents") {
        if (!authorized) return send(401, { error: "unauthorized" });
        return send(200, { agents: [{ id: "browser-agent", name: "Browser Agent" }] });
      }
      if (url.pathname === "/models") {
        return send(200, { data: [{ id: "model-alpha" }, { id: "model-beta" }] });
      }
      if (url.pathname === "/ui/oauth/authorize") {
        const redirect = url.searchParams.get("redirect_uri") ?? "";
        const state = url.searchParams.get("state") ?? "";
        const target = new URL(redirect);
        target.searchParams.set("code", "browser-oauth-code");
        target.searchParams.set("state", state);
        response.writeHead(302, { location: target.toString() });
        response.end();
        return;
      }
      if (url.pathname === "/oauth/token" && request.method === "POST") {
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          parsed = {};
        }
        if (typeof parsed.code_verifier !== "string" || !parsed.code_verifier) return send(400, { error: "missing verifier" });
        return send(200, { access_token: "oauth-agent-token", token_type: "Bearer", expires_in: 3600, scope: "agents:read" });
      }
      if (url.pathname === "/web/tavily/search") {
        if (request.headers.authorization !== "Bearer tvly-browser-key") return send(401, { error: "bad web search key" });
        return send(200, { results: [{ title: "Kasitek" }] });
      }
      if (url.pathname === "/mcp" || url.pathname === "/mcp-oauth") {
        if (url.pathname === "/mcp-oauth" && !auth) {
          response.writeHead(401, {
            "content-type": "application/json",
            "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp-oauth", scope="mcp:read"`,
          });
          response.end(JSON.stringify({ error: "auth required" }));
          return;
        }
        const body = JSON.parse(raw || "{}") as { id?: number; method?: string };
        if (body.method === "initialize") return send(200, { jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2024-11-05" } }, { "mcp-session-id": "browser-mcp-session" });
        if (body.method === "tools/list") return send(200, { jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "echo" }, { name: "search" }] } });
        return send(202, {});
      }
      if (url.pathname === "/.well-known/oauth-protected-resource/mcp-oauth") {
        return send(200, { resource: `${origin}/mcp-oauth`, authorization_servers: [origin], scopes_supported: ["mcp:read"] });
      }
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return send(200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          scopes_supported: ["mcp:read"],
        });
      }
      if (url.pathname === "/register" && request.method === "POST") return send(201, { client_id: "browser-mcp-client" });
      if (url.pathname === "/authorize") {
        const redirect = url.searchParams.get("redirect_uri") ?? "";
        const state = url.searchParams.get("state") ?? "";
        const target = new URL(redirect);
        target.searchParams.set("code", "browser-mcp-code");
        target.searchParams.set("state", state);
        response.writeHead(302, { location: target.toString() });
        response.end();
        return;
      }
      if (url.pathname === "/token" && request.method === "POST") {
        return send(200, { access_token: "mcp-browser-token", refresh_token: "mcp-browser-refresh", token_type: "Bearer", expires_in: 3600 });
      }
      return send(404, { error: "not found" });
    });
  });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const address = stub.address();
  if (!address || typeof address === "string") throw new Error("integration stub did not bind");
  origin = `http://127.0.0.1:${address.port}`;

  try {
    const stamp = Date.now();
    await test.step("sign in, create provider and load live models", async () => {
      await signIn(page, `integrations.browser.${stamp}@example.com`, "Integrations Browser");
      await page.waitForURL("**/overview");
      await page.getByRole("link", { name: "Connections & runners" }).click();
      await page.waitForURL("**/connections");
      await page.getByRole("heading", { name: "Agent servers & OAuth" }).waitFor();
      await page.getByRole("heading", { name: "Tools, MCP & web search" }).waitFor();

      await page.getByRole("button", { name: "Add provider" }).click();
      const providerDialog = page.getByRole("dialog", { name: "Add provider connection" });
      await providerDialog.getByLabel("Connection ID (optional)").fill("browser-stub-provider");
      await providerDialog.getByLabel("Name", { exact: true }).fill("Browser stub provider");
      await selectSharedOption(providerDialog, "Preset", /OpenAI-compatible endpoint/);
      await providerDialog.getByLabel("Base URL").fill(origin);
      await selectSharedOption(providerDialog, "Auth mode", /None \(local\/development endpoint\)/);
      await providerDialog.getByRole("button", { name: "Save provider" }).click();
      await page.getByText("Provider connection saved.").waitFor();
      const providerRow = page.locator(".data-table tbody tr", { hasText: "Browser stub provider" });
      await providerRow.waitFor();
      await providerRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await providerRow.innerText()).includes("last test ok"), { timeout: 15_000 }).toBe(true);
      await providerRow.getByRole("button", { name: "Models", exact: true }).click();
      await expect.poll(async () => (await providerRow.innerText()).includes("models (2): model-alpha, model-beta"), { timeout: 15_000 }).toBe(true);
    });

    await test.step("connect hosted agent servers with API key and real PKCE OAuth", async () => {
      await page.getByRole("button", { name: "Add agent server", exact: true }).click();
      const addDialog = page.getByRole("dialog", { name: "Add agent server" });
      await addDialog.getByLabel("Base URL").fill(origin);
      await addDialog.getByLabel("API key").fill("agent-api-key");
      await addDialog.getByLabel("Label (optional)").fill("Browser API agent");
      await addDialog.getByRole("button", { name: "Connect agent server" }).click();
      await page.getByText("Connected agent server and discovered agents.").waitFor();
      const apiRow = page.locator(".revision-row", { hasText: "Browser API agent" });
      await apiRow.waitFor();
      await apiRow.getByRole("button", { name: "Health" }).click();
      await apiRow.locator("summary", { hasText: "Health result" }).waitFor();
      await apiRow.getByRole("button", { name: "Agents" }).click();
      await apiRow.getByText(/Agents \(1\): Browser Agent/).waitFor();

      const oauthSection = page.locator("section.panel", { hasText: "Connect with OAuth" }).first();
      await oauthSection.getByLabel("Agent server base URL").fill(origin);
      await oauthSection.getByLabel("Label (optional)").fill("Browser OAuth agent");
      await oauthSection.getByRole("button", { name: "Start OAuth" }).click();
      const authLink = oauthSection.getByRole("link", { name: /\/ui\/oauth\/authorize/ });
      await authLink.waitFor();
      const href = await authLink.getAttribute("href");
      expect(href).toBeTruthy();
      const popup = await context.newPage();
      await popup.goto(href!);
      await popup.getByRole("heading", { name: "Spectra" }).waitFor();
      await popup.getByText(/Connected — you can close this window/).waitFor();
      await popup.close();
      await page.locator(".revision-row", { hasText: "Browser OAuth agent" }).waitFor({ timeout: 20_000 });
      const bodyText = await page.locator("body").innerText();
      expect(bodyText).not.toContain("oauth-agent-token");
      expect(bodyText).not.toContain("agent-api-key");
    });

    await test.step("create a tool with encrypted credentials and run web search and MCP settings", async () => {
      const toolsSection = page.locator("section.panel", { hasText: "Tool definitions and credential placeholders" });
      await toolsSection.getByRole("button", { name: "New tool" }).click();
      const toolDialog = page.getByRole("dialog", { name: "New tool config" });
      await toolDialog.getByLabel("Tool name").fill("browser_tool");
      await selectSharedOption(toolDialog, "Kind", { label: "http", exact: true });
      await toolDialog.getByLabel("Description").fill("Browser integration tool");
      await toolDialog.getByLabel("URL").fill("https://tools.example.test/search");
      await toolDialog.getByLabel("Config template JSON").fill('{"authorization":"Bearer {{credentials.apiKey}}"}');
      await toolDialog.getByLabel(/Credentials JSON/).fill('{"apiKey":"tool-browser-secret"}');
      await toolDialog.getByRole("button", { name: "Create tool" }).click();
      await page.getByText("Tool config created.").waitFor();
      const toolRow = page.locator(".data-table tbody tr", { hasText: "browser_tool" });
      await toolRow.waitFor();
      expect(await toolRow.innerText()).toContain("••••cret");
      expect(await page.locator("body").innerText()).not.toContain("tool-browser-secret");

      const webSection = page.locator("section.panel", { hasText: "Provider search keys are encrypted" });
      const tavilyRow = webSection.locator(".data-table tbody tr", { hasText: "Tavily" });
      await tavilyRow.getByRole("button", { name: "Configure" }).click();
      const webDialog = page.getByRole("dialog", { name: "Configure Tavily" });
      await webDialog.getByLabel(/API key/).fill("tvly-browser-key");
      await webDialog.getByLabel(/Base URL/).fill(`${origin}/web/tavily`);
      await webDialog.getByRole("button", { name: "Save web search" }).click();
      await page.getByText("Web search credential saved.").waitFor();
      await expect.poll(async () => (await tavilyRow.innerText()).includes("••••-key"), { timeout: 15_000 }).toBe(true);
      await tavilyRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await tavilyRow.innerText()).includes("ok · 1 result(s)"), { timeout: 15_000 }).toBe(true);

      const mcpSection = page.locator("section.panel", { hasText: "MCP server definitions and tokens" });
      await mcpSection.getByRole("button", { name: "New MCP connection" }).click();
      const mcpDialog = page.getByRole("dialog", { name: "New MCP connection" });
      await mcpDialog.getByLabel("Name", { exact: true }).fill("Browser MCP");
      await mcpDialog.getByLabel("Server URL").fill(`${origin}/mcp`);
      await mcpDialog.getByLabel("Include tools (comma-separated, optional)").fill("echo");
      await mcpDialog.getByRole("button", { name: "Create MCP connection" }).click();
      await page.getByText("MCP connection created.").waitFor();
      const mcpRow = mcpSection.locator(".data-table tbody tr", { hasText: "Browser MCP" });
      await mcpRow.waitFor();
      await mcpRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await mcpRow.innerText()).includes("ok · 2 tool(s): echo, search"), { timeout: 15_000 }).toBe(true);

      await mcpSection.getByRole("button", { name: "Connect with OAuth" }).click();
      const oauthDialog = page.getByRole("dialog", { name: "Connect MCP with OAuth" });
      await oauthDialog.getByLabel("Connection name").fill("Browser OAuth MCP");
      await oauthDialog.getByLabel("MCP server URL").fill(`${origin}/mcp-oauth`);
      await oauthDialog.getByRole("button", { name: "Start OAuth" }).click();
      const oauthNotice = mcpSection.locator(".banner", { hasText: "MCP OAuth sign-in for Browser OAuth MCP" });
      await oauthNotice.waitFor();
      const mcpAuthLink = oauthNotice.getByRole("link", { name: "Open authorization page" });
      const mcpHref = await mcpAuthLink.getAttribute("href");
      expect(mcpHref).toBeTruthy();
      const mcpPopup = await context.newPage();
      await mcpPopup.goto(mcpHref!);
      await mcpPopup.getByText(/Connected Browser OAuth MCP/).waitFor();
      await mcpPopup.close();
      await mcpSection.getByRole("button", { name: "Refresh" }).click();
      const oauthMcpRow = mcpSection.locator(".data-table tbody tr", { hasText: "Browser OAuth MCP" });
      await oauthMcpRow.waitFor();
      await expect.poll(async () => (await oauthMcpRow.innerText()).includes("••••oken"), { timeout: 15_000 }).toBe(true);
      await oauthMcpRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await oauthMcpRow.innerText()).includes("ok · 2 tool(s): echo, search"), { timeout: 15_000 }).toBe(true);
      expect(await page.locator("body").innerText()).not.toContain("mcp-browser-token");
      await page.getByRole("heading", { name: "Tools, MCP & web search" }).scrollIntoViewIfNeeded();
      await shot(page, "managed-17-integrations");
    });
  } finally {
    await new Promise<void>((resolve) => stub.close(() => resolve()));
  }
});

test("managed run stream reconnects from the last event cursor without duplicate events or trials", async ({ page }) => {
  const stamp = Date.now();
  await signIn(page, `stream.browser.${stamp}@example.com`, "Stream Browser");
  await page.waitForURL("**/overview");
  const context = await managedContext(page);
  const created = await apiJson<{ run: { id: string } }>(page, `/api/workspaces/${context.workspaceId}/runs`, {
    method: "POST",
    body: { suiteId: context.suiteId, targetId: context.goodTargetId, idempotencyKey: `stream-${stamp}` },
  });
  expect([201, 202]).toContain(created.status);
  const runId = created.body.run.id;
  await expect
    .poll(
      async () => {
        const detail = await apiJson<{ run: { status: string } }>(page, `/api/workspaces/${context.workspaceId}/runs/${runId}`);
        return detail.body.run?.status;
      },
      { timeout: 30_000, intervals: [250, 500, 1000] },
    )
    .toBe("completed");
  const eventList = (await apiJson<{ events: Array<Record<string, unknown>> }>(
    page,
    `/api/workspaces/${context.workspaceId}/runs/${runId}/events`,
  )).body.events;
  expect(eventList.length).toBeGreaterThan(1);
  const firstEvent = eventList[0]!;
  const streamCursors: number[] = [];
  let injectedDrop = false;
  await page.route(`**/api/workspaces/${context.workspaceId}/runs/${runId}/stream*`, async (route) => {
    const url = new URL(route.request().url());
    streamCursors.push(Number(url.searchParams.get("after") ?? "0"));
    if (!injectedDrop) {
      injectedDrop = true;
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: { "cache-control": "no-store" },
        body: `id: ${String(firstEvent.seq)}\nevent: ${String(firstEvent.type)}\ndata: ${JSON.stringify(firstEvent)}\n\n`,
      });
      return;
    }
    await route.continue();
  });
  await page.goto(`/runs/${runId}`);
  await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
  await page.getByTestId("run-stream-status").waitFor();
  await page.getByText(/resumed after event/).waitFor({ timeout: 20_000 });
  await expect.poll(async () => streamCursors.length, { timeout: 20_000 }).toBeGreaterThan(1);
  await page.getByTestId("run-stream-status").getByText("stream ended").waitFor({ timeout: 20_000 });
  await expect
    .poll(
      async () => {
        const seqs = await page.locator(".event-list li").evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute("data-event-seq"))));
        return seqs.length === eventList.length && new Set(seqs).size === seqs.length;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const trialIds = await page.locator(".trial-table tbody tr[data-trial-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-trial-id")));
  expect(trialIds.length).toBe(3);
  expect(new Set(trialIds).size).toBe(3);
  expect(streamCursors[0]).toBe(0);
  expect(streamCursors.some((after) => after === Number(firstEvent.seq))).toBe(true);
  await shot(page, "managed-16-stream-reconnect");
});

test("AccountMenu guards dirty edits on navigation and sign out while direct mode keeps Disconnect guard", async ({ page }) => {
  const stamp = Date.now();
  await signIn(page, `account.menu.${stamp}@example.com`, "Account Menu Browser");
  await page.waitForURL("**/overview");
  const context = await managedContext(page);

  await test.step("AccountMenu guards Account navigation and Sign out when a suite has unsaved edits", async () => {
    await page.goto(`/suites/${context.suiteId}`);
    const nameInput = page.getByLabel("Suite name");
    await nameInput.waitFor();
    const originalName = await nameInput.inputValue();
    await nameInput.fill(`${originalName} (unsaved)`);

    await page.getByRole("button", { name: /^Account menu:/ }).click();
    const menu = page.getByRole("menu", { name: "Account menu" });
    await menu.waitFor();
    await menu.getByRole("menuitem", { name: "Account" }).click();

    const navGuard = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
    await navGuard.waitFor();
    await navGuard.getByRole("button", { name: "Cancel" }).click();
    expect(page.url()).toContain(`/suites/${context.suiteId}`);
    expect(await nameInput.inputValue()).toBe(`${originalName} (unsaved)`);

    await page.getByRole("button", { name: /^Account menu:/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    const logoutGuard = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
    await logoutGuard.waitFor();
    await logoutGuard.getByRole("button", { name: "Cancel" }).click();
    expect(page.url()).toContain(`/suites/${context.suiteId}`);
    expect(await nameInput.inputValue()).toBe(`${originalName} (unsaved)`);

    await page.getByRole("button", { name: /^Account menu:/ }).click();
    await page.getByRole("menuitem", { name: "Account" }).click();
    const confirmAccount = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
    await confirmAccount.waitFor();
    await confirmAccount.getByRole("button", { name: "Discard and leave" }).click();
    await page.waitForURL(/\/settings\?tab=account/);
    await page.getByRole("heading", { name: "Account" }).waitFor();
  });

  await test.step("mobile Sheet AccountMenu navigates to Appearance and closes the Sheet", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/overview");
    await page.getByRole("button", { name: "Open navigation" }).click();
    const navSheet = page.getByRole("dialog", { name: "Navigation" });
    await navSheet.waitFor();
    await navSheet.getByRole("button", { name: /^Account menu:/ }).click();
    const mobileMenu = page.getByRole("menu", { name: "Account menu" });
    await mobileMenu.waitFor();
    await mobileMenu.getByRole("menuitem", { name: "Appearance" }).click();
    await page.waitForURL(/\/settings\?tab=appearance/);
    await expect(navSheet).toHaveCount(0);
    await page.getByRole("heading", { name: "Appearance" }).waitFor();
    await page.setViewportSize({ width: 1360, height: 900 });
  });

  await test.step("DirectShell keeps Disconnect button with dirty guard instead of Sign out", async () => {
    const fixture = await startDirectFixture({ workspaceName: "Direct guard workspace", token: "direct-guard-token" });
    try {
      await pairFixture(page, fixture, { name: "Direct guard server", workspaceId: context.workspaceId });
      await page.waitForURL("**/direct");
      await expect(page.getByText("Workspace data stays on your server.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Disconnect", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Account menu:/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);

      await page.getByRole("link", { name: "Suites", exact: true }).click();
      await page.waitForURL("**/direct/suites");
      await page.getByRole("link", { name: /Sample: support replies/ }).click();
      await page.waitForURL("**/direct/suites/support");
      const nameInput = page.getByLabel("Suite name");
      await nameInput.waitFor();
      const originalName = await nameInput.inputValue();
      await nameInput.fill(`${originalName} (unsaved)`);

      await page.getByRole("button", { name: "Disconnect", exact: true }).click();
      const guard = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
      await guard.waitFor();
      await guard.getByRole("button", { name: "Cancel" }).click();
      expect(page.url()).toContain("/direct/suites/");
      expect(await nameInput.inputValue()).toBe(`${originalName} (unsaved)`);

      await page.getByRole("button", { name: "Disconnect", exact: true }).click();
      const confirmDisconnect = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
      await confirmDisconnect.waitFor();
      await confirmDisconnect.getByRole("button", { name: "Discard and continue" }).click();
      await page.waitForURL("**/servers");
    } finally {
      await fixture.close();
    }
  });
});
