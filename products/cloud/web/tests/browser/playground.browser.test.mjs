import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const viteBin = join(webRoot, "node_modules/vite/bin/vite.js");
const screenshotDir = process.env.PLAYGROUND_E2E_SCREENSHOTS ?? "";
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zr9sAAAAASUVORK5CYII=",
  "base64",
);

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("No free port"));
      });
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 30_000;
  let exited = false;
  let exitCode = null;
  let stderr = "";
  child.once("exit", (code) => {
    exited = true;
    exitCode = code;
  });
  child.stderr?.on("data", (chunk) => {
    stderr += String(chunk).slice(-2000);
  });
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Vite exited early with code ${exitCode}: ${stderr}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`Vite did not become ready at ${url}: ${stderr}`);
}

async function screenshot(page, name) {
  if (!screenshotDir) return;
  await page.screenshot({ path: join(screenshotDir, `${name}.png`), fullPage: true });
}

if (!process.env.PLAYWRIGHT_SKIP_CHROMIUM) {
  describe("playground chat browser flow", () => {
    let serverProcess;
    let fixtureOrigin = "";
    let browser;

    before(async () => {
      const port = await freePort();
      fixtureOrigin = `http://127.0.0.1:${port}`;
      serverProcess = spawn(
        process.execPath,
        [viteBin, "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--logLevel", "error"],
        { cwd: webRoot, stdio: ["ignore", "ignore", "pipe"], env: process.env },
      );
      await waitForServer(`${fixtureOrigin}/tests/fixtures/playground/index.html`, serverProcess);
      browser = await chromium.launch({ headless: true });
    });

    after(async () => {
      if (browser) await browser.close();
      if (serverProcess && !serverProcess.killed) {
        serverProcess.kill("SIGTERM");
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            serverProcess.kill("SIGKILL");
            resolve();
          }, 2000);
          serverProcess.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    });

    async function openFixture({ viewport = { width: 1280, height: 900 }, theme = "light" } = {}) {
      const context = await browser.newContext({ viewport });
      if (theme === "light") {
        await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: fixtureOrigin });
      }
      const page = await context.newPage();
      const imageRequests = [];
      const pageErrors = [];
      const consoleErrors = [];
      page.on("pageerror", (error) => pageErrors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });
      page.on("request", (request) => {
        if (request.url().includes("tracker.example/")) imageRequests.push(request.url());
      });
      await page.route("https://tracker.example/**", async (route) => {
        await route.fulfill({ status: 200, contentType: "image/png", body: ONE_PIXEL_PNG });
      });
      await page.goto(`${fixtureOrigin}/tests/fixtures/playground/index.html?theme=${theme}&legacyChat=1`, {
        waitUntil: "networkidle",
      });
      await page.locator(".pg-chat-title").waitFor({ timeout: 15_000 });
      return { context, page, imageRequests, pageErrors, consoleErrors };
    }

    test("draft chat renders rich Markdown, respects keyboard/IME, isolates threads and restores inputs", async () => {
      const { context, page, imageRequests, pageErrors, consoleErrors } = await openFixture();
      try {
        const textarea = page.getByLabel("Test message");
        const composer = page.locator(".pg-composer");
        await textarea.waitFor();
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");

        await textarea.fill("all markdown");
        // IME composition Enter must not submit.
        await textarea.evaluate((element) => {
          const event = new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true,
            isComposing: true,
          });
          element.dispatchEvent(event);
          const legacy = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
          Object.defineProperty(legacy, "keyCode", { value: 229 });
          element.dispatchEvent(legacy);
        });
        await page.waitForTimeout(120);
        assert.equal(
          await page.evaluate(() => window.__chatMock.draftTestCalls.length),
          0,
          "IME composition Enter must not send",
        );
        assert.equal(await textarea.inputValue(), "all markdown");

        // Shift+Enter inserts a line break.
        await textarea.press("Shift+Enter");
        assert.equal(await textarea.inputValue(), "all markdown\n");
        await textarea.fill("all markdown");
        await textarea.press("Enter");

        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 1);
        assert.equal(await page.evaluate(() => window.__chatMock.draftTestCalls[0].content), "all markdown");
        await page.locator(".pg-msg.assistant .pg-markdown").first().waitFor({ timeout: 10_000 });
        const markdown = page.locator(".pg-msg.assistant .pg-markdown").first();
        assert.equal(await markdown.locator("strong").first().innerText(), "Draft reply");
        assert.ok(await markdown.locator("h1").count(), "heading renders");
        assert.ok(await markdown.locator("table th").count() >= 4, "table headers render");
        assert.ok((await markdown.locator("table td").allInnerTexts()).some((text) => text.includes("Returning visitors")));
        assert.ok(await markdown.locator("input[type=checkbox]").count() >= 2, "task list checkboxes render");
        assert.ok(await markdown.locator("del").count(), "strikethrough renders");
        assert.ok(await markdown.locator("blockquote").count(), "blockquote renders");
        assert.ok(await markdown.locator("a[href='https://example.com/docs']").count(), "safe link renders");
        assert.equal(
          await markdown.locator("a[href='https://example.com/docs']").getAttribute("target"),
          "_blank",
        );
        assert.ok(await markdown.locator(".pg-code-block pre code").count(), "fenced code renders");
        assert.ok(await markdown.locator(".pg-code-copy").count(), "copy action renders");
        assert.ok(await markdown.locator("[data-footnotes], .footnotes").count(), "footnotes render");
        const assistantMessage = page.locator(".pg-msg.assistant").first();
        assert.equal(await assistantMessage.locator("details.pg-trace").isVisible(), true);
        assert.equal(await assistantMessage.locator("details.pg-trace").getAttribute("open"), null, "trace is collapsed");
        const renderedText = await page.locator(".pg-chat-log").innerText();
        assert.equal(renderedText.includes("**Draft reply**"), false);
        assert.equal(renderedText.includes("| --- |"), false);
        assert.equal(renderedText.includes("```ts"), false);

        // External image is click-to-load and never requested automatically.
        assert.equal(imageRequests.length, 0, "no remote image request before click");
        const imagePrompt = markdown.locator(".pg-image-prompt").first();
        assert.ok(await imagePrompt.count(), "external image renders a load prompt");
        const imageRequestPromise = page.waitForRequest((request) => request.url().includes("tracker.example/"));
        await imagePrompt.click();
        await markdown.locator(".pg-image-loaded img").first().waitFor({ timeout: 5_000 });
        await imageRequestPromise;
        await page.waitForTimeout(40);
        assert.ok(imageRequests.length >= 1, "clicking load requests the image");
        assert.match(imageRequests[0], /tracker\.example/);

        // Code block copy works.
        await markdown.locator(".pg-code-copy").first().click();
        await markdown.locator(".pg-code-copy").first().getByText("Copied").waitFor({ timeout: 5_000 });
        const clipboard = await page.evaluate(() => navigator.clipboard.readText());
        assert.ok(clipboard.includes("const answer = 42;"));
        assert.ok(clipboard.includes("deliberately long fenced code line"));

        // Follow-up in the same draft thread includes bounded context; first prompt stayed isolated.
        await textarea.fill("Second question");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 2);
        const calls = await page.evaluate(() => window.__chatMock.draftTestCalls);
        assert.equal(calls[0].content, "all markdown");
        assert.ok(calls[1].content.includes("<conversation_context>"));
        assert.ok(calls[1].content.includes("User: all markdown"));
        assert.ok(calls[1].content.includes("Assistant: **Draft reply**"));
        assert.ok(calls[1].content.includes("<latest_user_message>\nSecond question\n</latest_user_message>"));
        await page.locator(".pg-msg.assistant").last().getByText("follow-up").waitFor({ timeout: 10_000 });

        // New chat starts a separate thread with isolated context and restorable input.
        await page.getByRole("button", { name: "New chat" }).click();
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");
        assert.equal(await page.locator(".pg-history-count").innerText(), "2");
        assert.equal(await page.locator(".pg-msg").count(), 0);
        await textarea.fill("Isolated prompt");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 3);
        assert.equal(await page.evaluate(() => window.__chatMock.draftTestCalls[2].content), "Isolated prompt");
        await page.locator(".pg-msg.assistant .pg-markdown").last().getByText("isolated-first").waitFor({ timeout: 10_000 });
        await textarea.fill("unsent draft text");

        await page.getByRole("button", { name: "Conversation history" }).click();
        const historyMenu = page.locator(".pg-history-menu");
        await historyMenu.waitFor();
        assert.equal(await historyMenu.locator(".pg-history-item").count(), 2);
        await historyMenu.locator(".pg-history-item", { hasText: "all markdown" }).click();
        await page.locator(".pg-chat-title").filter({ hasText: "all markdown" }).waitFor();
        assert.equal(await page.locator(".pg-msg.user").count(), 2);
        assert.equal(await textarea.inputValue(), "");
        await page.getByRole("button", { name: "Conversation history" }).click();
        await page.locator(".pg-history-menu .pg-history-item", { hasText: "Isolated prompt" }).click();
        assert.equal(await textarea.inputValue(), "unsent draft text");

        // Failed draft runs show a thread-local error with retry and keep their thread state.
        await page.getByRole("button", { name: "New chat" }).click();
        await textarea.fill("fail draft once");
        await textarea.press("Enter");
        const alert = page.locator(".pg-error[role=alert]");
        await alert.waitFor({ timeout: 10_000 });
        assert.match(await alert.innerText(), /Test run failed\. Draft fixture failure/);
        await page.getByRole("button", { name: "Retry last message" }).click();
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 5);
        assert.equal(await page.evaluate(() => window.__chatMock.draftTestCalls[4].content), "fail draft once");
        await alert.waitFor({ state: "detached", timeout: 10_000 });
        await page.locator(".pg-msg.assistant .pg-markdown").last().waitFor();

        // Switching new chat / history / mode is blocked while a response is in flight.
        await page.getByRole("button", { name: "New chat" }).click();
        await textarea.fill("hold draft");
        await textarea.press("Enter");
        assert.equal(await page.getByRole("button", { name: "New chat" }).isDisabled(), true);
        assert.equal(await page.getByRole("button", { name: "Conversation history" }).isDisabled(), true);
        assert.equal(
          await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Draft v3" }).isDisabled(),
          true,
        );
        assert.equal(await page.locator(".pg-model-trigger").isDisabled(), true);
        await page.getByRole("button", { name: "New chat" }).waitFor({ state: "visible" });
        await page.waitForFunction(
          () => !Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("New chat"))?.disabled,
          undefined,
          { timeout: 10_000 },
        );
        assert.equal(await page.getByRole("button", { name: "New chat" }).isDisabled(), false);

        // Input is restored when navigating between the draft and live targets.
        await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Live v2" }).click();
        assert.equal(await textarea.inputValue(), "");
        await textarea.fill("live input only");
        await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Draft v3" }).click();
        assert.equal(await textarea.inputValue(), "");
        await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Live v2" }).click();
        assert.equal(await textarea.inputValue(), "live input only");

        assert.equal(await composer.count(), 1);
        await screenshot(page, "playground-01-draft-desktop");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("live chat streams Markdown and keeps real per-thread sessions, stop and retry", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture();
      try {
        const textarea = page.getByLabel("Test message");
        const modeGroup = page.getByRole("group", { name: "Test mode" });
        await modeGroup.getByRole("button", { name: "Live v2" }).click();
        await page.getByText("Live v2 session.").waitFor();

        await page.getByLabel("Memory subject type").fill("customer");
        await page.getByLabel("Memory subject ID").fill("c42");
        await textarea.fill("stream all");
        await textarea.press("Enter");
        assert.equal(await page.getByRole("button", { name: "Stop" }).isVisible(), true);
        assert.equal(await page.getByRole("button", { name: "New chat" }).isDisabled(), true);

        const assistant = page.locator(".pg-msg.assistant").last();
        await assistant.locator(".pg-markdown h1").waitFor({ timeout: 10_000 });
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        await assistant.getByText("Streaming footnote.").waitFor({ timeout: 10_000 });
        assert.ok(await assistant.locator("table th").count() >= 4);
        assert.ok(await assistant.locator("input[type=checkbox]").count() >= 2);
        assert.ok(await assistant.locator(".pg-code-block").count());
        assert.ok(await assistant.locator(".pg-image-prompt").count());
        await assistant.locator("details.pg-trace summary").click();
        const traceText = await assistant.locator(".pg-trace-body").innerText();
        assert.match(traceText, /completed/);
        assert.match(traceText, /served openai\/gpt-live-2026/);

        let snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 1);
        assert.equal(snapshot.sessionCreateBodies[0].body.agentId, "fx-support");
        assert.deepEqual(snapshot.sessionCreateBodies[0].body.memorySubject, { type: "customer", id: "c42" });
        assert.equal(snapshot.messageRequests[0].sessionId, "sess-test-1");
        assert.equal(snapshot.messageRequests[0].body.content, "stream all");
        await page.locator(".pg-aside .kv-val", { hasText: "openai/gpt-live-2026" }).first().waitFor();

        // Follow-up reuses the same real session.
        await textarea.fill("follow up live");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 2);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 1);
        assert.equal(snapshot.messageRequests[1].sessionId, "sess-test-1");

        // New chat starts a new real session with fresh memory settings.
        await page.getByRole("button", { name: "New chat" }).click();
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");
        assert.equal(await page.getByLabel("Memory subject type").inputValue(), "");
        assert.equal(await page.getByLabel("Memory subject ID").inputValue(), "");
        assert.equal(await page.locator(".pg-history-count").innerText(), "2");
        await textarea.fill("new thread live");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 3);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 2);
        assert.equal(snapshot.messageRequests[2].sessionId, "sess-test-2");

        // Switching back restores transcript, memory settings, actual model and session.
        await page.getByRole("button", { name: "Conversation history" }).click();
        await page.locator(".pg-history-menu .pg-history-item", { hasText: "stream all" }).click();
        await page.locator(".pg-chat-title").filter({ hasText: "stream all" }).waitFor();
        assert.equal(await page.getByLabel("Memory subject type").inputValue(), "customer");
        assert.equal(await page.getByLabel("Memory subject ID").inputValue(), "c42");
        await page.locator(".pg-aside .kv-val", { hasText: "openai/gpt-live-2026" }).first().waitFor();
        await textarea.fill("again first");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 4);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.messageRequests[3].sessionId, "sess-test-1");
        assert.equal(snapshot.sessionCreateBodies.length, 2);

        // Stop cancels the real run and keeps the thread's session for the next message.
        await page.getByRole("button", { name: "New chat" }).click();
        await textarea.fill("slow");
        await textarea.press("Enter");
        await page.locator(".pg-msg.assistant .pg-markdown strong").filter({ hasText: "part" }).waitFor({
          timeout: 10_000,
        });
        assert.equal(await page.getByRole("button", { name: "Stop" }).isVisible(), true);
        snapshot = await page.evaluate(() => window.__chatMock);
        const slowRun = snapshot.messageRequests[4].runId;
        await page.getByRole("button", { name: "Stop" }).click();
        await page.waitForFunction((runId) => window.__chatMock.cancels.includes(runId), slowRun, {
          timeout: 5_000,
        });
        await page.getByRole("button", { name: "Send" }).waitFor();
        const slowAssistant = page.locator(".pg-msg.assistant").last();
        await slowAssistant.locator("details.pg-trace summary").click();
        assert.match(await slowAssistant.locator(".pg-trace-body").innerText(), /stopped/);
        await textarea.fill("after stop");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 6);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 3);
        assert.equal(snapshot.messageRequests[5].sessionId, "sess-test-3");

        // Failed live runs expose retry on the same session and recover cleanly.
        await page.getByRole("button", { name: "New chat" }).click();
        await textarea.fill("fail once");
        await textarea.press("Enter");
        const alert = page.locator(".pg-error[role=alert]");
        await alert.waitFor({ timeout: 10_000 });
        assert.match(await alert.innerText(), /Live run failed\. The run ended before completing\./);
        await page.getByRole("button", { name: "Retry last message" }).click();
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 8);
        await alert.waitFor({ state: "detached", timeout: 10_000 });
        await page.locator(".pg-msg.assistant .pg-markdown strong").filter({ hasText: "fail once" }).waitFor({
          timeout: 10_000,
        });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 4);
        assert.equal(snapshot.messageRequests[6].sessionId, "sess-test-4");
        assert.equal(snapshot.messageRequests[7].sessionId, "sess-test-4");

        // Transport change and logout clear in-memory conversations.
        await page.evaluate(() => window.__resetTransport());
        await page.getByRole("button", { name: "New chat" }).waitFor();
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");
        assert.equal(await page.locator(".pg-history-count").innerText(), "1");
        assert.equal(await page.locator(".pg-msg").count(), 0);
        assert.equal(await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Draft v3" }).getAttribute("class"), "active");

        await textarea.fill("before logout");
        await textarea.press("Enter");
        await page.locator(".pg-msg.assistant .pg-markdown").first().waitFor({ timeout: 10_000 });
        await page.evaluate(() => window.dispatchEvent(new Event("kasitek:logout")));
        await page.waitForFunction(() => document.querySelectorAll(".pg-msg").length === 0);
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");
        assert.equal(await page.locator(".pg-history-count").innerText(), "1");

        await screenshot(page, "playground-02-live-desktop");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("live streaming Markdown does not yank a reader scrolled into history", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture({ viewport: { width: 900, height: 760 } });
      try {
        const textarea = page.getByLabel("Test message");
        await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Live v2" }).click();
        await textarea.fill("long stream");
        await textarea.press("Enter");
        await page.waitForFunction(() => {
          const log = document.querySelector(".pg-chat-log");
          return Boolean(log && log.scrollHeight > log.clientHeight + 120);
        }, undefined, { timeout: 10_000 });
        // Scroll up while the stream continues.
        await page.evaluate(() => {
          const log = document.querySelector(".pg-chat-log");
          log.scrollTop = 0;
          log.dispatchEvent(new Event("scroll", { bubbles: true }));
        });
        await page.waitForTimeout(80);
        const before = await page.evaluate(() => {
          const log = document.querySelector(".pg-chat-log");
          const assistant = document.querySelector(".pg-msg.assistant .pg-md, .pg-msg.assistant .pg-markdown");
          return { scrollTop: log.scrollTop, length: assistant?.textContent?.length ?? 0 };
        });
        await page.waitForTimeout(260);
        const during = await page.evaluate(() => {
          const log = document.querySelector(".pg-chat-log");
          const assistant = document.querySelector(".pg-msg.assistant .pg-md, .pg-msg.assistant .pg-markdown");
          return {
            scrollTop: log.scrollTop,
            length: assistant?.textContent?.length ?? 0,
            jumpVisible: Boolean(document.querySelector(".pg-jump")),
          };
        });
        assert.ok(during.length > before.length, "stream should have produced more content");
        assert.ok(during.scrollTop < 40, `reader scroll position was yanked to ${during.scrollTop}`);
        assert.equal(during.jumpVisible, true, "Latest action appears while reader is away from bottom");

        await page.locator(".pg-jump").click();
        await page.waitForFunction(() => {
          const log = document.querySelector(".pg-chat-log");
          return log.scrollHeight - log.scrollTop - log.clientHeight < 90;
        }, undefined, { timeout: 5_000 });
        await page.locator(".pg-jump").waitFor({ state: "detached", timeout: 5_000 });
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("in-chat model picker filters, paginates, switches and isolates per chat", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture();
      try {
        const trigger = page.locator(".pg-model-trigger");
        const textarea = page.getByLabel("Test message");
        await trigger.waitFor();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        assert.ok(await trigger.locator(".provider-icon svg").count(), "current model shows a provider icon");
        await textarea.fill("typing survives model switch");

        await trigger.click();
        const popover = page.locator(".pg-model-popover");
        await popover.waitFor();
        const freeRow = popover.locator(".pg-model-option", {
          hasText: "meta-llama/llama-3.3-70b-instruct:free",
        });
        await freeRow.waitFor();
        const geometry = await page.evaluate(() => {
          const pop = document.querySelector(".pg-model-popover").getBoundingClientRect();
          const trig = document.querySelector(".pg-model-trigger").getBoundingClientRect();
          return {
            popTop: pop.top,
            popBottom: pop.bottom,
            popLeft: pop.left,
            popRight: pop.right,
            trigTop: trig.top,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          };
        });
        assert.ok(geometry.popBottom <= geometry.trigTop, "picker opens upward from the composer trigger");
        assert.ok(geometry.popTop >= 0 && geometry.popLeft >= 0);
        assert.ok(geometry.popRight <= geometry.viewportWidth + 1);
        assert.ok(geometry.popBottom <= geometry.viewportHeight);

        assert.deepEqual(
          await popover.locator(".pg-model-group-name").allInnerTexts(),
          ["Nexus", "OpenAI", "OpenRouter"],
        );
        assert.equal(await popover.locator(".pg-model-group-head .provider-icon svg").count(), 3);
        const defaultOption = popover.locator(".pg-model-default-option");
        assert.equal(await defaultOption.getAttribute("aria-selected"), "true");
        assert.match(await defaultOption.innerText(), /Agent model/);
        assert.match(await defaultOption.innerText(), /openai\/gpt-4\.1-mini/);
        assert.match(await freeRow.innerText(), /Free/);
        assert.match(await freeRow.innerText(), /131k/);
        assert.equal(await freeRow.locator(".pg-model-option-sub").count(), 0, "model labels do not repeat names");
        assert.ok(await popover.locator(".pg-model-option", { hasText: "openrouter/free" }).count());

        // Pagination loads the next model page for a provider account.
        const modelIds = () => popover.locator(".pg-model-option-id").allInnerTexts();
        assert.equal((await modelIds()).includes("gpt-4.1"), false);
        await popover.getByRole("button", { name: "Load more OpenAI models" }).click();
        await page.waitForFunction(() => {
          return Array.from(document.querySelectorAll(".pg-model-option-id")).some(
            (node) => node.textContent === "gpt-4.1",
          );
        });
        const paginatedIds = await modelIds();
        assert.ok(paginatedIds.includes("gpt-4.1-mini"));
        assert.ok(paginatedIds.includes("gpt-4.1"));
        assert.ok(
          (await page.evaluate(() => window.__chatMock.modelListRequests)).includes(
            "pc_fixture_openai?cursor=openai-page-2",
          ),
        );

        // Search filters providers/models, shows the empty state and supports keyboard selection.
        const search = popover.getByRole("searchbox", { name: "Search models" });
        await search.fill("llama");
        await page.waitForFunction(() => document.querySelectorAll(".pg-model-group").length === 1);
        assert.deepEqual(await popover.locator(".pg-model-group-name").allInnerTexts(), ["Nexus"]);
        assert.equal(await popover.locator(".pg-model-option", { hasText: "openrouter/free" }).count(), 0);
        assert.equal(
          await popover.locator(".pg-model-option", { hasText: "meta-llama/llama-3.3-70b-instruct:free" }).count(),
          1,
        );
        await search.fill("no-such-model");
        await popover.getByText("No models match “no-such-model”.").waitFor();
        await search.fill("llama");
        await search.press("ArrowDown");
        await page.waitForFunction(() => {
          const input = document.querySelector(".pg-model-search input");
          return Boolean(input?.getAttribute("aria-activedescendant")?.endsWith("-option-1"));
        });
        await search.press("Enter");
        await popover.waitFor({ state: "detached" });
        await page.waitForFunction(() => {
          return (
            document.querySelector(".pg-model-trigger")?.getAttribute("aria-label") ===
            "Model: meta-llama/llama-3.3-70b-instruct:free"
          );
        });
        assert.equal(
          await trigger.getAttribute("aria-label"),
          "Model: meta-llama/llama-3.3-70b-instruct:free",
        );
        assert.equal(await textarea.inputValue(), "typing survives model switch", "typing is preserved");
        assert.ok(await trigger.locator(".provider-icon svg").count());

        await trigger.click();
        await popover.waitFor();
        await popover.locator(".pg-model-option", { hasText: "meta-llama/llama-3.3-70b-instruct:free" }).waitFor();
        assert.equal(await popover.locator(".pg-model-default-option").getAttribute("aria-selected"), "false");
        assert.match(await popover.locator(".pg-model-default-option").innerText(), /Reset to agent model/);
        assert.match(
          await popover.locator(".pg-model-option[aria-selected='true']").innerText(),
          /meta-llama\/llama-3\.3-70b-instruct:free/,
        );
        await page.keyboard.press("Escape");
        await popover.waitFor({ state: "detached" });

        // Selected model reaches the draft test-run call and stays visible in the trace.
        await textarea.focus();
        await textarea.fill("free model prompt");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 1);
        let snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.draftTestCalls[0].content, "free model prompt");
        assert.deepEqual(snapshot.draftTestCalls[0].model, {
          connectionId: "pc_fixture_nexus",
          model: "meta-llama/llama-3.3-70b-instruct:free",
        });
        const assistant = page.locator(".pg-msg.assistant").last();
        await assistant.locator(".pg-markdown").waitFor({ timeout: 10_000 });
        await assistant.locator("details.pg-trace summary").click();
        const trace = await assistant.locator(".pg-trace-body").innerText();
        assert.match(trace, /meta-llama\/llama-3\.3-70b-instruct:free/);
        assert.match(trace, /completed/);

        // New chats inherit the agent model; existing threads retain their choice.
        await page.getByRole("button", { name: "New chat" }).click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        await textarea.fill("new chat default");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 2);
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.draftTestCalls[1].content, "new chat default");
        assert.equal(snapshot.draftTestCalls[1].model, null);
        await page.locator(".pg-msg.assistant").last().locator(".pg-markdown").waitFor({ timeout: 10_000 });

        await page.getByRole("button", { name: "Conversation history" }).click();
        await page.locator(".pg-history-menu .pg-history-item", { hasText: "free model prompt" }).click();
        await page.locator(".pg-chat-title").filter({ hasText: "free model prompt" }).waitFor();
        assert.equal(
          await trigger.getAttribute("aria-label"),
          "Model: meta-llama/llama-3.3-70b-instruct:free",
        );
        assert.equal(await page.locator(".pg-msg.user").count(), 1, "history stays intact");

        // Reset returns the chat to the agent model and sends no override.
        await trigger.click();
        await popover.waitFor();
        await popover.locator(".pg-model-default-option").click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        await textarea.fill("after reset");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.draftTestCalls.length === 3);
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.match(snapshot.draftTestCalls[2].content, /<latest_user_message>\nafter reset\n<\/latest_user_message>/);
        assert.equal(snapshot.draftTestCalls[2].model, null);
        await page.locator(".pg-msg.assistant").last().locator(".pg-markdown").waitFor({ timeout: 10_000 });

        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("live per-session model selection reaches sessions and resets to deployed model", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture();
      try {
        const trigger = page.locator(".pg-model-trigger");
        const textarea = page.getByLabel("Test message");
        await page.getByRole("group", { name: "Test mode" }).getByRole("button", { name: "Live v2" }).click();
        await page.getByText("Live v2 session.").waitFor();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");

        await trigger.click();
        const popover = page.locator(".pg-model-popover");
        await popover.waitFor();
        await popover
          .locator(".pg-model-option")
          .filter({ hasText: /^gpt-4\.1-mini/ })
          .waitFor();
        assert.deepEqual(
          await popover.locator(".pg-model-group-name").allInnerTexts(),
          ["OpenAI"],
          "Live selection stays within the deployed provider connection",
        );
        await popover.getByRole("button", { name: "Load more OpenAI models" }).click();
        await page.waitForFunction(() => {
          return Array.from(document.querySelectorAll(".pg-model-option-id")).some(
            (node) => node.textContent === "gpt-4.1",
          );
        });
        const gpt41Row = popover
          .locator(".pg-model-option")
          .filter({ hasText: /^gpt-4\.1(?!-)/ });
        await gpt41Row.click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: gpt-4.1");

        await textarea.fill("live selected");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 1);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        let snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies[0].body.model, "gpt-4.1");
        assert.equal(snapshot.messageRequests[0].body.model, "gpt-4.1");
        assert.equal(snapshot.sessionPatchBodies.length, 0);
        const assistant = page.locator(".pg-msg.assistant").last();
        await assistant.locator(".pg-markdown").waitFor({ timeout: 10_000 });
        await assistant.locator("details.pg-trace summary").click();
        const trace = await assistant.locator(".pg-trace-body").innerText();
        assert.match(trace, /gpt-4\.1/);
        assert.match(trace, /completed/);

        // New live chats start from the deployed model; the first chat keeps its choice.
        await page.getByRole("button", { name: "New chat" }).click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        await page.getByRole("button", { name: "Conversation history" }).click();
        await page.locator(".pg-history-menu .pg-history-item", { hasText: "live selected" }).click();
        await page.locator(".pg-chat-title").filter({ hasText: "live selected" }).waitFor();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: gpt-4.1");

        // Reset clears the server-side session model before the next turn.
        await trigger.click();
        await popover.waitFor();
        await popover.locator(".pg-model-default-option").click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        await textarea.fill("live reset");
        await textarea.press("Enter");
        await page.waitForFunction(() => window.__chatMock.messageRequests.length === 2);
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 10_000 });
        snapshot = await page.evaluate(() => window.__chatMock);
        assert.equal(snapshot.sessionCreateBodies.length, 1);
        assert.equal(snapshot.sessionPatchBodies.length, 1);
        assert.equal(snapshot.sessionPatchBodies[0].body.model, null);
        assert.equal(snapshot.messageRequests[1].body.model, undefined);
        assert.equal(snapshot.messageRequests[1].sessionId, "sess-test-1");

        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("model picker stays inside small dark viewport bounds", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture({
        viewport: { width: 390, height: 844 },
        theme: "dark",
      });
      try {
        const trigger = page.locator(".pg-model-trigger");
        const textarea = page.getByLabel("Test message");
        await trigger.waitFor();
        await textarea.fill("mobile typing preserved");
        await trigger.click();
        const popover = page.locator(".pg-model-popover");
        await popover.waitFor();
        await popover.locator(".pg-model-option", { hasText: "openrouter/free" }).waitFor();
        const layout = await page.evaluate(() => {
          const triggerRect = document.querySelector(".pg-model-trigger").getBoundingClientRect();
          const popoverElement = document.querySelector(".pg-model-popover");
          const popoverRect = popoverElement.getBoundingClientRect();
          const composerRect = document.querySelector(".pg-composer").getBoundingClientRect();
          const textareaRect = document.querySelector(".pg-composer textarea").getBoundingClientRect();
          const style = getComputedStyle(popoverElement);
          return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            popLeft: popoverRect.left,
            popRight: popoverRect.right,
            popTop: popoverRect.top,
            popBottom: popoverRect.bottom,
            triggerTop: triggerRect.top,
            triggerLeft: triggerRect.left,
            triggerRight: triggerRect.right,
            composerLeft: composerRect.left,
            composerRight: composerRect.right,
            textareaWidth: textareaRect.width,
            background: style.backgroundColor,
          };
        });
        assert.ok(layout.documentWidth <= layout.viewportWidth + 1, "page must not overflow horizontally");
        assert.ok(layout.popLeft >= 0 && layout.popRight <= layout.viewportWidth + 1);
        assert.ok(layout.popTop >= 0 && layout.popBottom <= layout.triggerTop);
        assert.ok(layout.triggerLeft >= layout.composerLeft && layout.triggerRight <= layout.composerRight + 1);
        assert.ok(layout.textareaWidth >= 60, "composer input keeps usable width beside the model button");
        assert.notEqual(layout.background, "rgb(255, 255, 255)");

        await popover.locator(".pg-model-option", { hasText: "openrouter/free" }).click();
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openrouter/free");
        assert.equal(await textarea.inputValue(), "mobile typing preserved");
        const after = await page.evaluate(() => ({
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          triggerRight: document.querySelector(".pg-model-trigger").getBoundingClientRect().right,
          composerRight: document.querySelector(".pg-composer").getBoundingClientRect().right,
        }));
        assert.ok(after.documentWidth <= after.viewportWidth + 1);
        assert.ok(after.triggerRight <= after.composerRight + 1);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("small dark viewport keeps chat usable with independently scrolling tables and code", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture({
        viewport: { width: 390, height: 844 },
        theme: "dark",
      });
      try {
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        const chatColors = await page.evaluate(() => {
          const chat = document.querySelector(".pg-chat");
          const style = getComputedStyle(chat);
          return { background: style.backgroundColor, color: style.color };
        });
        assert.notEqual(chatColors.background, "rgb(255, 255, 255)");

        const textarea = page.getByLabel("Test message");
        await textarea.fill("all markdown");
        await textarea.press("Enter");
        await page.locator(".pg-msg.assistant .pg-markdown table").first().waitFor({ timeout: 10_000 });
        await page.locator(".pg-msg.assistant .pg-markdown").first().evaluate((element) => {
          element.scrollIntoView({ block: "end" });
        });

        const layout = await page.evaluate(() => {
          const tableScroll = document.querySelector(".pg-table-scroll");
          const codePre = document.querySelector(".pg-code-block pre");
          const chat = document.querySelector(".pg-chat");
          const header = document.querySelector(".pg-chat-head");
          const rect = chat.getBoundingClientRect();
          return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            tableClient: tableScroll.clientWidth,
            tableScroll: tableScroll.scrollWidth,
            codeClient: codePre.clientWidth,
            codeScroll: codePre.scrollWidth,
            chatLeft: rect.left,
            chatRight: rect.right,
            chatHeight: rect.height,
            headerHeight: header.getBoundingClientRect().height,
            historyLabelVisible: getComputedStyle(header.querySelector(".pg-history-btn .pg-btn-label")).display,
          };
        });
        assert.ok(layout.documentWidth <= layout.viewportWidth + 1, "page must not overflow horizontally");
        assert.ok(layout.chatLeft >= 0 && layout.chatRight <= layout.viewportWidth + 1);
        assert.ok(layout.tableScroll > layout.tableClient + 10, "wide table scrolls inside its own region");
        assert.ok(layout.codeScroll > layout.codeClient + 10, "long code scrolls inside its own region");
        assert.ok(layout.chatHeight <= 844);
        assert.ok(layout.headerHeight > 30);

        await screenshot(page, "playground-03-small-dark");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });
  });
} else {
  test("playground browser flow", { skip: "PLAYWRIGHT_SKIP_CHROMIUM is set" }, () => {});
}
