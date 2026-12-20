import { expect, test, type Page } from "@playwright/test";
import { shot } from "./artifacts";
import { startDirectFixture, type DirectFixture } from "./direct-fixture";

async function reconnectSaved(page: Page, fixture: DirectFixture, name: string): Promise<void> {
  await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
  const row = page.locator(".connection-row", { hasText: name });
  await row.getByRole("button", { name: "Reconnect…" }).click();
  await row.getByLabel(`API token for ${name}`).fill(fixture.token);
  await row.getByRole("button", { name: "Test & reconnect" }).click();
  await page.waitForURL("**/direct");
}

async function editProfileDescription(page: Page, description: string, expectedRevision: string): Promise<void> {
  await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
  await page.waitForURL("**/direct/profiles");
  await page.getByRole("link", { name: /Support agent/ }).first().click();
  await page.waitForURL("**/direct/profiles/support-agent");
  await page.getByRole("heading", { name: "Support agent", level: 1 }).waitFor();
  await page.getByText(/published r\d+/).first().waitFor();
  const editor = page.getByLabel("Profile bundle draft (direct schema)");
  await expect.poll(async () => (await editor.inputValue()).length, { timeout: 10_000 }).toBeGreaterThan(10);
  const base = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
  await editor.fill(JSON.stringify({ ...base, description }, null, 2));
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved on the self-hosted server.").waitFor();
  await page.getByRole("button", { name: "Publish revision" }).click();
  await page.getByText("Published an immutable revision.").waitFor();
  await page.getByText(expectedRevision).waitFor();
}

async function launchPlanAndClose(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Preview saved revision" }).click();
  await page.getByText("Plan is valid and ready to run.").waitFor();
  await page.getByRole("button", { name: "Launch execution" }).click();
  await page.getByText("Plan execution queued.").waitFor();
  const executionDialog = page.getByRole("dialog", { name: /Execution exec-/ });
  await executionDialog.waitFor();
  await executionDialog.locator(".status-pill.status-completed").first().waitFor();
  await executionDialog.locator(".status-pill.status-passing").first().waitFor();
  await executionDialog.getByRole("button", { name: "Close" }).click();
}

test("direct workspace upgrade, reconnect, post-upgrade plan execution and backup restore preserve React data", async ({ page }) => {
  const connectionName = "Upgrade server";
  const token = "upgrade-token-v1";
  let fixture = await startDirectFixture({
    token,
    workspaceName: "Upgrade direct workspace",
    serverVersion: "0.2.0-original",
    runRunningPolls: 0,
  });
  const port = Number(new URL(fixture.baseUrl).port);
  let replacement: DirectFixture | null = null;
  try {
    await page.goto("/servers");
    await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
    await page.getByLabel("Display name (optional)").fill(connectionName);
    await page.getByLabel("Server URL").fill(fixture.baseUrl);
    await page.getByLabel("API token").fill(token);
    await page.getByRole("button", { name: "Test connection and open workspace" }).click();
    await page.waitForURL("**/direct");
    await page.getByRole("heading", { name: "Upgrade direct workspace" }).waitFor();
    expect(page.url()).toContain("/direct");

    await test.step("pre-upgrade: edit profile, create and execute plan, promote baseline", async () => {
      await editProfileDescription(page, "Pre-upgrade profile", "published r2");

      await page.getByRole("link", { name: "Regression plans", exact: true }).click();
      await page.waitForURL("**/direct/plans");
      await page.getByRole("button", { name: "New plan" }).click();
      const dialog = page.getByRole("dialog", { name: "New regression plan" });
      await dialog.getByLabel("Preset").selectOption("quick-smoke");
      await dialog.getByLabel("Plan ID (optional)").fill("upgrade-plan");
      await dialog.getByLabel("Name", { exact: true }).fill("Upgrade plan");
      await dialog.getByLabel("Profile ID (optional)").fill("support-agent");
      await dialog.getByLabel("Profile revision (agent-change plans)").fill("2");
      await dialog.getByLabel("Suite IDs (comma-separated)").fill("support");
      await dialog.getByLabel("Target ID (optional)").fill("fixture-good");
      await dialog.getByRole("button", { name: "Create plan" }).click();
      await page.waitForURL("**/direct/plans/upgrade-plan");
      await launchPlanAndClose(page);
      await page.locator(".data-table tbody tr").first().waitFor();
      await shot(page, "upgrade-01-pre-plan-executed");

      await page.getByRole("link", { name: "Workspace", exact: true }).click();
      await page.waitForURL("**/direct");
      await page.getByRole("button", { name: "Run suite on this server" }).click();
      const result = page.locator(".direct-run-result");
      await result.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
      await page.getByLabel("Baseline label on your server").fill("upgrade baseline good");
      await page.getByRole("button", { name: "Promote to baseline" }).click();
      const promote = page.getByRole("dialog", { name: "Promote run to active baseline?" });
      await promote.getByRole("button", { name: "Promote to baseline" }).click();
      await page.getByText(/Baseline saved on your server/).waitFor();
      await page.getByText(/Active baseline: .*upgrade baseline good/).waitFor();
    });

    const backup = fixture.snapshot();
    expect(backup.profiles.find(([id]) => id === "support-agent")?.[1].revisions).toHaveLength(2);
    expect(backup.plans.find(([id]) => id === "upgrade-plan")?.[1].plan.name).toBe("Upgrade plan");
    expect(backup.executions.length).toBe(1);
    expect(backup.baselines.length).toBe(1);
    await fixture.close();
    replacement = await startDirectFixture({
      token,
      port,
      snapshot: backup,
      serverVersion: "0.3.0-upgraded",
      runRunningPolls: 0,
    });
    fixture = replacement;

    await test.step("upgrade server: reload forces reconnect and all pre-upgrade data remains editable", async () => {
      await page.reload();
      await page.waitForURL("**/servers");
      await reconnectSaved(page, fixture, connectionName);
      await page.getByRole("heading", { name: "Upgrade direct workspace" }).waitFor();
      await page.getByRole("link", { name: "Connection details" }).click();
      await page.waitForURL("**/direct/connection");
      await page.locator(".meta-grid").getByText("0.3.0-upgraded").waitFor();
      await shot(page, "upgrade-02-reconnected-new-server");

      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("link", { name: /Support agent/ }).first().click();
      await page.waitForURL("**/direct/profiles/support-agent");
      await page.getByText("published r2").waitFor();
      expect(JSON.parse(await page.getByLabel("Profile bundle draft (direct schema)").inputValue()).description).toBe("Pre-upgrade profile");
    });

    await test.step("post-upgrade: publish another revision and execute the plan again", async () => {
      await editProfileDescription(page, "Post-upgrade profile", "published r3");
      await page.getByRole("link", { name: "Regression plans", exact: true }).click();
      await page.waitForURL("**/direct/plans");
      await page.getByRole("link", { name: /Upgrade plan/ }).click();
      await page.waitForURL("**/direct/plans/upgrade-plan");
      await expect(page.locator(".data-table tbody tr").first()).toBeVisible();
      await launchPlanAndClose(page);
      await expect.poll(async () => page.locator(".data-table tbody tr", { hasText: "exec-" }).count(), { timeout: 10_000 }).toBe(2);
      await shot(page, "upgrade-03-post-plan-executed");
    });

    const postUpgradeBackup = fixture.snapshot();
    expect(postUpgradeBackup.executions.length).toBe(2);
    expect(postUpgradeBackup.profiles.find(([id]) => id === "support-agent")?.[1].revisions).toHaveLength(3);

    await test.step("mutate after backup, restore backup, reconnect and verify integrity", async () => {
      await editProfileDescription(page, "Mutated after backup", "published r4");
      const mutated = fixture.snapshot();
      expect(mutated.profiles.find(([id]) => id === "support-agent")?.[1].revisions).toHaveLength(4);
      await fixture.close();
      replacement = await startDirectFixture({
        token,
        port,
        snapshot: postUpgradeBackup,
        serverVersion: "0.3.1-restored",
        runRunningPolls: 0,
      });
      fixture = replacement;
      await page.reload();
      await page.waitForURL("**/servers");
      await reconnectSaved(page, fixture, connectionName);
      await page.getByRole("heading", { name: "Upgrade direct workspace" }).waitFor();

      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("link", { name: /Support agent/ }).first().click();
      await page.waitForURL("**/direct/profiles/support-agent");
      await page.getByText("published r3").waitFor();
      expect(JSON.parse(await page.getByLabel("Profile bundle draft (direct schema)").inputValue()).description).toBe("Post-upgrade profile");
      expect(await page.locator("body").innerText()).not.toContain("Mutated after backup");

      await page.getByRole("link", { name: "Regression plans", exact: true }).click();
      await page.waitForURL("**/direct/plans");
      await page.getByRole("link", { name: /Upgrade plan/ }).click();
      await page.waitForURL("**/direct/plans/upgrade-plan");
      await expect.poll(async () => page.locator(".data-table tbody tr", { hasText: "exec-" }).count(), { timeout: 10_000 }).toBe(2);

      await page.getByRole("link", { name: "Baselines", exact: true }).click();
      await page.waitForURL("**/direct/baselines");
      await page.locator(".baseline-active").getByText("upgrade baseline good").waitFor();
      expect(fixture.snapshot()).toEqual(postUpgradeBackup);
      await shot(page, "upgrade-04-restored-integrity");
    });
  } finally {
    if (replacement) await replacement.close().catch(() => undefined);
    else await fixture.close().catch(() => undefined);
  }
});
