#!/usr/bin/env node
// Visual parity checks for the original combined Product Lab and the split apps.
// Captures the same routes at desktop, tablet and mobile widths, verifies that
// each screen meaningfully rendered, and compares each target to the original.
//
// Playwright is resolved from packages/dashboard/package.json. This script
// never installs dependencies and never starts app servers.

import { createRequire } from "node:module";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const OUTPUT_DIR = path.join(ROOT_DIR, ".playwright", "parity");
const SCREENSHOT_DIR = path.join(OUTPUT_DIR, "screenshots");
const DIFF_DIR = path.join(OUTPUT_DIR, "diffs");
const DASHBOARD_PACKAGE_JSON = path.join(ROOT_DIR, "packages", "dashboard", "package.json");

const FIXED_TIME_ISO = "2026-12-07T10:45:00+02:00";
const FIXED_TIME = new Date(FIXED_TIME_ISO);
const TIMEZONE = "Africa/Johannesburg";
const LOCALE = "en-ZA";
const NAV_TIMEOUT_MS = 30_000;
const READY_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_DIFF = 0.01;
const PIXEL_DIFF_THRESHOLD = 12;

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
html {
  scroll-behavior: auto !important;
}
`;

const TARGET_ORDER = ["original", "growth", "agency", "demo"];
const TARGETS = {
  original: {
    label: "Original combined Lab",
    baseUrl: "http://127.0.0.1:3020",
    routes: ["appearance", "campaigns", "agency-overview"],
  },
  growth: {
    label: "Growth",
    baseUrl: "http://127.0.0.1:3030",
    routes: ["appearance", "campaigns"],
  },
  agency: {
    label: "Agency",
    baseUrl: "http://127.0.0.1:3031",
    routes: ["agency-overview"],
  },
  demo: {
    label: "Combined demo",
    baseUrl: "http://127.0.0.1:3032",
    routes: ["appearance", "campaigns", "agency-overview"],
  },
};

const ROUTE_ORDER = ["appearance", "campaigns", "agency-overview"];
const ROUTES = {
  appearance: {
    path: "/growth/workspace/settings?section=appearance",
    minTextLength: 200,
    requiredText: [
      /Settings/,
      /Appearance/,
      /Color scheme|Theme/,
      /Accent\s*color/i,
    ],
  },
  campaigns: {
    path: "/growth/campaigns",
    minTextLength: 300,
    requiredText: [
      /Campaigns/,
      /New campaign/,
      /Always-On Meta & Google Lead Gen/,
      /Black Friday & Cyber Monday 2026/,
    ],
  },
  "agency-overview": {
    path: "/agency/overview",
    minTextLength: 300,
    requiredText: [
      /Agency Overview/,
      /Approvals waiting/,
      /Outstanding creatives/,
      /Publishing exceptions/,
      /Expired connections/,
    ],
  },
};

const VIEWPORT_ORDER = ["desktop", "tablet", "mobile"];
const VIEWPORTS = {
  desktop: {
    width: 1440,
    height: 900,
    isMobile: false,
    hasTouch: false,
  },
  tablet: {
    width: 820,
    height: 1180,
    isMobile: false,
    hasTouch: true,
  },
  mobile: {
    width: 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
  },
};

function printHelp() {
  console.log(`Usage: node scripts/parity.mjs [options]

Captures and compares the original combined Lab and split apps at the same
/growth/... and /agency/... paths. Servers must already be running.

Targets:
  original  http://127.0.0.1:3020  (baseline: appearance, campaigns, agency-overview)
  growth    http://127.0.0.1:3030  (appearance, campaigns)
  agency    http://127.0.0.1:3031  (agency-overview)
  demo      http://127.0.0.1:3032  (appearance, campaigns, agency-overview)

Options:
  --targets=original,growth,...   Limit targets (default: all)
  --routes=appearance,campaigns,agency-overview
                                  Limit routes (default: all applicable)
  --viewports=desktop,tablet,mobile
                                  Limit viewports (default: all)
  --max-diff=<ratio>              Maximum differing pixel ratio vs original
                                  (default: ${DEFAULT_MAX_DIFF}; 0 = exact, 1 = report-only)
  --report-only                   Alias for --max-diff=1
  --headed                        Run Chromium headed
  --help                          Show this help

Artifacts are written under .playwright/parity/ (screenshots, diffs, report).
`);
}

function parseList(value, allowed, optionName) {
  const values = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (values.length === 0) throw new Error(`${optionName} requires at least one value`);
  for (const item of values) {
    if (!allowed.includes(item)) {
      throw new Error(`Unknown ${optionName} value "${item}". Allowed: ${allowed.join(", ")}`);
    }
  }
  return allowed.filter((item) => values.includes(item));
}

function parseArgs(argv) {
  const options = {
    targets: [...TARGET_ORDER],
    routes: [...ROUTE_ORDER],
    viewports: [...VIEWPORT_ORDER],
    maxDiff: DEFAULT_MAX_DIFF,
    headed: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--report-only") {
      options.maxDiff = 1;
    } else if (arg === "--headed") {
      options.headed = true;
    } else if (arg.startsWith("--targets=")) {
      options.targets = parseList(arg.slice("--targets=".length), TARGET_ORDER, "target");
    } else if (arg.startsWith("--routes=")) {
      options.routes = parseList(arg.slice("--routes=".length), ROUTE_ORDER, "route");
    } else if (arg.startsWith("--viewports=")) {
      options.viewports = parseList(
        arg.slice("--viewports=".length),
        VIEWPORT_ORDER,
        "viewport",
      );
    } else if (arg.startsWith("--max-diff=")) {
      const raw = arg.slice("--max-diff=".length);
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(`--max-diff must be a number between 0 and 1, received "${raw}"`);
      }
      options.maxDiff = Math.min(1, value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function loadChromium() {
  let dashboardRequire;
  try {
    dashboardRequire = createRequire(DASHBOARD_PACKAGE_JSON);
  } catch (error) {
    throw new Error(
      `Cannot resolve packages/dashboard/package.json for Playwright: ${error.message}`,
    );
  }

  const attempted = [];
  for (const specifier of ["playwright", "@playwright/test", "playwright-core"]) {
    try {
      const loaded = dashboardRequire(specifier);
      const chromium = loaded?.chromium ?? loaded?.default?.chromium;
      if (chromium && typeof chromium.launch === "function") return chromium;
      attempted.push(`${specifier}: missing chromium export`);
    } catch (error) {
      attempted.push(`${specifier}: ${error.code ?? error.message}`);
    }
  }

  throw new Error(
    [
      `Playwright could not be loaded from packages/dashboard/package.json.`,
      `Tried: ${attempted.join("; ")}.`,
      `Install workspace dependencies (including @playwright/test) and Chromium first; this script does not install or start anything.`,
    ].join("\n"),
  );
}

function relativeToRoot(filePath) {
  return path.relative(ROOT_DIR, filePath).split(path.sep).join("/");
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function preflight(entries) {
  const checks = [];
  const seen = new Set();
  for (const entry of entries) {
    const url = `${TARGETS[entry.targetId].baseUrl}${ROUTES[entry.routeId].path}`;
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(5_000),
      });
      await response.body?.cancel().catch(() => {});
      checks.push({
        targetId: entry.targetId,
        url,
        ok: response.ok,
        status: response.status,
      });
    } catch (error) {
      checks.push({
        targetId: entry.targetId,
        url,
        ok: false,
        error: error?.message ?? String(error),
      });
    }
  }
  return checks;
}

async function initializeAnalyzer(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  return { context, page };
}

async function analyzeScreenshot(analyzerPage, buffer) {
  const base64 = buffer.toString("base64");
  return analyzerPage.evaluate(async (pngBase64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${pngBase64}`;
    await image.decode();

    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("2D canvas unavailable for screenshot analysis");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);

    const totalPixels = width * height;
    const step = Math.max(1, Math.floor(Math.sqrt(totalPixels / 250_000)));
    const buckets = new Map();
    let samples = 0;
    let luminanceSum = 0;
    let luminanceSquareSum = 0;

    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const index = (y * width + x) * 4;
        const red = data[index];
        const green = data[index + 1];
        const blue = data[index + 2];
        const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        luminanceSum += luminance;
        luminanceSquareSum += luminance * luminance;
        const bucket = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
        buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
        samples += 1;
      }
    }

    const luminanceMean = luminanceSum / samples;
    const luminanceStdDev = Math.sqrt(
      Math.max(0, luminanceSquareSum / samples - luminanceMean * luminanceMean),
    );
    let dominantCount = 0;
    for (const count of buckets.values()) {
      if (count > dominantCount) dominantCount = count;
    }
    const distinctBuckets = buckets.size;
    const nonDominantRatio = 1 - dominantCount / samples;
    const meaningful =
      width >= 200 &&
      height >= 200 &&
      distinctBuckets >= 8 &&
      luminanceStdDev >= 3 &&
      luminanceMean > 4 &&
      luminanceMean < 251 &&
      nonDominantRatio >= 0.005;

    return {
      width,
      height,
      distinctBuckets,
      luminanceMean: Math.round(luminanceMean * 100) / 100,
      luminanceStdDev: Math.round(luminanceStdDev * 100) / 100,
      nonDominantRatio: Math.round(nonDominantRatio * 10_000) / 10_000,
      meaningful,
    };
  }, base64);
}

async function compareScreenshots(analyzerPage, baselineBuffer, candidateBuffer) {
  const baseline = baselineBuffer.toString("base64");
  const candidate = candidateBuffer.toString("base64");
  return analyzerPage.evaluate(
    async ({ baselineBase64, candidateBase64, threshold }) => {
      async function loadImage(base64) {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        return image;
      }

      const [imageA, imageB] = await Promise.all([
        loadImage(baselineBase64),
        loadImage(candidateBase64),
      ]);
      const widthA = imageA.naturalWidth;
      const heightA = imageA.naturalHeight;
      const widthB = imageB.naturalWidth;
      const heightB = imageB.naturalHeight;
      const width = Math.max(widthA, widthB);
      const height = Math.max(heightA, heightB);
      const sameDimensions = widthA === widthB && heightA === heightB;

      function readPixels(image) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("2D canvas unavailable for comparison");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      }

      const pixelsA = readPixels(imageA);
      const pixelsB = readPixels(imageB);
      const totalPixels = width * height;

      const diffCanvas = document.createElement("canvas");
      diffCanvas.width = width;
      diffCanvas.height = height;
      const diffContext = diffCanvas.getContext("2d");
      if (!diffContext) throw new Error("2D canvas unavailable for diff image");
      const diffImageData = diffContext.createImageData(width, height);
      const diffPixelsData = diffImageData.data;

      let diffPixels = 0;
      let deltaSum = 0;

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = (y * width + x) * 4;
          const insideA = x < widthA && y < heightA;
          const insideB = x < widthB && y < heightB;
          const deltaR = Math.abs(pixelsA[index] - pixelsB[index]);
          const deltaG = Math.abs(pixelsA[index + 1] - pixelsB[index + 1]);
          const deltaB = Math.abs(pixelsA[index + 2] - pixelsB[index + 2]);
          const maxDelta = Math.max(deltaR, deltaG, deltaB);
          const isDiff = !insideA || !insideB || maxDelta > threshold;
          deltaSum += maxDelta;
          if (isDiff) diffPixels += 1;

          if (isDiff) {
            diffPixelsData[index] = 225;
            diffPixelsData[index + 1] = 36;
            diffPixelsData[index + 2] = 72;
          } else {
            const r = pixelsB[index];
            const g = pixelsB[index + 1];
            const b = pixelsB[index + 2];
            diffPixelsData[index] = Math.round(255 - (255 - r) * 0.28);
            diffPixelsData[index + 1] = Math.round(255 - (255 - g) * 0.28);
            diffPixelsData[index + 2] = Math.round(255 - (255 - b) * 0.28);
          }
          diffPixelsData[index + 3] = 255;
        }
      }

      let diffBase64 = null;
      if (!sameDimensions || diffPixels > 0) {
        diffContext.putImageData(diffImageData, 0, 0);
        diffBase64 = diffCanvas.toDataURL("image/png").split(",")[1] ?? null;
      }

      return {
        width,
        height,
        widthA,
        heightA,
        widthB,
        heightB,
        sameDimensions,
        diffPixels,
        totalPixels,
        diffRatio: diffPixels / totalPixels,
        meanChannelDelta: deltaSum / totalPixels,
        diffBase64,
      };
    },
    {
      baselineBase64: baseline,
      candidateBase64: candidate,
      threshold: PIXEL_DIFF_THRESHOLD,
    },
  );
}

async function captureEntry(browser, analyzerPage, entry, options) {
  const { targetId, routeId, viewportId } = entry;
  const target = TARGETS[targetId];
  const route = ROUTES[routeId];
  const viewport = VIEWPORTS[viewportId];
  const url = `${target.baseUrl}${route.path}`;
  const screenshotPath = path.join(SCREENSHOT_DIR, targetId, viewportId, `${routeId}.png`);

  const record = {
    targetId,
    targetLabel: target.label,
    baseUrl: target.baseUrl,
    routeId,
    routePath: route.path,
    viewportId,
    viewport,
    url,
    screenshotPath: relativeToRoot(screenshotPath),
    screenshotWritten: false,
    issues: [],
    warnings: [],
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
      ({ css, styleId }) => {
        try {
          window.localStorage.clear();
          window.sessionStorage.clear();
          window.localStorage.setItem("kasitek:sim-session:v1", "user_enoch");
        } catch {
          // Storage may be unavailable on some navigations; fresh contexts still isolate data.
        }
        try {
          const existing = document.getElementById(styleId);
          if (existing) return;
          const style = document.createElement("style");
          style.id = styleId;
          style.textContent = css;
          const parent = document.documentElement || document.head;
          if (parent) parent.appendChild(style);
          else {
            document.addEventListener(
              "DOMContentLoaded",
              () => {
                if (!document.getElementById(styleId)) {
                  const lateStyle = document.createElement("style");
                  lateStyle.id = styleId;
                  lateStyle.textContent = css;
                  (document.head || document.documentElement)?.appendChild(lateStyle);
                }
              },
              { once: true },
            );
          }
        } catch {
          // Style injection is re-applied after load as well.
        }
      },
      { css: STABILIZE_CSS, styleId: "__parity_stabilize__" },
    );

    const page = await context.newPage();
    page.setDefaultTimeout(READY_TIMEOUT_MS);
    page.on("pageerror", (error) => record.pageErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") record.consoleErrors.push(message.text());
    });
    page.on("requestfailed", (request) => {
      const requestUrl = request.url();
      if (requestUrl.startsWith("ws://") || requestUrl.startsWith("wss://")) return;
      record.requestFailures.push(
        `${request.method()} ${requestUrl} ${request.failure()?.errorText ?? ""}`.trim(),
      );
    });

    await page.clock.setFixedTime(FIXED_TIME);

    let response = null;
    let navigationError = null;
    try {
      response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: NAV_TIMEOUT_MS,
      });
    } catch (error) {
      navigationError = error?.message ?? String(error);
    }

    if (navigationError) {
      record.issues.push(`navigation failed: ${navigationError}`);
    } else if (!response) {
      record.issues.push("navigation returned no response");
    } else if (!response.ok()) {
      record.issues.push(`document responded with HTTP ${response.status()}`);
    }

    if (!navigationError) {
      try {
        await page
          .locator("main, [role='main'], .lab-content")
          .first()
          .waitFor({ state: "visible", timeout: READY_TIMEOUT_MS });
      } catch (error) {
        record.issues.push(
          `main content not visible: ${String(error?.message ?? error).split("\n")[0]}`,
        );
      }

      try {
        await page.waitForFunction(
          () => (document.body?.innerText ?? "").trim().length > 80,
          null,
          { timeout: READY_TIMEOUT_MS },
        );
      } catch {
        record.issues.push("page visible text did not render");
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
            new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
            }),
        )
        .catch(() => {});
      await page.waitForTimeout(120);
    }

    const pageInfo = await page
      .evaluate(() => {
        const main = document.querySelector("main, [role='main'], .lab-content");
        const rect = main?.getBoundingClientRect();
        const style = main ? getComputedStyle(main) : null;
        const overlaySelectors = [
          "vite-error-overlay",
          "#vite-error-overlay",
          ".vite-error-overlay",
          "nextjs-portal",
          "[data-nextjs-dialog]",
        ];
        const overlays = Array.from(document.querySelectorAll(overlaySelectors.join(",")))
          .map((element) => {
            const overlayStyle = getComputedStyle(element);
            const overlayRect = element.getBoundingClientRect();
            if (
              overlayStyle.display === "none" ||
              overlayStyle.visibility === "hidden" ||
              overlayRect.width === 0 ||
              overlayRect.height === 0
            ) {
              return "";
            }
            return `${element.innerText ?? ""} ${element.shadowRoot?.textContent ?? ""}`;
          })
          .filter(Boolean)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();

        return {
          href: location.href,
          pathname: location.pathname,
          search: location.search,
          title: document.title,
          text: (document.body?.innerText ?? "").replace(/\r/g, ""),
          textLength: (document.body?.innerText ?? "").trim().length,
          mainFound: Boolean(main),
          mainVisible:
            Boolean(main) &&
            Boolean(rect) &&
            rect.width > 100 &&
            rect.height > 100 &&
            style?.display !== "none" &&
            style?.visibility !== "hidden" &&
            Number(style?.opacity) > 0,
          mainRect: rect
            ? { width: Math.round(rect.width), height: Math.round(rect.height) }
            : null,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          errorOverlayText: overlays.slice(0, 400),
          fontStatus: document.fonts?.status ?? "n/a",
          localStorageKeys: Object.keys(localStorage).sort(),
        };
      })
      .catch((error) => ({ evaluationError: error?.message ?? String(error) }));

    record.pageInfo = pageInfo;
    record.finalUrl = page.url();

    if (pageInfo.evaluationError) {
      record.issues.push(`could not inspect page: ${pageInfo.evaluationError}`);
    } else {
      const expectedUrl = new URL(url);
      try {
        const actualUrl = new URL(pageInfo.href);
        if (actualUrl.pathname !== expectedUrl.pathname) {
          record.issues.push(
            `path mismatch: expected ${expectedUrl.pathname}, landed on ${actualUrl.pathname}`,
          );
        }
        for (const [key, value] of expectedUrl.searchParams) {
          if (actualUrl.searchParams.get(key) !== value) {
            record.issues.push(
              `query mismatch: expected ${key}=${value}, landed on ${key}=${actualUrl.searchParams.get(key) ?? "(missing)"}`,
            );
          }
        }
      } catch (error) {
        record.issues.push(`invalid final URL: ${error.message}`);
      }

      if (!pageInfo.mainFound) record.issues.push("main content element not found");
      else if (!pageInfo.mainVisible) record.issues.push("main content element not visible");

      const visibleText = pageInfo.text ?? "";
      if (pageInfo.textLength < route.minTextLength) {
        record.issues.push(
          `visible text too short (${pageInfo.textLength} < ${route.minTextLength})`,
        );
      }
      for (const pattern of route.requiredText) {
        if (!pattern.test(visibleText)) {
          record.issues.push(`missing expected UI text: ${pattern}`);
        }
      }
      if (pageInfo.errorOverlayText) {
        record.issues.push(`error overlay visible: ${pageInfo.errorOverlayText.slice(0, 160)}`);
      }
      if (
        /Application error: a client-side exception|Unhandled Runtime Error|Failed to fetch dynamically imported module|\[vite\] Internal server error/i.test(
          visibleText,
        )
      ) {
        record.issues.push("page text indicates a client-side application error");
      }
      if (pageInfo.scrollWidth > pageInfo.innerWidth + 1) {
        record.warnings.push(
          `horizontal overflow: scrollWidth ${pageInfo.scrollWidth} > viewport ${pageInfo.innerWidth}`,
        );
      }
    }

    for (const message of record.pageErrors) {
      record.issues.push(`page error: ${message}`);
    }
    if (record.consoleErrors.length > 0) {
      record.warnings.push(
        `${record.consoleErrors.length} console error(s): ${record.consoleErrors[0].slice(0, 180)}`,
      );
    }
    if (record.requestFailures.length > 0) {
      record.warnings.push(
        `${record.requestFailures.length} failed request(s): ${record.requestFailures[0].slice(0, 180)}`,
      );
    }

    let screenshotBuffer = null;
    try {
      screenshotBuffer = await page.screenshot({
        fullPage: true,
        animations: "disabled",
        caret: "hide",
        scale: "css",
        type: "png",
        timeout: READY_TIMEOUT_MS,
      });
    } catch (error) {
      record.issues.push(`screenshot failed: ${error?.message ?? String(error)}`);
    }

    if (screenshotBuffer) {
      await mkdir(path.dirname(screenshotPath), { recursive: true });
      await writeFile(screenshotPath, screenshotBuffer);
      record.screenshotWritten = true;
      record.screenshotBytes = screenshotBuffer.length;

      const analysis = await analyzeScreenshot(analyzerPage, screenshotBuffer);
      record.image = analysis;
      if (!analysis.meaningful) {
        record.issues.push(
          `screenshot appears blank or non-meaningful (width=${analysis.width}, height=${analysis.height}, colors=${analysis.distinctBuckets}, stdDev=${analysis.luminanceStdDev}, nonDominant=${analysis.nonDominantRatio})`,
        );
      }
      if (analysis.width < viewport.width || analysis.height < viewport.height) {
        record.issues.push(
          `screenshot smaller than viewport (${analysis.width}x${analysis.height} vs ${viewport.width}x${viewport.height})`,
        );
      }
    }

    record.ok = record.issues.length === 0;
    return record;
  } catch (error) {
    record.issues.push(`capture error: ${error?.message ?? String(error)}`);
    record.ok = false;
    return record;
  } finally {
    await context.close().catch(() => {});
  }
}

function buildEntries(options) {
  const entries = [];
  for (const targetId of options.targets) {
    const target = TARGETS[targetId];
    for (const routeId of ROUTE_ORDER) {
      if (!options.routes.includes(routeId)) continue;
      if (!target.routes.includes(routeId)) continue;
      for (const viewportId of VIEWPORT_ORDER) {
        if (!options.viewports.includes(viewportId)) continue;
        entries.push({ targetId, routeId, viewportId });
      }
    }
  }
  return entries;
}

function sanitizeForReport(record) {
  if (!record.pageInfo) return record;
  const { text, ...rest } = record.pageInfo;
  return {
    ...record,
    pageInfo: {
      ...rest,
      textSnippet: (text ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
    },
  };
}

function formatPercent(ratio, digits = 3) {
  return `${(ratio * 100).toFixed(digits)}%`;
}

function buildReportMarkdown(report) {
  const lines = [
    "# Visual parity report",
    "",
    `Generated: ${report.generatedAt}`,
    `Fixed clock: ${report.fixedTime} (${report.timezone}, ${report.locale})`,
    `Pixel diff threshold: ${report.options.maxDiff === 1 ? "report-only" : formatPercent(report.options.maxDiff)}`,
    "",
    "## Captures",
    "",
    "| Target | Viewport | Route | Image | Size | UI | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const record of report.captures) {
    const size = record.image ? `${record.image.width}x${record.image.height}` : "—";
    const status = record.ok ? "ok" : "FAIL";
    const notes = record.issues.length ? record.issues.join("; ") : record.warnings.join("; ");
    lines.push(
      `| ${record.targetId} | ${record.viewportId} | ${record.routeId} | \`${record.screenshotPath}\` | ${size} | ${status} | ${notes.replace(/\|/g, "\\|")} |`,
    );
  }

  lines.push("", "## Comparisons against original", "");
  if (report.comparisons.length === 0) {
    lines.push("No comparable captures were produced.");
  } else {
    lines.push(
      "| Target | Viewport | Route | Diff | Threshold | Status | Diff image |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const comparison of report.comparisons) {
      const status = comparison.ok ? "ok" : "DIFF";
      lines.push(
        `| ${comparison.targetId} | ${comparison.viewportId} | ${comparison.routeId} | ${formatPercent(comparison.diffRatio)} | ${comparison.threshold === 1 ? "report-only" : formatPercent(comparison.threshold)} | ${status} | ${comparison.diffPath ? `\`${comparison.diffPath}\`` : "—"} |`,
      );
    }
  }

  if (report.failures.length > 0) {
    lines.push("", "## Failures", "");
    for (const failure of report.failures) lines.push(`- ${failure}`);
  }
  if (report.warnings.length > 0) {
    lines.push("", "## Warnings", "");
    for (const warning of report.warnings) lines.push(`- ${warning}`);
  }
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const entries = buildEntries(options);
  if (entries.length === 0) {
    throw new Error("No target/route/viewport combinations selected.");
  }

  const failures = [];
  const warnings = [];

  console.log(
    `Parity run: ${entries.length} capture(s), max diff ${
      options.maxDiff === 1 ? "report-only" : formatPercent(options.maxDiff)
    }, fixed clock ${FIXED_TIME_ISO}`,
  );

  const preflightChecks = await preflight(entries);
  const unreachableTargets = new Set();
  for (const check of preflightChecks) {
    if (check.ok) continue;
    if (check.error) {
      unreachableTargets.add(check.targetId);
      const message = `${check.targetId}: ${check.url} unreachable (${check.error})`;
      failures.push(message);
      console.error(`[unreachable] ${message}`);
    } else {
      warnings.push(
        `${check.targetId}: preflight ${check.url} responded HTTP ${check.status}; capturing anyway`,
      );
      console.warn(
        `[warning] ${check.targetId}: preflight ${check.url} responded HTTP ${check.status}; capturing anyway`,
      );
    }
  }

  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  await mkdir(DIFF_DIR, { recursive: true });

  const chromium = loadChromium();
  const browser = await chromium.launch({ headless: !options.headed });
  let analyzer = null;
  const captures = [];
  try {
    analyzer = await initializeAnalyzer(browser);
    for (const entry of entries) {
      if (unreachableTargets.has(entry.targetId)) {
        const record = {
          targetId: entry.targetId,
          targetLabel: TARGETS[entry.targetId].label,
          baseUrl: TARGETS[entry.targetId].baseUrl,
          routeId: entry.routeId,
          routePath: ROUTES[entry.routeId].path,
          viewportId: entry.viewportId,
          viewport: VIEWPORTS[entry.viewportId],
          url: `${TARGETS[entry.targetId].baseUrl}${ROUTES[entry.routeId].path}`,
          screenshotPath: relativeToRoot(
            path.join(SCREENSHOT_DIR, entry.targetId, entry.viewportId, `${entry.routeId}.png`),
          ),
          screenshotWritten: false,
          ok: false,
          issues: ["target unreachable during preflight"],
          warnings: [],
          pageErrors: [],
          consoleErrors: [],
          requestFailures: [],
        };
        captures.push(record);
        console.log(`[FAIL] ${entry.targetId}/${entry.viewportId}/${entry.routeId}: unreachable`);
        continue;
      }

      const record = await captureEntry(browser, analyzer.page, entry, options);
      captures.push(record);
      if (record.ok) {
        const size = record.image
          ? `${record.image.width}x${record.image.height}`
          : "no-image";
        console.log(
          `[ok]   ${entry.targetId}/${entry.viewportId}/${entry.routeId} ${size} ${record.screenshotPath}`,
        );
        for (const warning of record.warnings) {
          warnings.push(`${entry.targetId}/${entry.viewportId}/${entry.routeId}: ${warning}`);
          console.warn(`       warning: ${warning}`);
        }
      } else {
        for (const issue of record.issues) {
          failures.push(`${entry.targetId}/${entry.viewportId}/${entry.routeId}: ${issue}`);
        }
        console.log(
          `[FAIL] ${entry.targetId}/${entry.viewportId}/${entry.routeId}: ${record.issues.join("; ")}`,
        );
      }
    }

    const captureByKey = new Map(
      captures.map((record) => [
        `${record.targetId}:${record.viewportId}:${record.routeId}`,
        record,
      ]),
    );
    const comparisons = [];

    for (const candidate of captures) {
      if (candidate.targetId === "original") continue;
      if (!candidate.screenshotWritten) continue;
      const baseline = captureByKey.get(
        `original:${candidate.viewportId}:${candidate.routeId}`,
      );
      if (!baseline || !baseline.screenshotWritten) continue;

      const baselineBuffer = await readFile(path.join(ROOT_DIR, baseline.screenshotPath));
      const candidateBuffer = await readFile(path.join(ROOT_DIR, candidate.screenshotPath));
      const rawComparison = await compareScreenshots(
        analyzer.page,
        baselineBuffer,
        candidateBuffer,
      );

      let diffPath = null;
      if (rawComparison.diffBase64) {
        const diffFile = path.join(
          DIFF_DIR,
          candidate.targetId,
          candidate.viewportId,
          `${candidate.routeId}.png`,
        );
        await mkdir(path.dirname(diffFile), { recursive: true });
        await writeFile(diffFile, Buffer.from(rawComparison.diffBase64, "base64"));
        diffPath = relativeToRoot(diffFile);
      }

      const threshold = options.maxDiff;
      const exceedsThreshold = threshold < 1 && rawComparison.diffRatio > threshold;
      const dimensionMismatch = threshold < 1 && !rawComparison.sameDimensions;
      const comparisonOk = !exceedsThreshold && !dimensionMismatch;
      const comparison = {
        targetId: candidate.targetId,
        viewportId: candidate.viewportId,
        routeId: candidate.routeId,
        baselineTargetId: "original",
        baselineScreenshotPath: baseline.screenshotPath,
        candidateScreenshotPath: candidate.screenshotPath,
        diffPath,
        threshold,
        widthA: rawComparison.widthA,
        heightA: rawComparison.heightA,
        widthB: rawComparison.widthB,
        heightB: rawComparison.heightB,
        sameDimensions: rawComparison.sameDimensions,
        diffPixels: rawComparison.diffPixels,
        totalPixels: rawComparison.totalPixels,
        diffRatio: round(rawComparison.diffRatio, 6),
        meanChannelDelta: round(rawComparison.meanChannelDelta, 4),
        ok: comparisonOk,
      };
      comparisons.push(comparison);

      const label = `${candidate.targetId}/${candidate.viewportId}/${candidate.routeId}`;
      if (comparisonOk) {
        console.log(
          `[match] ${label} diff ${formatPercent(comparison.diffRatio)} (threshold ${formatPercent(threshold)})`,
        );
      } else {
        const reasons = [];
        if (exceedsThreshold) {
          reasons.push(
            `diff ${formatPercent(comparison.diffRatio)} > threshold ${formatPercent(threshold)}`,
          );
        }
        if (dimensionMismatch) {
          reasons.push(
            `dimensions ${rawComparison.widthB}x${rawComparison.heightB} != ${rawComparison.widthA}x${rawComparison.heightA}`,
          );
        }
        const message = `${label}: ${reasons.join("; ")}${diffPath ? ` (diff: ${diffPath})` : ""}`;
        failures.push(message);
        console.log(`[DIFF]  ${message}`);
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      fixedTime: FIXED_TIME_ISO,
      timezone: TIMEZONE,
      locale: LOCALE,
      viewports: options.viewports.map((id) => ({ id, ...VIEWPORTS[id] })),
      routes: options.routes.map((id) => ({ id, path: ROUTES[id].path })),
      options: {
        targets: options.targets,
        routes: options.routes,
        viewports: options.viewports,
        maxDiff: options.maxDiff,
        pixelDiffThreshold: PIXEL_DIFF_THRESHOLD,
      },
      preflightChecks,
      captures: captures.map(sanitizeForReport),
      comparisons,
      failures,
      warnings,
    };

    await writeFile(path.join(OUTPUT_DIR, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    await writeFile(path.join(OUTPUT_DIR, "report.md"), buildReportMarkdown(report));

    console.log("");
    console.log(
      `Captured ${captures.filter((record) => record.screenshotWritten).length}/${captures.length} screenshots; ` +
        `${comparisons.filter((comparison) => comparison.ok).length}/${comparisons.length} parity comparisons within threshold.`,
    );
    console.log(`Failures: ${failures.length}; warnings: ${warnings.length}`);
    console.log(`Artifacts: ${relativeToRoot(OUTPUT_DIR)}/`);
    if (failures.length > 0) {
      console.error("Failed checks:");
      for (const failure of failures) console.error(`- ${failure}`);
      process.exitCode = 1;
    }
  } finally {
    await analyzer?.context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Parity test failed to start: ${error?.stack ?? error}`);
  process.exitCode = 1;
});
