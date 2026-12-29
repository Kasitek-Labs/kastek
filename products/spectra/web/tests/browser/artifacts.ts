import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

export const ARTIFACTS_DIR = process.env.SPECTRA_BROWSER_ARTIFACTS || "/tmp/opencode/spectra-browser-artifacts";
mkdirSync(ARTIFACTS_DIR, { recursive: true });

export function artifactPath(name: string): string {
  return path.join(ARTIFACTS_DIR, name);
}

/**
 * Capture a screenshot with personal/sensitive values masked. Screenshots are
 * written to the approved temporary artifact directory, never into the repo.
 */
export async function shot(page: Page, name: string, extraMask?: string): Promise<void> {
  const selector = [
    ".kt-account-wrap",
    ".copy-field",
    'input[type="password"]',
    ...(extraMask ? [extraMask] : []),
  ].join(", ");
  const mask = page.locator(selector);
  await page.screenshot({
    path: artifactPath(`${name}.png`),
    fullPage: true,
    mask: [mask],
    maskColor: "#c9ced6",
  });
}

export async function apiJson<T = Record<string, unknown>>(
  page: Page,
  url: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<{ status: number; body: T }> {
  return await page.evaluate(
    async ({ url: target, method, body, headers }) => {
      const allHeaders = { ...(headers ?? {}) };
      const hasHeaders = Object.keys(allHeaders).length > 0;
      const response = await fetch(target, {
        method: method ?? "GET",
        credentials: "include",
        ...(method && method !== "GET"
          ? {
              headers: { "content-type": "application/json", ...allHeaders },
              body: JSON.stringify(body ?? {}),
            }
          : hasHeaders
            ? { headers: allHeaders }
            : {}),
      });
      let parsed: unknown = null;
      try {
        parsed = await response.json();
      } catch {
        parsed = null;
      }
      return { status: response.status, body: parsed as never };
    },
    { url, method: init?.method, body: init?.body, headers: init?.headers },
  );
}
