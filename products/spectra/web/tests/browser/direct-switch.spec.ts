import { expect, test, type Page } from "@playwright/test";
import { shot } from "./artifacts";
import { startDirectFixture, type DirectFixture } from "./direct-fixture";

async function connectNew(page: Page, fixture: DirectFixture, name: string): Promise<void> {
  await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
  await page.getByLabel("Display name (optional)").fill(name);
  await page.getByLabel("Server URL").fill(fixture.baseUrl);
  await page.getByLabel("API token").fill(fixture.token);
  await page.getByRole("button", { name: "Test connection and open workspace" }).click();
  await page.waitForURL("**/direct");
  await page.locator(".direct-name", { hasText: name }).waitFor();
}

async function reconnectSaved(page: Page, fixture: DirectFixture, name: string, workspaceName: string): Promise<void> {
  await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
  const row = page.locator(".connection-row", { hasText: name });
  await row.getByRole("button", { name: "Reconnect…" }).click();
  await row.getByLabel(`API token for ${name}`).fill(fixture.token);
  await row.getByRole("button", { name: "Test & reconnect" }).click();
  await page.waitForURL("**/direct");
  await page.locator(".direct-name", { hasText: name }).waitFor();
  await page.getByRole("heading", { name: workspaceName }).waitFor();
}

test("direct server switching keeps overlapping IDs isolated, guards edits and drops mid-run state", async ({ page }) => {
  const fixtureA = await startDirectFixture({
    token: "server-a-token",
    workspaceName: "Server A workspace",
    runRunningPolls: 60,
  });
  const fixtureB = await startDirectFixture({
    token: "server-b-token",
    workspaceName: "Server B workspace",
  });
  try {
    await page.goto("/servers");
    await connectNew(page, fixtureA, "Server A");
    await page.getByRole("heading", { name: "Server A workspace" }).waitFor();

    await test.step("edit and publish a profile on A, then protect unsaved edits on server switch", async () => {
      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("link", { name: /Support agent/ }).first().click();
      await page.waitForURL("**/direct/profiles/support-agent");
      await page.getByRole("heading", { name: "Support agent", level: 1 }).waitFor();
      const editor = page.getByLabel("Profile bundle draft (direct schema)");
      const base = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
      await editor.fill(JSON.stringify({ ...base, description: "Edited on server A" }, null, 2));
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved on the self-hosted server.").waitFor();
      await page.getByRole("button", { name: "Publish revision" }).click();
      await page.getByText("Published an immutable revision.").waitFor();

      await editor.fill(JSON.stringify({ ...base, description: "Unsaved server A edit" }, null, 2));
      await page.getByRole("link", { name: "Switch server" }).click();
      const guard = page.getByRole("dialog", { name: "Discard unsaved edits?" });
      await guard.waitFor();
      await guard.getByRole("button", { name: "Cancel" }).click();
      expect(page.url()).toContain("/direct/profiles/support-agent");
      expect(await editor.inputValue()).toContain("Unsaved server A edit");
      await page.getByRole("link", { name: "Switch server" }).click();
      const guardAgain = page.getByRole("dialog", { name: "Discard unsaved edits?" });
      await guardAgain.waitFor();
      await guardAgain.getByRole("button", { name: "Discard and continue" }).click();
      await page.waitForURL("**/servers");
    });

    await test.step("connect server B with overlapping resource IDs and verify isolated catalog data", async () => {
      await connectNew(page, fixtureB, "Server B");
      await page.getByRole("heading", { name: "Server B workspace" }).waitFor();
      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("link", { name: /Support agent/ }).first().click();
      await page.waitForURL("**/direct/profiles/support-agent");
      await page.getByText(/published r\d+/).first().waitFor();
      const editor = page.getByLabel("Profile bundle draft (direct schema)");
      await expect.poll(async () => (await editor.inputValue()).length, { timeout: 10_000 }).toBeGreaterThan(10);
      const draftB = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
      expect(draftB.description).toBe("Answers support questions using workspace policy.");
      expect(await page.locator("body").innerText()).not.toContain("Edited on server A");

      // Both servers expose the same suite/profile/target IDs but B has no runs.
      await page.getByRole("link", { name: "Results & compare" }).click();
      await page.waitForURL("**/direct/results");
      await page.getByText(/No result bundles/i).waitFor();
      await shot(page, "direct-switch-01-server-b");
    });

    await test.step("switch back to A with explicit reconnect and see A data persisted", async () => {
      await page.getByRole("link", { name: "Switch server" }).click();
      await page.waitForURL("**/servers");
      await reconnectSaved(page, fixtureA, "Server A", "Server A workspace");
      await page.getByRole("link", { name: "Agent profiles", exact: true }).click();
      await page.waitForURL("**/direct/profiles");
      await page.getByRole("link", { name: /Support agent/ }).first().click();
      await page.waitForURL("**/direct/profiles/support-agent");
      await page.getByText(/published r\d+/).first().waitFor();
      const editor = page.getByLabel("Profile bundle draft (direct schema)");
      await expect.poll(async () => (await editor.inputValue()).length, { timeout: 10_000 }).toBeGreaterThan(10);
      expect(JSON.parse(await editor.inputValue()).description).toBe("Edited on server A");
    });

    let runningRunId = "";
    await test.step("switch servers while a run is running and ensure stale state never lands", async () => {
      await page.getByRole("link", { name: "Workspace", exact: true }).click();
      await page.waitForURL("**/direct");
      await page.getByRole("heading", { name: "Server A workspace" }).waitFor();
      await page.getByRole("button", { name: "Run suite on this server" }).click();
      const running = page.locator(".direct-run-result .status-pill.status-running");
      await running.waitFor({ timeout: 15_000 });
      const resultCard = page.locator(".direct-run-result");
      runningRunId = ((await resultCard.locator("h3 .mono").innerText()) || "").trim();
      expect(runningRunId.length).toBeGreaterThan(0);
      // Slow the next A status poll so its response resolves only after switching to B.
      await page.route(`${fixtureA.baseUrl}/api/runs/*/status`, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await route.continue();
      });
      await page.getByRole("link", { name: "Switch server" }).click();
      await page.waitForURL("**/servers");
      await reconnectSaved(page, fixtureB, "Server B", "Server B workspace");
      await page.waitForTimeout(1800);
      expect(await page.locator(".direct-run-result").count()).toBe(0);
      expect(await page.locator("body").innerText()).not.toContain(runningRunId);
      await page.unroute(`${fixtureA.baseUrl}/api/runs/*/status`);
    });

    await test.step("A run completed on its own server and stays isolated from B", async () => {
      await page.getByRole("link", { name: "Switch server" }).click();
      await page.waitForURL("**/servers");
      await reconnectSaved(page, fixtureA, "Server A", "Server A workspace");
      await expect
        .poll(
          async () => {
            const results = await fetch(`${fixtureA.baseUrl}/api/results`, {
              headers: { authorization: `Bearer ${fixtureA.token}` },
            }).then((response) => response.json() as Promise<{ results?: unknown[] }>);
            return results.results?.length ?? 0;
          },
          { timeout: 30_000, intervals: [500, 1000, 1500] },
        )
        .toBe(1);
      const resultsA = await fetch(`${fixtureA.baseUrl}/api/results`, {
        headers: { authorization: `Bearer ${fixtureA.token}` },
      }).then((response) => response.json() as Promise<{ results?: unknown[] }>);
      expect(resultsA.results?.length).toBe(1);
      const resultsB = await fetch(`${fixtureB.baseUrl}/api/results`, {
        headers: { authorization: `Bearer ${fixtureB.token}` },
      }).then((response) => response.json() as Promise<{ results?: unknown[] }>);
      expect(resultsB.results?.length ?? 0).toBe(0);
      await shot(page, "direct-switch-02-server-a-restored");
    });
  } finally {
    await fixtureA.close();
    await fixtureB.close();
  }
});

test("direct connection failure explains CORS and local-network permission recovery", async ({ page }) => {
  await page.goto("/servers");
  await page.getByRole("heading", { name: "Connect a self-hosted Spectra server" }).waitFor();
  await page.route("**/api/capabilities", (route) => route.abort());
  await page.getByLabel("Server URL").fill("http://127.0.0.1:4320");
  await page.getByRole("button", { name: "Test connection and open workspace" }).click();
  const alert = page.getByRole("alert").filter({ hasText: /Could not reach the self-hosted server/ });
  await alert.waitFor();
  await alert.getByText(/allow local network permission/i).waitFor();
  await alert.getByText(/EVALS_CORS_ORIGINS/).waitFor();
  await shot(page, "direct-switch-03-denied-copy");
});
