import { expect, type Page } from "@playwright/test";
import type { DirectFixture } from "./direct-fixture";

export async function signInForDirect(
  page: Page,
  options: { email?: string; name?: string } = {},
): Promise<{ workspaceId: string; email: string }> {
  const email = options.email ?? `direct.pairing.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.com`;
  const name = options.name ?? "Direct Pairing User";
  await page.goto("/login");
  const emailField = page.getByLabel("Email");
  await emailField.waitFor();
  await emailField.fill(email);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue to workspace" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.locator("h1").first().waitFor();
  const session = await page.evaluate(async () => {
    const identity = localStorage.getItem("spectra.devIdentity.v1");
    const parsed = identity ? (JSON.parse(identity) as { email?: string; name?: string }) : null;
    const headers: Record<string, string> = { accept: "application/json" };
    if (parsed?.email) headers["x-spectra-account-email"] = parsed.email;
    if (parsed?.name) headers["x-spectra-account-name"] = parsed.name;
    const response = await fetch("/api/session", { credentials: "include", headers });
    return (await response.json()) as { account?: { email?: string }; workspaces?: Array<{ id: string }> };
  });
  const workspaceId = session.workspaces?.[0]?.id;
  if (!workspaceId) throw new Error("Direct pairing test sign-in did not provision a workspace");
  return { workspaceId, email: session.account?.email ?? email };
}

export interface PairedFixtureOptions {
  name?: string;
  workspaceId: string;
  permissions?: string[];
  issuer?: string;
}

export async function createFixturePairingCode(page: Page, fixture: DirectFixture, options: PairedFixtureOptions) {
  await page.goto("/servers");
  const origin = options.issuer ?? new URL(page.url()).origin;
  return fixture.createPairingCode({
    workspaceId: options.workspaceId,
    issuer: origin,
    ...(options.permissions ? { permissions: options.permissions } : {}),
  });
}

export async function pairFixture(
  page: Page,
  fixture: DirectFixture,
  options: PairedFixtureOptions,
): Promise<{ code: string }> {
  await page.goto("/servers");
  await page.getByRole("heading", { name: "Pair a Spectra evaluation server" }).waitFor();
  const origin = options.issuer ?? new URL(page.url()).origin;
  const pairing = fixture.createPairingCode({
    workspaceId: options.workspaceId,
    issuer: origin,
    ...(options.permissions ? { permissions: options.permissions } : {}),
  });
  if (options.name) {
    await page.getByLabel("Display name (optional)").fill(options.name);
  }
  await page.getByLabel("Server URL").fill(fixture.baseUrl);
  await page.getByLabel("Pairing code").fill(pairing.code);
  await page.getByRole("button", { name: "Pair server and open workspace" }).click();
  await page.waitForURL("**/direct");
  return { code: pairing.code };
}

export async function reconnectSavedPairing(page: Page, name: string, workspaceHeading?: string): Promise<void> {
  await page.goto("/servers");
  await page.getByRole("heading", { name: "Pair a Spectra evaluation server" }).waitFor();
  const row = page.locator(".connection-row", { hasText: name });
  await row.getByRole("button", { name: "Connect", exact: true }).click();
  await page.waitForURL("**/direct");
  await page.locator(".direct-name", { hasText: name }).waitFor();
  if (workspaceHeading) await page.getByRole("heading", { name: workspaceHeading }).waitFor();
}

export async function assertNoBrowserSecrets(page: Page, forbidden: string[] = []): Promise<void> {
  const storageDump = await page.evaluate(() => {
    const local = JSON.stringify({ ...localStorage });
    const session = JSON.stringify({ ...sessionStorage });
    return `${local}\n${session}\n${document.cookie}`;
  });
  for (const value of forbidden) {
    if (value) expect(storageDump).not.toContain(value);
  }
  expect(storageDump).toContain("spectra.pairings.v1");
  expect(storageDump).not.toContain("spectra.directConnections.v1");
  expect(storageDump).not.toContain("spectra.activeDirect.v1");
  const hasPlainAccessToken = await page.evaluate(() => {
    const text = `${JSON.stringify({ ...localStorage })}\n${JSON.stringify({ ...sessionStorage })}`;
    return /accessToken|pairingToken|privateKey|"d":/.test(text);
  });
  expect(hasPlainAccessToken).toBe(false);
}

export async function assertDpopKeyNonextractable(page: Page): Promise<void> {
  const result = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("spectra.dpop.v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("keys", { keyPath: "pairingId" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const records = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      const tx = db.transaction("keys", "readonly");
      const request = tx.objectStore("keys").getAll();
      request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>);
      request.onerror = () => reject(request.error);
    });
    if (records.length === 0) return { found: false };
    const key = records[0]!.privateKey as CryptoKey;
    let exported = false;
    try {
      await crypto.subtle.exportKey("jwk", key);
      exported = true;
    } catch {
      exported = false;
    }
    return { found: true, extractable: key.extractable, exported };
  });
  expect(result.found).toBe(true);
  expect(result.extractable).toBe(false);
  expect(result.exported).toBe(false);
}
