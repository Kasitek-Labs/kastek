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
  });
}
