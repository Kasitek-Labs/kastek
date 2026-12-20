import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "http://127.0.0.1:3032";
const API_BASE = "http://127.0.0.1:4010";
const HERE = dirname(fileURLToPath(import.meta.url));
const STACK_SCRIPT = join(HERE, "phase5-stack.sh");

const DB_ENV = {
  ...process.env,
  PGHOST: process.env.PHASE5_PGHOST ?? "127.0.0.1",
  PGPORT: process.env.PHASE5_PGPORT ?? "55432",
  PGUSER: process.env.PHASE5_PGUSER ?? "postgres",
  PGDATABASE: process.env.PHASE5_DATABASE_NAME ?? "phase5_accept",
};

test.skip(
  process.env.PHASE5_REAL_STACK !== "1",
  "Real-stack suite requires the local API, Vite and disposable PostgreSQL stack (run test:e2e:real-stack).",
);

function stack(...args: string[]) {
  const result = spawnSync("bash", [STACK_SCRIPT, ...args], {
    encoding: "utf8",
    timeout: 180_000,
  });
  if (result.status !== 0) {
    throw new Error(
      `phase5-stack.sh ${args.join(" ")} failed (${result.status})\n${result.stdout ?? ""}\n${result.stderr ?? ""}`,
    );
  }
  return result.stdout ?? "";
}

function dbRows<T = Record<string, unknown>>(query: string): T[] {
  const text = execFileSync(
    "/usr/bin/psql",
    [
      "-X",
      "-A",
      "-t",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)::text FROM (${query}) t`,
    ],
    { env: DB_ENV, encoding: "utf8" },
  ).trim();
  return JSON.parse(text || "[]") as T[];
}

function dbExec(sql: string) {
  execFileSync("/usr/bin/psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], {
    env: DB_ENV,
    encoding: "utf8",
  });
}

function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

async function freshStack() {
  stack("reset-all");
}

type ApiResult = {
  status: number;
  data: any;
  text: string;
  headers: Record<string, string>;
};

async function api(
  request: APIRequestContext,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  opts: {
    token?: string;
    org?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = {
    Origin: BASE,
    cookie: `kasitek_session=${opts.token ?? "owner-session"}${
      opts.org ? `; kasitek_active_org=${opts.org}` : ""
    }`,
    ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
    ...opts.headers,
  };
  const response = await request.fetch(`${API_BASE}${path}`, {
    method,
    headers,
    data: opts.body === undefined ? undefined : opts.body,
  });
  const text = await response.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: response.status(), data, text, headers: response.headers() };
}

async function actorPage(browser: Browser, token = "owner-session", org?: string) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  await context.addCookies(
    [
      { name: "kasitek_session", value: token, url: BASE },
      ...(org ? [{ name: "kasitek_active_org", value: org, url: BASE }] : []),
    ],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  return { context, page };
}

function trackNetwork(page: Page) {
  const violations: string[] = [];
  page.on("request", (request) => {
    const raw = request.url();
    if (!raw.startsWith("http:") && !raw.startsWith("https:")) return;
    const parsed = new URL(raw);
    if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
      violations.push(raw);
    }
  });
  return violations;
}

async function open(page: Page, path: string) {
  await page.goto(BASE + path);
  await page.waitForLoadState("networkidle");
}

function futureWallDate(daysAhead = 3) {
  return new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
}

function insertPostFixture(id: string, title: string, content: string) {
  dbExec(`
    INSERT INTO "SocialPost"(id,"userId","orgId","primaryChannelId",title,content,channels,status,metadata,"createdAt","updatedAt")
    VALUES(${sqlString(id)},'u_owner','org_ripple','ch_ig_ripple',${sqlString(title)},${sqlString(content)},ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT','{"version":1,"clientId":null}'::jsonb,NOW(),NOW());
    INSERT INTO "SocialPostVariant"(id,"postId","channelConnectionId",format,platform,content,status,"aiGenerated",metadata,"createdAt","updatedAt")
    VALUES(${sqlString(`var_${id}`)},${sqlString(id)},'ch_ig_ripple','Feed','INSTAGRAM',${sqlString(content)},'DRAFT',false,'{"boundHandle":"@studio.north","boundExternalId":"ig_ripple_1"}'::jsonb,NOW(),NOW());
    INSERT INTO "SocialPublishJob"(id,"userId","orgId","postId","variantId","channelConnectionId",platform,status,"deliverySnapshot","createdAt","updatedAt")
    VALUES(${sqlString(`spj_${id}`)},'u_owner','org_ripple',${sqlString(id)},${sqlString(`var_${id}`)},'ch_ig_ripple','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW());
  `);
}

async function approveAndScheduleFixture(
  request: APIRequestContext,
  postId: string,
  options: { simulateOutcome?: string } = {},
) {
  const submitted = await api(request, "POST", `/api/marketing/posts/${postId}/reviews`, {
    body: {},
  });
  expect(submitted.status, submitted.text).toBe(201);
  const approved = await api(
    request,
    "POST",
    `/api/marketing/reviews/${submitted.data.review.id}/decision`,
    { body: { decision: "approve", expectedRevision: 1 } },
  );
  expect(approved.status, approved.text).toBe(200);
  const scheduled = await api(request, "POST", `/api/marketing/posts/${postId}/schedule`, {
    headers: { "Idempotency-Key": `phase5-schedule-${postId}` },
    body: {
      scheduledFor: new Date(Date.now() + 4 * 86_400_000).toISOString(),
      timezone: "UTC",
      ...(options.simulateOutcome ? { simulateOutcome: options.simulateOutcome } : {}),
    },
  });
  expect(scheduled.status, scheduled.text).toBe(201);
  return {
    reviewId: approved.data.review.id as string,
    occurrenceId: scheduled.data.occurrence.id as string,
    jobId: scheduled.data.occurrence.jobs[0].id as string,
  };
}

test.describe("Phase 5 local real stack", () => {
  test("P5L01/P5L02: durable campaign brief, linking, copy, wrong-workspace denial and restart persistence", async ({
    browser,
    request,
  }) => {
    await freshStack();
    const owner = await actorPage(browser);
    const violations = trackNetwork(owner.page);
    const page = owner.page;

    // Partial brief created through the real browser and API.
    await open(page, "/growth/campaigns");
    await page.getByRole("button", { name: "New campaign" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Quick push/ }).click();
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.getByLabel("Campaign name").fill("Phase 5 partial brief");
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.locator('input[name="format_social"]').check({ force: true });
    await dialog.getByRole("button", { name: "Save draft" }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(() =>
        dbRows<{ id: string; setupComplete: boolean; setupStep: string }>(
          `SELECT id,"setupComplete","setupStep" FROM "MarketingCampaign" WHERE name='Phase 5 partial brief'`,
        ).at(0),
      )
      .toMatchObject({ setupComplete: false });
    const partial = dbRows<{
      id: string;
      setupComplete: boolean;
      setupStep: string;
      channels: string[];
      revision: number;
    }>(
      `SELECT id,"setupComplete","setupStep",channels,revision FROM "MarketingCampaign" WHERE name='Phase 5 partial brief'`,
    )[0]!;
    expect(partial.channels).toEqual(["social"]);

    // Reopen in a second browser context, edit the brief and finish setup.
    const ownerSecond = await actorPage(browser);
    const secondViolations = trackNetwork(ownerSecond.page);
    await open(ownerSecond.page, `/growth/campaigns/${partial.id}?stage=Plan`);
    await expect(ownerSecond.page.getByRole("heading", { name: "Phase 5 partial brief" })).toBeVisible();
    const editDialog = ownerSecond.page.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await editDialog.getByRole("button", { name: /Goal/ }).click();
    await editDialog.getByLabel("Campaign name").fill("Phase 5 partial brief edited");
    await editDialog.getByRole("button", { name: /Continue/ }).click();
    await editDialog.getByRole("button", { name: /Continue/ }).click();
    await editDialog.getByRole("button", { name: /Continue/ }).click();
    await editDialog.getByRole("button", { name: "Finish setup" }).click();
    await expect(editDialog).toBeHidden();
    await expect
      .poll(() =>
        dbRows<{ name: string; setupComplete: boolean; revision: number }>(
          `SELECT name,"setupComplete",revision FROM "MarketingCampaign" WHERE id=${sqlString(partial.id)}`,
        ).at(0),
      )
      .toMatchObject({ name: "Phase 5 partial brief edited", setupComplete: true });
    const edited = dbRows<{ revision: number }>(
      `SELECT revision FROM "MarketingCampaign" WHERE id=${sqlString(partial.id)}`,
    )[0]!;
    expect(edited.revision).toBeGreaterThanOrEqual(2);

    // Stale revision conflict leaves the authoritative row unchanged.
    const stale = await api(request, "PATCH", `/api/marketing/campaigns/${partial.id}`, {
      headers: { "If-Match": "999" },
      body: { name: "Stale overwrite" },
    });
    expect(stale.status).toBe(409);
    expect(
      dbRows<{ name: string }>(
        `SELECT name FROM "MarketingCampaign" WHERE id=${sqlString(partial.id)}`,
      )[0]!.name,
    ).toBe("Phase 5 partial brief edited");

    // Wrong workspace read and write are denied.
    expect(
      (await api(request, "GET", `/api/marketing/campaigns/${partial.id}`, { token: "foreign-session" }))
        .status,
    ).toBe(404);
    expect(
      (
        await api(request, "PATCH", `/api/marketing/campaigns/${partial.id}`, {
          token: "foreign-session",
          headers: { "If-Match": String(edited.revision) },
          body: { name: "Foreign overwrite" },
        })
      ).status,
    ).toBe(404);
    expect(
      dbRows<{ name: string }>(
        `SELECT name FROM "MarketingCampaign" WHERE id=${sqlString(partial.id)}`,
      )[0]!.name,
    ).toBe("Phase 5 partial brief edited");

    // Cross-client attachment and copy are rejected; stale link revisions conflict.
    const clientCampaign = await api(request, "POST", "/api/marketing/campaigns", {
      headers: { "Idempotency-Key": "phase5-client-campaign" },
      body: {
        name: "Phase 5 client-a campaign",
        mode: "quick_send",
        channels: ["social"],
        setupComplete: true,
        status: "planning",
        clientId: "client-a",
      },
    });
    expect(clientCampaign.status, clientCampaign.text).toBe(201);
    const clientCampaignId = clientCampaign.data.campaign.id as string;
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${clientCampaignId}/links`, {
          body: { postId: "post_client_b" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${clientCampaignId}/links/copy`, {
          body: { postId: "post_client_b" },
        })
      ).status,
    ).toBe(409);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingCampaignContentLink" WHERE "campaignId"=${sqlString(clientCampaignId)}`,
      )[0]!.count,
    ).toBe(0);
    // Delete is revision-checked and removes the planning campaign.
    expect(
      (
        await api(request, "DELETE", `/api/marketing/campaigns/${clientCampaignId}`, {
          headers: { "If-Match": "99" },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api(request, "DELETE", `/api/marketing/campaigns/${clientCampaignId}`, {
          headers: { "If-Match": "1" },
        })
      ).status,
    ).toBe(200);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingCampaign" WHERE id=${sqlString(clientCampaignId)}`,
      )[0]!.count,
    ).toBe(0);

    // Link, copy and unlink through the browser UI; IDs stay stable and no jobs are created.
    const copyTarget = await api(request, "POST", "/api/marketing/campaigns", {
      headers: { "Idempotency-Key": "phase5-copy-target" },
      body: {
        name: "Phase 5 copy target",
        mode: "quick_send",
        channels: ["social"],
        setupComplete: true,
        status: "planning",
      },
    });
    expect(copyTarget.status, copyTarget.text).toBe(201);
    const copyTargetId = copyTarget.data.campaign.id as string;
    const jobsBefore = dbRows<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "SocialPublishJob"`,
    )[0]!.count;
    const marketingJobsBefore = dbRows<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "MarketingDeliveryJob"`,
    )[0]!.count;
    const receiptsBefore = dbRows<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt"`,
    )[0]!.count;

    await open(page, `/growth/campaigns/${partial.id}?stage=Content`);
    await page.getByRole("button", { name: "Add existing" }).first().click();
    const linkDialog = page.getByRole("dialog", { name: "Add existing content" });
    await expect(linkDialog).toBeVisible();
    await linkDialog.getByRole("button", { name: /Seeded launch post/ }).click();
    await linkDialog.getByRole("button", { name: "Link to campaign" }).click();
    await expect(linkDialog).toBeHidden();
    await expect
      .poll(() =>
        dbRows<{ campaignId: string }>(
          `SELECT "campaignId" FROM "MarketingCampaignContentLink" WHERE "postId"='post_seed_1'`,
        ).at(0),
      )
      .toMatchObject({ campaignId: partial.id });

    const composer = page.locator(".cs-composer");
    await expect(composer).toBeVisible();
    await composer.locator("summary", { hasText: "Organisation, timing and series" }).click();
    await composer.getByLabel("Campaign", { exact: true }).selectOption(copyTargetId);
    const moveDialog = page.getByRole("dialog", { name: "Move content to another campaign?" });
    await expect(moveDialog).toBeVisible();
    const copyResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/marketing/campaigns/${copyTargetId}/links/copy`) &&
        response.request().method() === "POST",
    );
    await moveDialog.getByRole("button", { name: "Copy to campaign" }).click();
    const copyResponse = await copyResponsePromise;
    expect(copyResponse.status()).toBe(201);
    const copyBody = await copyResponse.json();
    const copyId = copyBody.postId as string;
    expect(copyId).not.toBe("post_seed_1");
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "SocialPost" WHERE id=${sqlString(copyId)}`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ campaignId: string }>(
        `SELECT "campaignId" FROM "MarketingCampaignContentLink" WHERE "postId"=${sqlString(copyId)}`,
      )[0]!.campaignId,
    ).toBe(copyTargetId);
    expect(
      dbRows<{ campaignId: string }>(
        `SELECT "campaignId" FROM "MarketingCampaignContentLink" WHERE "postId"='post_seed_1'`,
      )[0]!.campaignId,
    ).toBe(partial.id);

    // Unlink the original through the UI; record and copy remain intact.
    await open(page, `/growth/campaigns/${partial.id}?stage=Content`);
    const unlinkComposer = page.locator(".cs-composer");
    await expect(unlinkComposer).toBeVisible();
    await unlinkComposer.locator("summary", { hasText: "Organisation, timing and series" }).click();
    await unlinkComposer.getByLabel("Campaign", { exact: true }).selectOption("");
    const unlinkDialog = page.getByRole("dialog", { name: "Unlink content from campaign?" });
    const unlinkResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/marketing/campaigns/${partial.id}/links/post_seed_1`) &&
        response.request().method() === "DELETE",
    );
    await unlinkDialog.getByRole("button", { name: "Unlink" }).click();
    expect((await unlinkResponsePromise).status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingCampaignContentLink" WHERE "postId"='post_seed_1'`,
        ).at(0),
      )
      .toMatchObject({ count: 0 });
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "SocialPost" WHERE id='post_seed_1'`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ campaignId: string }>(
        `SELECT "campaignId" FROM "MarketingCampaignContentLink" WHERE "postId"=${sqlString(copyId)}`,
      )[0]!.campaignId,
    ).toBe(copyTargetId);

    // Link stale revision and wrong-workspace attempts are denied.
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${copyTargetId}/links`, {
          body: { postId: "post_seed_2", expectedRevision: 99 },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${copyTargetId}/links`, {
          token: "foreign-session",
          body: { postId: "post_seed_2" },
        })
      ).status,
    ).toBe(404);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingCampaignContentLink" WHERE "campaignId"=${sqlString(copyTargetId)}`,
      )[0]!.count,
    ).toBe(1);

    // Brief/link/copy never created provider or delivery work.
    expect(
      dbRows<{ count: number }>(`SELECT COUNT(*)::int AS count FROM "SocialPublishJob"`)[0]!.count,
    ).toBe(jobsBefore);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingDeliveryJob"`,
      )[0]!.count,
    ).toBe(marketingJobsBefore);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt"`,
      )[0]!.count,
    ).toBe(receiptsBefore);

    // Restart API and Vite; campaign and links survive, and browser network stayed local.
    stack("restart-api");
    stack("restart-vite");
    const afterRestart = await api(request, "GET", `/api/marketing/campaigns/${partial.id}`);
    expect(afterRestart.status).toBe(200);
    expect(afterRestart.data.campaign.name).toBe("Phase 5 partial brief edited");
    const ownerThird = await actorPage(browser);
    const thirdViolations = trackNetwork(ownerThird.page);
    await open(ownerThird.page, `/growth/campaigns/${partial.id}?stage=Plan`);
    await expect(
      ownerThird.page.getByRole("heading", { name: "Phase 5 partial brief edited" }),
    ).toBeVisible();
    await expect(ownerThird.page.locator(".lab-content")).toBeVisible();

    expect([...violations, ...secondViolations, ...thirdViolations]).toEqual([]);
    await owner.context.close();
    await ownerSecond.context.close();
    await ownerThird.context.close();
  });

  test("P5L05: audience contacts, CSV import, consent, exclusion, reviewed snapshot, dynamic growth and restart", async ({
    browser,
    request,
  }) => {
    await freshStack();
    const owner = await actorPage(browser);
    const violations = trackNetwork(owner.page);
    const page = owner.page;
    const campaign = await api(request, "POST", "/api/marketing/campaigns", {
      headers: { "Idempotency-Key": "phase5-audience-campaign" },
      body: {
        name: "Phase 5 audience campaign",
        mode: "quick_send",
        channels: ["email"],
        setupComplete: true,
        status: "planning",
        brief: { goal: "Audience" },
      },
    });
    expect(campaign.status, campaign.text).toBe(201);
    const campaignId = campaign.data.campaign.id as string;

    await open(page, `/growth/campaigns/${campaignId}?stage=Audience`);
    await page.locator("summary", { hasText: "Import fictional contacts" }).click();
    const csvField = page.getByLabel("CSV contacts");
    await csvField.fill(
      [
        "name,email,phone,city,stage,tag,consent",
        "Ava Lead,ava@example.test,+27110000001,Johannesburg,Lead,vip,yes",
        "Ben Gone,ben@example.test,,Cape Town,Customer,vip,no",
        "Cara Kept,cara@example.test,,Durban,Lead,vip,yes",
        "Dina Manual,dina@example.test,,Durban,Lead,vip,yes",
      ].join("\n"),
    );
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingContact" WHERE "orgId"='org_ripple'`,
        )[0]!.count,
      )
      .toBe(4);
    await expect(page.getByText("Ava Lead")).toBeVisible();
    await expect(page.getByText("Dina Manual")).toBeVisible();

    // Duplicate destinations are rejected by the API as well as the CSV importer.
    expect(
      (
        await api(request, "POST", "/api/marketing/contacts", {
          body: { email: "ava@example.test", fullName: "Duplicate Ava" },
        })
      ).status,
    ).toBe(409);

    // Select the VIP list and manually exclude Dina without changing her global consent.
    await page.getByLabel("include").selectOption({ label: "List · vip" });
    const dinaRow = page.locator("div.py-3").filter({ hasText: "Dina Manual" });
    await expect(dinaRow).toBeVisible();
    await dinaRow.getByRole("button", { name: "Exclude" }).click();
    await expect
      .poll(() =>
        dbRows<{ consentStatus: string; excluded: boolean }>(
          `SELECT "consentStatus",excluded FROM "MarketingContact" WHERE email='dina@example.test'`,
        )[0],
      )
      .toEqual({ consentStatus: "OPTED_IN", excluded: true });
    await expect(dinaRow.getByRole("button", { name: "Include" })).toBeVisible();

    // Confirm the reviewed snapshot with reasons and membership persisted.
    const snapshotResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/marketing/audience/snapshots") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm audience" }).click();
    const snapshotResponse = await snapshotResponsePromise;
    expect(snapshotResponse.status()).toBe(201);
    const snapshotBody = await snapshotResponse.json();
    const snapshotId = snapshotBody.snapshot.id as string;
    expect(snapshotBody.snapshot.criteria).toEqual({ lists: ["vip"] });
    expect(snapshotBody.summary).toMatchObject({
      uniqueCount: 4,
      eligibleCount: 2,
      skippedCount: 2,
    });
    expect(snapshotBody.summary.reasons).toMatchObject({
      OPTED_OUT: 1,
      MANUALLY_EXCLUDED: 1,
    });
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=${sqlString(snapshotId)}`,
      )[0]!.count,
    ).toBe(4);
    await expect(page.getByText(`Reviewed snapshot · ${snapshotId}`)).toBeVisible();
    await expect(page.getByText(/Eligible: 2 · Skipped: 2/)).toBeVisible();

    // A contact imported after review stays outside until explicit dynamic confirmation.
    await csvField.fill(
      "name,email,phone,city,stage,tag,consent\nLate Lead,late@example.test,,Johannesburg,Lead,vip,yes",
    );
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingContact" WHERE email='late@example.test'`,
        )[0]!.count,
      )
      .toBe(1);
    await expect(page.getByText("Late Lead")).toBeVisible();

    const recheckResponsePromise = page.waitForResponse(
      (response) => response.url().endsWith(`/api/marketing/audience/snapshots/${snapshotId}/recheck`),
    );
    await page.getByRole("button", { name: "Recheck" }).click();
    const recheckResponse = await recheckResponsePromise;
    expect(recheckResponse.status()).toBe(200);
    const recheckBody = await recheckResponse.json();
    expect(recheckBody.requiresConfirmation).toBe(true);
    expect(recheckBody.added).toBe(0);
    expect(recheckBody.outsideSnapshot).toHaveLength(1);
    await expect(page.getByText(/Outside snapshot: 1/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm added recipients" })).toBeVisible();

    const confirmResponsePromise = page.waitForResponse(
      (response) => response.url().endsWith(`/api/marketing/audience/snapshots/${snapshotId}/recheck`),
    );
    await page.getByRole("button", { name: "Confirm added recipients" }).click();
    const confirmDialog = page.getByRole("alertdialog", {
      name: "Add new eligible recipients?",
    });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Add recipients" }).click();
    const confirmResponse = await confirmResponsePromise;
    expect(confirmResponse.status()).toBe(200);
    const confirmBody = await confirmResponse.json();
    expect(confirmBody.added).toBe(1);
    expect(confirmBody.requiresConfirmation).toBe(false);
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=${sqlString(snapshotId)}`,
        )[0]!.count,
      )
      .toBe(5);
    expect(
      dbRows<{ revision: number }>(
        `SELECT revision FROM "MarketingAudienceSnapshot" WHERE id=${sqlString(snapshotId)}`,
      )[0]!.revision,
    ).toBe(2);

    // Opt-out after the snapshot is rechecked as ineligible before dispatch.
    const avaId = dbRows<{ id: string }>(
      `SELECT id FROM "MarketingContact" WHERE email='ava@example.test'`,
    )[0]!.id;
    const avaRow = page.locator("div.py-3").filter({ hasText: "Ava Lead" });
    await avaRow.getByRole("button", { name: "Opt out" }).click();
    await expect
      .poll(() =>
        dbRows<{ consentStatus: string }>(
          `SELECT "consentStatus" FROM "MarketingContact" WHERE id=${sqlString(avaId)}`,
        )[0]!.consentStatus,
      )
      .toBe("OPTED_OUT");
    const optoutRecheckPromise = page.waitForResponse(
      (response) => response.url().endsWith(`/api/marketing/audience/snapshots/${snapshotId}/recheck`),
    );
    await page.getByRole("button", { name: "Recheck" }).click();
    const optoutRecheck = await optoutRecheckPromise;
    const optoutBody = await optoutRecheck.json();
    expect(optoutBody.changed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ contactId: avaId, eligible: false, reasons: ["OPTED_OUT"] }),
      ]),
    );
    await expect
      .poll(() =>
        dbRows<{ eligible: boolean; reasons: string[] }>(
          `SELECT eligible,reasons FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=${sqlString(snapshotId)} AND "contactId"=${sqlString(avaId)}`,
        )[0],
      )
      .toMatchObject({ eligible: false, reasons: ["OPTED_OUT"] });
    const dina = dbRows<{ consentStatus: string; excluded: boolean }>(
      `SELECT "consentStatus",excluded FROM "MarketingContact" WHERE email='dina@example.test'`,
    )[0]!;
    expect(dina).toEqual({ consentStatus: "OPTED_IN", excluded: true });

    // Wrong-workspace contact writes are denied.
    const foreignContact = await api(request, "POST", "/api/marketing/contacts", {
      token: "foreign-session",
      body: { email: "foreign-contact@example.test", fullName: "Foreign Contact" },
    });
    expect(foreignContact.status).toBe(201);
    expect(
      (
        await api(request, "PATCH", `/api/marketing/contacts/${foreignContact.data.contact.id}`, {
          headers: { "If-Match": "1" },
          body: { fullName: "Cross-tenant overwrite" },
        })
      ).status,
    ).toBe(404);
    expect(
      dbRows<{ fullName: string }>(
        `SELECT "fullName" FROM "MarketingContact" WHERE id=${sqlString(foreignContact.data.contact.id)}`,
      )[0]!.fullName,
    ).toBe("Foreign Contact");
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingContact" WHERE "orgId"='org_ripple'`,
      )[0]!.count,
    ).toBe(5);

    // Restart API and Vite; the snapshot, consent state and exclusion survive.
    stack("restart-api");
    stack("restart-vite");
    const afterRestart = await api(
      request,
      "GET",
      `/api/marketing/audience/snapshots/${snapshotId}`,
    );
    expect(afterRestart.status).toBe(200);
    expect(afterRestart.data.snapshot.members).toHaveLength(5);
    expect(
      afterRestart.data.snapshot.members.find(
        (member: { contactId: string }) => member.contactId === avaId,
      ),
    ).toMatchObject({ eligible: false, reasons: ["OPTED_OUT"] });
    const ownerAfter = await actorPage(browser);
    const afterViolations = trackNetwork(ownerAfter.page);
    await open(ownerAfter.page, `/growth/campaigns/${campaignId}?stage=Audience`);
    await expect(ownerAfter.page.getByText("Ava Lead")).toBeVisible();
    await expect(ownerAfter.page.getByText("Late Lead")).toBeVisible();
    await expect(ownerAfter.page.getByText("Dina Manual")).toBeVisible();

    // Contacts-only work created no delivery jobs or provider receipts.
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingDeliveryJob" WHERE "campaignId"=${sqlString(campaignId)}`,
      )[0]!.count,
    ).toBe(0);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt" WHERE "orgId"='org_ripple'`,
      )[0]!.count,
    ).toBe(0);
    expect([...violations, ...afterViolations]).toEqual([]);
    await owner.context.close();
    await ownerAfter.context.close();
  });

  test("P5L03/P5L04: server permissions, wrong-workspace deep links and durable campaign lifecycle", async ({
    browser,
    request,
  }) => {
    await freshStack();
    const createdCampaign = await api(request, "POST", "/api/marketing/campaigns", {
      headers: { "Idempotency-Key": "phase5-lifecycle-campaign" },
      body: {
        name: "Phase 5 lifecycle campaign",
        mode: "quick_send",
        channels: ["social"],
        setupComplete: true,
        status: "scheduled",
      },
    });
    expect(createdCampaign.status, createdCampaign.text).toBe(201);
    const campaignId = createdCampaign.data.campaign.id as string;

    dbExec(`
      INSERT INTO "SocialPost"(id,"userId","orgId","primaryChannelId",title,content,channels,status,metadata,"createdAt","updatedAt")
      VALUES('post_lifecycle','u_owner','org_ripple','ch_ig_ripple','Lifecycle campaign post','Lifecycle caption',ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT','{"version":1,"clientId":null}'::jsonb,NOW(),NOW());
      INSERT INTO "SocialPostVariant"(id,"postId","channelConnectionId",format,platform,content,status,"aiGenerated",metadata,"createdAt","updatedAt")
      VALUES('var_lifecycle','post_lifecycle','ch_ig_ripple','Feed','INSTAGRAM','Lifecycle caption','DRAFT',false,'{"boundHandle":"@studio.north","boundExternalId":"ig_ripple_1"}'::jsonb,NOW(),NOW());
      INSERT INTO "SocialPublishJob"(id,"userId","orgId","postId","variantId","channelConnectionId",platform,status,"deliverySnapshot","createdAt","updatedAt")
      VALUES('spj_lifecycle','u_owner','org_ripple','post_lifecycle','var_lifecycle','ch_ig_ripple','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW());
    `);

    // Permission matrix against real sessions and the migrated database.
    const memberSubmit = await api(request, "POST", "/api/marketing/posts/post_lifecycle/reviews", {
      token: "member-session",
      body: {},
    });
    expect(memberSubmit.status, memberSubmit.text).toBe(201);
    const reviewId = memberSubmit.data.review.id as string;
    expect(
      (
        await api(request, "POST", `/api/marketing/reviews/${reviewId}/decision`, {
          token: "member-session",
          body: { decision: "approve", expectedRevision: 1 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(request, "POST", `/api/marketing/reviews/${reviewId}/decision`, {
          token: "foreign-session",
          body: { decision: "approve", expectedRevision: 1 },
        })
      ).status,
    ).toBe(404);
    const approved = await api(request, "POST", `/api/marketing/reviews/${reviewId}/decision`, {
      body: { decision: "approve", expectedRevision: 1 },
    });
    expect(approved.status, approved.text).toBe(200);
    expect(approved.data.review.status).toBe("APPROVED");

    const linked = await api(request, "POST", `/api/marketing/campaigns/${campaignId}/links`, {
      body: { postId: "post_lifecycle", phaseKey: "launch" },
    });
    expect(linked.status, linked.text).toBe(201);
    const scheduledFor = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const scheduled = await api(request, "POST", "/api/marketing/posts/post_lifecycle/schedule", {
      headers: { "Idempotency-Key": "phase5-lifecycle-schedule" },
      body: { scheduledFor, timezone: "UTC" },
    });
    expect(scheduled.status, scheduled.text).toBe(201);
    const occurrenceId = scheduled.data.occurrence.id as string;
    const jobId = scheduled.data.occurrence.jobs[0].id as string;
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(occurrenceId)}`,
      )[0]!.status,
    ).toBe("SCHEDULED");

    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${campaignId}/lifecycle`, {
          token: "member-session",
          body: { action: "pause", expectedRevision: 2 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${campaignId}/lifecycle`, {
          token: "foreign-session",
          body: { action: "pause", expectedRevision: 2 },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await api(request, "POST", "/api/marketing/posts/post_lifecycle/schedule", {
          token: "member-session",
          body: { scheduledFor, timezone: "UTC" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(request, "POST", `/api/marketing/occurrences/${occurrenceId}/dispatch`, {
          token: "member-session",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(request, "POST", `/api/marketing/occurrences/${occurrenceId}/dispatch`, {
          token: "foreign-session",
        })
      ).status,
    ).toBe(404);

    expect(
      (await api(request, "GET", "/api/marketing/campaigns", { token: "removed-session" })).status,
    ).toBe(403);
    expect(
      (
        await api(request, "POST", "/api/marketing/campaigns", {
          token: "removed-session",
          body: { name: "Removed cannot create" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await api(request, "GET", "/api/marketing/contacts", { token: "removed-session" })).status,
    ).toBe(403);

    const memberCampaign = await api(request, "POST", "/api/marketing/campaigns", {
      body: { name: "Member editable campaign", mode: "quick_send", channels: ["social"] },
    });
    expect(memberCampaign.status).toBe(201);
    const memberCampaignId = memberCampaign.data.campaign.id as string;
    expect(
      (await api(request, "GET", `/api/marketing/campaigns/${memberCampaignId}`, { token: "member-session" }))
        .status,
    ).toBe(200);
    const memberPatch = await api(request, "PATCH", `/api/marketing/campaigns/${memberCampaignId}`, {
      token: "member-session",
      headers: { "If-Match": "1" },
      body: { name: "Member edited campaign" },
    });
    expect(memberPatch.status, memberPatch.text).toBe(200);
    expect(memberPatch.data.campaign.name).toBe("Member edited campaign");
    expect(
      (
        await api(request, "DELETE", `/api/marketing/campaigns/${memberCampaignId}`, {
          token: "member-session",
          headers: { "If-Match": "2" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await api(request, "GET", `/api/marketing/campaigns/${campaignId}`, { token: "foreign-session" }))
        .status,
    ).toBe(404);

    // Removed and foreign browser deep links show no seeded or cross-workspace data.
    const removed = await actorPage(browser, "removed-session", "org_ripple");
    const removedViolations = trackNetwork(removed.page);
    await open(removed.page, "/growth/content");
    await expect(
      removed.page.getByRole("heading", { name: "Set up your organization." }),
    ).toBeVisible();
    await expect(removed.page.locator("body")).not.toContainText("Seeded launch post");
    await expect(removed.page.locator("body")).not.toContainText("Foreign draft");
    await expect(removed.page.locator("body")).not.toContainText("campaign");
    await open(removed.page, `/growth/campaigns/${campaignId}?stage=Overview`);
    await expect(removed.page.locator("body")).not.toContainText("Phase 5 lifecycle campaign");
    await expect(removed.page.locator("body")).not.toContainText("Seeded launch post");

    const foreign = await actorPage(browser, "foreign-session");
    const foreignViolations = trackNetwork(foreign.page);
    await open(foreign.page, "/growth/content");
    await expect(foreign.page.locator(".lab-content")).toContainText("Foreign draft");
    await expect(foreign.page.locator("body")).not.toContainText("Seeded launch post");
    await open(foreign.page, `/growth/campaigns/${campaignId}?stage=Overview`);
    await expect(foreign.page.locator("body")).not.toContainText("Phase 5 lifecycle campaign");

    // Member browser context reflects editor access from the server membership role.
    const member = await actorPage(browser, "member-session");
    const memberViolations = trackNetwork(member.page);
    await open(member.page, "/growth/content");
    await expect(member.page.locator(".lab-content")).toContainText("Seeded launch post");
    const memberCard = member.page
      .locator("article", { hasText: "Seeded launch post" })
      .first();
    if (await memberCard.count()) {
      await memberCard.getByRole("button", { name: "Edit" }).click();
      await expect(member.page.getByRole("region", { name: "Content composer" })).toContainText(
        "Editor",
      );
    }
    await expect(member.page.locator("body")).not.toContainText("Fieldwork Coffee");

    // Owner lifecycle through the browser: pause, replay, restart, resume, close.
    const owner = await actorPage(browser);
    const ownerViolations = trackNetwork(owner.page);
    await open(owner.page, `/growth/campaigns/${campaignId}?stage=Overview`);
    await expect(
      owner.page.getByRole("heading", { name: "Phase 5 lifecycle campaign" }),
    ).toBeVisible();
    await owner.page.getByRole("button", { name: "Pause campaign" }).click();
    const pauseDialog = owner.page.getByRole("dialog", { name: "Pause campaign?" });
    await expect(pauseDialog).toBeVisible();
    const pauseResponsePromise = owner.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/campaigns/${campaignId}/lifecycle`) &&
        response.request().method() === "POST",
    );
    await pauseDialog.getByRole("button", { name: "Pause and hold work" }).click();
    const pauseResponse = await pauseResponsePromise;
    expect(pauseResponse.status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string; emergencyPaused: boolean; revision: number }>(
          `SELECT status,"emergencyPaused",revision FROM "MarketingCampaign" WHERE id=${sqlString(campaignId)}`,
        )[0],
      )
      .toMatchObject({ status: "paused", emergencyPaused: true });
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(occurrenceId)}`,
      )[0]!.status,
    ).toBe("HELD");
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(jobId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CAMPAIGN_PAUSED" });
    const pausedCampaign = dbRows<{ revision: number }>(
      `SELECT revision FROM "MarketingCampaign" WHERE id=${sqlString(campaignId)}`,
    )[0]!;
    await expect(owner.page.getByText("Campaign is paused.")).toBeVisible();

    // Replaying the identical pause confirmation is idempotent.
    const pauseRequest = pauseResponse.request();
    const replayPause = await api(request, "POST", `/api/marketing/campaigns/${campaignId}/lifecycle`, {
      headers: { "Idempotency-Key": pauseRequest.headers()["idempotency-key"] ?? "" },
      body: pauseRequest.postDataJSON(),
    });
    expect(replayPause.status).toBe(200);
    expect(replayPause.data.campaign.revision).toBe(pausedCampaign.revision);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingCampaignTransition" WHERE "campaignId"=${sqlString(campaignId)}`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingOccurrence" WHERE "campaignId"=${sqlString(campaignId)}`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingDeliveryJob" WHERE "campaignId"=${sqlString(campaignId)}`,
      )[0]!.count,
    ).toBe(1);

    // Paused state and held work survive an API restart.
    stack("restart-api");
    expect(
      (
        await api(request, "GET", `/api/marketing/campaigns/${campaignId}`)
      ).data.campaign.status,
    ).toBe("paused");
    const ownerAfterRestart = await actorPage(browser);
    const afterRestartViolations = trackNetwork(ownerAfterRestart.page);
    await open(ownerAfterRestart.page, `/growth/campaigns/${campaignId}?stage=Overview`);
    await expect(ownerAfterRestart.page.getByText("Campaign is paused.")).toBeVisible();
    await ownerAfterRestart.page.getByRole("button", { name: "Resume campaign" }).click();
    const resumeDialog = ownerAfterRestart.page.getByRole("dialog", {
      name: "Resume campaign & review missed work",
    });
    await expect(resumeDialog).toBeVisible();
    const resumeResponsePromise = ownerAfterRestart.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/campaigns/${campaignId}/lifecycle`) &&
        response.request().method() === "POST",
    );
    await resumeDialog.getByRole("button", { name: "Confirm & resume" }).click();
    const resumeResponse = await resumeResponsePromise;
    expect(resumeResponse.status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string; emergencyPaused: boolean }>(
          `SELECT status,"emergencyPaused" FROM "MarketingCampaign" WHERE id=${sqlString(campaignId)}`,
        )[0],
      )
      .toMatchObject({ status: "scheduled", emergencyPaused: false });
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(jobId)}`,
      )[0],
    ).toEqual({ status: "CANCELED", errorCode: "MISSED_SKIPPED" });
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(occurrenceId)}`,
      )[0]!.status,
    ).toBe("SCHEDULED");

    await ownerAfterRestart.page.getByRole("button", { name: "Close campaign" }).click();
    const closeDialog = ownerAfterRestart.page.getByRole("dialog", {
      name: /Operational closure/,
    });
    await expect(closeDialog).toBeVisible();
    await closeDialog.getByLabel("Closure note").fill("Phase 5 lifecycle complete");
    const closeResponsePromise = ownerAfterRestart.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/campaigns/${campaignId}/lifecycle`) &&
        response.request().method() === "POST",
    );
    await closeDialog
      .getByRole("button", { name: /Close campaign|Close with open cleanup items/ })
      .click();
    const closeResponse = await closeResponsePromise;
    expect(closeResponse.status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string; closureNote: string; closedAt: string | null }>(
          `SELECT status,"closureNote","closedAt" FROM "MarketingCampaign" WHERE id=${sqlString(campaignId)}`,
        )[0],
      )
      .toMatchObject({
        status: "completed",
        closureNote: "Phase 5 lifecycle complete",
      });
    expect(
      dbRows<{ closedAt: string | null }>(
        `SELECT "closedAt" FROM "MarketingCampaign" WHERE id=${sqlString(campaignId)}`,
      )[0]!.closedAt,
    ).not.toBeNull();
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(occurrenceId)}`,
      )[0]!.status,
    ).toBe("CANCELED");
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingDeliveryJob" WHERE id=${sqlString(jobId)}`,
      )[0]!.status,
    ).toBe("CANCELED");

    // Closed state survives another restart; stale and foreign lifecycle calls fail.
    stack("restart-api");
    expect(
      (await api(request, "GET", `/api/marketing/campaigns/${campaignId}`)).data.campaign.status,
    ).toBe("completed");
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${campaignId}/lifecycle`, {
          headers: { "If-Match": "1" },
          body: { action: "resume", expectedRevision: 1 },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await api(request, "POST", `/api/marketing/campaigns/${campaignId}/lifecycle`, {
          token: "foreign-session",
          body: { action: "resume", expectedRevision: 9 },
        })
      ).status,
    ).toBe(404);

    expect([
      ...removedViolations,
      ...foreignViolations,
      ...memberViolations,
      ...ownerViolations,
      ...afterRestartViolations,
    ]).toEqual([]);
    await removed.context.close();
    await foreign.context.close();
    await member.context.close();
    await owner.context.close();
    await ownerAfterRestart.context.close();
  });

  test("P5L06/P5L07/P5L08/P5L09: authoritative review, schedule, restart, fake-provider delivery, failure injection and insights", async ({
    browser,
    request,
  }) => {
    await freshStack();
    const owner = await actorPage(browser);
    const violations = trackNetwork(owner.page);
    const page = owner.page;

    // Create a quick-push campaign with a linked social draft through the browser.
    await open(page, "/growth/campaigns");
    await page.getByRole("button", { name: "New campaign" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /Quick push/ }).click();
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.getByLabel("Campaign name").fill("Phase 5 delivery journey");
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.locator('input[name="format_social"]').check({ force: true });
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.getByRole("button", { name: /Continue/ }).click();
    await dialog.getByRole("button", { name: "Create campaign" }).click();
    await expect
      .poll(() =>
        dbRows<{ id: string; postId: string | null }>(
          `SELECT c.id, (SELECT p.id FROM "SocialPost" p WHERE p.metadata->>'campaignId'=c.id ORDER BY p."createdAt" DESC LIMIT 1) AS "postId"
           FROM "MarketingCampaign" c WHERE c.name='Phase 5 delivery journey'`,
        ).at(0),
      )
      .toMatchObject({ postId: expect.any(String) });
    const campaignRow = dbRows<{ id: string; postId: string }>(
      `SELECT c.id, (SELECT p.id FROM "SocialPost" p WHERE p.metadata->>'campaignId'=c.id ORDER BY p."createdAt" DESC LIMIT 1) AS "postId"
       FROM "MarketingCampaign" c WHERE c.name='Phase 5 delivery journey'`,
    )[0]!;
    const campaignId = campaignRow.id;
    const postId = campaignRow.postId;
    await open(page, "/growth/content");
    const draftCard = page.locator("article", { hasText: "Phase 5 delivery journey social post" }).first();
    await expect(draftCard).toBeVisible();
    await draftCard.getByRole("button", { name: "Edit" }).click();
    const composer = page.locator(".cs-composer");
    await expect(composer).toBeVisible();
    const instagram = composer.getByLabel("Instagram @studio.north");
    if (!(await instagram.isChecked())) await instagram.check({ force: true });
    await page.locator("#cs-shared-caption").fill("Phase 5 live caption");
    const uploadResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/social/media") && response.request().method() === "POST",
    );
    await composer.getByLabel("Upload media").setInputFiles({
      name: "phase5-proof.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    expect((await uploadResponsePromise).status()).toBe(201);
    await expect(composer.getByText("phase5-proof.png").first()).toBeVisible();
    const saveResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/social/posts/${postId}`) &&
        response.request().method() === "PATCH",
    );
    await composer.getByRole("button", { name: "Save draft" }).click();
    expect((await saveResponsePromise).status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ content: string }>(
          `SELECT content FROM "SocialPost" WHERE id=${sqlString(postId)}`,
        )[0]!.content,
      )
      .toBe("Phase 5 live caption");
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "SocialPostMedia" WHERE "postId"=${sqlString(postId)}`,
      )[0]!.count,
    ).toBe(1);

    // Submit, request changes with a reason, resubmit and approve through the UI.
    const reviewSubmitPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/posts/${postId}/reviews`) &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: "Request review" }).click();
    expect((await reviewSubmitPromise).status()).toBe(201);
    await expect
      .poll(() =>
        dbRows<{ status: string }>(
          `SELECT status FROM "MarketingReview" WHERE "postId"=${sqlString(postId)} ORDER BY "createdAt" DESC LIMIT 1`,
        )[0]!.status,
      )
      .toBe("NEEDS_REVIEW");
    const firstReview = dbRows<{ id: string; status: string }>(
      `SELECT id,status FROM "MarketingReview" WHERE "postId"=${sqlString(postId)} ORDER BY "createdAt" ASC LIMIT 1`,
    )[0]!;
    await composer.getByLabel("Reason for changes").fill("Tighten the hook");
    const requestChangesPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/reviews/${firstReview.id}/decision`) &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: "Request changes" }).click();
    expect((await requestChangesPromise).status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string }>(
          `SELECT status FROM "MarketingReview" WHERE id=${sqlString(firstReview.id)}`,
        )[0]!.status,
      )
      .toBe("CHANGES_REQUESTED");
    expect(
      dbRows<{ reason: string }>(
        `SELECT reason FROM "MarketingReviewDecision" WHERE "reviewId"=${sqlString(firstReview.id)} AND decision='CHANGES_REQUESTED'`,
      )[0]!.reason,
    ).toBe("Tighten the hook");

    const resubmitPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/posts/${postId}/reviews`) &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: "Resubmit for review" }).click();
    expect((await resubmitPromise).status()).toBe(201);
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingReview" WHERE "postId"=${sqlString(postId)} AND status='NEEDS_REVIEW'`,
        )[0]!.count,
      )
      .toBe(1);
    const activeReviewId = dbRows<{ id: string }>(
      `SELECT id FROM "MarketingReview" WHERE "postId"=${sqlString(postId)} AND status='NEEDS_REVIEW'`,
    )[0]!.id;
    const approvePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/reviews/${activeReviewId}/decision`) &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: "Approve" }).click();
    expect((await approvePromise).status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string; decidedBy: string }>(
          `SELECT status,"decidedBy" FROM "MarketingReview" WHERE id=${sqlString(activeReviewId)}`,
        )[0],
      )
      .toMatchObject({ status: "APPROVED", decidedBy: "u_owner" });
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingReviewDecision" WHERE "reviewId"=${sqlString(activeReviewId)} AND decision='APPROVED'`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingReview" WHERE id=${sqlString(firstReview.id)}`,
      )[0]!.status,
    ).toBe("CHANGES_REQUESTED");

    // Schedule through the UI; success is only reported after the durable job exists.
    await composer.locator("summary", { hasText: "Organisation, timing and series" }).click();
    const scheduledDate = futureWallDate(4);
    await page.locator("#cs-date").fill(scheduledDate);
    await page.locator("#cs-time").fill("10:00");
    const scheduleResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/posts/${postId}/schedule`) &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: "Schedule", exact: true }).click();
    const scheduleResponse = await scheduleResponsePromise;
    expect(scheduleResponse.status()).toBe(201);
    const scheduleBody = scheduleResponse.request().postDataJSON();
    const scheduleKey = scheduleResponse.request().headers()["idempotency-key"];
    expect(scheduleKey).toBeTruthy();
    const firstOccurrenceId = (await scheduleResponse.json()).occurrence.id as string;
    await expect
      .poll(() =>
        dbRows<{ status: string }>(
          `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(firstOccurrenceId)}`,
        )[0]!.status,
      )
      .toBe("SCHEDULED");
    expect(
      dbRows<{ status: string; errorCode: string | null }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(firstOccurrenceId)}`,
      ),
    ).toEqual([{ status: "QUEUED", errorCode: null }]);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt" WHERE "orgId"='org_ripple'`,
      )[0]!.count,
    ).toBe(0);

    // Same idempotency key and body return the same occurrence without duplicate jobs.
    const scheduleReplay = await api(request, "POST", `/api/marketing/posts/${postId}/schedule`, {
      headers: { "Idempotency-Key": scheduleKey },
      body: scheduleBody,
    });
    expect(scheduleReplay.status).toBe(200);
    expect(scheduleReplay.data.idempotent).toBe(true);
    expect(scheduleReplay.data.occurrence.id).toBe(firstOccurrenceId);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingOccurrence" WHERE "postId"=${sqlString(postId)}`,
      )[0]!.count,
    ).toBe(1);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingDeliveryJob" WHERE "postId"=${sqlString(postId)}`,
      )[0]!.count,
    ).toBe(1);

    // Direct draft save cannot change the authoritative approval status.
    const reviewCountBeforeSpoof = dbRows<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "MarketingReview" WHERE "postId"=${sqlString(postId)}`,
    )[0]!.count;
    const postBeforeSpoof = dbRows<{ title: string; metadata: Record<string, unknown> }>(
      `SELECT title,metadata FROM "SocialPost" WHERE id=${sqlString(postId)}`,
    )[0]!;
    const spoofSave = await api(request, "PATCH", `/api/social/posts/${postId}`, {
      body: {
        title: postBeforeSpoof.title,
        content: "Phase 5 live caption",
        metadata: {
          ...postBeforeSpoof.metadata,
          _marketingReviewStatus: "NEEDS_REVIEW",
          spoof: true,
        },
      },
    });
    expect(spoofSave.status, spoofSave.text).toBe(200);
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingReview" WHERE id=${sqlString(activeReviewId)}`,
      )[0]!.status,
    ).toBe("APPROVED");
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingReview" WHERE "postId"=${sqlString(postId)}`,
      )[0]!.count,
    ).toBe(reviewCountBeforeSpoof);
    expect(
      dbRows<{ reviewStatus: string }>(
        `SELECT metadata->>'_marketingReviewStatus' AS "reviewStatus" FROM "SocialPost" WHERE id=${sqlString(postId)}`,
      )[0]!.reviewStatus,
    ).toBe("APPROVED");

    // Queue state survives an API restart before dispatch.
    stack("restart-api");
    expect(
      (
        await api(request, "GET", `/api/marketing/occurrences/${firstOccurrenceId}`)
      ).data.occurrence.status,
    ).toBe("SCHEDULED");

    // Creative change immediately invalidates approval and holds the schedule.
    const changed = await api(request, "PATCH", `/api/social/posts/${postId}`, {
      body: { content: "Phase 5 live caption revised" },
    });
    expect(changed.status, changed.text).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string }>(
          `SELECT status FROM "MarketingReview" WHERE id=${sqlString(activeReviewId)}`,
        )[0]!.status,
      )
      .toBe("STALE");
    expect(
      dbRows<{ status: string; reviewStatus: string }>(
        `SELECT status,metadata->>'_marketingReviewStatus' AS "reviewStatus" FROM "SocialPost" WHERE id=${sqlString(postId)}`,
      )[0],
    ).toEqual({ status: "DRAFT", reviewStatus: "STALE" });
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(firstOccurrenceId)}`,
      )[0]!.status,
    ).toBe("HELD");
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(firstOccurrenceId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CREATIVE_CHANGED" });
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt" WHERE "orgId"='org_ripple'`,
      )[0]!.count,
    ).toBe(0);
    const staleReview = await api(request, "GET", `/api/marketing/reviews/${activeReviewId}`);
    expect(staleReview.data.review.status).toBe("STALE");
    expect(
      (
        await api(request, "POST", `/api/marketing/reviews/${activeReviewId}/decision`, {
          body: { decision: "approve", expectedRevision: staleReview.data.review.revision },
        })
      ).status,
    ).toBe(409);
    const stalePreflight = await api(request, "POST", `/api/marketing/posts/${postId}/preflight`, {
      body: { scheduledFor: new Date(`${scheduledDate}T10:00:00.000Z`).toISOString() },
    });
    expect(stalePreflight.status).toBe(200);
    expect(stalePreflight.data.ok).toBe(false);
    expect(
      stalePreflight.data.blockers.some((blocker: { code: string }) =>
        ["REVIEW_STALE", "REVIEW_NOT_APPROVED"].includes(blocker.code),
      ),
    ).toBe(true);

    // The edited creative can be resubmitted, approved and scheduled at the same time.
    const editedTitle = dbRows<{ title: string }>(
      `SELECT title FROM "SocialPost" WHERE id=${sqlString(postId)}`,
    )[0]!.title;
    await open(page, "/growth/content");
    const editedCard = page.locator("article", { hasText: editedTitle }).first();
    await expect(editedCard).toBeVisible();
    await editedCard.getByRole("button", { name: "Edit" }).click();
    const editedComposer = page.locator(".cs-composer");
    await expect(editedComposer).toBeVisible();
    await expect(page.locator("#cs-shared-caption")).toHaveValue("Phase 5 live caption revised");
    const editedSubmitPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/posts/${postId}/reviews`) &&
        response.request().method() === "POST",
    );
    await editedComposer.getByRole("button", { name: "Request review" }).click();
    expect((await editedSubmitPromise).status()).toBe(201);
    const resubmittedReview = dbRows<{ id: string }>(
      `SELECT id FROM "MarketingReview" WHERE "postId"=${sqlString(postId)} AND status='NEEDS_REVIEW' ORDER BY "createdAt" DESC LIMIT 1`,
    )[0]!;
    const editedApprovePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/reviews/${resubmittedReview.id}/decision`) &&
        response.request().method() === "POST",
    );
    await editedComposer.getByRole("button", { name: "Approve" }).click();
    expect((await editedApprovePromise).status()).toBe(200);
    await expect
      .poll(() =>
        dbRows<{ status: string }>(
          `SELECT status FROM "MarketingReview" WHERE id=${sqlString(resubmittedReview.id)}`,
        )[0]!.status,
      )
      .toBe("APPROVED");
    await editedComposer.locator("summary", { hasText: "Organisation, timing and series" }).click();
    if (!(await editedComposer.locator("#cs-date").isVisible())) {
      await editedComposer.locator("summary", { hasText: "Organisation, timing and series" }).click();
    }
    await page.locator("#cs-date").fill(scheduledDate);
    await page.locator("#cs-time").fill("10:00");
    const reschedulePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/posts/${postId}/schedule`) &&
        response.request().method() === "POST",
    );
    await editedComposer.getByRole("button", { name: "Schedule", exact: true }).click();
    const rescheduleResponse = await reschedulePromise;
    expect(rescheduleResponse.status()).toBe(201);
    const secondOccurrenceId = (await rescheduleResponse.json()).occurrence.id as string;
    expect(secondOccurrenceId).not.toBe(firstOccurrenceId);
    await expect
      .poll(() =>
        dbRows<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM "MarketingOccurrence" WHERE "postId"=${sqlString(postId)}`,
        )[0]!.count,
      )
      .toBe(2);
    expect(
      dbRows<{ id: string; status: string }>(
        `SELECT id,status FROM "MarketingOccurrence" WHERE "postId"=${sqlString(postId)} ORDER BY "createdAt" ASC`,
      ),
    ).toEqual([
      { id: firstOccurrenceId, status: "HELD" },
      { id: secondOccurrenceId, status: "SCHEDULED" },
    ]);
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(firstOccurrenceId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CREATIVE_CHANGED" });
    expect(
      dbRows<{ status: string; errorCode: string | null }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(secondOccurrenceId)}`,
      ),
    ).toEqual([{ status: "QUEUED", errorCode: null }]);

    // Restart API and Vite, then dispatch the durable job through the browser Launch stage.
    stack("restart-api");
    stack("restart-vite");
    const ownerDelivery = await actorPage(browser);
    const deliveryViolations = trackNetwork(ownerDelivery.page);
    await open(ownerDelivery.page, `/growth/campaigns/${campaignId}?stage=Launch`);
    await expect(ownerDelivery.page.getByText(editedTitle).first()).toBeVisible();
    const dispatchPromise = ownerDelivery.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/marketing/occurrences/${secondOccurrenceId}/dispatch`) &&
        response.request().method() === "POST",
    );
    await ownerDelivery.page.getByRole("button", { name: "Dispatch now" }).click();
    const dispatchResponse = await dispatchPromise;
    expect(dispatchResponse.status()).toBe(200);
    const dispatchedBody = await dispatchResponse.json();
    expect(dispatchedBody.providerCalls).toHaveLength(1);
    await expect
      .poll(() =>
        dbRows<{ status: string; errorCode: string | null }>(
          `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(secondOccurrenceId)}`,
        )[0],
      )
      .toMatchObject({ status: "PUBLISHED", errorCode: null });
    const deliveredJob = dbRows<{ id: string; externalPostId: string; receipt: Record<string, unknown> }>(
      `SELECT id,"externalPostId",receipt FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(secondOccurrenceId)}`,
    )[0]!;
    expect(deliveredJob.externalPostId).toMatch(/^fake_instagram_/);
    expect(deliveredJob.receipt).toMatchObject({
      provider: "local-fake",
      status: "CONFIRMED",
      externalId: deliveredJob.externalPostId,
    });
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingOccurrence" WHERE id=${sqlString(secondOccurrenceId)}`,
      )[0]!.status,
    ).toBe("COMPLETED");
    expect(
      dbRows<{ count: number; status: string; provider: string }>(
        `SELECT COUNT(*)::int AS count, MIN(status) AS status, MIN(provider) AS provider FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(deliveredJob.id)}`,
      )[0],
    ).toEqual({ count: 1, status: "CONFIRMED", provider: "local-fake" });
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(firstOccurrenceId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CREATIVE_CHANGED" });

    // Duplicate dispatch does not call the fake provider or create another receipt.
    const redispatch = await api(
      request,
      "POST",
      `/api/marketing/occurrences/${secondOccurrenceId}/dispatch`,
    );
    expect(redispatch.status).toBe(200);
    expect(redispatch.data.providerCalls).toEqual([]);
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(deliveredJob.id)}`,
      )[0]!.count,
    ).toBe(1);

    // Failure injection: confirmed failure retries with the same job ID and updates one receipt.
    insertPostFixture("post_phase5_fail", "Phase 5 failure retry", "Failure retry caption");
    const failRun = await approveAndScheduleFixture(request, "post_phase5_fail", {
      simulateOutcome: "FAIL",
    });
    const failDispatch = await api(
      request,
      "POST",
      `/api/marketing/occurrences/${failRun.occurrenceId}/dispatch`,
    );
    expect(failDispatch.status).toBe(200);
    expect(failDispatch.data.providerCalls).toHaveLength(1);
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(failRun.jobId)}`,
      )[0],
    ).toEqual({ status: "FAILED", errorCode: "FAKE_PROVIDER_REJECTED" });
    const failRetry = await api(
      request,
      "POST",
      `/api/marketing/jobs/${failRun.jobId}/retry`,
    );
    expect(failRetry.status).toBe(200);
    expect(failRetry.data.job.status).toBe("QUEUED");
    dbExec(`UPDATE "MarketingDeliveryJob" SET metadata=metadata-'simulateOutcome' WHERE id=${sqlString(failRun.jobId)}`);
    const failRedispatch = await api(
      request,
      "POST",
      `/api/marketing/occurrences/${failRun.occurrenceId}/dispatch`,
    );
    expect(failRedispatch.status).toBe(200);
    const failJob = dbRows<{ id: string; status: string; externalPostId: string }>(
      `SELECT id,status,"externalPostId" FROM "MarketingDeliveryJob" WHERE id=${sqlString(failRun.jobId)}`,
    )[0]!;
    expect(failJob).toMatchObject({ id: failRun.jobId, status: "PUBLISHED" });
    expect(failJob.externalPostId).toMatch(/^fake_instagram_/);
    expect(
      dbRows<{ count: number; status: string }>(
        `SELECT COUNT(*)::int AS count, MIN(status) AS status FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(failRun.jobId)}`,
      )[0],
    ).toEqual({ count: 1, status: "CONFIRMED" });

    // Uncertain acknowledgement stays held and is excluded from confirmed delivery until reconciled.
    insertPostFixture("post_phase5_uncertain", "Phase 5 uncertain", "Uncertain caption");
    const uncertainRun = await approveAndScheduleFixture(request, "post_phase5_uncertain", {
      simulateOutcome: "UNCERTAIN",
    });
    const uncertainDispatch = await api(
      request,
      "POST",
      `/api/marketing/occurrences/${uncertainRun.occurrenceId}/dispatch`,
    );
    expect(uncertainDispatch.status).toBe(200);
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(uncertainRun.jobId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "UNCERTAIN_ACK" });
    expect(
      (
        await api(request, "POST", `/api/marketing/jobs/${uncertainRun.jobId}/retry`)
      ).status,
    ).toBe(409);
    const beforeUncertainReconcile = await api(
      request,
      "GET",
      "/api/marketing/insights?postId=post_phase5_uncertain",
    );
    expect(beforeUncertainReconcile.data.totals.confirmedDelivery).toBe(0);
    expect(beforeUncertainReconcile.data.stale).toBe(true);
    expect(beforeUncertainReconcile.data.totals.unknown).toBe(1);
    const reconcileUncertain = await api(
      request,
      "POST",
      `/api/marketing/jobs/${uncertainRun.jobId}/reconcile`,
      { body: { outcome: "confirmed", externalId: "reconciled-phase5-1" } },
    );
    expect(reconcileUncertain.status).toBe(200);
    expect(reconcileUncertain.data.job.status).toBe("PUBLISHED");
    expect(reconcileUncertain.data.job.externalPostId).toBe("reconciled-phase5-1");
    expect(
      dbRows<{ count: number; status: string; externalId: string }>(
        `SELECT COUNT(*)::int AS count, MIN(status) AS status, MIN("externalId") AS "externalId" FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(uncertainRun.jobId)}`,
      )[0],
    ).toEqual({ count: 1, status: "CONFIRMED", externalId: "reconciled-phase5-1" });
    const afterUncertainReconcile = await api(
      request,
      "GET",
      "/api/marketing/insights?postId=post_phase5_uncertain",
    );
    expect(afterUncertainReconcile.data.totals.confirmedDelivery).toBe(1);
    expect(afterUncertainReconcile.data.stale).toBe(false);

    // Rate limits hold the target, can only reconcile as failed, then retry to one confirmed receipt.
    insertPostFixture("post_phase5_rate", "Phase 5 rate limit", "Rate limit caption");
    const rateRun = await approveAndScheduleFixture(request, "post_phase5_rate", {
      simulateOutcome: "RATE_LIMIT",
    });
    expect(
      (
        await api(request, "POST", `/api/marketing/occurrences/${rateRun.occurrenceId}/dispatch`)
      ).status,
    ).toBe(200);
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(rateRun.jobId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "RATE_LIMITED" });
    expect(
      (
        await api(request, "POST", `/api/marketing/jobs/${rateRun.jobId}/retry`)
      ).status,
    ).toBe(409);
    const reconcileRate = await api(
      request,
      "POST",
      `/api/marketing/jobs/${rateRun.jobId}/reconcile`,
      { body: { outcome: "failed" } },
    );
    expect(reconcileRate.status).toBe(200);
    expect(reconcileRate.data.job.status).toBe("FAILED");
    expect(reconcileRate.data.job.errorCode).toBe("RECONCILED_FAILED");
    expect(
      (
        await api(request, "POST", `/api/marketing/jobs/${rateRun.jobId}/retry`)
      ).status,
    ).toBe(200);
    dbExec(`UPDATE "MarketingDeliveryJob" SET metadata=metadata-'simulateOutcome' WHERE id=${sqlString(rateRun.jobId)}`);
    expect(
      (
        await api(request, "POST", `/api/marketing/occurrences/${rateRun.occurrenceId}/dispatch`)
      ).status,
    ).toBe(200);
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingDeliveryJob" WHERE id=${sqlString(rateRun.jobId)}`,
      )[0]!.status,
    ).toBe("PUBLISHED");
    expect(
      dbRows<{ count: number; status: string }>(
        `SELECT COUNT(*)::int AS count, MIN(status) AS status FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(rateRun.jobId)}`,
      )[0],
    ).toEqual({ count: 1, status: "CONFIRMED" });

    // Revoked channel access holds the job with zero provider calls and no receipt.
    insertPostFixture("post_phase5_revoked", "Phase 5 revoked", "Revoked caption");
    const revokedRun = await approveAndScheduleFixture(request, "post_phase5_revoked");
    dbExec(`UPDATE "SocialChannelConnection" SET status='DISCONNECTED' WHERE id='ch_ig_ripple'`);
    const revokedDispatch = await api(
      request,
      "POST",
      `/api/marketing/occurrences/${revokedRun.occurrenceId}/dispatch`,
    );
    expect(revokedDispatch.status).toBe(200);
    expect(revokedDispatch.data.providerCalls).toEqual([]);
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE id=${sqlString(revokedRun.jobId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CHANNEL_REVOKED" });
    expect(
      dbRows<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "MarketingProviderReceipt" WHERE "jobId"=${sqlString(revokedRun.jobId)}`,
      )[0]!.count,
    ).toBe(0);
    dbExec(`UPDATE "SocialChannelConnection" SET status='CONNECTED' WHERE id='ch_ig_ripple'`);

    // Crop metadata is part of the reviewed creative snapshot, so changing only the crop holds work.
    insertPostFixture("post_phase5_crop", "Phase 5 crop", "Phase 5 crop caption");
    const cropRun = await approveAndScheduleFixture(request, "post_phase5_crop");
    const cropChange = await api(request, "PATCH", "/api/social/posts/post_phase5_crop", {
      body: {
        title: "Phase 5 crop",
        content: "Phase 5 crop caption",
        variants: [
          {
            channelConnectionId: "ch_ig_ripple",
            format: "Feed",
            platform: "INSTAGRAM",
            content: "Phase 5 crop caption",
            metadata: {
              accountId: "ch_ig_ripple",
              connectionId: "ch_ig_ripple",
              boundHandle: "@studio.north",
              boundExternalId: "ig_ripple_1",
              crop: "1:1",
            },
          },
        ],
      },
    });
    expect(cropChange.status, cropChange.text).toBe(200);
    expect(
      dbRows<{ status: string }>(
        `SELECT status FROM "MarketingReview" WHERE id=${sqlString(cropRun.reviewId)}`,
      )[0]!.status,
    ).toBe("STALE");
    expect(
      dbRows<{ status: string; errorCode: string }>(
        `SELECT status,"errorCode" FROM "MarketingDeliveryJob" WHERE "occurrenceId"=${sqlString(cropRun.occurrenceId)}`,
      )[0],
    ).toEqual({ status: "HELD", errorCode: "CREATIVE_CHANGED" });

    // Outcomes are deduplicated, inferred revenue stays separate, and exports agree with views.
    const outcomeAt = new Date(Date.now() - 60_000).toISOString();
    const orderPayload = {
      dedupeKey: "phase5-order-1",
      type: "order",
      status: "CONFIRMED",
      campaignId,
      postId,
      amountMinor: 25000,
      currency: "ZAR",
      occurredAt: outcomeAt,
    };
    expect((await api(request, "POST", "/api/marketing/outcomes", { body: orderPayload })).status).toBe(
      201,
    );
    const orderReplay = await api(request, "POST", "/api/marketing/outcomes", {
      body: orderPayload,
    });
    expect(orderReplay.status).toBe(200);
    expect(orderReplay.data.idempotent).toBe(true);
    expect(
      (
        await api(request, "POST", "/api/marketing/outcomes", {
          body: {
            dedupeKey: "phase5-booking-1",
            type: "booking",
            status: "CONFIRMED",
            campaignId,
            postId,
            amountMinor: 10000,
            currency: "ZAR",
            occurredAt: outcomeAt,
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api(request, "POST", "/api/marketing/outcomes", {
          body: {
            dedupeKey: "phase5-refund-1",
            type: "refund",
            status: "CONFIRMED",
            campaignId,
            postId,
            amountMinor: 5000,
            currency: "ZAR",
            occurredAt: outcomeAt,
          },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api(request, "POST", "/api/marketing/outcomes", {
          body: {
            dedupeKey: "phase5-inferred-1",
            type: "order",
            status: "INFERRED",
            campaignId,
            postId,
            amountMinor: 99900,
            currency: "ZAR",
            occurredAt: outcomeAt,
          },
        })
      ).status,
    ).toBe(201);
    const insights = await api(
      request,
      "GET",
      `/api/marketing/insights?campaignId=${campaignId}&postId=${postId}&from=${futureWallDate(-30)}&to=${futureWallDate(1)}&timezone=Africa%2FJohannesburg`,
    );
    expect(insights.status).toBe(200);
    expect(insights.data.period.timezone).toBe("Africa/Johannesburg");
    expect(insights.data.availability).toBe("available");
    expect(insights.data.totals.confirmedDelivery).toBe(1);
    expect(insights.data.totals.confirmedRevenueMinor).toBe(30000);
    expect(insights.data.totals.inferredRevenueMinor).toBe(99900);
    expect(insights.data.byPostId[postId]).toMatchObject({
      confirmedDelivery: 1,
      netRevenueMinor: 30000,
      inferredRevenueMinor: 99900,
      stale: true,
    });

    // Results UI consumes the live insights and downloads the API CSV export.
    await open(ownerDelivery.page, `/growth/campaigns/${campaignId}?stage=Results`);
    const insightsPanel = ownerDelivery.page.getByLabel("Live reconciled insights");
    await expect(insightsPanel).toBeVisible();
    await expect(insightsPanel).toContainText("Available");
    await expect(insightsPanel).toContainText("Stale (held or uncertain work)");
    await expect(insightsPanel).toContainText("Confirmed delivery");
    await expect(insightsPanel).toContainText(/R\s*300,00/);
    await expect(insightsPanel).toContainText(/Inferred R\s*999,00 excluded/);
    const exportRequestPromise = ownerDelivery.page.waitForRequest(
      (exportRequest) =>
        exportRequest.url().includes("/api/marketing/insights/export") &&
        exportRequest.method() === "GET",
    );
    const downloadPromise = ownerDelivery.page.waitForEvent("download");
    await ownerDelivery.page.getByRole("button", { name: "Export CSV" }).click();
    const exportRequest = await exportRequestPromise;
    const download = await downloadPromise;
    const csvPath = await download.path();
    expect(csvPath).toBeTruthy();
    const downloadedCsv = readFileSync(csvPath!, "utf8");
    expect(downloadedCsv).toContain("postId");
    expect(downloadedCsv).toContain(postId);
    expect(downloadedCsv).toContain("available,true,1,1");
    expect(downloadedCsv).toContain("30000,99900");
    const exportUrl = new URL(exportRequest.url());
    const apiExportUrl = `${API_BASE}${exportUrl.pathname}${exportUrl.search}`;
    const apiCsvResponse = await request.get(apiExportUrl, {
      headers: { cookie: "kasitek_session=owner-session" },
    });
    expect(apiCsvResponse.status()).toBe(200);
    expect((await apiCsvResponse.text()).trim()).toBe(downloadedCsv.trim());
    const exportQuery = new URLSearchParams(exportUrl.searchParams);
    const insightsUrl = `${API_BASE}/api/marketing/insights?${exportQuery.toString()}`;
    const exportedInsights = await request.get(insightsUrl, {
      headers: { cookie: "kasitek_session=owner-session" },
    });
    expect(exportedInsights.status()).toBe(200);
    const exportedInsightsBody = await exportedInsights.json();
    expect(exportedInsightsBody.totals.confirmedDelivery).toBe(1);
    expect(exportedInsightsBody.totals.netRevenueMinor).toBe(30000);
    expect(exportedInsightsBody.totals.inferredRevenueMinor).toBe(99900);
    expect(exportedInsightsBody.period.timezone).toBe("Africa/Johannesburg");

    // Missing data stays explicitly unavailable rather than zero, and cross-workspace insights leak nothing.
    const missingInsights = await api(
      request,
      "GET",
      "/api/marketing/insights?postId=post-missing",
    );
    expect(missingInsights.data.availability).toBe("unavailable");
    expect(missingInsights.data.byPostId["post-missing"].confirmedDelivery).toBeNull();
    expect(missingInsights.data.byPostId["post-missing"].note).toMatch(/No confirmed delivery/);
    const foreignInsights = await api(
      request,
      "GET",
      `/api/marketing/insights?campaignId=${campaignId}&postId=${postId}`,
      { token: "foreign-session" },
    );
    expect(foreignInsights.data.availability).toBe("unavailable");
    expect(foreignInsights.data.totals.confirmedDelivery).toBe(0);

    // An empty campaign view is honestly unavailable while stale live state remains marked on the main campaign.
    const emptyCampaign = await api(request, "POST", "/api/marketing/campaigns", {
      body: {
        name: "Phase 5 empty results",
        mode: "quick_send",
        channels: ["social"],
        setupComplete: true,
        status: "scheduled",
      },
    });
    expect(emptyCampaign.status).toBe(201);
    await open(
      ownerDelivery.page,
      `/growth/campaigns/${emptyCampaign.data.campaign.id}?stage=Results`,
    );
    const emptyPanel = ownerDelivery.page.getByLabel("Live reconciled insights");
    await expect(emptyPanel).toBeVisible();
    await expect(emptyPanel).toContainText("Unavailable");

    // Restart persists the reconciled records and export remains identical.
    stack("restart-api");
    const afterRestartInsights = await api(
      request,
      "GET",
      `/api/marketing/insights?campaignId=${campaignId}&postId=${postId}&from=${futureWallDate(-30)}&to=${futureWallDate(1)}&timezone=Africa%2FJohannesburg`,
    );
    expect(afterRestartInsights.data.totals.confirmedDelivery).toBe(1);
    expect(afterRestartInsights.data.totals.netRevenueMinor).toBe(30000);
    expect(
      (
        await api(request, "GET", "/api/marketing/outcomes?campaignId=" + campaignId)
      ).data.outcomes.length,
    ).toBe(4);

    expect([...violations, ...deliveryViolations]).toEqual([]);
    await owner.context.close();
    await ownerDelivery.context.close();
  });
});
