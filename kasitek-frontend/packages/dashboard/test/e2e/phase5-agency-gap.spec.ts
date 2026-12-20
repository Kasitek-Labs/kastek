import { expect, test, type Page } from "@playwright/test";

import { AGENCY_CLIENT_ID, AGENCY_CLIENT_NAME, mockStandaloneAuth } from "./helpers";

const AGENCY = "http://127.0.0.1:3023";

const SEEDED_MARKETING = /Fieldwork Coffee|camp_bfcm_2026|Harbor|Black Friday & Cyber Monday/i;

const GROWTH_PATH_PREFIXES = [
  "/api/marketing",
  "/api/social",
  "/api/whatsapp",
  "/api/billing",
];

const ALLOWED_AGENCY_BOOTSTRAP_API = new Set([
  "/api/tenant/api/auth/session",
  "/api/tenant/api/public/tenant-context",
]);

function json(status: number, body: unknown) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  };
}

type TrackedRequest = {
  method: string;
  url: string;
  pathname: string;
  hostname: string;
};

function trackRequests(page: Page) {
  const requests: TrackedRequest[] = [];
  page.on("request", (request) => {
    let parsed: URL;
    try {
      parsed = new URL(request.url());
    } catch {
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    requests.push({
      method: request.method(),
      url: request.url(),
      pathname: parsed.pathname,
      hostname: parsed.hostname,
    });
  });
  return requests;
}

/**
 * Agency marketing API is expected to be unreachable from the UI in real mode.
 * Register the explicit 501 response defensively, then assert the UI never calls it.
 */
async function mockAgencyMarketingUnavailable(page: Page) {
  const calls: string[] = [];
  await page.route(/\/api\/tenant\/api\/marketing(?:\/|$)/, async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    calls.push(`${route.request().method()} ${pathname}`);
    await route.fulfill(
      json(501, {
        error: "Agency marketing is not available in this product yet.",
        code: "capability_unavailable",
      }),
    );
  });
  return calls;
}

function expectNoGrowthMarketingOrUnexpectedTraffic(
  requests: TrackedRequest[],
  agencyMarketingCalls: string[],
) {
  expect(agencyMarketingCalls, "Agency marketing API must not be called from the UI").toEqual([]);

  const growthCalls = requests.filter((request) =>
    GROWTH_PATH_PREFIXES.some(
      (prefix) => request.pathname === prefix || request.pathname.startsWith(`${prefix}/`),
    ),
  );
  expect(
    growthCalls.map((request) => `${request.method} ${request.pathname}`),
    "No request may target Growth marketing endpoints",
  ).toEqual([]);

  const nonLoopback = requests.filter(
    (request) => !["127.0.0.1", "localhost", "::1"].includes(request.hostname),
  );
  expect(
    nonLoopback.map((request) => request.url),
    "No request may leave loopback",
  ).toEqual([]);

  const unexpectedApi = requests.filter(
    (request) =>
      request.pathname.startsWith("/api/") &&
      !ALLOWED_AGENCY_BOOTSTRAP_API.has(request.pathname),
  );
  expect(
    unexpectedApi.map((request) => `${request.method} ${request.pathname}`),
    "Only Agency auth bootstrap endpoints may be called",
  ).toEqual([]);
}

function expectNoSeededMarketing(text: string, location: string) {
  expect(text, `Seeded marketing fixture leaked at ${location}`).not.toMatch(SEEDED_MARKETING);
}

test("P5L10: Agency client marketing deep links show explicit unavailability without seeded data or Growth calls", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { agency: "client" });
  const requests = trackRequests(page);
  const agencyMarketingCalls = await mockAgencyMarketingUnavailable(page);

  const base = `/agency/clients/${AGENCY_CLIENT_ID}`;
  const deepLinks = [
    `${base}/marketing-overview`,
    `${base}/campaigns`,
    `${base}/campaigns/camp_bfcm_2026`,
    `${base}/content`,
    `${base}/content?view=reviews`,
    `${base}/content?view=calendar`,
    `${base}/templates`,
    `${base}/analytics`,
  ];

  for (const path of deepLinks) {
    await page.goto(AGENCY + path);

    await expect(page).toHaveURL(AGENCY + path);
    await expect(page.getByRole("heading", { name: "Marketing unavailable" })).toBeVisible();

    const status = page
      .getByRole("status")
      .filter({ hasText: "Marketing is not available in Agency yet." });
    await expect(status).toBeVisible();
    await expect(status).toContainText(
      "Agency workspaces do not include marketing campaigns, content or analytics.",
    );
    await expect(page.locator(".lab-content")).not.toContainText("Fieldwork Coffee");
    await expect(page.locator(".lab-content")).not.toContainText("camp_bfcm_2026");

    await page.waitForLoadState("networkidle");
    expectNoSeededMarketing(await page.locator("body").innerText(), path);
  }

  expectNoGrowthMarketingOrUnexpectedTraffic(requests, agencyMarketingCalls);
});

test("P5L10: signed-out Agency marketing deep link is denied and leaks no seeded marketing data", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { agency: "signed-out" });
  const requests = trackRequests(page);
  const agencyMarketingCalls = await mockAgencyMarketingUnavailable(page);

  await page.goto(AGENCY + `/agency/clients/${AGENCY_CLIENT_ID}/campaigns/camp_bfcm_2026`);

  await expect(page).toHaveURL(AGENCY + "/agency");
  await expect(page.getByRole("heading", { name: /A workspace for/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Marketing unavailable" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Marketing is not available" })).toHaveCount(
    0,
  );

  await page.waitForLoadState("networkidle");
  const bodyText = await page.locator("body").innerText();
  expectNoSeededMarketing(bodyText, "signed-out /agency");
  expect(bodyText).not.toContain(AGENCY_CLIENT_NAME);

  expectNoGrowthMarketingOrUnexpectedTraffic(requests, agencyMarketingCalls);
});

test("P5L10: Agency tenant audience cannot open client marketing deep links or fall back to seeded data", async ({
  page,
}) => {
  await mockStandaloneAuth(page, { agency: "signed-in" });
  const requests = trackRequests(page);
  const agencyMarketingCalls = await mockAgencyMarketingUnavailable(page);

  await page.goto(AGENCY + `/agency/clients/${AGENCY_CLIENT_ID}/campaigns`);

  await expect(page).toHaveURL(AGENCY + "/agency/overview");
  await expect(page.locator(".lab-content h1")).toContainText("Vessel Overview");
  await expect(page.getByRole("heading", { name: "Marketing unavailable" })).toHaveCount(0);

  await page.waitForLoadState("networkidle");
  expectNoSeededMarketing(await page.locator("body").innerText(), "tenant /agency/overview");

  expectNoGrowthMarketingOrUnexpectedTraffic(requests, agencyMarketingCalls);
});
