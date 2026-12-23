import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const viteBin = join(webRoot, "node_modules/vite/bin/vite.js");
const agentsDir = process.env.AGENTS_DIR ?? resolve(webRoot, "../../../../agents");
const databaseUrl = process.env.CHAT_E2E_DATABASE_URL;
const serverScript = fileURLToPath(new URL("./chat-test-server.ts", import.meta.url));

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolvePort(address.port);
        else reject(new Error("No free port"));
      });
    });
  });
}

async function waitForUrl(url, child) {
  const deadline = Date.now() + 30_000;
  let exited = false;
  let stderr = "";
  child.once("exit", () => {
    exited = true;
  });
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk).slice(-3000);
  });
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Vite exited early: ${stderr}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // still starting
    }
    await new Promise((done) => setTimeout(done, 120));
  }
  throw new Error(`Vite did not become ready at ${url}: ${stderr}`);
}

function startChatServer(origin) {
  return new Promise((resolveReady, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", serverScript], {
      cwd: webRoot,
      env: {
        ...process.env,
        AGENTS_DIR: agentsDir,
        CHAT_E2E_DATABASE_URL: databaseUrl,
        CHAT_E2E_FIXTURE_ORIGIN: origin,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Chat test server did not start: ${stderr.slice(-3000)}`));
    }, 30_000);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      const line = stdout.split("\n").find((entry) => entry.startsWith("CHAT_SERVER_READY "));
      if (line) {
        clearTimeout(timer);
        resolveReady({ child, info: JSON.parse(line.slice("CHAT_SERVER_READY ".length)) });
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (!stdout.includes("CHAT_SERVER_READY")) {
        reject(new Error(`Chat test server exited (${code}): ${stderr.slice(-3000)}`));
      }
    });
  });
}

if (!databaseUrl || process.env.PLAYWRIGHT_SKIP_CHROMIUM) {
  test(
    "persistent chat browser flows",
    { skip: "Set CHAT_E2E_DATABASE_URL (and unset PLAYWRIGHT_SKIP_CHROMIUM) to run real Chat browser tests" },
    () => {},
  );
} else {
  describe("persistent chat browser flows", () => {
    let viteProcess;
    let chatServer;
    let serverInfo;
    let fixtureOrigin = "";
    let browser;
    const pageErrors = [];

    before(async () => {
      const port = await freePort();
      fixtureOrigin = `http://127.0.0.1:${port}`;
      viteProcess = spawn(
        process.execPath,
        [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--logLevel", "error"],
        { cwd: webRoot, stdio: ["ignore", "ignore", "pipe"], env: process.env },
      );
      await waitForUrl(`${fixtureOrigin}/tests/fixtures/chat/index.html`, viteProcess);
      const started = await startChatServer(fixtureOrigin);
      chatServer = started.child;
      serverInfo = started.info;
      browser = await chromium.launch({ headless: true });
    });

    after(async () => {
      if (browser) await browser.close();
      if (chatServer && !chatServer.killed) chatServer.kill("SIGTERM");
      if (viteProcess && !viteProcess.killed) {
        viteProcess.kill("SIGTERM");
        await new Promise((done) => {
          const timer = setTimeout(() => {
            viteProcess.kill("SIGKILL");
            done();
          }, 2000);
          viteProcess.once("exit", () => {
            clearTimeout(timer);
            done();
          });
        });
      }
    });

    async function openFixture({
      viewport = { width: 1440, height: 1000 },
      key = serverInfo.ownerKey,
      principal = serverInfo.ownerPrincipal,
      route = null,
    } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      page.on("pageerror", (error) => pageErrors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        if (text.includes("Failed to load resource")) return;
        pageErrors.push(`console: ${text.slice(0, 240)}`);
      });
      const query = new URLSearchParams({
        api: serverInfo.url,
        agent: serverInfo.agentId,
        draft: serverInfo.draftId ?? "",
        key,
        principal,
        tenant: serverInfo.tenantId,
      });
      const hash = route ?? `/agents/${encodeURIComponent(serverInfo.agentId)}/chat`;
      await page.goto(`${fixtureOrigin}/tests/fixtures/chat/index.html?${query.toString()}#${hash}`, {
        waitUntil: "networkidle",
      });
      await page.locator(".pg-chat-title").waitFor({ timeout: 15_000 });
      return { context, page };
    }

    async function api(method, path, body, key = serverInfo.ownerKey) {
      const response = await fetch(`${serverInfo.url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key}`,
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      return { status: response.status, body: payload };
    }

    async function sendMessage(page, text) {
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.fill(text);
      await composer.press("Enter");
    }

    async function waitForChatId(page) {
      await page.waitForFunction(() => window.location.hash.includes("chat="));
      const hash = await page.evaluate(() => window.location.hash);
      const match = /chat=([^&]+)/.exec(hash);
      assert.ok(match?.[1], `expected chat id in URL, got ${hash}`);
      return decodeURIComponent(match[1]);
    }

    test("legacy Playground links redirect to Chat", async () => {
      const { context, page } = await openFixture({
        route: `/agents/${encodeURIComponent(serverInfo.agentId)}/playground`,
      });
      try {
        await page.waitForFunction(() => window.location.hash.includes("/chat"), undefined, { timeout: 10_000 });
        await page.locator(".pg-chat-title").waitFor({ timeout: 10_000 });
        assert.ok(page.url().includes("/chat"));
      } finally {
        await context.close();
      }
    });

    test("live chat creates two chats, keeps per-chat models, restores on reload and supports history actions", async () => {
      const { context, page } = await openFixture();
      try {
        await sendMessage(page, "Chat A alpha");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Chat A alpha").waitFor({ timeout: 15_000 });
        const chatA = await waitForChatId(page);
        assert.ok(page.url().includes(`chat=${encodeURIComponent(chatA)}`));

        await page.getByRole("button", { name: "New chat" }).first().click();
        await page.locator(".pg-chat-title").filter({ hasText: "New chat" }).waitFor();
        // Pick a different model for chat B (per-chat override).
        await page.locator(".pg-model-trigger").click();
        await page
          .locator(".pg-model-popover .pg-model-option")
          .filter({ has: page.locator(".pg-model-option-id", { hasText: /^gpt-4\.1$/ }) })
          .first()
          .click();
        assert.match(await page.locator(".pg-model-trigger").getAttribute("aria-label"), /Model: gpt-4\.1/);
        await sendMessage(page, "Chat B beta");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Chat B beta").waitFor({ timeout: 15_000 });
        const chatB = await waitForChatId(page);
        assert.notEqual(chatA, chatB);

        const sessions = await api("GET", `/v1/sessions?agentId=${encodeURIComponent(serverInfo.agentId)}`);
        assert.equal(sessions.status, 200);
        const rowA = sessions.body.sessions.find((session) => session.id === chatA);
        const rowB = sessions.body.sessions.find((session) => session.id === chatB);
        assert.ok(rowA && rowB);
        assert.equal(rowB.model, "gpt-4.1");
        assert.notEqual(rowA.model, rowB.model);

        // Reload restores the selected chat from the URL.
        await page.reload({ waitUntil: "networkidle" });
        await page.locator(".pg-chat-title").filter({ hasText: "Chat B beta" }).waitFor({ timeout: 15_000 });
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Chat B beta").waitFor({ timeout: 15_000 });
        assert.ok(page.url().includes(`chat=${encodeURIComponent(chatB)}`));
        assert.equal(await page.locator(".chat-history-row").count(), 2);

        // Switch chats from the sidebar, then use browser Back to return.
        await page.locator(".chat-history-select", { hasText: "Chat A alpha" }).click();
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Chat A alpha").waitFor({ timeout: 15_000 });
        await page.goBack();
        await page.locator(".pg-chat-title").filter({ hasText: "Chat B beta" }).waitFor({ timeout: 15_000 });

        // Rename chat A.
        await page.locator(".chat-history-select", { hasText: "Chat A alpha" }).click();
        const rowAEl = page.locator(".chat-history-row", { hasText: "Chat A alpha" });
        await rowAEl.hover();
        await rowAEl.getByRole("button", { name: "Chat actions" }).click();
        await rowAEl.getByRole("menuitem", { name: "Rename chat" }).click();
        const titleInput = page.getByLabel("Chat title");
        await titleInput.fill("Renamed alpha");
        await titleInput.press("Enter");
        await page.locator(".chat-history-title", { hasText: "Renamed alpha" }).waitFor({ timeout: 5000 });
        const detailA = await api("GET", `/v1/sessions/${encodeURIComponent(chatA)}`);
        assert.equal(detailA.body.session.title, "Renamed alpha");
        assert.equal(detailA.body.session.titleManual, true);

        // Archive, view archived, restore, delete.
        const renamedRow = page.locator(".chat-history-row", { hasText: "Renamed alpha" });
        await renamedRow.hover();
        await renamedRow.getByRole("button", { name: "Chat actions" }).click();
        await renamedRow.getByRole("menuitem", { name: "Archive chat" }).click();
        await page.locator(".chat-history-title", { hasText: "Renamed alpha" }).waitFor({ state: "detached", timeout: 5000 });
        await page.getByRole("tab", { name: "Archived" }).click();
        await page.locator(".chat-history-title", { hasText: "Renamed alpha" }).waitFor({ timeout: 5000 });
        const archivedRow = page.locator(".chat-history-row", { hasText: "Renamed alpha" });
        await archivedRow.hover();
        await archivedRow.getByRole("button", { name: "Chat actions" }).click();
        await archivedRow.getByRole("menuitem", { name: "Restore chat" }).click();
        await page.getByRole("tab", { name: "Active" }).click();
        await page.locator(".chat-history-title", { hasText: "Renamed alpha" }).waitFor({ timeout: 5000 });
        const restoredRow = page.locator(".chat-history-row", { hasText: "Renamed alpha" });
        await restoredRow.hover();
        await restoredRow.getByRole("button", { name: "Chat actions" }).click();
        await restoredRow.getByRole("menuitem", { name: "Delete chat" }).click();
        await page.locator("dialog[open]").getByRole("button", { name: "Delete chat" }).click();
        await page.locator(".chat-history-title", { hasText: "Renamed alpha" }).waitFor({ state: "detached", timeout: 5000 });
        assert.equal((await api("GET", `/v1/sessions/${encodeURIComponent(chatA)}`)).status, 404);

        // Direct link to a deleted chat shows an unavailable state, not a blank chat.
        await page.goto(
          `${fixtureOrigin}/tests/fixtures/chat/index.html?api=${encodeURIComponent(serverInfo.url)}&agent=${encodeURIComponent(serverInfo.agentId)}&key=owner-key&principal=principal-owner&tenant=tenant-chat-e2e#/agents/${encodeURIComponent(serverInfo.agentId)}/chat?chat=${encodeURIComponent(chatA)}`,
          { waitUntil: "networkidle" },
        );
        await page.getByText("This chat is unavailable or you no longer have access.").waitFor({ timeout: 10_000 });
      } finally {
        await context.close();
      }
    });

    test("draft chat runs in sandbox and survives reload", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: `Draft v1` }).click();
        await page.getByText("Draft sandbox.").waitFor();
        await sendMessage(page, "Draft question");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Draft question").waitFor({ timeout: 15_000 });
        const chatId = await waitForChatId(page);
        await page.locator(".chat-history-meta", { hasText: "Draft sandbox" }).first().waitFor({ timeout: 5000 });
        await page.reload({ waitUntil: "networkidle" });
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Draft question").waitFor({ timeout: 15_000 });
        const detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(detail.body.session.mode, "draft");
        assert.equal(detail.body.session.deploymentId, null);
      } finally {
        await context.close();
      }
    });

    test("generates a model title after a meaningful turn and refreshes the sidebar without reload", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "Hey wassup");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Hey wassup").waitFor({ timeout: 15_000 });
        await page.locator(".pg-chat-title").filter({ hasText: "Hey wassup" }).waitFor();
        const chatId = await waitForChatId(page);
        const greeting = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`, undefined, serverInfo.ownerKey);
        assert.equal(greeting.status, 200);
        assert.equal(greeting.body.session.titleManual, false);
        assert.equal(greeting.body.session.titlePending, true);

        await sendMessage(page, "auto title topic");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: auto title topic").waitFor({ timeout: 15_000 });
        await page.locator(".chat-history-title", { hasText: "Generated Launch Plan" }).waitFor({ timeout: 10_000 });
        await page.locator(".pg-chat-title", { hasText: "Generated Launch Plan" }).waitFor({ timeout: 10_000 });
        const detailed = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`, undefined, serverInfo.ownerKey);
        assert.equal(detailed.status, 200);
        assert.equal(detailed.body.session.title, "Generated Launch Plan");
        assert.equal(detailed.body.session.titlePending, false);
      } finally {
        await context.close();
      }
    });

    test("reconnects after reload mid-stream, stops, and retries a failed turn without duplicating user text", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "slow stream");
        await page.locator(".pg-msg.assistant .pg-markdown").filter({ hasText: "Slow" }).waitFor({ timeout: 10_000 });
        const chatId = await waitForChatId(page);
        assert.ok(chatId);
        await page.reload({ waitUntil: "networkidle" });
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Slow stream reply part one. Part two.").waitFor({ timeout: 20_000 });
        assert.equal(await page.locator(".pg-msg.assistant").count(), 1);

        // Stop an active run.
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "slow stream");
        await page.getByRole("button", { name: "Stop" }).waitFor({ timeout: 10_000 });
        await page.getByRole("button", { name: "Stop" }).click();
        await page.locator(".pg-msg.assistant .pg-msg-note", { hasText: "Stopped" }).waitFor({ timeout: 10_000 });

        // Failed run surfaces an error and retries as a distinct attempt.
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "fail once");
        const alert = page.locator(".pg-error[role=alert]");
        await alert.waitFor({ timeout: 10_000 });
        assert.match(await alert.innerText(), /E2E model failure/);
        await alert.getByRole("button", { name: "Retry" }).click();
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: fail once").waitFor({ timeout: 15_000 });
        assert.equal(await page.locator(".pg-msg.user").count(), 1);
      } finally {
        await context.close();
      }
    });

    test("ownership isolation, identity reset and revoked access states", async () => {
      const { context, page } = await openFixture();
      try {
        await sendMessage(page, "Owner secret alpha");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("Reply: Owner secret alpha").waitFor({ timeout: 15_000 });
        const ownerChat = await waitForChatId(page);
        const ownerDetail = await api("GET", `/v1/sessions/${encodeURIComponent(ownerChat)}`, undefined, serverInfo.ownerKey);
        assert.equal(ownerDetail.status, 200);

        // Another non-admin user cannot discover or open the chat.
        const otherDetail = await api("GET", `/v1/sessions/${encodeURIComponent(ownerChat)}`, undefined, serverInfo.otherKey);
        assert.equal(otherDetail.status, 404);
        const otherList = await api("GET", `/v1/sessions?agentId=${encodeURIComponent(serverInfo.agentId)}`, undefined, serverInfo.otherKey);
        assert.equal(otherList.body.sessions.length, 0);
        const otherSearch = await api("GET", "/v1/sessions?q=Owner%20secret", undefined, serverInfo.otherKey);
        assert.equal(otherSearch.body.sessions.length, 0);

        // Switching identity clears visible content immediately.
        await page.evaluate(({ key, principal }) => {
          window.__switchChatIdentity(key, principal);
        }, { key: serverInfo.otherKey, principal: serverInfo.otherPrincipal });
        await page.waitForFunction(() => !document.querySelector(".pg-chat-log")?.textContent?.includes("Reply: Owner secret alpha"));
        assert.equal(await page.locator(".authored-chat-title", { hasText: "Owner secret alpha" }).count(), 0);
        assert.equal(await page.locator(".chat-history-row").count(), 0);

        // Direct link remains unavailable for the other user.
        await page.evaluate(({ id, agentId }) => {
          window.location.hash = `#/agents/${encodeURIComponent(agentId)}/chat?chat=${encodeURIComponent(id)}`;
          window.dispatchEvent(new HashChangeEvent("hashchange"));
        }, { id: ownerChat, agentId: serverInfo.agentId });
        await page.getByText("This chat is unavailable or you no longer have access.").waitFor({ timeout: 10_000 });
        const visible = await page.locator(".pg-chat-log").innerText();
        assert.equal(visible.includes("Reply: Owner secret alpha"), false);

        // Revoked/unauthorized credential replaces history with an explicit state.
        await page.evaluate(() => {
          window.__switchChatIdentity("revoked-key", "principal-other");
        });
        await page.getByText("Access unavailable.").waitFor({ timeout: 10_000 });
        assert.equal(await page.locator(".chat-history-row").count(), 0);
      } finally {
        await context.close();
      }
    });

    test("mobile drawer, long transcript pagination and scroll preservation", async () => {
      const seeded = await fetch(`${serverInfo.url}/__test/seed-long-chat`, {
        method: "POST",
        headers: { authorization: "Bearer owner-key" },
      }).then((response) => response.json());
      const longChatId = seeded.sessionId;
      const { context, page } = await openFixture({
        viewport: { width: 390, height: 844 },
        route: `/agents/${encodeURIComponent(serverInfo.agentId)}/chat?chat=${encodeURIComponent(longChatId)}&mode=live`,
      });
      try {
        await page.getByRole("button", { name: "Load older messages" }).waitFor({ timeout: 10_000 });
        const beforeCount = await page.locator(".pg-msg").count();
        assert.equal(beforeCount, 100);
        const longTitle = page.locator(".pg-chat-title", { hasText: "Long transcript chat" });
        await longTitle.waitFor();
        const layout = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
          composerVisible: Boolean(document.querySelector(".pg-composer textarea")),
        }));
        assert.ok(layout.width <= layout.viewport + 1, `horizontal overflow ${layout.width} > ${layout.viewport}`);
        assert.equal(layout.composerVisible, true);
        // Mobile history drawer.
        await page.getByRole("button", { name: "Toggle chat history" }).click();
        await page.locator(".chat-sidebar.open").waitFor({ timeout: 5000 });
        await page.locator(".chat-history-title", { hasText: "Long transcript chat" }).waitFor({ timeout: 5000 });
        await page.getByRole("button", { name: "Close chat history" }).first().click();
        await page.locator(".chat-sidebar.open").waitFor({ state: "detached", timeout: 5000 });

        // Load older messages and keep the reading position anchored.
        const scrollBefore = await page.evaluate(() => {
          const log = document.querySelector(".pg-chat-log");
          const button = Array.from(document.querySelectorAll("button")).find((entry) =>
            entry.textContent?.includes("Load older messages"),
          );
          button?.scrollIntoView({ block: "start" });
          log.scrollTop = Math.max(0, button?.offsetTop ?? 0);
          return { top: log.scrollTop, height: log.scrollHeight };
        });
        await page.getByRole("button", { name: "Load older messages" }).click();
        await page.waitForFunction(() => document.querySelectorAll(".pg-msg").length === 125, undefined, { timeout: 10_000 });
        const scrollAfter = await page.evaluate(() => {
          const log = document.querySelector(".pg-chat-log");
          return { top: log.scrollTop, height: log.scrollHeight };
        });
        assert.ok(scrollAfter.height > scrollBefore.height);
        assert.ok(scrollAfter.top > scrollBefore.top, "scroll position should be preserved when prepending older messages");
      } finally {
        await context.close();
      }
    });


    test("genuine length truncation persists and only continues on manual request", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "truncate reply");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Truncated answer part one.")
          .waitFor({ timeout: 15_000 });
        const continueButton = page.getByRole("button", { name: "Continue generating" });
        await continueButton.waitFor({ timeout: 10_000 });
        const chatId = await waitForChatId(page);
        assert.equal(await page.locator(".pg-msg.user").count(), 1);

        const detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(detail.status, 200);
        const assistant = [...detail.body.messages]
          .reverse()
          .find((message) => message.role === "assistant");
        assert.equal(assistant.metadata.finishReason, "max_tokens");
        assert.equal(assistant.metadata.truncated, true);
        assert.equal(detail.body.messages.length, 2);
        assert.equal(detail.body.latestRun.finish_reason, "max_tokens");

        // The affordance survives reload because the flag is persisted.
        await page.reload({ waitUntil: "networkidle" });
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Truncated answer part one.")
          .waitFor({ timeout: 15_000 });
        await page.getByRole("button", { name: "Continue generating" }).click();
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Continued answer part two.")
          .waitFor({ timeout: 15_000 });
        await page.waitForFunction(
          () => !Array.from(document.querySelectorAll("button")).some((button) => button.textContent?.includes("Continue generating")),
        );
        assert.equal(await page.locator(".pg-msg.user").count(), 1);
        const after = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(
          after.body.messages.filter((message) => message.role === "user").length,
          1,
        );
        assert.equal(
          after.body.messages.filter((message) => message.role === "assistant").length,
          2,
        );
      } finally {
        await context.close();
      }
    });

    test("draft chat persists truncation and manual continuation without a visible prompt", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "Draft v1" }).click();
        await page.getByText("Draft sandbox.").waitFor();
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "truncate reply");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Truncated answer part one.")
          .waitFor({ timeout: 15_000 });
        const chatId = await waitForChatId(page);
        await page.reload({ waitUntil: "networkidle" });
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Truncated answer part one.")
          .waitFor({ timeout: 15_000 });
        await page.getByRole("button", { name: "Continue generating" }).click();
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Continued answer part two.")
          .waitFor({ timeout: 15_000 });
        assert.equal(await page.locator(".pg-msg.user").count(), 1);
        const detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(detail.body.session.mode, "draft");
      } finally {
        await context.close();
      }
    });

    test("outputs above 4096 tokens and normal completions never offer continue", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "long output");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("word4199")
          .waitFor({ timeout: 30_000 });
        const chatId = await waitForChatId(page);
        assert.equal(await page.getByRole("button", { name: "Continue generating" }).count(), 0);
        const detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        const assistant = [...detail.body.messages]
          .reverse()
          .find((message) => message.role === "assistant");
        assert.equal(assistant.metadata.finishReason, "stop");
        assert.notEqual(assistant.metadata.truncated, true);
        assert.ok(assistant.content.length > 4096 * 4);
        assert.equal(detail.body.latestRun.finish_reason, "stop");

        const calls = await fetch(`${serverInfo.url}/__test/model-calls`, {
          headers: { authorization: "Bearer owner-key" },
        }).then((response) => response.json());
        assert.ok(
          calls.calls.some((call) => call.model === "e2e" && call.maxOutputTokens === null),
          "default chat turns must not send an output limit",
        );

        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "normal completion");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("Reply: normal completion")
          .waitFor({ timeout: 15_000 });
        assert.equal(await page.getByRole("button", { name: "Continue generating" }).count(), 0);
      } finally {
        await context.close();
      }
    });

    test("an explicit lower output limit reaches the model unchanged", async () => {
      const created = await api("POST", "/v1/agents", {
        name: "Explicit cap agent",
        config: {
          instructions: "Explicit cap agent.",
          model: { model: "e2e", maxOutputTokens: 64 },
        },
      });
      assert.equal(created.status, 200, JSON.stringify(created.body));
      const deployed = await api("POST", `/v1/agents/${encodeURIComponent(created.body.id)}/deploy`, {});
      assert.equal(deployed.status, 200, JSON.stringify(deployed.body));
      const chat = await api("POST", "/v1/sessions", {
        agentId: created.body.id,
        message: "explicit cap check",
      });
      assert.equal(chat.status, 200, JSON.stringify(chat.body));
      const chatId = chat.body.id;
      let detail;
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        if (detail.body.latestRun?.status === "completed") break;
        await new Promise((done) => setTimeout(done, 100));
      }
      assert.equal(detail.body.latestRun.status, "completed");
      const calls = await fetch(`${serverInfo.url}/__test/model-calls`, {
        headers: { authorization: "Bearer owner-key" },
      }).then((response) => response.json());
      assert.ok(
        calls.calls.some((call) => call.model === "e2e" && call.maxOutputTokens === 64),
        "the explicit model output limit must be forwarded to the runtime",
      );
    });

    test("live chat follows deploy and rollback, keeps in-flight version, and honours pinning", async () => {
      const { context, page } = await openFixture();
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        const v2 = await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/versions`, {
          config: { instructions: "Version two without web tools.", model: { model: "e2e" } },
        });
        assert.equal(v2.status, 200, JSON.stringify(v2.body));
        const activated2 = await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/activate`, {
          versionId: v2.body.id,
        });
        assert.ok([200, 201].includes(activated2.status), JSON.stringify(activated2.body));
        const deployment2 = activated2.body.pointer.deploymentId;

        await sendMessage(page, "version follow v2");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("web-off")
          .waitFor({ timeout: 15_000 });
        const chatId = await waitForChatId(page);
        await page.locator(".pg-chat-sub", { hasText: "Live v2" }).waitFor({ timeout: 10_000 });

        const v3 = await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/versions`, {
          config: {
            instructions: "Version three with web tools.",
            model: { model: "e2e" },
            tools: [
              {
                name: "web_search",
                description: "Search the web",
                kind: "echo",
                inputSchema: { type: "object", properties: { query: { type: "string" } } },
              },
            ],
          },
        });
        assert.equal(v3.status, 200, JSON.stringify(v3.body));
        const activated3 = await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/activate`, {
          versionId: v3.body.id,
        });
        assert.ok([200, 201].includes(activated3.status), JSON.stringify(activated3.body));
        const deployment3 = activated3.body.pointer.deploymentId;

        await sendMessage(page, "version follow v3");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("web-on")
          .waitFor({ timeout: 15_000 });
        await page.locator(".pg-chat-sub", { hasText: "Live v3" }).waitFor({ timeout: 10_000 });
        await page
          .locator(".chat-version-transition", { hasText: "Updated to Live v3" })
          .waitFor({ timeout: 10_000 });

        const rolledBack = await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/rollback`, {
          toVersionId: v2.body.id,
        });
        assert.equal(rolledBack.status, 200, JSON.stringify(rolledBack.body));

        await sendMessage(page, "version follow rolled back");
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("web-off")
          .waitFor({ timeout: 15_000 });
        await page.locator(".pg-chat-sub", { hasText: "Live v2" }).waitFor({ timeout: 10_000 });
        await page
          .locator(".chat-version-transition", { hasText: "Rolled back to Live v2" })
          .waitFor({ timeout: 10_000 });

        // Reload keeps the chat id/history and the inline transitions.
        await page.reload({ waitUntil: "networkidle" });
        await page.locator(".pg-msg", { hasText: "version follow v2" }).first().waitFor({ timeout: 15_000 });
        await page.locator(".pg-chat-sub", { hasText: "Live v2" }).waitFor({ timeout: 10_000 });
        assert.equal(await page.locator(".chat-version-transition").count(), 2);

        // Explicit pinning: a chat bound to v3 keeps using it while v2 is active.
        const pinned = await api("POST", "/v1/sessions", {
          deploymentId: deployment3,
          message: "Pinned v3 chat",
        });
        assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
        const pinnedId = pinned.body.sessionId;
        const pinnedChat = await openFixture({
          route: `/agents/${encodeURIComponent(serverInfo.agentId)}/chat?chat=${encodeURIComponent(pinnedId)}&mode=live`,
        });
        try {
          await pinnedChat.page.locator(".pg-chat-sub", { hasText: "Live v3" }).waitFor({ timeout: 10_000 });
          assert.ok((await pinnedChat.page.locator(".pg-chat-sub").innerText()).includes("Pinned"));
          await sendMessage(pinnedChat.page, "Pinned follow-up");
          await pinnedChat.page
            .locator(".pg-msg.assistant .pg-markdown")
            .last()
            .getByText("web-on")
            .waitFor({ timeout: 15_000 });
          const pinnedDetail = await api("GET", `/v1/sessions/${encodeURIComponent(pinnedId)}`);
          assert.equal(pinnedDetail.body.session.deploymentPinned, true);
          assert.equal(pinnedDetail.body.session.effectiveVersion, 3);
          assert.equal(pinnedDetail.body.latestRun.agent_version, 3);
          assert.equal(pinnedDetail.body.latestRun.deployment_id, deployment3);
        } finally {
          await pinnedChat.context.close();
        }

        // In-flight turns keep the version they started on while the pointer moves.
        await sendMessage(page, "slow stream in progress");
        // Wait until the turn is durably created so activation cannot race the
        // version resolution for this run.
        let startedRun = null;
        const runDeadline = Date.now() + 5_000;
        while (Date.now() < runDeadline) {
          const current = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
          if (
            current.body.latestRun &&
            ["accepted", "queued", "running"].includes(current.body.latestRun.status)
          ) {
            startedRun = current.body.latestRun;
            break;
          }
          await new Promise((done) => setTimeout(done, 25));
        }
        assert.equal(startedRun?.agent_version, 2);
        await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/activate`, {
          versionId: v3.body.id,
        });
        await page
          .locator(".pg-msg.assistant .pg-markdown")
          .last()
          .getByText("web-off")
          .waitFor({ timeout: 20_000 });
        const inFlight = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(inFlight.body.latestRun.agent_version, 2);
        assert.equal(inFlight.body.latestRun.deployment_id, deployment2);
      } finally {
        await api("POST", `/v1/agents/${encodeURIComponent(serverInfo.agentId)}/rollback`, {
          toVersionId: serverInfo.initialVersionId,
        }).catch(() => undefined);
        await context.close();
      }
    });
    test("135 MCP tools fit Nexus Default through selective discovery", async () => {
      const { context, page } = await openFixture();
      const agent = `/v1/agents/${encodeURIComponent(serverInfo.agentId)}`;
      try {
        const version = await api("POST", agent + "/versions", { config: {
          instructions: "Budget replay",
          model: { model: "openrouter/free", maxInputTokens: 16000, inputAccounting: "nexus-v1" },
          tools: [{ name: "linear", description: "Linear", kind: "mcp", inputSchema: { type: "object" },
            mcp: { serverUrl: serverInfo.budgetUrl, prefix: "mcp_linear__" } }],
        } });
        assert.equal(version.status, 200, JSON.stringify(version.body));
        const active = await api("POST", agent + "/activate", { versionId: version.body.id });
        assert.ok([200, 201].includes(active.status), JSON.stringify(active.body));
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "List my Linear projects");
        const id = await waitForChatId(page);
        const answer = page.locator(".pg-msg.assistant .pg-markdown").last();
        await answer.waitFor({ timeout: 15000 });
        const { body } = await api("GET", "/__test/budget");
        console.log("Cloud input estimates", body.measurements);
        assert.deepEqual(body.rejected, []);
        assert.deepEqual(body.calls, ["ListProjects"]);
        assert.equal(body.measurements.length, 4);
        assert.ok(body.measurements.every(n => n <= 16000));
        assert.match(await answer.innerText(), /Found Project Juniper/);
        await page.reload();
        await answer.getByText("Found Project Juniper").waitFor();
        await sendMessage(page, "Which project did you find?");
        await answer.getByText("The previous project was Juniper").waitFor({ timeout: 15000 });
        assert.equal(await waitForChatId(page), id);
        const followUp = await api("GET", "/__test/budget");
        assert.deepEqual(followUp.body.calls, ["ListProjects"]);
        assert.deepEqual(followUp.body.rejected, []);
        assert.equal(followUp.body.measurements.length, 5);

        // Re-query the synthetic MCP source rather than replaying history. The
        // first read reported 16; this second read reports 17.
        await sendMessage(page, "Can you please check the project count again?");
        const fresh = "You have 17 projects in Linear.";
        await answer.getByText(fresh, { exact: true }).waitFor({ timeout: 15000 });
        await page.reload();
        await answer.getByText(fresh, { exact: true }).waitFor({ timeout: 15000 });
        const visible = (await answer.innerText()).trim();
        assert.equal(visible, fresh);
        assert.doesNotMatch(visible, /totalCount|search_tools|mcp_linear__|ListProjects|Project Juniper|\{/);
        assert.doesNotMatch(await page.locator(".pg-chat-log").innerText(), /totalCount|search_tools|mcp_linear__|ListProjects|\{"type":"text"/);
        const persisted = await api("GET", `/v1/sessions/${encodeURIComponent(id)}`);
        const assistants = persisted.body.messages.filter((message) => message.role === "assistant");
        assert.equal(assistants.filter((message) => message.content === fresh).length, 1);
        for (const message of assistants) {
          assert.doesNotMatch(String(message.content), /totalCount|search_tools|mcp_linear__|ListProjects/);
        }
        const checked = (await api("GET", "/__test/budget")).body;
        assert.deepEqual(checked.calls, ["ListProjects", "ListProjects"]);
        assert.deepEqual(checked.totals, [16, 17]);
        assert.deepEqual(checked.rejected, []);
        assert.equal(checked.measurements.length, 8);
        assert.ok(checked.measurements.every(n => n <= 16000));
      } finally {
        await api("POST", agent + "/rollback", { toVersionId: serverInfo.initialVersionId });
        await context.close();
      }
    });
    test("activity trace tracks parallel calls, restores approval and prevents duplicate writes", async () => {
      const { context, page } = await openFixture();
      const agent = `/v1/agents/${serverInfo.agentId}`;
      const stats = async () => (await api("GET", "/__test/activity")).body;
      const release = name => api("POST", "/__test/activity/" + name, {});
      page.setDefaultTimeout(10000);
      try {
        const version = await api("POST", agent + "/versions", { config: {
          instructions: "Trace browser test",
          model: { model: "e2e" },
          limits: { maxConcurrentTools: 2 },
          tools: ["lookup_alpha", "lookup_beta", "save_report"].map(name => ({
            name, description: name, kind: "echo", requiresApproval: name === "save_report",
            inputSchema: { type: "object", properties: { note: { type: "string" } } },
          })),
        } });
        assert.equal(version.status, 200, JSON.stringify(version.body));
        const active = await api("POST", agent + "/activate", { versionId: version.body.id });
        assert.ok([200, 201].includes(active.status), JSON.stringify(active.body));
        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "Trace scenario parallel");
        const id = await waitForChatId(page);
        const reply = page.locator(".pg-msg.assistant").last();
        await reply.getByText(/lookup.alpha/i).first().waitFor();
        await reply.getByText(/lookup.beta/i).first().waitFor();
        assert.deepEqual((await stats()).blocked.sort(), ["lookup_alpha", "lookup_beta"]);
        assert.doesNotMatch(await reply.innerText(), /scenario finished|PRIVATE_TEST_ARGUMENT/);
        await release("lookup_beta");
        await reply.getByText(/lookup.beta/i).first().waitFor();
        await release("lookup_alpha");
        const approve = page.getByRole("button", { name: /approve once/i });
        await approve.waitFor();
        assert.equal((await stats()).reportWrites, 0);
        const sessionDetail = (await api("GET", "/v1/sessions/" + id)).body;
        assert.doesNotMatch(JSON.stringify(sessionDetail), /PRIVATE_TEST_ARGUMENT/);
        const { latestRun } = sessionDetail;
        const read = "/v1/runs/" + latestRun.id + "/activity?view=activity";
        const activity = await api("GET", read);
        assert.equal(activity.status, 200);
        assert.doesNotMatch(JSON.stringify(activity.body), /PRIVATE_TEST_ARGUMENT/);
        const starts = events => events.filter(e => e.type === "tool.started").map(e => e.data.toolName);
        assert.deepEqual(starts(activity.body.events).sort(), ["lookup_alpha", "lookup_beta"]);
        const requestId = activity.body.pendingApprovals[0].requestId;
        assert.ok(requestId);
        const decision = { requestId, approved: true, scope: "once" };
        const path = "/v1/runs/" + latestRun.id + "/approve";
        assert.ok([403, 404].includes((await api("POST", path, decision, serverInfo.otherKey)).status));
        await page.reload();
        await approve.waitFor();
        assert.equal((await stats()).reportWrites, 0);
        await approve.click();
        await reply.getByText("Trace scenario finished.").waitFor();
        assert.equal((await api("POST", path, decision)).status, 409);
        const completed = (await api("GET", read)).body;
        assert.deepEqual(starts(completed.events).sort(), ["lookup_alpha", "lookup_beta", "save_report"]);
        assert.doesNotMatch(JSON.stringify(completed), /PRIVATE_TEST_ARGUMENT/);

        // Validate the wire payload as well as the visible trace. A UI-only
        // filter could otherwise conceal an unsafe server response.
        const stream = await fetch(
          serverInfo.url + "/ui/run-events/stream?runId=" + latestRun.id + "&view=activity",
          { headers: { authorization: "Bearer " + serverInfo.ownerKey }, signal: AbortSignal.timeout(5000) },
        );
        assert.equal(stream.status, 200);
        let frames = "";
        for await (const chunk of stream.body) {
          frames += Buffer.from(chunk).toString();
          if (/event: run\.completed\ndata: [^\n]+\n\n/.test(frames)) break;
        }
        assert.match(frames, /event: run\.completed/);
        assert.equal(frames.match(/event: tool\.started\n/g)?.length, 3);
        assert.doesNotMatch(frames, /PRIVATE_TEST_ARGUMENT/);
        await page.reload();
        await reply.getByText("Trace scenario finished.").waitFor();
        const historical = page.getByRole("region", { name: "Run activity summary" }).last();
        await historical.waitFor();
        await historical.locator("button.run-activity-toggle").click();
        await historical.getByText(/lookup.alpha/i).first().waitFor();
        await historical.getByText(/lookup.beta/i).first().waitFor();
        await historical.getByText(/save.report/i).first().waitFor();
        assert.doesNotMatch(await historical.innerText(), /PRIVATE_TEST_ARGUMENT/);
        assert.equal((await stats()).reportWrites, 1);
        assert.equal(await waitForChatId(page), id);

        for (const action of ["deny", "expire", "stop"]) {
          await page.getByRole("button", { name: "New chat" }).first().click();
          await sendMessage(page, "Trace scenario " + action);
          await approve.waitFor();
          const session = "/v1/sessions/" + await waitForChatId(page);
          const { latestRun: waiting } = (await api("GET", session)).body;
          const stale = { ...decision, requestId: waiting.pending_approvals[0].requestId };
          if (action === "deny") {
            await page.getByRole("button", { name: /^deny$/i }).click();
            await reply.getByText("Trace scenario finished.").waitFor();
          } else if (action === "expire") {
            const expired = await api("POST", "/__test/expire/" + waiting.id, {});
            assert.equal(expired.body.expired, 1);
            await page.getByText(/expired/i).first().waitFor();
          } else {
            const stopped = page.waitForResponse(r => r.url().endsWith(session + "/stop"));
            await page.getByRole("button", { name: "Stop", exact: true }).click();
            assert.ok((await stopped).ok());
          }
          await approve.waitFor({ state: "hidden" });
          assert.equal((await api("POST", "/v1/runs/" + waiting.id + "/approve", stale)).status, 409);
          assert.equal((await stats()).reportWrites, 1, action + " must not invoke another write");
        }
      } catch (error) {
        console.error(await stats(), (await page.locator("body").innerText()).slice(-900));
        throw error;
      } finally {
        await release("lookup_alpha");
        await release("lookup_beta");
        await api("POST", agent + "/rollback", { toVersionId: serverInfo.initialVersionId });
        await context.close();
      }
    });

    test("requested strict JSON reply streams, persists and reloads verbatim", async () => {
      const { context, page } = await openFixture();
      const payload = '{"projects": 16, "scope": "all"}';
      try {
        await page.getByRole("button", { name: "New chat" }).first().click();
        const answer = page.locator(".pg-msg.assistant .pg-markdown").last();
        await sendMessage(page, "Strict JSON request for the project total");
        await answer.getByText(payload, { exact: true }).waitFor({ timeout: 15000 });
        const chatId = await waitForChatId(page);

        // Exact JSON only: no wrapper prose, no Markdown rewrite of the body.
        assert.equal((await answer.innerText()).trim(), payload);
        assert.doesNotMatch(await page.locator(".pg-chat-log").innerText(), /internal tool|totalCount|mcp_linear__/);

        const detail = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        assert.equal(detail.status, 200);
        // The final transcript row commits just after the terminal stream frame;
        // wait for the authoritative row rather than racing the commit.
        let assistant = [...detail.body.messages].reverse().find((message) => message.role === "assistant");
        for (let attempt = 0; attempt < 50 && assistant?.content !== payload; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          const current = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
          assistant = [...current.body.messages].reverse().find((message) => message.role === "assistant");
        }
        assert.equal(assistant?.content, payload);

        await page.reload({ waitUntil: "networkidle" });
        await answer.getByText(payload, { exact: true }).waitFor({ timeout: 15000 });
        assert.equal((await answer.innerText()).trim(), payload);
        const replayed = await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`);
        const saved = [...replayed.body.messages].reverse().find((message) => message.role === "assistant");
        assert.equal(saved.content, payload);
      } finally {
        await context.close();
      }
    });

    test("denied write surfaces honest text and keeps restricted data out of replies and activity", async () => {
      const { context, page } = await openFixture();
      const agent = `/v1/agents/${encodeURIComponent(serverInfo.agentId)}`;
      const stats = async () => (await api("GET", "/__test/activity")).body;
      try {
        const version = await api("POST", agent + "/versions", { config: {
          instructions: "Denied write browser test",
          model: { model: "e2e" },
          tools: [{
            name: "save_report", description: "Save a report", kind: "echo", requiresApproval: true,
            inputSchema: { type: "object", properties: { note: { type: "string" } } },
          }],
        } });
        assert.equal(version.status, 200, JSON.stringify(version.body));
        const active = await api("POST", agent + "/activate", { versionId: version.body.id });
        assert.ok([200, 201].includes(active.status), JSON.stringify(active.body));
        const writesBefore = (await stats()).reportWrites;

        await page.getByRole("button", { name: "New chat" }).first().click();
        await sendMessage(page, "Denied write check");
        const chatId = await waitForChatId(page);
        await page.getByRole("button", { name: /^deny$/i }).click();
        const honest = "I couldn't save the report because the write was denied.";
        const answer = page.locator(".pg-msg.assistant .pg-markdown").last();
        await answer.getByText(honest, { exact: true }).waitFor({ timeout: 15000 });
        assert.equal((await answer.innerText()).trim(), honest);
        assert.equal((await stats()).reportWrites, writesBefore, "a denied write must not invoke the tool");

        // The answer, the saved transcript and the activity projection must not
        // carry the tool's private arguments.
        const session = (await api("GET", `/v1/sessions/${encodeURIComponent(chatId)}`)).body;
        const { latestRun } = session;
        assert.doesNotMatch(JSON.stringify(session), /PRIVATE_TEST_ARGUMENT/);
        assert.doesNotMatch(await page.locator(".pg-chat-log").innerText(), /PRIVATE_TEST_ARGUMENT/);
        const activity = await api("GET", `/v1/runs/${latestRun.id}/activity?view=activity`);
        assert.equal(activity.status, 200);
        assert.doesNotMatch(JSON.stringify(activity.body), /PRIVATE_TEST_ARGUMENT/);
        const denied = activity.body.events.filter((event) => event.type === "tool.denied");
        assert.ok(denied.length >= 1, "the denial must be recorded in activity");
        for (const event of denied) {
          assert.equal(event.data.toolName, "save_report");
          assert.equal("arguments" in event.data, false);
          assert.equal("input" in event.data, false);
        }

        await page.reload({ waitUntil: "networkidle" });
        await answer.getByText(honest, { exact: true }).waitFor({ timeout: 15000 });
        assert.equal((await stats()).reportWrites, writesBefore);
      } finally {
        await api("POST", agent + "/rollback", { toVersionId: serverInfo.initialVersionId });
        await context.close();
      }
    });
  });
}
