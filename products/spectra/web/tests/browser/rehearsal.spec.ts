import { expect, test, type Page } from "@playwright/test";
import { shot } from "./artifacts";
import { signIn } from "./auth";
import { startDirectFixture, type DirectFixture } from "./direct-fixture";

async function reconnectDirect(page: Page, fixture: DirectFixture, name: string): Promise<void> {
  await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
  const row = page.locator(".connection-row", { hasText: name });
  await row.getByRole("button", { name: "Reconnect…" }).click();
  await row.getByLabel(`API token for ${name}`).fill(fixture.token);
  await row.getByRole("button", { name: "Test & reconnect" }).click();
  await page.waitForURL("**/direct");
  await page.getByRole("heading", { name: "Local workspace" }).waitFor();
}

async function optionValue(page: Page, label: string, includes: string): Promise<string> {
  const value = await page
    .getByLabel(label)
    .locator("option")
    .evaluateAll((options, needle) => {
      const found = options.find((option) => (option.textContent ?? "").toLowerCase().includes(String(needle).toLowerCase()));
      return found ? (found as HTMLOptionElement).value : "";
    }, includes);
  expect(value, `option containing ${includes}`).not.toBe("");
  return value;
}

test("uninterrupted managed and direct rehearsal: baseline, regression, fix, rerun, resolve, promote and rollback with reloads", async ({ browser }) => {
  const stamp = Date.now();
  const managedContext = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const managedPage = await managedContext.newPage();
  let currentStep = "managed";
  try {
    await signIn(managedPage, `rehearsal.managed.${stamp}@example.com`, "Rehearsal Managed");
    let goodBaselineRunId = "";
    let brokenRunId = "";
    let fixedRunId = "";

    await test.step("managed: good run → promote baseline → reload", async () => {
      const suiteSelect = managedPage.getByLabel("Suite");
      await expect
        .poll(async () => suiteSelect.locator("option").count(), { timeout: 20_000 })
        .toBeGreaterThan(0);
      const goodTarget = await optionValue(managedPage, "Target", "good");
      await managedPage.getByLabel("Target").selectOption(goodTarget);
      await managedPage.getByRole("button", { name: "Run evaluation" }).click();
      await managedPage.waitForURL(/\/runs\/[0-9a-f-]+$/);
      goodBaselineRunId = managedPage.url().split("/").pop()!;
      await managedPage.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
      await managedPage.getByText("3/3 cases passed").waitFor();
      await managedPage.getByRole("button", { name: "Promote to baseline" }).click();
      const dialog = managedPage.getByRole("dialog", { name: "Promote run to baseline?" });
      await dialog.getByLabel("Baseline label").fill("rehearsal good baseline");
      await dialog.getByRole("button", { name: "Promote to baseline" }).click();
      await managedPage.getByText("Baseline saved: rehearsal good baseline").waitFor();
      await managedPage.reload();
      await managedPage.getByRole("tab", { name: /Compare & regressions/ }).click();
      await managedPage.getByText("Active baseline for this suite: rehearsal good baseline").waitFor();
      await shot(managedPage, "rehearsal-managed-01-baseline");
    });

    await test.step("managed: broken rerun → regression → reload", async () => {
      await managedPage.getByRole("button", { name: "Rerun" }).click();
      const rerunDialog = managedPage.getByRole("dialog", { name: "Rerun suite" });
      await rerunDialog.waitFor();
      const brokenTarget = await optionValue(managedPage, "Rerun target", "broken");
      await rerunDialog.getByLabel("Rerun target").selectOption(brokenTarget);
      await rerunDialog.getByRole("button", { name: "Rerun with selected target" }).click();
      await managedPage.waitForURL((url) => /\/runs\/[0-9a-f-]+$/.test(url.pathname) && !url.toString().endsWith(goodBaselineRunId));
      brokenRunId = managedPage.url().split("/").pop()!;
      await managedPage.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
      await managedPage.getByRole("tab", { name: /Compare & regressions/ }).click();
      await managedPage.locator(".compare-case.cmp-regressed").waitFor({ timeout: 20_000 });
      await expect(managedPage.locator(".compare-case.cmp-regressed")).toHaveCount(1);
      await managedPage.reload();
      await managedPage.getByText("Completed with failures: 1 of 3 case(s) did not pass.").waitFor();
      await managedPage.getByRole("tab", { name: /Compare & regressions/ }).click();
      await managedPage.locator(".compare-case.cmp-regressed").waitFor({ timeout: 20_000 });
      await shot(managedPage, "rehearsal-managed-02-regression");
    });

    await test.step("managed: fix rerun → triage resolve → reload", async () => {
      await managedPage.getByRole("button", { name: "Rerun" }).click();
      const rerunDialog = managedPage.getByRole("dialog", { name: "Rerun suite" });
      await rerunDialog.waitFor();
      const goodTarget = await optionValue(managedPage, "Rerun target", "good");
      await rerunDialog.getByLabel("Rerun target").selectOption(goodTarget);
      await rerunDialog.getByRole("button", { name: "Rerun with selected target" }).click();
      await managedPage.waitForURL((url) => /\/runs\/[0-9a-f-]+$/.test(url.pathname) && !url.toString().endsWith(brokenRunId));
      fixedRunId = managedPage.url().split("/").pop()!;
      await managedPage.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
      await managedPage.getByText("3/3 cases passed").waitFor();
      await managedPage.getByRole("tab", { name: /Compare & regressions/ }).click();
      await expect(managedPage.locator(".compare-case.cmp-regressed")).toHaveCount(0);
      await managedPage.locator(".compare-case.cmp-pass").first().waitFor({ timeout: 20_000 });
      await expect(managedPage.locator(".compare-case.cmp-pass")).toHaveCount(3);
      await expect(managedPage.locator(".comparison-summary")).toContainText("3 total");

      await managedPage.getByRole("link", { name: "Regressions & triage" }).click();
      await managedPage.waitForURL("**/triage");
      await managedPage.getByLabel("Run ID").fill(brokenRunId);
      await managedPage.getByRole("button", { name: "Sync regressions" }).click();
      await managedPage.getByText("Regressions synced from run.").waitFor();
      const row = managedPage.locator(".data-table tbody tr").first();
      await row.waitFor();
      await row.getByRole("link").first().click();
      await managedPage.waitForURL(/\/triage\/[^/]+$/);

      const transition = async (action: string, extras: { reason?: string } = {}) => {
        await managedPage.getByLabel("Action").selectOption({ label: action });
        if (extras.reason) {
          await managedPage.locator("label.field", { hasText: /^Reason/ }).locator("textarea").fill(extras.reason);
        }
        await managedPage.getByRole("button", { name: "Apply transition" }).click();
        await managedPage.getByText(/Transition ".+" recorded\./).waitFor();
      };
      await transition("Confirm regression");
      await managedPage.locator(".status-pill", { hasText: "confirmed" }).first().waitFor();
      await transition("Resolve (reason required)", { reason: "Fixed by rerunning the good target" });
      await managedPage.locator(".status-pill", { hasText: "resolved" }).first().waitFor();
      await managedPage.reload();
      await managedPage.locator(".status-pill", { hasText: "resolved" }).first().waitFor();
      await managedPage.getByText("Fixed by rerunning the good target").first().waitFor();
      await shot(managedPage, "rehearsal-managed-03-resolved");
    });

    await test.step("managed: promote fixed baseline → reload → rollback → reload", async () => {
      await managedPage.goto(`/runs/${fixedRunId}`);
      await managedPage.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 30_000 });
      await managedPage.getByRole("button", { name: "Promote to baseline" }).click();
      const promote = managedPage.getByRole("dialog", { name: "Promote run to baseline?" });
      await promote.getByLabel("Baseline label").fill("rehearsal fixed baseline");
      await promote.getByRole("button", { name: "Promote to baseline" }).click();
      await managedPage.getByText("Baseline saved: rehearsal fixed baseline").waitFor();
      await managedPage.reload();
      await managedPage.getByRole("tab", { name: /Compare & regressions/ }).click();
      await managedPage.getByText("Active baseline for this suite: rehearsal fixed baseline").waitFor();

      await managedPage.getByRole("link", { name: "Baselines", exact: true }).click();
      await managedPage.waitForURL("**/baselines");
      await managedPage.locator(".baseline-active").getByText("rehearsal fixed baseline").waitFor();
      const goodRow = managedPage.locator(".simple-list li", { hasText: "rehearsal good baseline" }).first();
      await goodRow.getByRole("button", { name: "Roll back to this baseline" }).click();
      const rollback = managedPage.getByRole("dialog", { name: "Roll back baseline?" });
      await rollback.getByLabel("Rollback reason").fill("Rollback rehearsal to verified good baseline");
      await rollback.getByRole("button", { name: "Roll back baseline" }).click();
      await managedPage.getByText(/Rolled back .*rehearsal good baseline.*Prior evidence was preserved/).waitFor();
      await managedPage.locator(".baseline-active").getByText("rehearsal good baseline").waitFor();
      await managedPage.reload();
      await managedPage.locator(".baseline-active").getByText("rehearsal good baseline").waitFor();
      expect(await managedPage.locator(".baseline-audit").innerText()).toContain("Rollback rehearsal to verified good baseline");
      await shot(managedPage, "rehearsal-managed-04-rolled-back");
    });

    currentStep = "direct";
    const fixture = await startDirectFixture({ token: "rehearsal-direct-token", runRunningPolls: 0 });
    const directContext = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const direct = await directContext.newPage();
    const connectionName = "Rehearsal direct server";
    try {
      await direct.goto("/servers");
      await direct.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
      await direct.getByLabel("Display name (optional)").fill(connectionName);
      await direct.getByLabel("Server URL").fill(fixture.baseUrl);
      await direct.getByLabel("API token").fill(fixture.token);
      await direct.getByRole("button", { name: "Test connection and open workspace" }).click();
      await direct.waitForURL("**/direct");
      await direct.getByRole("heading", { name: "Local workspace" }).waitFor();

      await test.step("direct: good run → promote baseline → reload reconnect", async () => {
        await direct.getByRole("button", { name: "Run suite on this server" }).click();
        const result = direct.locator(".direct-run-result");
        await result.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
        await result.getByText("100%", { exact: true }).first().waitFor();
        await direct.getByLabel("Baseline label on your server").fill("rehearsal direct good");
        await direct.getByRole("button", { name: "Promote to baseline" }).click();
        const dialog = direct.getByRole("dialog", { name: "Promote run to active baseline?" });
        await dialog.getByRole("button", { name: "Promote to baseline" }).click();
        await direct.getByText(/Baseline saved on your server/).waitFor();
        await direct.reload();
        await reconnectDirect(direct, fixture, connectionName);
        await direct.getByText(/Active baseline: .*rehearsal direct good/).waitFor();
        await shot(direct, "rehearsal-direct-01-baseline");
      });

      await test.step("direct: broken rerun → compare regression → reload reconnect", async () => {
        await direct.getByLabel("Direct target").selectOption("targets/wrong-agent.yaml");
        await direct.getByRole("button", { name: "Run suite on this server" }).click();
        const result = direct.locator(".direct-run-result");
        await result.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
        await result.getByText("66.7%", { exact: true }).first().waitFor();
        await direct.getByRole("link", { name: "Open result bundle" }).click();
        await direct.waitForURL("**/direct/results?bundle=*");
        await direct.getByLabel("Baseline bundle").selectOption("bundle-direct-run-1");
        await direct.getByLabel("Candidate bundle").selectOption("bundle-direct-run-2");
        await direct.getByRole("button", { name: "Compare on server" }).click();
        await direct.locator(".compare-case.cmp-regressed").waitFor();
        await expect(direct.locator(".compare-case.cmp-regressed")).toHaveCount(1);
        await direct.getByText("1 regressed").first().waitFor();
        await direct.reload();
        await reconnectDirect(direct, fixture, connectionName);
        await shot(direct, "rehearsal-direct-02-regression");
      });

      await test.step("direct: fix rerun → clean compare → triage resolve → reload", async () => {
        await direct.getByRole("link", { name: "Workspace", exact: true }).click();
        await direct.waitForURL("**/direct");
        await direct.getByLabel("Direct target").selectOption("targets/fixture.yaml");
        await direct.getByRole("button", { name: "Run suite on this server" }).click();
        const result = direct.locator(".direct-run-result");
        await result.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
        await result.getByText("100%", { exact: true }).first().waitFor();
        await direct.getByRole("link", { name: "Open result bundle" }).click();
        await direct.waitForURL("**/direct/results?bundle=*");
        await direct.getByLabel("Baseline bundle").selectOption("bundle-direct-run-1");
        await direct.getByLabel("Candidate bundle").selectOption("bundle-direct-run-3");
        await direct.getByRole("button", { name: "Compare on server" }).click();
        await direct.locator(".compare-case.cmp-pass").first().waitFor({ timeout: 20_000 });
        await expect(direct.locator(".compare-case.cmp-regressed")).toHaveCount(0);
        await expect(direct.locator(".compare-case.cmp-pass")).toHaveCount(3);
        await expect(direct.locator(".comparison-summary")).toContainText("3 unchanged pass");

        await direct.getByRole("link", { name: "Regressions & triage" }).click();
        await direct.waitForURL("**/direct/triage");
        const row = direct.locator(".data-table tbody tr", { hasText: "States the refund window" }).first();
        await row.getByRole("link").click();
        await direct.waitForURL(/\/direct\/triage\/reg-1$/);
        await direct.getByLabel("Action").selectOption("confirm");
        await direct.getByRole("button", { name: "Apply transition" }).click();
        await direct.getByText(/Transition "confirm" recorded\./).waitFor();
        await direct.getByLabel("Action").selectOption("resolve");
        await direct.locator("label.field", { hasText: /^Reason/ }).locator("textarea").fill("Fixed target passes again");
        await direct.getByRole("button", { name: "Apply transition" }).click();
        await direct.getByText(/Transition "resolve" recorded\./).waitFor();
        await direct.locator(".status-pill", { hasText: "resolved" }).first().waitFor();
        await direct.reload();
        await reconnectDirect(direct, fixture, connectionName);
        await direct.getByRole("link", { name: "Regressions & triage" }).click();
        await direct.waitForURL("**/direct/triage");
        await direct.locator(".data-table tbody tr", { hasText: "States the refund window" }).locator(".status-pill.status-resolved").waitFor();
        await shot(direct, "rehearsal-direct-03-resolved");
      });

      await test.step("direct: promote fixed baseline → reload reconnect → rollback → reload reconnect", async () => {
        await direct.getByRole("link", { name: "Results & compare" }).click();
        await direct.waitForURL("**/direct/results");
        await direct.locator(".suite-picker button", { hasText: "bundle-direct-run-3" }).click();
        await direct.getByPlaceholder("e.g. good agent baseline").fill("rehearsal direct fixed");
        await direct.locator(".promote-row").getByRole("button", { name: "Promote to baseline" }).click();
        const promote = direct.getByRole("dialog", { name: "Promote bundle to active baseline?" });
        await promote.getByRole("button", { name: "Promote to baseline" }).click();
        await direct.getByText(/is now the active baseline for support on your server/).waitFor();
        await direct.reload();
        await reconnectDirect(direct, fixture, connectionName);
        await direct.getByRole("link", { name: "Baselines", exact: true }).click();
        await direct.waitForURL("**/direct/baselines");
        await direct.locator(".baseline-active").getByText("rehearsal direct fixed").waitFor();

        const goodRow = direct.locator(".simple-list li", { hasText: "rehearsal direct good" }).first();
        await goodRow.getByRole("button", { name: "Roll back to this baseline" }).click();
        const rollback = direct.getByRole("dialog", { name: "Roll back baseline?" });
        await rollback.getByLabel("Rollback reason").fill("Direct rollback rehearsal reason");
        await rollback.getByRole("button", { name: "Roll back baseline" }).click();
        await direct.getByText(/Rolled back .*rehearsal direct good.*Prior evidence was preserved/).waitFor();
        await direct.locator(".baseline-active").getByText("rehearsal direct good").waitFor();
        await direct.reload();
        await reconnectDirect(direct, fixture, connectionName);
        await direct.getByRole("link", { name: "Baselines", exact: true }).click();
        await direct.waitForURL("**/direct/baselines");
        await direct.locator(".baseline-active").getByText("rehearsal direct good").waitFor();
        expect(await direct.locator(".baseline-audit").innerText()).toContain("Direct rollback rehearsal reason");
        expect(await direct.locator(".simple-list li").count()).toBe(3);
        await shot(direct, "rehearsal-direct-04-rolled-back");
      });
    } finally {
      await directContext.close();
      await fixture.close();
    }
  } finally {
    await managedContext.close();
    void currentStep;
  }
});
