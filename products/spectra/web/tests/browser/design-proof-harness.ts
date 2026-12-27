import { expect, type Page } from "@playwright/test";
import { artifactPath } from "./artifacts";

export const DESIGN_PROOF_PORT = Number(process.env.SPECTRA_DESIGN_PROOF_PORT ?? 3181);
export const DESIGN_PROOF_URL =
  process.env.SPECTRA_DESIGN_PROOF_URL || `http://127.0.0.1:${DESIGN_PROOF_PORT}/design-proof.html`;

export type ProofMode = "dark" | "light" | "system";
export type ProofDensity = "comfortable" | "compact";
export type ProofContrast = "system" | "normal" | "high";
export type ProofMotion = "system" | "reduce";

export interface FixtureQuery {
  mode?: ProofMode;
  density?: ProofDensity;
  contrast?: ProofContrast;
  motion?: ProofMotion;
  uiSize?: number;
  contentSize?: number;
  codeSize?: number;
}

export function fixtureUrl(query: FixtureQuery = {}): string {
  const params = new URLSearchParams();
  if (query.mode) params.set("mode", query.mode);
  if (query.density) params.set("density", query.density);
  if (query.contrast) params.set("contrast", query.contrast);
  if (query.motion) params.set("motion", query.motion);
  if (query.uiSize !== undefined) params.set("uiSize", String(query.uiSize));
  if (query.contentSize !== undefined) params.set("contentSize", String(query.contentSize));
  if (query.codeSize !== undefined) params.set("codeSize", String(query.codeSize));
  const suffix = params.toString();
  return suffix ? `${DESIGN_PROOF_URL}?${suffix}` : DESIGN_PROOF_URL;
}

export interface BrowserErrors {
  pageErrors: string[];
  consoleErrors: string[];
  sessionUnauthorizedResponses: number;
}

export function trackBrowserErrors(page: Page): BrowserErrors {
  const errors: BrowserErrors = { pageErrors: [], consoleErrors: [], sessionUnauthorizedResponses: 0 };
  page.on("pageerror", (error) => {
    errors.pageErrors.push(error.message);
  });
  page.on("response", (response) => {
    try {
      if (response.status() === 401 && new URL(response.url()).pathname === "/api/session") {
        errors.sessionUnauthorizedResponses += 1;
      }
    } catch {
      // Ignore non-HTTP responses.
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.consoleErrors.push(message.text());
  });
  return errors;
}

export function expectNoBrowserErrors(errors: BrowserErrors, label: string): void {
  let allowedSessionUnauthorized = errors.sessionUnauthorizedResponses;
  const unexpectedConsoleErrors = errors.consoleErrors.filter((text) => {
    if (
      allowedSessionUnauthorized > 0 &&
      text === "Failed to load resource: the server responded with a status of 401 (Unauthorized)"
    ) {
      allowedSessionUnauthorized -= 1;
      return false;
    }
    return true;
  });
  expect(errors.pageErrors, `${label} page errors`).toEqual([]);
  expect(unexpectedConsoleErrors, `${label} console errors`).toEqual([]);
}

export async function openFixture(page: Page, query: FixtureQuery = {}): Promise<void> {
  await page.goto(fixtureUrl(query));
  await page.locator('[data-fixture="spectra-design-proof"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
}

export async function proofScreenshot(page: Page, name: string): Promise<string> {
  const target = artifactPath(`design-proof-${name}.png`);
  await page.screenshot({ path: target, fullPage: true, animations: "disabled" });
  return target;
}

export interface ProviderSnapshot {
  found: boolean;
  dataset: Record<string, string>;
  tokens: {
    ui: string;
    content: string;
    code: string;
    accent: string;
    fontSans: string;
    mono: string;
    focusWidth: string;
  };
  computed: {
    colorScheme: string;
    fontFamily: string;
    fontSize: string;
    backgroundColor: string;
    color: string;
    accentColor: string;
    contentFontSize: string;
    contentFontFamily: string;
    codeFontSize: string;
    codeFontFamily: string;
    ink: string;
    surface: string;
    bg: string;
    bodyHasKtDesign: boolean;
    bodyClass: string;
    ktDesignRoots: number;
  };
}

const READ_PROVIDER_SOURCE = `
(() => {
  const wrapper = document.querySelector('[data-fixture="spectra-design-proof"]');
  const root = wrapper ? wrapper.closest('.kt-design') : null;
  if (!root) return { found: false };
  const rootStyle = getComputedStyle(root);
  const probe = (property) => {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
    el.style.setProperty(property === 'ink' || property === 'bg' ? 'color' : 'background-color', 'var(--kt-' + property + ')');
    root.appendChild(el);
    const style = getComputedStyle(el);
    const value = property === 'ink' || property === 'bg' ? style.color : style.backgroundColor;
    el.remove();
    return value;
  };
  const swatch = document.querySelector('[data-fixture="accent-swatch"]');
  const content = document.querySelector('[data-fixture="content-sample"]');
  const code = document.querySelector('[data-fixture="code-sample"]');
  const contentStyle = content ? getComputedStyle(content) : null;
  const codeStyle = code ? getComputedStyle(code) : null;
  return {
    found: true,
    dataset: { ...root.dataset },
    tokens: {
      ui: rootStyle.getPropertyValue('--kt-ui').trim(),
      content: rootStyle.getPropertyValue('--kt-content').trim(),
      code: rootStyle.getPropertyValue('--kt-code').trim(),
      accent: rootStyle.getPropertyValue('--kt-accent').trim(),
      fontSans: rootStyle.getPropertyValue('--kt-font-sans').trim(),
      mono: rootStyle.getPropertyValue('--kt-mono').trim(),
      focusWidth: rootStyle.getPropertyValue('--kt-focus-width').trim(),
    },
    computed: {
      colorScheme: rootStyle.colorScheme,
      fontFamily: rootStyle.fontFamily,
      fontSize: rootStyle.fontSize,
      backgroundColor: rootStyle.backgroundColor,
      color: rootStyle.color,
      accentColor: swatch ? getComputedStyle(swatch).color : '',
      contentFontSize: contentStyle ? contentStyle.fontSize : '',
      contentFontFamily: contentStyle ? contentStyle.fontFamily : '',
      codeFontSize: codeStyle ? codeStyle.fontSize : '',
      codeFontFamily: codeStyle ? codeStyle.fontFamily : '',
      ink: probe('ink'),
      surface: probe('surface'),
      bg: probe('bg'),
      bodyHasKtDesign: document.body.classList.contains('kt-design'),
      bodyClass: document.body.className,
      ktDesignRoots: document.querySelectorAll('.kt-design').length,
    },
  };
})()
`;

export async function readProviderSnapshot(page: Page): Promise<ProviderSnapshot> {
  return (await page.evaluate(READ_PROVIDER_SOURCE)) as ProviderSnapshot;
}

export interface PortalState {
  found: boolean;
  tag: string;
  text: string;
  hostTag: string | null;
  hostClass: string;
  hostIsBody: boolean;
  hostIsProviderRoot: boolean;
  insideProviderRoot: boolean;
  hostDataset: Record<string, string>;
  hostTokens: {
    ui: string;
    content: string;
    code: string;
    accent: string;
    fontSans: string;
    mono: string;
    focusWidth: string;
  } | null;
  hostColors: { ink: string; surface: string; bg: string } | null;
  computed: {
    color: string;
    backgroundColor: string;
    fontFamily: string;
    fontSize: string;
    colorScheme: string;
    borderRadius: string;
    boxShadow: string;
    position: string;
    animationName: string;
    transitionDuration: string;
  };
}

const READ_PORTAL_SOURCE = `
((selector) => {
  const wrapper = document.querySelector('[data-fixture="spectra-design-proof"]');
  const providerRoot = wrapper ? wrapper.closest('.kt-design') : null;
  const candidates = Array.from(document.querySelectorAll(selector)).filter((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  });
  const el = candidates[0];
  if (!el) return { found: false };
  const host = el.closest('.kt-design');
  const hostStyle = host ? getComputedStyle(host) : null;
  const elStyle = getComputedStyle(el);
  const colorProbe = (target, property) => {
    if (!target) return '';
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
    probe.style.setProperty(property === 'ink' || property === 'bg' ? 'color' : 'background-color', 'var(--kt-' + property + ')');
    target.appendChild(probe);
    const style = getComputedStyle(probe);
    const value = property === 'ink' || property === 'bg' ? style.color : style.backgroundColor;
    probe.remove();
    return value;
  };
  const hostTokens = hostStyle ? {
    ui: hostStyle.getPropertyValue('--kt-ui').trim(),
    content: hostStyle.getPropertyValue('--kt-content').trim(),
    code: hostStyle.getPropertyValue('--kt-code').trim(),
    accent: hostStyle.getPropertyValue('--kt-accent').trim(),
    fontSans: hostStyle.getPropertyValue('--kt-font-sans').trim(),
    mono: hostStyle.getPropertyValue('--kt-mono').trim(),
    focusWidth: hostStyle.getPropertyValue('--kt-focus-width').trim(),
  } : null;
  return {
    found: true,
    tag: el.tagName.toLowerCase(),
    text: (el.textContent || '').trim().slice(0, 160),
    hostTag: host ? host.tagName.toLowerCase() : null,
    hostClass: host ? String(host.className || '') : '',
    hostIsBody: host === document.body,
    hostIsProviderRoot: Boolean(host && providerRoot && host === providerRoot),
    insideProviderRoot: Boolean(providerRoot && providerRoot.contains(el)),
    hostDataset: host ? { ...host.dataset } : {},
    hostTokens,
    hostColors: host ? { ink: colorProbe(host, 'ink'), surface: colorProbe(host, 'surface'), bg: colorProbe(host, 'bg') } : null,
    computed: {
      color: elStyle.color,
      backgroundColor: elStyle.backgroundColor,
      fontFamily: elStyle.fontFamily,
      fontSize: elStyle.fontSize,
      colorScheme: elStyle.colorScheme,
      borderRadius: elStyle.borderRadius,
      boxShadow: elStyle.boxShadow,
      position: elStyle.position,
      animationName: elStyle.animationName,
      transitionDuration: elStyle.transitionDuration,
    },
  };
})
`;

export async function readPortalState(page: Page, selector: string): Promise<PortalState> {
  return (await page.evaluate(`${READ_PORTAL_SOURCE}(${JSON.stringify(selector)})`)) as PortalState;
}

/**
 * Verify a visible overlay/toast uses the provider-owned portal tokens rather
 * than inheriting from a global body hack or falling back to unstyled defaults.
 */
export async function expectPortalInheritsProvider(
  page: Page,
  selector: string,
  label: string,
  options: {
    background?: "surface" | "ink" | "none";
    color?: "ink" | "bg" | "none";
    allowInProviderRoot?: boolean;
  } = {},
): Promise<PortalState> {
  await page.locator(selector).first().waitFor({ state: "visible" });
  const expected = await readProviderSnapshot(page);
  const portal = await readPortalState(page, selector);
  expect(portal.found, `${label} portal exists`).toBe(true);
  expect(portal.hostIsBody, `${label} must not rely on a body.kt-design portal hack`).toBe(false);
  if (options.allowInProviderRoot !== true) {
    expect(portal.hostIsProviderRoot, `${label} should render in the provider-owned portal root`).toBe(false);
    expect(portal.insideProviderRoot, `${label} should be portaled outside the main provider tree`).toBe(false);
  }
  expect(portal.hostClass.split(/\s+/), `${label} portal host class`).toContain("kt-design");
  expect(portal.hostTag, `${label} portal host element`).not.toBe("body");
  expect(portal.hostDataset, `${label} mirrored provider datasets`).toMatchObject({
    mode: expected.dataset.mode,
    accent: expected.dataset.accent,
    density: expected.dataset.density,
    ...(expected.dataset.contrast ? { contrast: expected.dataset.contrast } : {}),
    ...(expected.dataset.motion ? { motion: expected.dataset.motion } : {}),
  });
  expect(portal.hostTokens, `${label} mirrored provider tokens`).toEqual(expected.tokens);
  expect(portal.hostColors, `${label} resolves mirrored colors`).toEqual({
    ink: expected.computed.ink,
    surface: expected.computed.surface,
    bg: expected.computed.bg,
  });
  expect(portal.computed.fontFamily, `${label} portal font family`).toContain("KTGeist");
  if (options.background === "surface") {
    expect(portal.computed.backgroundColor, `${label} portal surface background`).toBe(expected.computed.surface);
  } else if (options.background === "ink") {
    expect(portal.computed.backgroundColor, `${label} portal ink background`).toBe(expected.computed.ink);
  } else if (options.background === "none") {
    expect(portal.computed.backgroundColor, `${label} portal background must not be transparent`).not.toBe("rgba(0, 0, 0, 0)");
  }
  if (options.color === "ink") {
    expect(portal.computed.color, `${label} portal ink color`).toBe(expected.computed.ink);
  } else if (options.color === "bg") {
    expect(portal.computed.color, `${label} portal bg color`).toBe(expected.computed.bg);
  }
  return portal;
}

export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const read = () =>
    page.evaluate(() => ({
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      clientWidth: document.documentElement.clientWidth,
    }));
  await expect
    .poll(async () => {
      const metrics = await read();
      return metrics.scrollWidth - metrics.clientWidth;
    }, { timeout: 3_000, message: `${label} settles without horizontal overflow` })
    .toBeLessThanOrEqual(1);
  const metrics = await read();
  expect(
    metrics.scrollWidth,
    `${label} horizontal overflow (${metrics.scrollWidth} > ${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

export async function expectDialogFitsViewport(page: Page, selector: string, label: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, `${label} dialog bounding box`).not.toBeNull();
  const viewport = page.viewportSize();
  expect(viewport, `${label} viewport`).not.toBeNull();
  expect(box!.x, `${label} dialog left edge`).toBeGreaterThanOrEqual(0);
  expect(box!.y, `${label} dialog top edge`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label} dialog right edge`).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box!.y + box!.height, `${label} dialog bottom edge`).toBeLessThanOrEqual(viewport!.height + 1);
}
