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
  describe("AgentDetail shared chat browser flow", () => {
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
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem("nexus.chat.ui", "off");
        } catch {
          // Storage can be unavailable in isolated contexts.
        }
      });
      const page = await context.newPage();
      const pageErrors = [];
      const consoleErrors = [];
      page.on("pageerror", (error) => pageErrors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });
      await page.goto(
        `${fixtureOrigin}/tests/fixtures/playground/index.html?theme=${theme}&legacyChat=1`,
        { waitUntil: "networkidle" },
      );
      await page.locator(".pg-chat-title").waitFor({ timeout: 15_000 });
      return { context, page, pageErrors, consoleErrors };
    }

    test("AgentDetail chat tab renders shared AgentChat and ignores legacy selectors", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture();
      try {
        assert.equal(await page.locator(".pg-chat-title").innerText(), "New chat");
        assert.equal(await page.locator(".kt-conv-layout.pg-chat").count(), 1);
        assert.equal(await page.locator(".pg-layout").count(), 0);
        assert.equal(await page.locator(".pg-chat-log").count(), 0);
        assert.equal(await page.locator(".pg-composer").count(), 0);
        assert.equal(await page.locator(".pg-history-btn").count(), 0);
        assert.equal(await page.locator(".pg-msg").count(), 0);
        assert.equal(await page.locator(".pg-jump").count(), 0);

        assert.equal(await page.getByText("Switch theme", { exact: true }).count(), 0);
        const alignment = await page.evaluate(() => {
          const main = document.querySelector(".nexus-shell-content");
          const children = [...main.children].filter((child) =>
            child.matches(".breadcrumbs, .page-head, .kt-nav-tabs, .chat-shell"));
          const header = document.querySelector(".kt-app-header").getBoundingClientRect();
          const theme = document.querySelector('.shell-toolbar-actions button[title$="theme"]').getBoundingClientRect();
          const account = document.querySelector(".kt-account-trigger");
          const avatar = account.querySelector(".kt-account-avatar");
          return { edges: children.map((child) => child.getBoundingClientRect().left),
            accountAlignment: getComputedStyle(account).textAlign,
            accountAvatarOffset: avatar.getBoundingClientRect().left - account.getBoundingClientRect().left,
            headerRight: header.right, themeRight: theme.right };
        });
        assert.ok(Math.max(...alignment.edges) - Math.min(...alignment.edges) < 2,
          "breadcrumbs, title, tabs and chat share the same left edge");
        assert.equal(alignment.accountAlignment, "start");
        assert.ok(alignment.accountAvatarOffset <= 12, "account trigger aligns content to the start");
        assert.ok(alignment.themeRight <= alignment.headerRight - 8,
          "theme control stays inside the header");
        const bounds = await page.evaluate(() => {
          const host = document.querySelector(".nexus-shell-content").getBoundingClientRect();
          const stage = document.querySelector(".chat-layout").getBoundingClientRect();
          const chat = document.querySelector(".kt-conv-layout.pg-chat").getBoundingClientRect();
          return { hostBottom: host.bottom, stageBottom: stage.bottom, chatBottom: chat.bottom };
        });
        assert.ok(Math.abs(bounds.hostBottom - 16 - bounds.stageBottom) < 2,
          "chat grid fills the remaining shell height");
        assert.ok(Math.abs(bounds.chatBottom - bounds.stageBottom) < 2,
          "chat fills its grid row without a demo-height cap");
        const composer = page.getByRole("textbox", { name: "Message" });
        await composer.waitFor();
        assert.equal(await composer.getAttribute("placeholder"), "Send a message…");
        const trigger = page.locator(".kt-model-trigger");
        assert.equal(await trigger.getAttribute("aria-label"), "Model: openai/gpt-4.1-mini");
        await trigger.click();
        const popover = page.locator(".kt-chat-pop");
        await popover.waitFor();
        await popover.locator(".kt-model-opt").first().waitFor();
        await page.keyboard.press("Escape");
        await popover.waitFor({ state: "detached" });

        await screenshot(page, "playground-01-shared-chat");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });

    test("shared chat and model picker stay usable in a small dark viewport", async () => {
      const { context, page, pageErrors, consoleErrors } = await openFixture({
        viewport: { width: 390, height: 844 },
        theme: "dark",
      });
      try {
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        const themeInside = await page.evaluate(() => {
          const header = document.querySelector(".kt-app-header").getBoundingClientRect();
          const theme = document.querySelector('.shell-toolbar-actions button[title$="theme"]').getBoundingClientRect();
          return theme.right <= header.right - 8 && theme.left >= header.left;
        });
        assert.ok(themeInside, "mobile theme control remains inside header padding");
        const trigger = page.locator(".kt-model-trigger");
        const composer = page.getByRole("textbox", { name: "Message" });
        await composer.waitFor();
        await composer.fill("mobile typing preserved");
        await trigger.click();
        const popover = page.locator(".kt-chat-pop");
        await popover.waitFor();
        await popover.locator(".kt-model-opt").first().waitFor();
        await page.waitForFunction(() => {
          const popoverElement = document.querySelector(".kt-chat-pop");
          if (!popoverElement) return false;
          const rect = popoverElement.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= window.innerHeight + 1;
        });
        const layout = await page.evaluate(() => {
          const triggerRect = document.querySelector(".kt-model-trigger").getBoundingClientRect();
          const popoverElement = document.querySelector(".kt-chat-pop");
          const popoverRect = popoverElement.getBoundingClientRect();
          const composerRect = document.querySelector(".kt-chat-composer").getBoundingClientRect();
          const textareaRect = document.querySelector(".kt-chat-input").getBoundingClientRect();
          const chat = document.querySelector(".pg-chat");
          const chatRect = chat.getBoundingClientRect();
          const style = getComputedStyle(popoverElement);
          return {
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            popLeft: popoverRect.left,
            popRight: popoverRect.right,
            popTop: popoverRect.top,
            popBottom: popoverRect.bottom,
            triggerLeft: triggerRect.left,
            triggerRight: triggerRect.right,
            composerLeft: composerRect.left,
            composerRight: composerRect.right,
            textareaWidth: textareaRect.width,
            chatLeft: chatRect.left,
            chatRight: chatRect.right,
            chatHeight: chatRect.height,
            background: style.backgroundColor,
            chatBackground: getComputedStyle(chat).backgroundColor,
          };
        });
        assert.ok(layout.documentWidth <= layout.viewportWidth + 1, "page must not overflow horizontally");
        assert.ok(layout.chatLeft >= 0 && layout.chatRight <= layout.viewportWidth + 1);
        assert.ok(layout.popLeft >= 0 && layout.popRight <= layout.viewportWidth + 1);
        assert.ok(layout.popTop >= 0 && layout.popBottom <= layout.viewportHeight + 1);
        assert.ok(layout.triggerLeft >= layout.composerLeft && layout.triggerRight <= layout.composerRight + 1);
        assert.ok(layout.textareaWidth >= 60, "composer input keeps usable width beside the model button");
        assert.notEqual(layout.chatBackground, "rgb(255, 255, 255)");
        assert.notEqual(layout.background, "rgb(255, 255, 255)");
        assert.equal(await composer.inputValue(), "mobile typing preserved");

        await screenshot(page, "playground-02-small-dark");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
      } finally {
        await context.close();
      }
    });
  });
} else {
  test("AgentDetail shared chat browser flow", { skip: "PLAYWRIGHT_SKIP_CHROMIUM is set" }, () => {});
}
