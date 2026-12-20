import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { apiJson, artifactPath, shot } from "./artifacts";

interface ManagedContext {
  workspaceId: string;
  accountId: string;
  suiteId: string;
  suiteName: string;
  goodTargetId: string;
  brokenTargetId: string;
}

async function signIn(page: Page, email: string, name: string, returnTo = "/overview"): Promise<void> {
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue to workspace" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function saveDownload(download: Download, filename: string): Promise<string> {
  const target = artifactPath(filename);
  await download.saveAs(target);
  return target;
}

async function managedContext(page: Page): Promise<ManagedContext> {
  const session = await apiJson<{ workspaces: Array<{ id: string; name: string }>; account: { id: string } }>(page, "/api/session");
  const workspace = session.body.workspaces[0]!;
  const suites = await apiJson<{ suites: Array<{ id: string; name: string }> }>(page, `/api/workspaces/${workspace.id}/suites`);
  const targets = await apiJson<{ targets: Array<{ id: string; name: string; config?: { variant?: string } }> }>(
    page,
    `/api/workspaces/${workspace.id}/targets`,
  );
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
    await shot(page, "managed-01-overview");

    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Search Spectra" });
    await palette.waitFor();
    await palette.getByLabel("Search pages, profiles, plans, suites, targets, datasets, connections and regressions").fill("Regression plans");
    await palette.getByRole("option", { name: /Regression plans/ }).first().click();
    await page.waitForURL("**/plans");
    await page.reload();
    await page.getByRole("heading", { name: "Regression plans" }).waitFor();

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
    await page.getByRole("heading", { name: "Suites", level: 1 }).waitFor();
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
    const publishDialog = page.getByRole("dialog", { name: "Publish suite revision?" });
    await publishDialog.waitFor();
    await publishDialog.getByRole("button", { name: "Publish revision" }).click();
    await page.getByText("Suite published at version 2.").waitFor();
    await page.getByRole("heading", { name: /v2/ }).waitFor();
    await page.getByText("Revision history").waitFor();
    const historyBefore = page.locator("section.panel", { hasText: "Revision history" });
    expect(await historyBefore.locator("li").count()).toBe(2);

    const v1Row = page.locator("section.panel", { hasText: "Revision history" }).locator("li", { hasText: "v1" }).last();
    await v1Row.getByRole("button", { name: "Restore this revision" }).click();
    const revertDialog = page.getByRole("dialog", { name: "Restore this revision?" });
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
    const staleDialog = page.getByRole("dialog", { name: "Publish suite revision?" });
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

  await test.step("managed targets: create fixture, test, use-in-run and persist", async () => {
    await page.getByRole("link", { name: "Targets", exact: true }).click();
    await page.waitForURL("**/targets");
    await page.getByRole("heading", { name: "Targets", level: 1 }).waitFor();
    await page.getByRole("link", { name: "New target" }).click();
    await page.waitForURL("**/targets/new");
    await page.getByRole("heading", { name: "Connect an HTTP agent" }).waitFor();
    await page.getByLabel("Name", { exact: true }).fill("Browser fixture target");
    await page.getByLabel("Target type").selectOption("fixture");
    await page.getByLabel("Fixture variant").selectOption("good");
    await page.getByRole("button", { name: "Create target" }).click();
    await page.waitForURL(/\/targets\/[0-9a-f-]+$/);
    await page.getByRole("heading", { name: "Browser fixture target" }).waitFor();
    const createdTargetId = page.url().split("/").pop()!;
    await page.getByRole("button", { name: "Test target" }).click();
    await page.getByText("Reply received").waitFor();
    await page.getByText(/Latency \d+ ms/).waitFor();
    await shot(page, "managed-01e-target-authored");
    await page.getByRole("link", { name: "Use in run", exact: true }).click();
    await page.waitForURL("**/runs?target=*");
    await expect(page.getByLabel("Run target")).toHaveValue(createdTargetId);
    await page.getByText(/Ready: 3 planned trial\(s\)/).waitFor();
    await shot(page, "managed-01f-run-target-preselected");
    await page.getByRole("link", { name: "Suites", exact: true }).click();
    await page.waitForURL("**/suites");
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
    const discardNav = page.getByRole("dialog", { name: "Discard unsaved edits?" });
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
    const archiveDialog = page.getByRole("dialog", { name: "Archive profile?" });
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

    await page.getByRole("button", { name: "Preview saved revision" }).click();
    await page.getByText("Plan is valid and ready to run.").waitFor();
    await page.getByRole("button", { name: "Launch execution" }).click();
    await page.getByText("Plan execution queued.").waitFor();
    const execution = await waitForExecution(page, context.workspaceId, planId);
    expect(execution.status).toBe("completed");
    expect(execution.verdict).toBe("missing_baseline");
    expect(Array.isArray(execution.runIds) && execution.runIds.length > 0).toBe(true);
    const runId = String(execution.runIds[0]);

    const executionDialog = page.getByRole("dialog", { name: new RegExp(`Execution ${String(execution.id)}`) });
    if (await executionDialog.isVisible().catch(() => false)) {
      await executionDialog.getByRole("button", { name: "Close" }).click();
    }
    await page.reload();
    await page.getByText(String(execution.id).slice(0, 10)).first().waitFor();
    await shot(page, "managed-04-plan-executions");

    await page.goto(`/runs/${runId}`);
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
    await page.getByText("3/3 cases passed").waitFor();
    await page.getByLabel("Baseline label").fill("browser good baseline");
    await page.getByRole("button", { name: "Promote run to baseline" }).click();
    const promoteDialog = page.getByRole("dialog", { name: "Promote run to baseline?" });
    await promoteDialog.waitFor();
    await promoteDialog.getByRole("button", { name: "Promote to baseline" }).click();
    await page.getByText("Baseline saved: browser good baseline").waitFor();
    await page.getByText("Active baseline for this suite: browser good baseline").waitFor();
    await page.reload();
    await page.getByText("Active baseline for this suite: browser good baseline").waitFor();
    await shot(page, "managed-05-baseline-promoted");
  });

  let brokenRunId = "";
  await test.step("rerun broken variant, compare regression, evidence artifact export", async () => {
    // Reopen the baseline run and rerun the same suite against the broken variant.
    await page.getByRole("link", { name: "Runs", exact: true }).click();
    await page.waitForURL("**/runs");
    await page.getByText(/Ready: 3 planned trial\(s\)/).waitFor();
    await page.locator(".data-table tbody tr a").first().click();
    await page.waitForURL(/\/runs\/[0-9a-f-]+$/);
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
    await page.getByLabel("Rerun target").selectOption({ label: brokenTargetName });
    const previousUrl = page.url();
    await page.getByRole("button", { name: "Rerun with selected target" }).click();
    await page.waitForURL((url) => /\/runs\/[0-9a-f-]+$/.test(url.pathname) && url.toString() !== previousUrl, { timeout: 20_000 });
    brokenRunId = page.url().split("/").pop()!;
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
    await page.getByText("Completed with failures: 1 of 3 case(s) did not pass.").waitFor();
    await page.locator(".compare-case.cmp-regressed").waitFor({ timeout: 20_000 });
    await expect(page.locator(".compare-case.cmp-regressed")).toHaveCount(1);
    const comparisonText = await page.locator(".compare-case.cmp-regressed").innerText();
    expect(comparisonText).toContain("States the refund window");
    expect(comparisonText).toContain("Refunds are available within 14 days.");
    await page.getByText("1 regressed").first().waitFor();
    await page.getByText("Retention & privacy").waitFor();
    await page.getByText("Copy CI command").waitFor();
    const [compareDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export comparison JSON" }).click(),
    ]);
    const comparePath = await saveDownload(compareDownload, "managed-compare-export.json");
    const compareExport = JSON.parse(readFileSync(comparePath, "utf8")) as { compatible: boolean; summary: { regressed: number } };
    expect(compareExport.compatible).toBe(true);
    expect(compareExport.summary.regressed).toBe(1);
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
    await page.locator(".compare-case.cmp-regressed").waitFor();
    await page.getByText("Completed with failures: 1 of 3 case(s) did not pass.").waitFor();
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
    await page.getByLabel("Run ID").fill(brokenRunId);
    await page.getByRole("button", { name: "Sync regressions" }).click();
    await page.getByText("Regressions synced from run.").waitFor();
    const row = page.locator(".data-table tbody tr").first();
    await row.waitFor();
    await row.getByRole("link").first().click();
    await page.waitForURL(/\/triage\/[^/]+$/);
    await page.getByRole("heading", { name: "Record a transition" }).waitFor();

    const transition = async (action: string, extras: { assignee?: string; reason?: string; note?: string }) => {
      await page.getByLabel("Action").selectOption({ label: action });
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
    await page.getByLabel("Action").selectOption({ label: "Waive (reason required)" });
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
    await page.getByRole("heading", { name: "Linked regressions" }).waitFor();
    await expect(page.locator(".evidence-regressions")).toContainText("States the refund window");
    await expect(page.locator(".evidence-regressions")).toContainText("waived");
  });

  await test.step("capture redacted failing trial, draft/publish with confirmation, rerun captured case", async () => {
    await page.getByRole("link", { name: "Captures & evidence" }).click();
    await page.waitForURL("**/captures");
    await page.getByLabel("Run ID").fill(brokenRunId);
    await page.getByLabel("Case ID").fill("refund-window");
    await page.getByRole("button", { name: "Preview capture" }).click();
    await page.getByText(/Redactions applied|No redactions were applied/).waitFor();
    await page.getByText("Refunds are available within 14 days.").first().waitFor();
    await shot(page, "managed-09-capture-preview");
    await page.getByRole("button", { name: "Create capture record" }).click();
    const captureDialog = page.getByRole("dialog", { name: /Capture / });
    await captureDialog.waitFor();
    const caseId = `captured-refund-${stamp}`;
    await captureDialog.getByLabel("Destination suite ID").fill(context.suiteId);
    await captureDialog.getByLabel("New case ID (optional)").fill(caseId);
    await captureDialog.getByRole("button", { name: "Create draft case" }).click();
    await captureDialog.getByRole("button", { name: "Publish to suite…" }).waitFor();
    await captureDialog.getByRole("button", { name: "Publish to suite…" }).click();
    const publishDialog = page.getByRole("dialog", { name: "Publish captured case to suite?" });
    await publishDialog.waitFor();
    await publishDialog.getByRole("button", { name: "Publish case" }).click();
    await captureDialog.getByRole("heading", { name: "Published case" }).waitFor();
    await captureDialog.getByRole("button", { name: "Rerun captured case" }).click();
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
    const pinDialog = page.getByRole("dialog", { name: "Pin dataset revision?" });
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
    await graderDialog.getByLabel("Type").selectOption("contains");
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

  await test.step("connections distinguish server, targets, OAuth replacement, providers, private runners", async () => {
    await page.getByRole("link", { name: "Connections & runners" }).click();
    await page.waitForURL("**/connections");
    await page.getByRole("heading", { name: "Spectra server" }).waitFor();
    await page.getByRole("heading", { name: "Agent targets" }).waitFor();
    await page.getByRole("heading", { name: "Provider OAuth" }).waitFor();
    await page.getByText("Hosted provider OAuth is not configured.").waitFor();
    await page.getByText("Obsolete launch instructions.").waitFor();
    await page.getByRole("link", { name: "Connect a self-hosted server" }).waitFor();
    await page.getByRole("heading", { name: "Private runners" }).waitFor();

    await page.getByRole("button", { name: "Add provider" }).click();
    const providerDialog = page.getByRole("dialog", { name: "Add provider connection" });
    await providerDialog.getByLabel("Connection ID (optional)").fill("browser-local-provider");
    await providerDialog.getByLabel("Name", { exact: true }).fill("Browser local provider");
    await providerDialog.getByLabel("Preset").selectOption("local");
    await providerDialog.getByLabel("Base URL").fill("http://127.0.0.1:4180");
    await providerDialog.getByLabel("Auth mode").selectOption("none");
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
    await page.getByLabel("Resolve run ID for Sample: support replies").fill(brokenRunId);
    await page.getByRole("button", { name: "Resolve baseline" }).click();
    await page.getByText("Resolution: resolved").waitFor();
    await expect(page.getByRole("button", { name: "Approve run as baseline" })).toBeVisible();

    await page.goto(`/runs/${brokenRunId}`);
    await page.getByLabel("Compare baseline run").waitFor();
    expect(await page.getByLabel("Compare baseline run").locator("option").count()).toBeGreaterThan(1);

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
    await page.getByRole("button", { name: "Delete run" }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete this run?" });
    await deleteDialog.waitFor();
    await deleteDialog.getByRole("button", { name: "Delete run" }).click();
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
    await page.getByRole("heading", { name: "Audit events" }).waitFor();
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
    await owner.locator("section.panel", { hasText: "Invite a teammate" }).locator("select").selectOption("viewer");
    await owner.getByRole("button", { name: "Create invitation" }).click();
    await owner.getByText(`Invitation created for ${viewerEmail}`).waitFor();
    const token = await owner.locator(".invite-result .copy-field code").first().innerText();
    expect(token.length).toBeGreaterThan(10);

    const returnTo = `/settings?invite=${encodeURIComponent(token)}&tab=members`;
    await viewer.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    await viewer.getByLabel("Email").fill(viewerEmail);
    await viewer.getByLabel("Display name").fill("Viewer Browser");
    await viewer.getByRole("button", { name: "Continue to workspace" }).click();
    await viewer.waitForURL("**/settings?invite=*");
    await viewer.getByLabel("Invitation token").waitFor();
    await viewer.getByRole("button", { name: "Accept invitation" }).click();
    await viewer.waitForURL("**/overview");
    await viewer.locator(".workspace-meta").getByText("viewer", { exact: true }).waitFor();
    await viewer.getByText("Your viewer role can read results but cannot start runs.").waitFor();
    await expect(viewer.getByRole("button", { name: "Run evaluation" })).toBeDisabled();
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
      const identity = JSON.parse(localStorage.getItem("spectra.devIdentity.v1") || "{}") as { email?: string; name?: string };
      const session = await fetch("/api/session", {
        headers: {
          "x-spectra-account-email": identity.email ?? "",
          "x-spectra-account-name": identity.name ?? "",
        },
      }).then((response) => response.json());
      const workspace = session.workspaces.find((item: { role: string }) => item.role === "viewer");
      const authHeaders = {
        "x-spectra-account-email": identity.email ?? "",
        "x-spectra-account-name": identity.name ?? "",
      };
      const suites = await fetch(`/api/workspaces/${workspace.id}/suites`, { headers: authHeaders }).then((response) => response.json());
      const targets = await fetch(`/api/workspaces/${workspace.id}/targets`, { headers: authHeaders }).then((response) => response.json());
      if (!suites.suites?.[0] || !targets.targets?.[0]) {
        return { status: -1, role: workspace.role, body: { suites, targets } };
      }
      const attempt = await fetch(`/api/workspaces/${workspace.id}/runs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-spectra-account-email": identity.email ?? "",
          "x-spectra-account-name": identity.name ?? "",
        },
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
