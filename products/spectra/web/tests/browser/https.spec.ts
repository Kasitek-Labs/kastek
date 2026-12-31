import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { shot } from "./artifacts";
import { signIn } from "./auth";
import { startDirectFixture } from "./direct-fixture";
import { assertNoBrowserSecrets, pairFixture, signInForDirect } from "./direct-pairing";
import { selectSharedOption } from "./shared-controls";

test.use({ ignoreHTTPSErrors: true });

const CERT_DIR = "/tmp/opencode/spectra-http-test/certs";

function tlsOptions(): { cert: string; key: string } | null {
  const certPath = path.join(CERT_DIR, "cert.pem");
  const keyPath = path.join(CERT_DIR, "key.pem");
  if (!existsSync(certPath) || !existsSync(keyPath)) return null;
  return { cert: readFileSync(certPath, "utf8"), key: readFileSync(keyPath, "utf8") };
}

test("direct server over local HTTPS with a trusted self-signed certificate completes a run", async ({ page }) => {
  const tls = tlsOptions();
  test.skip(!tls, "OpenSSL is unavailable so the local HTTPS test certificate was not generated");
  const fixture = await startDirectFixture({
    token: "https-direct-token",
    workspaceName: "HTTPS direct workspace",
    tls: tls!,
    runRunningPolls: 0,
  });
  try {
    expect(fixture.baseUrl.startsWith("https://127.0.0.1:")).toBe(true);
    const { workspaceId } = await signInForDirect(page);
    await pairFixture(page, fixture, { name: "HTTPS direct", workspaceId });
    await page.getByRole("heading", { name: "HTTPS direct workspace" }).waitFor();
    await page.getByRole("button", { name: "Run suite on this server" }).click();
    const result = page.locator(".direct-run-result");
    await result.locator(".status-pill.status-completed").waitFor({ timeout: 20_000 });
    await result.getByText("100%", { exact: true }).first().waitFor();
    await assertNoBrowserSecrets(page, ["https-direct-token"]);
    await shot(page, "https-direct-01-run");
    await page.getByRole("link", { name: "Connection details" }).click();
    await page.waitForURL("**/direct/connection");
    await page.getByRole("button", { name: "Test connection" }).click();
    await page.getByText(/Connection OK/).waitFor();
  } finally {
    await fixture.close();
  }
});

test("managed HTTPS HTTP-JSON target verifies TLS trust and completes a passing run", async ({ page }) => {
  const tls = tlsOptions();
  test.skip(!tls, "OpenSSL is unavailable so the local HTTPS test certificate was not generated");
  const observedInputs: string[] = [];
  const agent = createHttpsServer({ cert: tls!.cert, key: tls!.key }, (request, response) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(raw || "{}") as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      const input = String(parsed.input ?? parsed.message ?? parsed.prompt ?? "");
      observedInputs.push(input);
      const lower = input.toLowerCase();
      let output = "target reply";
      if (lower.includes("hello")) output = "Hello! How can I help?";
      else if (lower.includes("refund") || lower.includes("return")) output = "Refunds are available within 30 days.";
      else if (lower.includes("open") || lower.includes("hours")) output = "We are open Monday to Friday.";
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ output }));
    });
  });
  await new Promise<void>((resolve) => agent.listen(0, "127.0.0.1", resolve));
  const address = agent.address() as AddressInfo;
  const agentUrl = `https://127.0.0.1:${address.port}/agent`;
  try {
    const stamp = Date.now();
    await signIn(page, `https.target.${stamp}@example.com`, "HTTPS Target Browser");

    await page.getByRole("link", { name: "Targets", exact: true }).click();
    await page.waitForURL("**/targets");
    await page.getByRole("link", { name: "New target" }).click();
    await page.waitForURL("**/targets/new");
    await page.getByLabel("Name", { exact: true }).fill("Local HTTPS agent");
    await selectSharedOption(page, "Target type", /HTTP JSON endpoint/);
    await page.getByLabel("Endpoint URL", { exact: true }).fill(agentUrl);
    await page.getByLabel("Reply output path").fill("output");
    await page.getByLabel("Request body template").fill('{"message":"{{input}}"}');
    await page.getByRole("button", { name: "Create target" }).click();
    await page.waitForURL(/\/targets\/[0-9a-f-]+$/);
    await page.getByRole("heading", { name: "Local HTTPS agent" }).waitFor();
    await page.getByRole("button", { name: "Test target" }).click();
    await page.getByText("Reply received").waitFor();
    const targetId = page.url().split("/").pop()!;
    await shot(page, "https-managed-01-target-tested");

    await page.getByRole("link", { name: "Use in job", exact: true }).click();
    await page.waitForURL("**/runs?target=*");
    await expect(page.getByLabel("Run target")).toContainText("Local HTTPS agent");
    await page.getByText(/Ready: 3 planned trial\(s\)/).waitFor();
    await page.getByRole("button", { name: "Run evaluation" }).click();
    await page.waitForURL(/\/runs\/[0-9a-f-]+$/);
    await page.locator(".page-head .status-pill.status-completed").waitFor({ timeout: 60_000 });
    await page.locator(".run-progress").getByText("3/3", { exact: true }).waitFor();
    expect(observedInputs.length).toBeGreaterThanOrEqual(3);
    await page.reload();
    await page.locator(".run-progress").getByText("3/3", { exact: true }).waitFor();
    await shot(page, "https-managed-02-run-passed");
  } finally {
    agent.closeAllConnections();
    await new Promise<void>((resolve) => agent.close(() => resolve()));
  }
});

test("direct server with a mismatched CORS origin fails closed with actionable copy", async ({ page }) => {
  const fixture = await startDirectFixture({
    token: "cors-token",
    allowedOrigins: ["https://allowed-origin.example.test"],
  });
  try {
    await signInForDirect(page);
    await page.goto("/servers");
    await page.getByRole("heading", { name: "Pair a Spectra evaluation server" }).waitFor();
    await page.getByLabel("Display name (optional)").fill("CORS blocked server");
    await page.getByLabel("Server URL").fill(fixture.baseUrl);
    await page.getByLabel("Pairing code").fill("spc_cors_test_code");
    await page.getByRole("button", { name: "Pair server and open workspace" }).click();
    const alert = page.getByRole("alert").filter({ hasText: /Could not reach the self-hosted server/ });
    await alert.waitFor();
    await alert.getByText(/EVALS_CORS_ORIGINS/).waitFor();
    expect(page.url()).toContain("/servers");
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(stored).not.toContain("cors-token");
    expect(stored).not.toContain(fixture.baseUrl);
    await shot(page, "https-direct-02-cors-denied");
  } finally {
    await fixture.close();
  }
});
