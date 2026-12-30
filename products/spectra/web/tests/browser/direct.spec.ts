import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { artifactPath, shot } from "./artifacts";
import { startDirectFixture, type DirectFixture } from "./direct-fixture";
import { assertDpopKeyNonextractable, assertNoBrowserSecrets, createFixturePairingCode, reconnectSavedPairing, signInForDirect } from "./direct-pairing";
import { readSharedOptions, selectSharedMultiOption, selectSharedOption } from "./shared-controls";

async function saveDownload(download: Download, filename: string): Promise<string> {
  const target = artifactPath(filename);
  await download.saveAs(target);
  return target;
}

test("direct UI completes pairing, auto-reload recovery, run, compare, baseline, authoring, triage, capture, library and connections journey", async ({ page }) => {
  const fixture = await startDirectFixture();
  const stamp = Date.now();
  const connectionName = "Direct fixture server";
  const profileId = `direct-browser-profile-${stamp}`;
  const planId = `direct-browser-plan-${stamp}`;

  try {
    const { workspaceId } = await signInForDirect(page);

    await test.step("reject a wrong pairing code, pair with a one-time code, verify non-secret storage and nonextractable key", async () => {
      await page.goto("/servers");
      await page.getByRole("heading", { name: "Pair a Spectra evaluation server" }).waitFor();
      const pairing = await createFixturePairingCode(page, fixture, { workspaceId });
      await page.getByLabel("Display name (optional)").fill(connectionName);
      await page.getByLabel("Server URL").fill(fixture.baseUrl);
      await page.getByLabel("Pairing code").fill("spc_wrong_browser_code");
      await page.getByRole("button", { name: "Pair server and open workspace" }).click();
      await expect(page.getByRole("alert")).toContainText("Pairing code is invalid or expired");
      expect(page.url()).toContain("/servers");
      await expect(page.getByText("No paired servers yet.")).toBeVisible();

      await page.getByLabel("Pairing code").fill(pairing.code);
      await page.getByRole("button", { name: "Pair server and open workspace" }).click();
      await page.waitForURL("**/direct");
      await page.locator(".direct-name", { hasText: connectionName }).waitFor();
      await page.getByRole("heading", { name: "Local workspace" }).waitFor();
      await page.getByText("Sample: support replies").first().waitFor();
      await page.getByText("Greets the customer").waitFor();
      await page.getByText("No active baseline for this suite yet.").waitFor();

      await assertNoBrowserSecrets(page, [fixture.token, pairing.code]);
      await assertDpopKeyNonextractable(page);
      await shot(page, "direct-01-workspace", ".direct-url, .target");

      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", { name: "Search Spectra" });
      await palette.waitFor();
      await palette.getByLabel("Search pages, profiles, plans, suites, targets, datasets, connections and regressions").fill("Capture review");
      await palette.getByRole("option", { name: /Capture review/ }).first().click();
      await page.waitForURL("**/direct/captures");
      await page.getByRole("heading", { name: "Capture review" }).waitFor();

      await page.keyboard.press("Control+k");
      const targetPalette = page.getByRole("dialog", { name: "Search Spectra" });
      await targetPalette.waitFor();
      await targetPalette.getByLabel("Search pages, profiles, plans, suites, targets, datasets, connections and regressions").fill("Wrong refund agent");
      await targetPalette.getByRole("option", { name: /Wrong refund agent.*Target/ }).first().click();
      await page.waitForURL("**/direct/targets/fixture-wrong");
      await page.getByRole("heading", { name: "Wrong refund agent" }).waitFor();

      await page.getByRole("link", { name: "Workspace", exact: true }).click();
      await page.waitForURL("**/direct");
    });

    await test.step("run suite on good target, promote baseline, reload restores pairing without pasting a key, disconnect and reconnect", async () => {
      await page.getByRole("button", { name: "Run suite on this server" }).click();
      const resultPanel = page.locator(".direct-run-result");
      await resultPanel.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
      await resultPanel.getByText("100%", { exact: true }).first().waitFor();
      expect(await resultPanel.innerText()).toContain("3 task(s)");
      await page.getByText(/Ready: 3 planned trial\(s\)/).waitFor();
      await page.getByLabel("Baseline label on your server").fill("direct good baseline");
      await page.getByRole("button", { name: "Promote to baseline" }).click();
      const runPromoteDialog = page.getByRole("alertdialog", { name: "Promote job to active baseline?" });
      await runPromoteDialog.waitFor();
      await runPromoteDialog.getByRole("button", { name: "Promote to baseline" }).click();
      await expect(page.getByText(/Baseline saved on your server/)).toBeVisible();
      await page.locator(".suite-detail").getByText("direct good baseline").waitFor();
      await shot(page, "direct-02-run-promoted");

      await page.reload();
      await page.waitForURL("**/direct");
      await page.locator(".direct-name", { hasText: connectionName }).waitFor();
      await page.locator(".suite-detail").getByText("direct good baseline").waitFor();
      await page.getByText(/Active baseline: .*direct good baseline/).waitFor();
      await assertNoBrowserSecrets(page, [fixture.token]);

      // Manual disconnect clears memory and the active pointer; reconnecting saved metadata needs no code or key paste.
      await page.getByRole("button", { name: "Disconnect", exact: true }).click();
      await page.waitForURL("**/servers");
      const row = page.locator(".connection-row", { hasText: connectionName });
      await row.waitFor();
      await row.locator(".direct-url", { hasText: fixture.baseUrl }).waitFor();
      await row.getByRole("button", { name: "Connect", exact: true }).waitFor();
      await row.getByRole("button", { name: "Connect", exact: true }).click();
      await page.waitForURL("**/direct");
      await page.locator(".direct-name", { hasText: connectionName }).waitFor();
      await page.locator(".suite-detail").getByText("direct good baseline").waitFor();
      await page.getByText(/Active baseline: .*direct good baseline/).waitFor();
    });

    await test.step("run wrong target, compare regressed case, download bundle, promote wrong baseline", async () => {
      await selectSharedOption(page, "Direct target", /targets\/wrong-agent\.yaml/);
      await page.getByRole("button", { name: "Run suite on this server" }).click();
      const resultPanel = page.locator(".direct-run-result");
      await resultPanel.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
      await resultPanel.getByText("66.7%", { exact: true }).first().waitFor();
      await page.getByRole("link", { name: "Open result bundle" }).click();
      await page.waitForURL("**/direct/results?bundle=*");
      await page.getByRole("heading", { name: "Results & compare" }).waitFor();

      const bundleOptions = await readSharedOptions(page, "Baseline bundle");
      const goodBundle = bundleOptions.find((value) => value.includes("direct-run-1"));
      const wrongBundle = bundleOptions.find((value) => value.includes("direct-run-2"));
      expect(goodBundle).toBeTruthy();
      expect(wrongBundle).toBeTruthy();
      await selectSharedOption(page, "Baseline bundle", { label: goodBundle!, exact: true });
      await selectSharedOption(page, "Candidate bundle", { label: wrongBundle!, exact: true });
      await page.getByRole("button", { name: "Compare on server" }).click();
      const regressedRow = page.locator(".compare-case.cmp-regressed");
      await regressedRow.waitFor();
      const regressedText = await regressedRow.innerText();
      expect(regressedText).toContain("States the refund window");
      expect(regressedText).toContain("refund-window");
      expect(regressedText).toContain("regressed");
      await expect(page.locator(".comparison-summary")).toContainText("1 regressed");
      await page.locator(".trial-card.trial-failed").first().waitFor();
      await expect(page.locator(".trial-card.trial-failed")).toHaveCount(1);
      await expect(page.locator(".compare-case.cmp-regressed .actual-grid")).toContainText("Refunds are available within 14 days.");
      await expect(page.locator(".compare-case.cmp-regressed .actual-grid")).toContainText("within 30 days.");
      const [compareDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export comparison JSON" }).click(),
      ]);
      const comparePath = await saveDownload(compareDownload, "direct-compare-export.json");
      const compareJson = JSON.parse(readFileSync(comparePath, "utf8")) as { ok?: boolean; data?: { report?: { counts?: { regressed?: number } } } };
      expect(compareJson.data?.report?.counts?.regressed).toBe(1);
      await shot(page, "direct-04-results-compare");

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator(".artifact-row").first().getByRole("button", { name: "Download" }).click(),
      ]);
      const summaryPath = await saveDownload(download, "direct-bundle-summary.json");
      const summary = JSON.parse(readFileSync(summaryPath, "utf8")) as { runId?: string; status?: string; passedTasks?: number };
      expect(summary.status).toBe("completed");
      expect(summary.passedTasks).toBe(2);

      await expect(page.locator(".trial-card.trial-failed").getByText("Input", { exact: true })).toBeVisible();
      await expect(page.locator(".trial-card.trial-failed").getByText("Attempt 1")).toBeVisible();
      await page.getByRole("heading", { name: "Manifest & checksums" }).waitFor();
      await expect(page.locator(".kt-codeblock", { hasText: "summary.json" }).last()).toBeVisible();
      await page.getByRole("heading", { name: "Linked regressions" }).waitFor();
      await page.getByPlaceholder("e.g. good agent baseline").fill("direct wrong baseline");
      await page.locator(".promote-row").getByRole("button", { name: "Promote to baseline" }).click();
      const bundlePromoteDialog = page.getByRole("alertdialog", { name: "Promote bundle to active baseline?" });
      await bundlePromoteDialog.waitFor();
      await bundlePromoteDialog.getByRole("button", { name: "Promote to baseline" }).click();
      await expect(page.getByText(/is now the active baseline for support on your server/)).toBeVisible();
      await shot(page, "direct-05-results-bundle");
    });

    await test.step("baselines page shows history, rollback, resolution and approval on the direct server", async () => {
      await page.getByRole("link", { name: "Baselines", exact: true }).click();
      await page.waitForURL("**/direct/baselines");
      await page.getByRole("heading", { name: "Baselines", level: 1 }).waitFor();
      await page.locator(".baseline-active").getByText("direct wrong baseline").waitFor();
      const history = page.locator(".simple-list li");
      await expect(history).toHaveCount(2);
      const historyText = await page.locator(".simple-list").innerText();
      expect(historyText).toContain("direct wrong baseline");
      expect(historyText).toContain("direct good baseline");
      expect(historyText).toContain("superseded");
      await shot(page, "direct-06-baselines");

      const goodBaselineRow = page.locator(".simple-list li", { hasText: "direct good baseline" }).first();
      await goodBaselineRow.getByRole("button", { name: "Roll back to this baseline" }).click();
      const rollbackDialog = page.getByRole("dialog", { name: "Roll back baseline?" });
      await rollbackDialog.waitFor();
      await rollbackDialog.getByLabel("Rollback reason").fill("Good baseline verified in direct browser");
      await rollbackDialog.getByRole("button", { name: "Roll back baseline" }).click();
      await page.getByText(/Rolled back .*direct good baseline.*Prior evidence was preserved/).waitFor();
      await page.locator(".baseline-active").getByText("direct good baseline").waitFor();
      expect(await page.locator(".baseline-audit").innerText()).toContain("Good baseline verified in direct browser");

      const activeGood = (fixture.state.baselines as Array<Record<string, unknown>>).find((entry) => entry.isActive);
      const goodRunId = String(activeGood?.runId ?? "");
      await page.getByLabel("Resolve job ID for Sample: support replies").fill(goodRunId);
      await page.getByRole("button", { name: "Resolve baseline" }).click();
      await page.getByText("Resolution: resolved").waitFor();
      await page.getByRole("button", { name: "Approve job as baseline" }).click();
      const approveDialog = page.getByRole("dialog", { name: "Approve job as baseline?" });
      await approveDialog.waitFor();
      await approveDialog.getByLabel("Baseline label (optional)").fill("direct approved baseline");
      await approveDialog.getByLabel("Approval reason").fill("Approved in direct browser");
      await approveDialog.getByRole("button", { name: "Approve baseline" }).click();
      await page.getByText(/Approved direct approved baseline as the active baseline/).waitFor();
      await page.locator(".baseline-active").getByText("direct approved baseline").waitFor();
      expect(await page.locator(".baseline-audit").innerText()).toContain("Approved in direct browser");
    });

    await test.step("direct suites: list, multi-turn editor, assertions, validation errors, preview, export, stale edit and publish", async () => {
      await page.getByRole("link", { name: "Suites", exact: true }).click();
      await page.waitForURL("**/direct/suites");
      await page.getByRole("heading", { name: "Suites", exact: true }).waitFor();
      await page.getByText("Sample: support replies").first().waitFor();
      await shot(page, "direct-06a-suites-list");
      await page.getByRole("link", { name: /Sample: support replies/ }).click();
      await page.waitForURL("**/direct/suites/support");
      await page.getByRole("heading", { name: /Sample: support replies/ }).waitFor();
      await page.getByRole("button", { name: /States the refund window/ }).click();
      await page.locator("summary").filter({ hasText: /^Task options$/ }).click();
      await expect(page.getByLabel("Task id", { exact: true })).toHaveValue("refund-window");
      await expect(page.getByLabel("Expected reply", { exact: true })).toHaveValue("Refunds are available within 30 days.");
      await expect(page.getByRole("textbox", { name: "Required substring", exact: true })).toHaveValue("30 days");
      await page.getByText(/recorded job/).first().waitFor();
      await page.getByRole("button", { name: "Validate", exact: true }).click();
      await page.getByText(/Validation passed · 3 planned trials/).waitFor();
      await shot(page, "direct-06b-suite-detail-validated");
      const [supportDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export", exact: true }).click(),
      ]);
      await saveDownload(supportDownload, "direct-suite-support-export.json");

      await page.getByRole("link", { name: "← Suites" }).click();
      await page.waitForURL("**/direct/suites");
      await page.getByRole("button", { name: "New suite" }).click();
      await page.getByRole("dialog", { name: "New suite" }).waitFor();
      await page.getByLabel("Name", { exact: true }).fill("Refund policy replies");
      await page.getByLabel("Description (optional)").fill("Created in the direct suite editor");
      await page.getByRole("button", { name: "Create suite", exact: true }).click();
      await page.waitForURL("**/direct/suites/refund-policy-replies");
      await expect(page.locator(".suite-case-button")).toHaveCount(0);
      await page.getByRole("button", { name: "Add task", exact: true }).click();
      await page.locator("summary").filter({ hasText: /^Task options$/ }).click();
      await page.getByLabel("Task id", { exact: true }).fill("refund-window-check");
      await page.getByLabel("Task title").fill("Refund window reply");
      await page.getByLabel("User message · turn 1").fill("What is your refund window?");
      await page.getByLabel("Expected reply", { exact: true }).fill("Refunds are available within 30 days.");
      await page.getByRole("button", { name: "Add turn" }).click();
      await page.getByRole("tab", { name: "Turn 2" }).click();
      await page.getByLabel("User message · turn 2").fill("Does that include weekends?");
      await selectSharedOption(page, "Grader type", { label: "Text · contains", exact: true });
      await page.getByRole("button", { name: "Add grader", exact: true }).click();
      await page.locator(".grader-editor").last().getByLabel("Required substring", { exact: true }).fill("calendar days");

      await selectSharedOption(page, "Grader binding", /Matches regular expression/);
      await page.getByRole("textbox", { name: "Regular expression", exact: true }).fill("[");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByRole("button", { name: "Validate", exact: true }).click();
      await page.getByText("Invalid regular expression").first().waitFor();
      await shot(page, "direct-06c-suite-validation-error");

      await page.locator(".suite-case-button").first().click();
      await selectSharedOption(page, "Grader binding", /Contains substring/);
      await page.locator("#suite-grader-value-0").fill("30 days");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByRole("button", { name: "Validate", exact: true }).click();
      await page.getByText(/Validation passed · 1 planned trial/).waitFor();
      await page.getByRole("button", { name: "Publish revision" }).click();
      const createDialog = page.getByRole("alertdialog", { name: "Publish suite revision?" });
      await createDialog.waitFor();
      await createDialog.getByRole("button", { name: "Publish revision" }).click();
      await page.waitForURL("**/direct/suites/refund-policy-replies");
      await page.getByRole("heading", { name: "Refund policy replies" }).waitFor();

      const [suiteDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export", exact: true }).click(),
      ]);
      const suiteExportPath = await saveDownload(suiteDownload, "direct-suite-created-export.json");
      const exportedSuite = JSON.parse(readFileSync(suiteExportPath, "utf8")) as {
        schemaVersion?: string;
        tasks?: Array<{ turns?: unknown[]; graders?: unknown[] }>;
      };
      expect(exportedSuite.schemaVersion).toBe("1.0");
      expect(exportedSuite.tasks?.[0]?.turns?.length).toBe(2);
      expect(exportedSuite.tasks?.[0]?.graders?.length).toBe(2);

      await page.getByLabel("Description", { exact: true }).fill("Stale edit attempt");
      const fixtureSuites = fixture.state.suites as Array<Record<string, unknown>>;
      const createdRecord = fixtureSuites.find((item) => item.id === "refund-policy-replies");
      expect(createdRecord).toBeTruthy();
      createdRecord!.hash = "stale-hash-from-another-writer";
      await page.getByRole("button", { name: "Publish revision" }).click();
      const publishDialog = page.getByRole("alertdialog", { name: "Publish suite revision?" });
      await publishDialog.waitFor();
      await publishDialog.getByRole("button", { name: "Publish revision" }).click();
      await page.getByText(/Suite changed on disk since it was loaded/).waitFor();
      await shot(page, "direct-06d-suite-stale-edit");
      await page.getByRole("button", { name: "Reload latest revision" }).click();
      await expect(page.getByLabel("Description", { exact: true })).toHaveValue("Created in the direct suite editor");

      await page.getByLabel("Description", { exact: true }).fill("Updated direct suite description");
      await page.getByRole("button", { name: "Publish revision" }).click();
      const publishDialog2 = page.getByRole("alertdialog", { name: "Publish suite revision?" });
      await publishDialog2.waitFor();
      await publishDialog2.getByRole("button", { name: "Publish revision" }).click();
      await page.getByText(/Suite published · digest/).waitFor();
      await shot(page, "direct-06e-suite-published");
      const suitePageText = await page.locator("body").innerText();
      expect(suitePageText).toContain("Direct server revisions are derived from recorded jobs");
      await page.getByRole("link", { name: "← Suites" }).click();
      await page.getByText("Refund policy replies").first().waitFor();
    });

    await test.step("direct profiles create, validate, publish, preflight, link, export, duplicate, archive and restore", async () => {
      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("heading", { name: "Agent profiles & revisions" }).waitFor();
      await page.getByText("Support agent").first().waitFor();

      await page.getByRole("button", { name: "New profile" }).click();
      const createDialog = page.getByRole("dialog", { name: "New agent profile" });
      await createDialog.getByLabel("Profile ID (optional)").fill(profileId);
      await createDialog
        .getByLabel("Profile bundle (direct server schema)")
        .fill(
          JSON.stringify(
            {
              id: profileId,
              title: "Direct Browser Agent",
              description: "Direct browser journey profile",
              version: "1.0.0",
              source: "local",
              agent: {
                name: "Direct Browser Agent",
                instructions: "Answer support questions using policy.",
                model: { model: "openrouter/free" },
              },
            },
            null,
            2,
          ),
        );
      await createDialog.getByRole("button", { name: "Create profile" }).click();
      await page.waitForURL(new RegExp(`/direct/profiles/${profileId}$`));
      await page.getByRole("heading", { name: "Direct Browser Agent" }).waitFor();
      await page.getByText("published r1").waitFor();

      await page.getByRole("button", { name: "Validate", exact: true }).click();
      await page.getByText("Draft validation passed.").waitFor();

      const editor = page.getByLabel("Profile bundle draft (direct schema)");
      await editor.fill(
        JSON.stringify(
          {
            id: profileId,
            title: "Direct Browser Agent",
            description: "Direct browser journey profile",
            version: "1.0.0",
            source: "local",
            agent: {
              name: "Direct Browser Agent",
              instructions: "Answer support questions using policy. Be concise.",
              model: { model: "openrouter/free" },
            },
          },
          null,
          2,
        ),
      );
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved on the self-hosted server.").waitFor();
      await page.getByRole("button", { name: "Publish revision" }).click();
      await page.getByText("Published an immutable revision.").waitFor();
      await page.getByText("published r2").waitFor();

      await page.getByLabel("Connection ID").fill("agent-existing");
      await page.getByRole("button", { name: "Run preflight" }).click();
      await page.getByText("Preflight passed.").waitFor();
      await page.getByLabel("Suite ID").fill("support");
      await page.getByRole("button", { name: "Link", exact: true }).click();
      await page.getByText("Suite linked.").waitFor();
      await page.locator(".chip-row .chip", { hasText: "support" }).waitFor();

      const [exportDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export", exact: true }).click(),
      ]);
      const exportPath = await saveDownload(exportDownload, "direct-profile-export.json");
      expect(readFileSync(exportPath, "utf8")).toContain("Direct Browser Agent");

      await page.getByRole("button", { name: "Duplicate", exact: true }).click();
      const duplicateDialog = page.getByRole("dialog", { name: "Duplicate profile" });
      await duplicateDialog.getByLabel("New profile ID").fill(`${profileId}-copy`);
      await duplicateDialog.getByRole("button", { name: "Duplicate", exact: true }).click();
      await page.waitForURL(new RegExp(`/direct/profiles/${profileId}-copy$`));
      await page.getByRole("heading", { name: /Direct Browser Agent copy/ }).waitFor();
      await page.getByRole("button", { name: "Archive", exact: true }).click();
      const archiveDialog = page.getByRole("alertdialog", { name: "Archive profile?" });
      await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
      await page.getByText("Profile archived.").waitFor();
      await page.locator(".status-pill.status-archived").first().waitFor();
      await page.getByRole("button", { name: "Unarchive", exact: true }).click();
      await page.getByText("Profile restored.").waitFor();
      await shot(page, "direct-07-profile-copy");

      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      const originalRow = page.locator("tr").filter({ has: page.locator("code", { hasText: new RegExp(`^${profileId}$`) }) });
      await originalRow.getByRole("link").click();
      await page.waitForURL(new RegExp(`/direct/profiles/${profileId}$`));
      await page.getByRole("heading", { name: "Direct Browser Agent" }).waitFor();

      const r1Row = page.locator(".revision-row").filter({ has: page.getByText("r1", { exact: true }) });
      await r1Row.getByRole("button", { name: "Restore as new revision" }).click();
      await page.getByText("Revision r1 restored as a new revision.").waitFor();
      await page.getByText("published r3").waitFor();
      await page.locator(".revision-row").first().getByRole("button", { name: "Diff" }).click();
      const diffDialog = page.getByRole("dialog", { name: /Diff r\d+ → current editor/ });
      await diffDialog.waitFor();
      await diffDialog.getByRole("button", { name: "Close" }).click();

      // Unsaved direct editor changes must be guarded by the application ConfirmDialog.
      await page.getByLabel("Profile bundle draft (direct schema)").fill(
        JSON.stringify(
          {
            id: profileId,
            title: "Direct Browser Agent",
            description: "Unsaved direct edit",
            version: "1.0.0",
            source: "local",
            agent: {
              name: "Direct Browser Agent",
              instructions: "This direct edit must not be saved.",
              model: { model: "openrouter/free" },
            },
          },
          null,
          2,
        ),
      );
      await page.getByRole("link", { name: "Regression plans", exact: true }).click();
      const guard = page.getByRole("alertdialog", { name: "Discard unsaved edits?" });
      await guard.waitFor();
      await guard.getByRole("button", { name: "Cancel" }).click();
      expect(page.url()).toContain(`/direct/profiles/${profileId}`);
      await page.getByRole("button", { name: "Reset local edits" }).click();
      await page.locator(".revision-row").first().waitFor();
      await shot(page, "direct-08-profile-detail");
      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await selectSharedOption(page, "Suite filter", /\(support\)/);
      await selectSharedOption(page, "Baseline filter", { label: "Active", exact: true });
      await page.locator(".data-table tbody tr", { hasText: /Direct Browser/ }).first().waitFor();
      await selectSharedOption(page, "Baseline filter", { label: "Missing", exact: true });
      await expect.poll(async () => page.locator(".data-table tbody tr", { hasText: /Direct Browser/ }).count()).toBe(0);
      await selectSharedOption(page, "Baseline filter", { label: "Any baseline", exact: true });
      await selectSharedOption(page, "Suite filter", { label: "Any suite", exact: true });
    });

    await test.step("direct regression plan create from preset, preview, launch, execution detail, save revision, export and archive", async () => {
      await page.getByRole("link", { name: "Regression plans", exact: true }).click();
      await page.waitForURL("**/direct/plans");
      await page.getByRole("heading", { name: "Regression plans", exact: true }).waitFor();
      await page.getByText("Quick smoke").first().waitFor();
      await page.getByRole("button", { name: "New plan" }).click();
      const createDialog = page.getByRole("dialog", { name: "New regression plan" });
      await selectSharedOption(createDialog, "Preset", /Quick smoke/);
      await createDialog.getByLabel("Plan ID (optional)").fill(planId);
      await createDialog.getByLabel("Name", { exact: true }).fill("Direct browser plan");
      await createDialog.getByLabel("Description").fill("Direct browser journey plan");
      await createDialog.getByLabel("Profile ID (optional)").fill(profileId);
      await createDialog.getByLabel("Profile revision (agent-change plans)").fill("2");
      await createDialog.getByLabel("Suite IDs (comma-separated)").fill("support");
      await createDialog.getByLabel("Target ID (optional)").fill("fixture-good");
      await createDialog.getByRole("button", { name: "Create plan" }).click();
      await page.waitForURL(new RegExp(`/direct/plans/${planId}$`));
      await page.getByRole("heading", { name: "Direct browser plan" }).waitFor();
      await page.locator(".version-badge", { hasText: "r1" }).waitFor();
      const builder = page.getByTestId("plan-builder");
      await builder.getByLabel("Direct plan max cost").fill("7.5");
      await selectSharedMultiOption(builder, "Plan profile 1 suites", /\(support\)/);
      await selectSharedOption(builder, "Direct plan baseline source", { label: "No baseline", exact: true });
      await selectSharedOption(builder, "Direct plan baseline source", /Approved baseline/);
      const builderJson = JSON.parse(await page.getByLabel("Direct regression plan JSON").inputValue()) as Record<string, any>;
      expect(builderJson.maxCostUsd).toBe(7.5);
      expect(builderJson.profiles[0].suites).toEqual(["support"]);
      expect(builderJson.baselineSource.mode).toBe("approved");
      await page.getByRole("button", { name: "Reset local edits" }).click();
      await expect.poll(async () => (JSON.parse(await page.getByLabel("Direct regression plan JSON").inputValue()) as Record<string, any>).maxCostUsd).not.toBe(7.5);

      await page.getByRole("button", { name: "Preview saved revision" }).click();
      await page.getByText("Plan is valid and ready to run.").waitFor();
      const previewText = await page.locator(".workflow-grid aside").innerText();
      expect(previewText).toContain(profileId);
      expect(previewText).toContain("support");
      expect(previewText).toContain("fixture-good");
      await page.getByRole("button", { name: "Launch plan job" }).click();
      await page.getByText("Plan job queued.").waitFor();
      const executionDialog = page.getByRole("dialog", { name: /Plan job exec-/ });
      await executionDialog.waitFor();
      await executionDialog.locator(".status-pill.status-completed").first().waitFor();
      await executionDialog.locator(".status-pill.status-passing").first().waitFor();
      await executionDialog.getByRole("link").count();
      await shot(page, "direct-09-plan-execution");
      await executionDialog.getByRole("button", { name: "Close" }).click();
      await page.locator(".data-table tbody tr").first().waitFor();

      const editor = page.getByLabel("Direct regression plan JSON");
      const current = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
      await editor.fill(JSON.stringify({ ...current, description: "Updated direct plan description" }, null, 2));
      await page.getByRole("button", { name: "Save as new revision" }).click();
      const saveDialog = page.getByRole("alertdialog", { name: "Save as new plan revision?" });
      await saveDialog.getByRole("button", { name: "Save", exact: true }).click();
      await page.getByText("Plan revision saved on the direct server.").waitFor();
      await page.locator(".version-badge", { hasText: "r2" }).waitFor();

      const [planDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Export", exact: true }).click(),
      ]);
      const planPath = await saveDownload(planDownload, "direct-plan-export.json");
      const exported = JSON.parse(readFileSync(planPath, "utf8")) as { plan?: { id?: string; description?: string } };
      expect(exported.plan?.id).toBe(planId);
      expect(exported.plan?.description).toBe("Updated direct plan description");

      await page.getByRole("button", { name: "Archive", exact: true }).click();
      const archiveDialog = page.getByRole("alertdialog", { name: "Archive regression plan?" });
      await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
      await page.getByText("Plan archived.").waitFor();
      await page.locator(".status-pill.status-archived").first().waitFor();
      await shot(page, "direct-10-plan-archived");
    });

    await test.step("direct target authoring, capability check, use-in-run and delete", async () => {
      await page.getByRole("link", { name: "Targets", exact: true }).click();
      await page.waitForURL("**/direct/targets");
      await page.getByRole("heading", { name: "Targets", level: 1, exact: true }).waitFor();
      await page.getByRole("link", { name: "New target" }).click();
      await page.waitForURL("**/direct/targets/new");
      await page.getByRole("heading", { name: "Connect a target on your server" }).waitFor();
      await page.getByLabel("Target ID").fill("support-http");
      await page.getByLabel("Name", { exact: true }).fill("Browser HTTP target");
      await selectSharedOption(page, "Target type", /HTTP JSON endpoint/);
      await page.getByRole("textbox", { name: "Endpoint URL", exact: true }).fill("https://agent.example.test/respond");
      await page.getByRole("button", { name: "Create target" }).click();
      await page.waitForURL("**/direct/targets/support-http");
      await page.getByRole("heading", { name: "Browser HTTP target" }).waitFor();
      expect(await page.locator("body").innerText()).not.toContain("set-after-create-secret");
      await page.getByLabel("Name", { exact: true }).fill("Browser HTTP target edited");
      await page.getByLabel(/API key/).fill("set-after-create-secret");
      await page.getByRole("button", { name: "Save target" }).click();
      await page.getByText("Target updated.").waitFor();
      expect(await page.locator("body").innerText()).not.toContain("set-after-create-secret");
      await page.getByRole("button", { name: "Check target capabilities" }).click();
      await page.getByText("Capability check passed").waitFor();
      await shot(page, "direct-10a-target-authored");
      await page.getByRole("link", { name: "Use in job" }).first().click();
      await page.waitForURL("**/direct?target=*");
      await expect(page.getByLabel("Direct target")).toContainText("targets/support-http.yaml");
      await page.getByRole("link", { name: "Targets", exact: true }).click();
      await page.waitForURL("**/direct/targets");
      await page.getByRole("link", { name: /Browser HTTP target edited/ }).click();
      await page.waitForURL("**/direct/targets/support-http");
      await page.getByRole("button", { name: "Delete target" }).click();
      const deleteTargetDialog = page.getByRole("alertdialog", { name: 'Delete target "Browser HTTP target edited"?' });
      await deleteTargetDialog.waitFor();
      await deleteTargetDialog.getByRole("button", { name: "Delete target" }).click();
      await page.waitForURL("**/direct/targets");
      await expect(page.getByText("Browser HTTP target edited")).toHaveCount(0);
      await page.getByRole("link", { name: "Library", exact: true }).click();
      await page.waitForURL("**/direct/library");
    });

    await test.step("direct library dataset import, download, hosted-only graders, target capability notice", async () => {
      await page.getByRole("link", { name: "Library", exact: true }).click();
      await page.waitForURL("**/direct/library");
      await page.getByRole("heading", { name: "Datasets & target capabilities" }).waitFor();
      await page.getByLabel("Dataset name").fill("direct-browser-dataset");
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
      const datasetRow = page.locator(".data-table tbody tr", { hasText: "direct-browser-dataset" }).first();
      await datasetRow.waitFor();
      await expect(datasetRow.getByRole("button", { name: "Pin" })).toHaveCount(0);
      const [datasetDownload] = await Promise.all([
        page.waitForEvent("download"),
        datasetRow.getByRole("button", { name: "Download" }).click(),
      ]);
      const datasetPath = await saveDownload(datasetDownload, "direct-dataset.jsonl");
      expect(readFileSync(datasetPath, "utf8")).toContain("order-status");
      await page.getByText("Direct servers do not support dataset pinning").waitFor();
      await shot(page, "direct-11-library-datasets");

      await page.getByRole("tab", { name: /Graders/ }).click();
      await page.getByText("Grader library is hosted-only.").waitFor();
      await page.getByText("Deterministic grader types").waitFor();
      await shot(page, "direct-12-library-graders");

      await page.getByRole("tab", { name: /Targets/ }).click();
      await page.getByText(/Direct capability checks compile the selected suite/).waitFor();
      await page.getByText("fixture-wrong").first().waitFor();
      await page.getByRole("button", { name: "Capability check" }).first().click();
      await page.locator(".status-pill.status-verified").first().waitFor();
    });

    await test.step("direct tools, web search and MCP settings persist on the self-hosted server", async () => {
      await page.getByRole("link", { name: "Connections", exact: true }).click();
      await page.waitForURL("**/direct/connections");
      await page.getByRole("heading", { name: "Tools, MCP & web search" }).waitFor();
      const toolsSection = page.locator("section.panel", { hasText: "Tool definitions and credential placeholders" });
      await toolsSection.getByRole("button", { name: "New tool" }).click();
      const toolDialog = page.getByRole("dialog", { name: "New tool config" });
      await toolDialog.getByLabel("Tool name").fill("direct_tool");
      await selectSharedOption(toolDialog, "Kind", { label: "http", exact: true });
      await toolDialog.getByLabel("Description").fill("Direct browser tool");
      await toolDialog.getByLabel("URL").fill("https://tools.example.test/direct");
      await toolDialog.getByLabel(/Credentials JSON/).fill('{"token":"direct-tool-secret"}');
      await toolDialog.getByRole("button", { name: "Create tool" }).click();
      await page.getByText("Tool config created.").waitFor();
      const toolRow = page.locator(".data-table tbody tr", { hasText: "direct_tool" });
      await toolRow.waitFor();
      expect(await toolRow.innerText()).toContain("••••cret");
      expect(await page.locator("body").innerText()).not.toContain("direct-tool-secret");

      const webSection = page.locator("section.panel", { hasText: "Provider search keys are encrypted" });
      const tavilyRow = webSection.locator(".data-table tbody tr", { hasText: "Tavily" });
      await tavilyRow.getByRole("button", { name: "Configure" }).click();
      const webDialog = page.getByRole("dialog", { name: "Configure Tavily" });
      await webDialog.getByLabel(/API key/).fill("tvly-direct-key");
      await webDialog.getByLabel(/Base URL/).fill("https://web.example.test");
      await webDialog.getByRole("button", { name: "Save web search" }).click();
      await page.getByText("Web search credential saved.").waitFor();
      await expect.poll(async () => (await tavilyRow.innerText()).includes("••••-key"), { timeout: 15_000 }).toBe(true);
      await tavilyRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await tavilyRow.innerText()).includes("ok · 1 result(s)"), { timeout: 15_000 }).toBe(true);

      const mcpSection = page.locator("section.panel", { hasText: "MCP server definitions and tokens" });
      await mcpSection.getByRole("button", { name: "New MCP connection" }).click();
      const mcpDialog = page.getByRole("dialog", { name: "New MCP connection" });
      await mcpDialog.getByLabel("Name", { exact: true }).fill("Direct MCP");
      await mcpDialog.getByLabel("Server URL").fill("https://mcp.example.test/mcp");
      await selectSharedOption(mcpDialog, "Auth type", /bearer token/);
      await mcpDialog.getByLabel(/Token \/ API key/).fill("direct-mcp-secret");
      await mcpDialog.getByRole("button", { name: "Create MCP connection" }).click();
      await page.getByText("MCP connection created.").waitFor();
      const mcpRow = mcpSection.locator(".data-table tbody tr", { hasText: "Direct MCP" });
      await mcpRow.waitFor();
      expect(await mcpRow.innerText()).toContain("••••cret");
      await mcpRow.getByRole("button", { name: "Test", exact: true }).click();
      await expect.poll(async () => (await mcpRow.innerText()).includes("ok · 2 tool(s): echo, search"), { timeout: 15_000 }).toBe(true);
      expect(await page.locator("body").innerText()).not.toContain("direct-mcp-secret");
      await shot(page, "direct-14a-integrations");
    });

    await test.step("direct triage transitions preserve underlying regression fields and record history", async () => {
      await page.getByRole("link", { name: "Regressions & triage" }).click();
      await page.waitForURL("**/direct/triage");
      await page.getByRole("heading", { name: "Regressions & triage" }).waitFor();
      await page.getByText("Direct self-hosted servers do not expose a hosted regression sync endpoint.").waitFor();
      const row = page.locator(".data-table tbody tr", { hasText: "States the refund window" }).first();
      await row.waitFor();
      await row.getByRole("link").click();
      await page.waitForURL(/\/direct\/triage\/reg-1$/);
      await page.getByRole("heading", { name: "Record a transition" }).waitFor();

      const apply = async (action: string) => {
        const labels: Record<string, string> = {
          assign: "Assign owner",
          confirm: "Confirm regression",
          note: "Add note",
          resolve: "Resolve (reason required)",
          waive: "Waive (reason required)",
          reopen: "Reopen",
        };
        await selectSharedOption(page, "Action", { label: labels[action] ?? action, exact: true });
      };
      const submit = async (action: string, message: string) => {
        await apply(action);
        await page.getByRole("button", { name: "Apply transition" }).click();
        await page.getByText(message).waitFor();
      };

      await apply("assign");
      await page.getByLabel("Assignee / owner ID").fill("direct-browser-owner");
      await submit("assign", 'Transition "assign" recorded.');
      await page.getByText("direct-browser-owner").first().waitFor();
      await submit("confirm", 'Transition "confirm" recorded.');
      await page.locator(".status-pill", { hasText: "confirmed" }).first().waitFor();
      await apply("note");
      await page.getByLabel("Note (optional)").fill("Reproduced in direct browser");
      await submit("note", 'Transition "note" recorded.');
      await page.getByText("Reproduced in direct browser").first().waitFor();

      await apply("waive");
      await expect(page.getByRole("button", { name: "Apply transition" })).toBeDisabled();
      await page.locator("label.field", { hasText: /^Reason/ }).locator("textarea").fill("Accepted direct regression");
      await submit("waive", 'Transition "waive" recorded.');
      await page.getByText("This regression has a recorded waiver.").waitFor();
      await page.getByText("Accepted direct regression").first().waitFor();
      await shot(page, "direct-13-triage-waived");

      const waived = (await (
        await fetch(`${fixture.baseUrl}/api/regression-triage/reg-1`, { headers: { authorization: `Bearer ${fixture.token}` } })
      ).json()) as {
        regression: { status: string; candidateActual: string; baselineActual: string; expected: string };
        triage: { history: Array<{ action: string }> };
      };
      expect(waived.regression.status).toBe("waived");
      expect(waived.regression.candidateActual).toBe("Refunds are available within 14 days.");
      expect(waived.regression.baselineActual).toBe("Refunds are available within 30 days.");
      expect(waived.regression.expected).toBe("Refunds are available within 30 days.");
      expect(waived.triage.history.map((entry) => entry.action)).toEqual(["opened", "note", "confirm", "note", "waive"]);

      await submit("reopen", 'Transition "reopen" recorded.');
      await apply("resolve");
      await expect(page.getByRole("button", { name: "Apply transition" })).toBeDisabled();
      await page.locator("label.field", { hasText: /^Reason/ }).locator("textarea").fill("Fixed in next direct revision");
      await submit("resolve", 'Transition "resolve" recorded.');
      await page.locator(".status-pill", { hasText: "resolved" }).first().waitFor();
      const historyText = await page.locator(".data-table").last().innerText();
      expect(historyText).toMatch(/assign|note/i);
      expect(historyText).toMatch(/confirm/i);
      expect(historyText).toMatch(/waive/i);
      expect(historyText).toMatch(/resolve/i);
      expect(historyText).toContain("Fixed in next direct revision");

      const resolved = (await (
        await fetch(`${fixture.baseUrl}/api/regression-triage/reg-1`, { headers: { authorization: `Bearer ${fixture.token}` } })
      ).json()) as { regression: { status: string; candidateActual: string } };
      expect(resolved.regression.status).toBe("resolved");
      expect(resolved.regression.candidateActual).toBe("Refunds are available within 14 days.");
    });

    await test.step("direct capture review and capture-from-trial", async () => {
      await page.getByRole("link", { name: "Capture review" }).click();
      await page.waitForURL("**/direct/captures");
      await page.getByRole("heading", { name: "Capture review" }).waitFor();
      await page.getByText("Direct capture review is legacy.").waitFor();
      await page.getByLabel("Job ID").fill("direct-run-2");
      await page.getByLabel("Task ID").fill("refund-window");
      await page.getByRole("button", { name: "Review capture" }).click();
      await page.getByText(/Redactions applied \(1\)/).waitFor();
      await page.getByText("actual (support-policy)").waitFor();
      await page.getByText("Refunds are available within 14 days.").first().waitFor();
      await page.locator(".actual-grid").getByText("Refunds are available within 30 days.").waitFor();
      await shot(page, "direct-14-captures");

      await page.getByLabel("Suite path (relative to server workspace)").fill("suites/support.yaml");
      await page.getByLabel("New task ID").fill("captured-refund");
      await page.getByLabel("Title (optional)").fill("Captured refund");
      await page.getByLabel("Expected output (optional)").fill("Refunds are available within 30 days.");
      await page.getByRole("button", { name: "Capture into suite" }).click();
      await page.getByText("Capture result returned by the direct server.").waitFor();
      await page.getByText("captured-refund").first().waitFor();
    });

    await test.step("direct connections: server, agent servers, health/agents, add, OAuth replacement, remove", async () => {
      await page.getByRole("link", { name: "Connections", exact: true }).click();
      await page.waitForURL("**/direct/connections");
      await page.getByRole("heading", { name: "Server & agent connections" }).waitFor();
      await page.getByRole("heading", { name: "Spectra server (direct)" }).waitFor();
      await page.getByRole("heading", { name: "Agent server connections" }).waitFor();
      await page.getByRole("heading", { name: "Connect with OAuth" }).waitFor();
      await page.getByRole("heading", { name: "Agent targets (direct)" }).waitFor();
      await page.getByText("Hosted-only connection types.").waitFor();
      await page.getByText("Local workspace").first().waitFor();

      const existingRow = page.locator(".revision-row", { hasText: "Existing agent server" });
      await existingRow.waitFor();
      await existingRow.locator("code", { hasText: "agent-existing" }).waitFor();
      await existingRow.getByRole("button", { name: "Health" }).click();
      await existingRow.locator("summary", { hasText: "Health result" }).waitFor();
      await existingRow.getByRole("button", { name: "Agents" }).click();
      await existingRow.getByText(/Agents \(2\): Support agent, Billing agent/).waitFor();

      await page.getByRole("button", { name: "Add connection" }).click();
      const connectDialog = page.getByRole("dialog", { name: "Add agent-server connection" });
      await connectDialog.getByLabel("Base URL").fill("https://agents2.example.test");
      await connectDialog.getByLabel("API key").fill("agent-secret-key");
      await connectDialog.getByLabel("Label (optional)").fill("Direct agent server");
      await connectDialog.getByRole("button", { name: "Connect agent server" }).click();
      await page.getByText("Connected agent server and discovered agents.").waitFor();
      await page.locator(".revision-row", { hasText: "Direct agent server" }).waitFor();

      const oauthSection = page.locator("section.panel", { hasText: "Connect with OAuth" });
      await oauthSection.getByLabel("Agent server base URL").fill("https://oauth-agent.example.test");
      await oauthSection.getByLabel("Label (optional)").fill("Direct OAuth server");
      await oauthSection.getByRole("button", { name: "Start OAuth" }).click();
      await oauthSection.getByRole("link", { name: /agent-server\.example\.test\/oauth\/authorize/ }).waitFor();
      await oauthSection.locator(".status-pill.status-ready").waitFor({ timeout: 20_000 });
      await oauthSection.getByText(/Connected agent-/).waitFor();
      await page.locator(".revision-row", { hasText: "Agent server OAuth" }).waitFor();

      await existingRow.getByRole("button", { name: "Remove" }).click();
      const removeDialog = page.getByRole("alertdialog", { name: "Remove Existing agent server?" });
      await removeDialog.getByRole("button", { name: "Remove connection" }).click();
      await page.getByText("Agent server connection removed.").waitFor();
      await expect(page.locator(".revision-row", { hasText: "Existing agent server" })).toHaveCount(0);
      await shot(page, "direct-15-connections", "input[type=\"password\"]");

      const connectionsState = (await (
        await fetch(`${fixture.baseUrl}/api/connections`, { headers: { authorization: `Bearer ${fixture.token}` } })
      ).json()) as { connections: Array<{ label: string }> };
      expect(connectionsState.connections.map((entry) => entry.label)).toEqual(["Direct agent server", "Agent server OAuth"]);
    });

    await test.step("direct connection details test, rotate browser key, revoke pairing on both sides", async () => {
      await page.getByRole("link", { name: "Connection details" }).click();
      await page.waitForURL("**/direct/connection");
      await page.getByRole("heading", { name: connectionName }).waitFor();
      await page.getByRole("heading", { name: "Saved pairing metadata" }).waitFor();
      await page.getByRole("button", { name: "Test connection" }).click();
      await expect(page.getByText(/Connection OK · server 0\.2\.0-direct-fixture · API 1\.0 · \d+ capabilities/)).toBeVisible();
      const pageText = await page.locator("body").innerText();
      expect(pageText).not.toContain(fixture.token);
      await page.getByRole("button", { name: "Rotate browser key" }).click();
      await expect(page.getByText(/Browser DPoP key rotated/)).toBeVisible();
      await page.getByRole("button", { name: "Test connection" }).click();
      await expect(page.getByText(/Connection OK/)).toBeVisible();
      await assertDpopKeyNonextractable(page);
      await shot(page, "direct-16-connection-meta", ".kt-description-list");

      const activeBefore = (fixture.pairingState().active as { status: string } | null);
      expect(activeBefore?.status).toBe("active");
      await page.getByRole("button", { name: "Revoke pairing" }).click();
      const dialog = page.getByRole("alertdialog", { name: `Revoke pairing "${connectionName}"?` });
      await dialog.waitFor();
      await dialog.getByRole("button", { name: "Revoke pairing" }).click();
      await page.waitForURL("**/servers");
      await page.getByText("Pairing revoked on both sides.").waitFor();
      await page.getByText("No paired servers yet.").waitFor();
      expect((fixture.pairingState().active as { status: string } | null)?.status).toBe("revoked");
      const storedAfterRevoke = await page.evaluate(() => JSON.stringify({ ...localStorage }));
      expect(storedAfterRevoke).not.toContain(connectionName);
      expect(storedAfterRevoke).not.toContain(fixture.token);
      const serverPairings = await page.evaluate(async (workspace) => {
        const response = await fetch(`/api/workspaces/${workspace}/server-pairings`, { credentials: "include" });
        return (await response.json()) as { pairings?: Array<{ status: string }> };
      }, workspaceId);
      expect(serverPairings.pairings?.some((entry) => entry.status === "revoked")).toBe(true);
    });
  } finally {
    await fixture.close();
  }
});
