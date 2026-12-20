import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";
import { shot } from "./artifacts";
import { ORY_TEST_ISSUER, startOryBrowserStub } from "./ory-fixture";

const SESSION_SECRET = "ory-browser-session-secret-value-long-enough-1234";

function expiredSessionCookie(): string {
  const payload = Buffer.from(
    JSON.stringify({
      iss: ORY_TEST_ISSUER,
      sub: "ory-browser-alice",
      email: "alice.browser@example.com",
      name: "Alice Browser",
      exp: Math.floor(Date.now() / 1000) - 60,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `v1.${payload}.${signature}`;
}

test("HTTPS Ory and Core browser sign-in, callback, logout, expiry, cancellation and revocation", async ({ page, context }) => {
  const stub = await startOryBrowserStub();
  const originalOrgs = stub.scenario.orgsBySubject["ory-browser-alice"]!;
  try {
    await page.goto("https://127.0.0.1:3180/login?returnTo=%2Fruns");
    await page.getByRole("heading", { name: "Sign in to Spectra" }).waitFor();
    await page.getByRole("link", { name: "Continue with KasiTek" }).click();
    await page.waitForURL("https://127.0.0.1:3180/runs");

    await page.getByLabel("Switch workspace").waitFor();
    const options = await page.getByLabel("Switch workspace").locator("option").allInnerTexts();
    expect(options).toContain("Acme Browser Org");
    expect(options).toContain("Personal workspace");
    expect(options).not.toContain("Disabled Browser Org");

    const cookies = await context.cookies("https://127.0.0.1:3180");
    const sessionCookie = cookies.find((cookie) => cookie.name === "kasitek_spectra_session");
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie!.secure).toBe(true);
    expect(sessionCookie!.httpOnly).toBe(true);
    expect(cookies.some((cookie) => cookie.name === "kasitek_spectra_oidc")).toBe(false);

    await page.getByLabel("Switch workspace").selectOption({ label: "Acme Browser Org" });
    await page.waitForURL("**/overview");
    await page.getByRole("heading", { name: "Acme Browser Org", level: 1 }).waitFor();
    await page.locator(".workspace-meta").getByText("editor", { exact: true }).waitFor();
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(storage).not.toContain("spectra-browser-secret");
    expect(storage).not.toContain("browser-core-service-token");
    expect(await page.locator("body").innerText()).not.toContain("browser-core-service-token");

    const apiSession = await page.evaluate(async () => {
      const response = await fetch("/api/session");
      return (await response.json()) as { workspaces: Array<{ id: string; name: string; role: string; limits: { maxCasesPerRun: number } }> };
    });
    const acme = apiSession.workspaces.find((workspace) => workspace.name === "Acme Browser Org");
    expect(acme).toBeTruthy();
    expect(acme!.role).toBe("editor");
    expect(acme!.limits.maxCasesPerRun).toBe(9);
    expect(stub.scenario.tokenRequests).toBe(1);
    await shot(page, "ory-browser-01-signed-in");

    // Core revocation takes effect on the next request without waiting for re-login.
    stub.scenario.orgsBySubject["ory-browser-alice"] = [];
    const denied = await page.evaluate(async (workspaceId) => {
      const response = await fetch(`/api/workspaces/${workspaceId}/suites`);
      return { status: response.status, body: await response.text() };
    }, acme!.id);
    expect(denied.status).toBe(404);
    expect(denied.body).not.toContain("Sample");
    await page.reload();
    await page.locator("h1").first().waitFor();
    const afterRevocation = await page.getByLabel("Switch workspace").locator("option").allInnerTexts();
    expect(afterRevocation).not.toContain("Acme Browser Org");
    expect(afterRevocation).toContain("Personal workspace");
    stub.scenario.orgsBySubject["ory-browser-alice"] = originalOrgs;

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/login/);
    expect(await page.evaluate(async () => (await fetch("/api/session")).status)).toBe(401);
    await page.goto("https://127.0.0.1:3180/runs");
    await page.waitForURL(/\/login/);

    // Cancelled provider flow returns to login with a clear message and no session.
    stub.scenario.cancelNext = true;
    await page.getByRole("link", { name: "Continue with KasiTek" }).click();
    await page.waitForURL(/\/login\?error=cancelled/);
    await page.getByText(/Sign-in was cancelled/).waitFor();
    expect(await page.evaluate(async () => (await fetch("/api/session")).status)).toBe(401);
    expect((await context.cookies("https://127.0.0.1:3180")).some((cookie) => cookie.name === "kasitek_spectra_session")).toBe(false);

    // Expired signed session cookie is rejected and redirects to login.
    await context.addCookies([
      {
        name: "kasitek_spectra_session",
        value: expiredSessionCookie(),
        url: "https://127.0.0.1:3180",
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    await page.goto("https://127.0.0.1:3180/overview");
    await page.waitForURL(/\/login/);
    await page.getByRole("heading", { name: "Sign in to Spectra" }).waitFor();

    // Expired identity token at the callback is rejected with no session.
    await context.clearCookies();
    stub.scenario.expireIdToken = true;
    await page.goto("https://127.0.0.1:3180/login?returnTo=/runs");
    await page.getByRole("link", { name: "Continue with KasiTek" }).click();
    await page.getByText(/Identity token has expired/).waitFor();
    const cookiesAfterExpiredToken = await context.cookies("https://127.0.0.1:3180");
    expect(cookiesAfterExpiredToken.some((cookie) => cookie.name === "kasitek_spectra_session")).toBe(false);
    stub.scenario.expireIdToken = false;
    await shot(page, "ory-browser-02-expired-token");
  } finally {
    await stub.close();
  }
});
