#!/usr/bin/env node
// Phase 0 pre-change baseline captures for the tracked dashboard.
// Starts isolated Vite hosts from this checkout, captures the four dashboard
// routes at desktop/tablet/mobile, and writes artifacts under .playwright/baseline.
// It does not connect to existing app servers, live services or external hosts.

import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const OUTPUT_DIR = path.join(ROOT_DIR, ".playwright", process.argv.includes("--candidate") ? "candidate" : "baseline");
const SCREENSHOT_DIR = path.join(OUTPUT_DIR, "screenshots");
const DASHBOARD_PACKAGE_JSON = path.join(ROOT_DIR, "packages", "dashboard", "package.json");

const GROWTH_PORT = Number(process.env.BASELINE_GROWTH_PORT ?? 3140);
const AGENCY_PORT = Number(process.env.BASELINE_AGENCY_PORT ?? 3141);
const GROWTH_URL = `http://127.0.0.1:${GROWTH_PORT}`;
const AGENCY_URL = `http://127.0.0.1:${AGENCY_PORT}`;
const FIXED_TIME_ISO = "2026-12-07T10:45:00+02:00";
const TIMEZONE = "Africa/Johannesburg";
const LOCALE = "en-ZA";

const STABILIZE_CSS = `
*, *::before, *::after {
  animation: none !important;
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  transition: none !important;
  transition-duration: 0s !important;
  scroll-behavior: auto !important;
  caret-color: transparent !important;
}
html { scroll-behavior: auto !important; }
`;

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, isMobile: false, hasTouch: false },
  tablet: { width: 820, height: 1180, isMobile: false, hasTouch: true },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true },
};

const ROUTES = {
  settings: {
    label: "Settings appearance",
    base: GROWTH_URL,
    path: "/growth/workspace/settings?section=appearance",
    expectedPath: "/growth/workspace/settings",
    expectedSearch: "?section=appearance",
    requiredText: [/Settings/, /Appearance/, /Color scheme/, /Accent\s*color/i],
  },
  upgrade: {
    label: "Upgrade",
    base: GROWTH_URL,
    path: "/growth/upgrade",
    expectedPath: "/growth/upgrade",
    expectedSearch: "",
    requiredText: [/Plans & pricing/, /Starter/, /Growth/, /Scale/, /Current plan/],
  },
  campaigns: {
    label: "Campaigns",
    base: GROWTH_URL,
    path: "/growth/campaigns",
    expectedPath: "/growth/campaigns",
    expectedSearch: "",
    requiredText: [
      /Campaigns/,
      /New campaign/,
      /Always-On Meta & Google Lead Gen/,
      /Black Friday & Cyber Monday 2026/,
    ],
  },
  "agency-overview": {
    label: "Agency overview",
    base: AGENCY_URL,
    path: "/agency/overview",
    expectedPath: "/agency/overview",
    expectedSearch: "",
    requiredText: [
      /Agency Overview/,
      /Approvals waiting/,
      /Outstanding creatives/,
      /Publishing exceptions/,
      /Expired connections/,
    ],
  },
};

function loadChromium() {
  const requireFromDashboard = createRequire(DASHBOARD_PACKAGE_JSON);
  for (const specifier of ["playwright", "@playwright/test", "playwright-core"]) {
    try {
      const loaded = requireFromDashboard(specifier);
      const chromium = loaded?.chromium ?? loaded?.default?.chromium;
      if (chromium && typeof chromium.launch === "function") return chromium;
    } catch {
      // Try the next installed Playwright entry point.
    }
  }
  throw new Error("Playwright could not be loaded from packages/dashboard/package.json");
}

function startServer(label, workspace, port) {
  const child = spawn(
    "pnpm",
    [
      "--filter",
      workspace,
      "exec",
      "vite",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: ROOT_DIR, detached: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const append = (chunk) => {
    output = (output + chunk.toString()).slice(-4000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return {
    label,
    url: `http://127.0.0.1:${port}`,
    child,
    output: () => output,
  };
}

async function stopServer(server) {
  if (!server?.child || server.child.exitCode !== null) return;
  try {
    process.kill(-server.child.pid, "SIGTERM");
  } catch {
    try {
      server.child.kill("SIGTERM");
    } catch {
      // Already stopped.
    }
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-server.child.pid, "SIGKILL");
      } catch {
        // Already stopped.
      }
      resolve();
    }, 4000);
    server.child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function waitForServer(server, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (server.child.exitCode !== null) {
      throw new Error(`${server.label} exited early:\n${server.output()}`);
    }
    try {
      const response = await fetch(server.url, { signal: AbortSignal.timeout(1500) });
      await response.body?.cancel().catch(() => {});
      if (response.ok) return;
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${server.label} did not become ready:\n${server.output()}`);
}

async function capture(browser, routeId, viewportId) {
  const route = ROUTES[routeId];
  const viewport = VIEWPORTS[viewportId];
  const url = route.base + route.path;
  const screenshotPath = path.join(SCREENSHOT_DIR, viewportId, `${routeId}.png`);
  const record = {
    routeId,
    label: route.label,
    routePath: route.path,
    viewportId,
    viewport,
    url,
    screenshotPath: path.relative(ROOT_DIR, screenshotPath).split(path.sep).join("/"),
    issues: [],
    pageErrors: [],
    consoleErrors: [],
    requestFailures: [],
  };

  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    screen: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
    locale: LOCALE,
    timezoneId: TIMEZONE,
    colorScheme: "light",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });

  try {
    await context.addInitScript(
      ({ css }) => {
        try {
          window.localStorage.clear();
          window.sessionStorage.clear();
          window.localStorage.setItem("kasitek:sim-session:v1", "user_enoch");
        } catch {
          // Fresh context still isolates storage when localStorage is blocked.
        }
        const inject = () => {
          if (document.getElementById("__baseline_stabilize__")) return;
          const style = document.createElement("style");
          style.id = "__baseline_stabilize__";
          style.textContent = css;
          (document.head || document.documentElement)?.appendChild(style);
        };
        inject();
        document.addEventListener("DOMContentLoaded", inject, { once: true });
      },
      { css: STABILIZE_CSS },
    );

    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (error) => record.pageErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") record.consoleErrors.push(message.text());
    });
    page.on("request", (request) => {
      let requestUrl;
      try {
        requestUrl = new URL(request.url());
      } catch {
        return;
      }
      if (["http:", "https:", "ws:", "wss:"].includes(requestUrl.protocol) &&
          !["127.0.0.1", "localhost"].includes(requestUrl.hostname)) {
        // Only local Vite requests are expected; record any unexpected outbound request.
        record.issues.push(`unexpected external request: ${request.url()}`);
      }
    });
    page.on("requestfailed", (request) => {
      if (request.url().startsWith("ws://") || request.url().startsWith("wss://")) return;
      record.requestFailures.push(
        `${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`.trim(),
      );
    });

    await page.clock.setFixedTime(new Date(FIXED_TIME_ISO));

    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!response || !response.ok()) {
      record.issues.push(`document response: HTTP ${response?.status() ?? "none"}`);
    }

    await page.locator(".lab-content").first().waitFor({ state: "visible", timeout: 20_000 });
    await page.waitForFunction(
      () => (document.body?.innerText ?? "").trim().length > 80,
      null,
      { timeout: 20_000 },
    );

    const actual = new URL(page.url());
    if (actual.pathname !== route.expectedPath || actual.search !== route.expectedSearch) {
      record.issues.push(
        `unexpected final route: ${actual.pathname}${actual.search} (expected ${route.expectedPath}${route.expectedSearch})`,
      );
    }

    const text = (await page.locator(".lab-content").first().innerText()).replace(/\s+/g, " ");
    for (const marker of route.requiredText) {
      if (!marker.test(text)) record.issues.push(`missing marker ${marker}`);
    }

    await page.evaluate(() => document.fonts?.ready.then(() => true)).catch(() => {});
    await page
      .waitForFunction(() => Array.from(document.images).every((image) => image.complete), null, {
        timeout: 5_000,
      })
      .catch(() => {});
    await page.waitForLoadState("load", { timeout: 3_000 }).catch(() => {});
    await page.addStyleTag({ content: STABILIZE_CSS });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await page
      .evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
          ),
      )
      .catch(() => {});
    await page.waitForTimeout(300);

    await mkdir(path.dirname(screenshotPath), { recursive: true });
    const buffer = await page.screenshot({
      path: screenshotPath,
      fullPage: true,
      caret: "hide",
      animations: "disabled",
    });
    record.bytes = buffer.length;

    const state = await page.evaluate(() => ({
      title: document.title,
      path: `${location.pathname}${location.search}`,
      textLength: (document.querySelector(".lab-content")?.innerText ?? "").trim().length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      storageKeys: Object.keys(localStorage).sort(),
      overlay: Boolean(
        document.querySelector("vite-error-overlay, nextjs-portal, #webpack-dev-server-client-overlay"),
      ),
    }));
    record.finalUrl = route.base + state.path;
    record.pageTitle = state.title;
    record.visibleTextLength = state.textLength;
    record.horizontalOverflowPx = Math.max(0, state.scrollWidth - state.innerWidth);
    record.localStorageKeys = state.storageKeys;
    if (state.overlay) record.issues.push("error overlay visible");
    if (record.pageErrors.length) record.issues.push("page errors reported");
    if (record.consoleErrors.length) record.issues.push("console errors reported");
  } catch (error) {
    record.issues.push(error?.message ?? String(error));
  } finally {
    await context.close();
  }
  return record;
}

async function main() {
  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(OUTPUT_DIR, { recursive: true });

  const chromium = loadChromium();
  const servers = [
    startServer("growth", "@kasitek/growth", GROWTH_PORT),
    startServer("agency", "@kasitek/agency", AGENCY_PORT),
  ];
  let browser;
  try {
    await Promise.all(servers.map((server) => waitForServer(server)));
    browser = await chromium.launch();

    const records = [];
    for (const routeId of Object.keys(ROUTES)) {
      for (const viewportId of Object.keys(VIEWPORTS)) {
        const record = await capture(browser, routeId, viewportId);
        records.push(record);
        console.log(
          `${record.issues.length ? "FAIL" : "OK  "} ${routeId} · ${viewportId} · ${record.screenshotPath ?? "-"}${
            record.issues.length ? ` — ${record.issues.join("; ")}` : ""
          }`,
        );
      }
    }

    const report = {
      capturedAt: new Date().toISOString(),
      checkout: ROOT_DIR,
      isolatedPorts: { growth: GROWTH_PORT, agency: AGENCY_PORT },
      fixedTime: FIXED_TIME_ISO,
      timezone: TIMEZONE,
      locale: LOCALE,
      records,
    };
    await writeFile(path.join(OUTPUT_DIR, "report.json"), JSON.stringify(report, null, 2) + "\n");
    const failures = records.filter((record) => record.issues.length > 0);
    console.log(
      `\nCaptured ${records.length} screenshots at ${path.relative(process.cwd(), SCREENSHOT_DIR)}/ with ${failures.length} failure(s).`,
    );
    if (failures.length) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    await Promise.all(servers.map(stopServer));
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
