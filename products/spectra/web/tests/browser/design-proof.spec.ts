import { expect, test, type Page } from "@playwright/test";
import { apiJson, shot } from "./artifacts";
import { signIn } from "./auth";
import { startDirectFixture } from "./direct-fixture";
import { pairFixture } from "./direct-pairing";
import {
  expectDialogFitsViewport,
  expectNoBrowserErrors,
  expectNoHorizontalOverflow,
  expectPortalInheritsProvider,
  openFixture,
  proofScreenshot,
  readProviderSnapshot,
  trackBrowserErrors,
} from "./design-proof-harness";

const DARK_ACCENT = "rgb(233, 250, 55)";
const LIGHT_ACCENT = "rgb(90, 100, 0)";

function parseRgb(color: string): [number, number, number] {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  if (!match) throw new Error(`Expected an rgb color, received: ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function channelSum(color: string): number {
  return parseRgb(color).reduce((sum, value) => sum + value, 0);
}

test("CSS proof fixture renders shared controls, typography and Tailwind utilities across dark, light and system themes", async ({ page }) => {
  const errors = trackBrowserErrors(page);

  for (const mode of ["dark", "light"] as const) {
    await test.step(`${mode} theme`, async () => {
      await openFixture(page, { mode, density: "comfortable", contrast: "normal", motion: "system" });
      const snapshot = await readProviderSnapshot(page);
      expect(snapshot.found).toBe(true);
      expect(snapshot.dataset.mode).toBe(mode);
      expect(snapshot.dataset.accent).toBe("spectra");
      expect(snapshot.dataset.density).toBe("comfortable");
      expect(snapshot.computed.accentColor).toBe(mode === "dark" ? DARK_ACCENT : LIGHT_ACCENT);
      expect(snapshot.computed.fontFamily).toContain("KTGeist");
      expect(snapshot.computed.codeFontFamily).toContain("KTMono");
      expect(snapshot.computed.fontSize).toBe("14px");
      expect(snapshot.computed.contentFontSize).toBe("15px");
      expect(snapshot.computed.codeFontSize).toBe("13px");
      if (mode === "dark") {
        expect(channelSum(snapshot.computed.backgroundColor)).toBeLessThan(220);
      } else {
        expect(channelSum(snapshot.computed.backgroundColor)).toBeGreaterThan(650);
      }
      expect(snapshot.computed.bodyHasKtDesign).toBe(false);

      const fonts = await page.evaluate(() => ({
        geist: document.fonts.check('14px "KTGeist"'),
        mono: document.fonts.check('14px "KTMono"'),
        faces: [...document.fonts]
          .filter((face) => ["KTGeist", "KTMono"].includes(face.family.replace(/["']/g, "")))
          .map((face) => ({ family: face.family.replace(/["']/g, ""), status: face.status })),
      }));
      expect(fonts.geist, "bundled KTGeist face resolves").toBe(true);
      expect(fonts.mono, "bundled KTMono face resolves").toBe(true);
      expect(fonts.faces).toContainEqual({ family: "KTGeist", status: "loaded" });
      expect(fonts.faces).toContainEqual({ family: "KTMono", status: "loaded" });

      for (const name of [
        "Primary action",
        "Outline action",
        "Secondary action",
        "Ghost action",
        "Destructive action",
        "Open dialog",
        "Open alert",
        "Open sheet",
        "Open menu",
        "Tooltip trigger",
        "Show toast",
        "Open confirmation",
      ]) {
        await expect(page.getByRole("button", { name, exact: true }).first(), `${mode} ${name}`).toBeVisible();
      }
      await expect(page.getByRole("button", { name: "Disabled action", exact: true })).toBeDisabled();
      await expect(page.getByRole("textbox", { name: "Name" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Notes" })).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Standalone select" })).toBeVisible();
      await expect(page.getByRole("checkbox", { name: "Accept terms" })).toBeVisible();
      await expect(page.getByRole("switch", { name: "Enable notifications" })).toBeVisible();
      await expect(page.getByRole("radio", { name: "Basic" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
      await expect(page.getByRole("table", { name: "Design proof scores" })).toBeVisible();
      await expect(page.getByText("No proofs yet")).toBeVisible();
      await expect(page.getByText("Design proof card")).toBeVisible();
      await expect(page.getByText("Shared control", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Design proof fixture" })).toBeVisible();

      const styles = await page.evaluate(() => {
        const primary = [...document.querySelectorAll("button")].find((button) => button.textContent?.includes("Primary action"));
        const input = document.querySelector<HTMLInputElement>("#proof-name");
        const table = document.querySelector('[data-slot="table-container"]');
        const primaryStyle = primary ? getComputedStyle(primary) : null;
        const inputStyle = input ? getComputedStyle(input) : null;
        const tableStyle = table ? getComputedStyle(table) : null;
        return {
          buttonDisplay: primaryStyle?.display,
          buttonHeight: primary ? primary.getBoundingClientRect().height : 0,
          buttonRadius: primaryStyle?.borderRadius,
          buttonBackground: primaryStyle?.backgroundColor,
          inputWidth: input ? input.getBoundingClientRect().width : 0,
          inputBorderWidth: inputStyle?.borderTopWidth,
          inputRadius: inputStyle?.borderRadius,
          inputFontFamily: inputStyle?.fontFamily,
          tableOverflowX: tableStyle?.overflowX,
        };
      });
      expect(["flex", "inline-flex"]).toContain(styles.buttonDisplay);
      expect(styles.buttonHeight).toBeGreaterThan(24);
      expect(styles.buttonRadius).not.toBe("0px");
      expect(styles.buttonBackground).not.toBe("rgba(0, 0, 0, 0)");
      expect(styles.inputWidth).toBeGreaterThan(100);
      expect(parseFloat(styles.inputBorderWidth ?? "0")).toBeGreaterThanOrEqual(1);
      expect(styles.inputRadius).not.toBe("0px");
      expect(styles.inputFontFamily).toContain("KTGeist");
      expect(["auto", "scroll"]).toContain(styles.tableOverflowX);

      await expectNoHorizontalOverflow(page, `${mode} fixture`);
      await proofScreenshot(page, `fixture-${mode}`);
      await shot(page, `design-proof-fixture-${mode}`);
    });
  }

  await test.step("system theme resolves and follows prefers-color-scheme", async () => {
    await page.emulateMedia({ colorScheme: "dark" });
    await openFixture(page, { mode: "system" });
    const dark = await readProviderSnapshot(page);
    expect(dark.dataset.mode).toBe("dark");
    expect(dark.computed.colorScheme).toBe("dark");
    expect(dark.computed.accentColor).toBe(DARK_ACCENT);

    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(async () => (await readProviderSnapshot(page)).dataset.mode, { timeout: 5_000 }).toBe("light");
    await expect.poll(async () => (await readProviderSnapshot(page)).computed.accentColor, { timeout: 5_000 }).toBe(LIGHT_ACCENT);
    const light = await readProviderSnapshot(page);
    expect(light.computed.colorScheme).toBe("light");
    await page.emulateMedia({ colorScheme: null });
  });

  expectNoBrowserErrors(errors, "design proof fixture themes");
});

test("density, UI/content/code sizes, high contrast and reduced motion apply to provider and portals", async ({ page }) => {
  const errors = trackBrowserErrors(page);

  await openFixture(page, { mode: "dark", density: "comfortable", contrast: "normal", motion: "system" });
  const comfortable = await readProviderSnapshot(page);
  expect(comfortable.dataset.density).toBe("comfortable");
  expect(comfortable.tokens.ui).toBe("0.875rem");
  expect(comfortable.tokens.content).toBe("0.9375rem");
  expect(comfortable.tokens.code).toBe("0.8125rem");
  expect(comfortable.computed.contentFontSize).toBe("15px");
  expect(comfortable.computed.codeFontSize).toBe("13px");
  const comfortableButtonHeight = await page.getByRole("button", { name: "Primary action", exact: true }).evaluate((element) => element.getBoundingClientRect().height);
  const comfortablePads = await page.evaluate(() => {
    const root = document.querySelector('[data-fixture="spectra-design-proof"]')?.closest(".kt-design");
    if (!root) return null;
    const style = getComputedStyle(root);
    return { pad: style.getPropertyValue("--kt-pad").trim(), inset: style.getPropertyValue("--kt-inset").trim() };
  });
  expect(comfortablePads).toEqual({ pad: "16px", inset: "12px" });
  await shot(page, "design-proof-comfortable");

  await openFixture(page, { mode: "light", density: "compact", contrast: "normal", motion: "system" });
  const compact = await readProviderSnapshot(page);
  expect(compact.dataset.density).toBe("compact");
  expect(compact.computed.contentFontSize).toBe("15px");
  expect(compact.computed.codeFontSize).toBe("13px");
  const compactButtonHeight = await page.getByRole("button", { name: "Primary action", exact: true }).evaluate((element) => element.getBoundingClientRect().height);
  expect(compactButtonHeight, "compact control height is smaller than comfortable").toBeLessThan(comfortableButtonHeight - 1);
  const compactPads = await page.evaluate(() => {
    const root = document.querySelector('[data-fixture="spectra-design-proof"]')?.closest(".kt-design");
    if (!root) return null;
    const style = getComputedStyle(root);
    return { pad: style.getPropertyValue("--kt-pad").trim(), inset: style.getPropertyValue("--kt-inset").trim() };
  });
  expect(compactPads).toEqual({ pad: "12px", inset: "8px" });
  await shot(page, "design-proof-compact");

  await openFixture(page, {
    mode: "dark",
    density: "compact",
    contrast: "high",
    motion: "reduce",
    uiSize: 18,
    contentSize: 20,
    codeSize: 16,
  });
  const oversized = await readProviderSnapshot(page);
  expect(oversized.dataset.mode).toBe("dark");
  expect(oversized.dataset.density).toBe("compact");
  expect(oversized.dataset.contrast).toBe("high");
  expect(oversized.dataset.motion).toBe("reduce");
  expect(oversized.tokens.ui).toBe("1.125rem");
  expect(oversized.tokens.content).toBe("1.25rem");
  expect(oversized.tokens.code).toBe("1rem");
  expect(oversized.tokens.focusWidth).toBe("3px");
  expect(oversized.computed.fontSize).toBe("18px");
  expect(oversized.computed.contentFontSize).toBe("20px");
  expect(oversized.computed.codeFontSize).toBe("16px");
  expect(oversized.computed.accentColor).toBe(DARK_ACCENT);

  await page.getByRole("button", { name: "Open dialog", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Design proof dialog" })).toBeVisible();
  await expectPortalInheritsProvider(page, "[data-fixture='dialog-content']", "high-contrast oversized dialog", {
    background: "surface",
    color: "ink",
  });
  const motion = await page.evaluate(() => {
    const content = document.querySelector<HTMLElement>('[data-fixture="dialog-content"]');
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    const button = document.querySelector<HTMLElement>('[data-slot="button"]');
    return {
      contentAnimation: content ? getComputedStyle(content).animationName : "",
      contentTransition: content ? getComputedStyle(content).transitionDuration : "",
      overlayAnimation: overlay ? getComputedStyle(overlay).animationName : "",
      buttonTransition: button ? getComputedStyle(button).transitionDuration : "",
    };
  });
  expect(motion.contentAnimation).toBe("none");
  expect(motion.overlayAnimation).toBe("none");
  expect(motion.buttonTransition).toBe("0s");
  expect(motion.contentTransition).toBe("0s");
  await shot(page, "design-proof-high-contrast-oversized");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Design proof dialog" })).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFixture(page, { mode: "dark", density: "comfortable", contrast: "normal", motion: "system" });
  await page.getByRole("button", { name: "Open dialog", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Design proof dialog" })).toBeVisible();
  const reducedByMedia = await page.evaluate(() => {
    const content = document.querySelector<HTMLElement>('[data-fixture="dialog-content"]');
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    return {
      contentAnimation: content ? getComputedStyle(content).animationName : "",
      overlayAnimation: overlay ? getComputedStyle(overlay).animationName : "",
    };
  });
  expect(reducedByMedia.contentAnimation).toBe("none");
  expect(reducedByMedia.overlayAnimation).toBe("none");
  await page.emulateMedia({ reducedMotion: null });

  expectNoBrowserErrors(errors, "design proof density/motion");
});

for (const theme of ["dark", "light"] as const) {
  test(`nested Radix dialogs, select, alert, sheet, menu, tooltip, toast and confirmation inherit portal tokens in ${theme}`, async ({ page }) => {
    const errors = trackBrowserErrors(page);
    await openFixture(page, { mode: theme, density: "compact", uiSize: 16, contentSize: 17, codeSize: 14 });

    await test.step("standalone select portal", async () => {
      await page.getByRole("combobox", { name: "Standalone select" }).click();
      await expect(page.getByRole("option", { name: "Beta" })).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='standalone-select-content']", "standalone select", {
        background: "surface",
        color: "ink",
      });
      await page.getByRole("option", { name: "Beta" }).click();
      await expect(page.getByRole("combobox", { name: "Standalone select" })).toContainText("Beta");
    });

    const openDialogTrigger = page.getByRole("button", { name: "Open dialog", exact: true });
    await test.step("nested dialog, select and alert stack", async () => {
      await openDialogTrigger.click();
      const outerDialog = page.locator("[data-fixture='dialog-content']");
      const nestedDialog = page.locator("[data-fixture='nested-dialog-content']");
      await expect(page.getByRole("dialog", { name: "Design proof dialog" })).toBeVisible();
      await expect(outerDialog).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='dialog-content']", "outer dialog", {
        background: "surface",
        color: "ink",
      });
      await expectDialogFitsViewport(page, "[data-fixture='dialog-content']", "outer dialog");
      await expectNoHorizontalOverflow(page, "outer dialog open");

      const dialogSelect = page.getByRole("combobox", { name: "Dialog select" });
      await dialogSelect.click();
      await expect(page.getByRole("option", { name: "Beta" })).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='dialog-select-content']", "dialog select", {
        background: "surface",
        color: "ink",
      });
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-fixture='dialog-select-content']")).toHaveCount(0);
      await expect(outerDialog).toBeVisible();

      await dialogSelect.click();
      await page.getByRole("option", { name: "Beta" }).click();
      await expect(dialogSelect).toContainText("Beta");
      await expect(outerDialog).toBeVisible();

      await page.getByRole("button", { name: "Open nested dialog", exact: true }).click();
      await expect(nestedDialog).toBeVisible();
      await expect(outerDialog).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Nested dialog" })).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='nested-dialog-content']", "nested dialog", {
        background: "surface",
        color: "ink",
      });

      const nestedSelect = page.getByRole("combobox", { name: "Nested select" });
      await nestedSelect.click();
      await expect(page.getByRole("option", { name: "Beta" })).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='nested-select-content']", "nested select", {
        background: "surface",
        color: "ink",
      });
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-fixture='nested-select-content']")).toHaveCount(0);
      await expect(nestedDialog).toBeVisible();

      await page.getByRole("button", { name: "Open nested alert", exact: true }).click();
      const nestedAlert = page.getByRole("alertdialog", { name: "Delete nested proof" });
      await expect(nestedAlert).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='nested-alert-content']", "nested alert", {
        background: "surface",
        color: "ink",
      });
      await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(nestedAlert).toHaveCount(0);
      await expect(nestedDialog).toBeVisible();
      await expect(outerDialog).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(nestedDialog).toHaveCount(0);
      await expect(outerDialog).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(outerDialog).toHaveCount(0);
      await expect(openDialogTrigger).toBeFocused();
    });

    await test.step("standalone alert dialog", async () => {
      const trigger = page.getByRole("button", { name: "Open alert", exact: true });
      await trigger.click();
      const alert = page.getByRole("alertdialog", { name: "Delete proof item" });
      await expect(alert).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='alert-content']", "alert dialog", {
        background: "surface",
        color: "ink",
      });
      await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(alert).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });

    await test.step("sheet", async () => {
      const trigger = page.getByRole("button", { name: "Open sheet", exact: true });
      await trigger.click();
      const sheet = page.locator("[data-fixture='sheet-content']");
      await expect(page.getByRole("dialog", { name: "Design proof sheet" })).toBeVisible();
      await expect(sheet).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='sheet-content']", "sheet", {
        background: "surface",
        color: "ink",
      });
      await expectNoHorizontalOverflow(page, "sheet open");
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });

    await test.step("dropdown menu", async () => {
      const trigger = page.getByRole("button", { name: "Open menu", exact: true });
      await trigger.click();
      await expect(page.getByRole("menuitem", { name: "Menu item" })).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='menu-content']", "dropdown menu", {
        background: "surface",
        color: "ink",
      });
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-fixture='menu-content']")).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });

    await test.step("tooltip", async () => {
      const trigger = page.getByRole("button", { name: "Tooltip trigger", exact: true });
      await trigger.focus();
      await trigger.hover();
      await expect(page.locator("[data-fixture='tooltip-content']")).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-fixture='tooltip-content']", "tooltip", {
        background: "ink",
        color: "bg",
      });
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-fixture='tooltip-content']")).toBeHidden();
    });

    await test.step("toast", async () => {
      await page.getByRole("button", { name: "Show toast", exact: true }).click();
      const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Design proof toast" });
      await expect(toast).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-sonner-toast]", "toast", {
        background: "surface",
        color: "ink",
        allowInProviderRoot: true,
      });
    });

    await test.step("confirmation provider", async () => {
      const trigger = page.getByRole("button", { name: "Open confirmation", exact: true });
      await trigger.click();
      const confirm = page.getByRole("alertdialog", { name: "Confirm design proof?" });
      await expect(confirm).toBeVisible();
      await expectPortalInheritsProvider(page, "[data-slot='alert-dialog-content']", "confirmation dialog", {
        background: "surface",
        color: "ink",
      });
      await page.getByRole("button", { name: "Confirm proof", exact: true }).click();
      await expect(confirm).toHaveCount(0);
    });

    await expectNoHorizontalOverflow(page, `${theme} portal proof`);
    await proofScreenshot(page, `portals-${theme}`);
    expectNoBrowserErrors(errors, `design proof portals ${theme}`);
  });
}

test("public landing and sign-in stay isolated from console theme/preflight and keep approved Geist Evals typography", async ({ page }) => {
  const errors = trackBrowserErrors(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    // Foreign product keys must be ignored; Spectra reads its own namespace.
    localStorage.setItem("kasitek-theme", "dark");
    localStorage.setItem("kasitek-density", "compact");
    localStorage.setItem("kasitek-accent", "indigo");
    localStorage.setItem("kasitek-spectra-theme", "dark");
    localStorage.setItem("kasitek-spectra-density", "compact");
    localStorage.setItem("kasitek-spectra-accent", "spectra");
    localStorage.setItem("kasitek-spectra-contrast", "high");
  });
  await page.setViewportSize({ width: 1360, height: 900 });

  await page.goto("/");
  await page.locator(".evals-landing h1").waitFor();
  const landing = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.querySelector<HTMLElement>(".evals-landing")!;
    const h1 = root.querySelector<HTMLElement>("h1")!;
    const sheet = root.querySelector<HTMLElement>(".sheet")!;
    const header = root.querySelector<HTMLElement>("header")!;
    const start = root.querySelector<HTMLElement>(".start")!;
    const h1Style = getComputedStyle(h1);
    return {
      loaded: [...document.fonts]
        .filter((face) => face.family.replace(/["']/g, "") === "Geist Evals")
        .map((face) => ({ status: face.status, weight: face.weight })),
      check: document.fonts.check('515 100px "Geist Evals"'),
      family: h1Style.fontFamily,
      weight: h1Style.fontWeight,
      size: h1Style.fontSize,
      letterSpacing: h1Style.letterSpacing,
      sheetFamily: getComputedStyle(sheet).fontFamily,
      sheetBackground: getComputedStyle(sheet).backgroundColor,
      rootBackground: getComputedStyle(root).backgroundColor,
      rootColorScheme: getComputedStyle(root).colorScheme,
      headerBorderWidth: getComputedStyle(header).borderBottomWidth,
      headerBorderStyle: getComputedStyle(header).borderBottomStyle,
      startBackground: getComputedStyle(start).backgroundColor,
      startColor: getComputedStyle(start).color,
      startRadius: getComputedStyle(start).borderRadius,
      consoleChrome: document.querySelectorAll(".app-shell, .sidebar, .console-topbar, .nav-toggle, .search-trigger").length,
    };
  });
  expect(landing.check).toBe(true);
  expect(landing.loaded).toContainEqual({ status: "loaded", weight: "100 900" });
  expect(landing.family).toContain("Geist Evals");
  expect(landing.sheetFamily).toContain("Geist Evals");
  expect(landing.weight).toBe("515");
  expect(landing.size).toBe("106.76px");
  expect(landing.letterSpacing).not.toBe("normal");
  expect(landing.sheetBackground).toBe("rgb(243, 242, 200)");
  expect(landing.rootBackground).toBe("rgb(243, 242, 200)");
  expect(landing.rootColorScheme).toBe("light");
  expect(landing.headerBorderWidth).toBe("1px");
  expect(landing.headerBorderStyle).toBe("solid");
  expect(landing.startBackground).toBe("rgb(25, 27, 18)");
  expect(landing.startColor).toBe("rgb(251, 249, 218)");
  expect(landing.startRadius).toBe("3px");
  expect(landing.consoleChrome, "landing must not mount console chrome").toBe(0);
  await expectNoHorizontalOverflow(page, "landing desktop");
  await shot(page, "design-proof-public-landing-desktop");

  await page.goto("/login");
  await page.locator(".spectra-auth h1").waitFor();
  const auth = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.querySelector<HTMLElement>(".spectra-auth")!;
    const h1 = root.querySelector<HTMLElement>("h1")!;
    const card = root.querySelector<HTMLElement>(".spectra-auth-card")!;
    const primary = root.querySelector<HTMLElement>(".spectra-auth-primary")!;
    const h1Style = getComputedStyle(h1);
    const rootStyle = getComputedStyle(root);
    return {
      check: document.fonts.check('515 52px "Geist Evals"'),
      rootFamily: rootStyle.fontFamily,
      rootBackground: rootStyle.backgroundColor,
      rootColorScheme: rootStyle.colorScheme,
      family: h1Style.fontFamily,
      weight: h1Style.fontWeight,
      size: h1Style.fontSize,
      letterSpacing: h1Style.letterSpacing,
      cardBackground: getComputedStyle(card).backgroundColor,
      cardRadius: getComputedStyle(card).borderRadius,
      primaryBackground: getComputedStyle(primary).backgroundColor,
      primaryColor: getComputedStyle(primary).color,
      consoleChrome: root.querySelectorAll(".app-shell, .sidebar, .console-topbar, .nav-toggle, .search-trigger").length,
      documentChrome: document.querySelectorAll(".app-shell, .console-topbar, .nav-toggle").length,
    };
  });
  expect(auth.check).toBe(true);
  expect(auth.rootFamily).toContain("Geist Evals");
  expect(auth.family).toContain("Geist Evals");
  expect(auth.rootBackground).toBe("rgb(243, 242, 200)");
  expect(auth.rootColorScheme).toBe("light");
  expect(auth.weight).toBe("515");
  expect(auth.size).toBe("52px");
  expect(auth.letterSpacing).not.toBe("normal");
  expect(auth.cardBackground).toBe("rgb(248, 247, 216)");
  expect(auth.cardRadius).toBe("4px");
  expect(auth.primaryBackground).toBe("rgb(25, 27, 18)");
  expect(auth.primaryColor).toBe("rgb(251, 249, 218)");
  expect(auth.consoleChrome, "login must not mount console chrome").toBe(0);
  expect(auth.documentChrome, "login document must not mount console chrome").toBe(0);
  await expectNoHorizontalOverflow(page, "login desktop");
  await shot(page, "design-proof-public-login-desktop");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator(".evals-landing h1").waitFor();
  const landingMobile = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(".evals-landing")!;
    const h1 = root.querySelector<HTMLElement>("h1")!;
    const style = getComputedStyle(h1);
    return {
      family: style.fontFamily,
      weight: style.fontWeight,
      size: parseFloat(style.fontSize),
      background: getComputedStyle(root).backgroundColor,
      chrome: document.querySelectorAll(".app-shell, .console-topbar, .nav-toggle").length,
    };
  });
  expect(landingMobile.family).toContain("Geist Evals");
  expect(landingMobile.weight).toBe("515");
  expect(landingMobile.size).toBeGreaterThan(40);
  expect(landingMobile.size).toBeLessThan(70);
  expect(landingMobile.background).toBe("rgb(243, 242, 200)");
  expect(landingMobile.chrome).toBe(0);
  await expectNoHorizontalOverflow(page, "landing mobile");
  await shot(page, "design-proof-public-landing-mobile");

  await page.goto("/login");
  await page.locator(".spectra-auth h1").waitFor();
  const authMobile = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(".spectra-auth")!;
    const h1 = root.querySelector<HTMLElement>("h1")!;
    const style = getComputedStyle(h1);
    return {
      family: style.fontFamily,
      weight: style.fontWeight,
      size: style.fontSize,
      rootBackground: getComputedStyle(root).backgroundColor,
      chrome: document.querySelectorAll(".app-shell, .console-topbar, .nav-toggle").length,
    };
  });
  expect(authMobile.family).toContain("Geist Evals");
  expect(authMobile.weight).toBe("515");
  expect(authMobile.size).toBe("36px");
  expect(authMobile.rootBackground).toBe("rgb(243, 242, 200)");
  expect(authMobile.chrome).toBe(0);
  await expectNoHorizontalOverflow(page, "login mobile");
  await shot(page, "design-proof-public-login-mobile");

  // Light console preference must not alter the approved public cream/light surface.
  await page.evaluate(() => {
    localStorage.setItem("kasitek-spectra-theme", "light");
    localStorage.removeItem("kasitek-spectra-contrast");
  });
  for (const path of ["/", "/login"]) {
    await page.goto(path);
    await page.locator(path === "/" ? ".evals-landing h1" : ".spectra-auth h1").waitFor();
    const isolated = await page.evaluate(() => {
      const provider = document.querySelector<HTMLElement>(".spectra-public-surface");
      const surface = document.querySelector<HTMLElement>(".evals-landing, .spectra-auth");
      return {
        providerColorScheme: provider ? getComputedStyle(provider).colorScheme : null,
        providerBackground: provider ? getComputedStyle(provider).backgroundColor : null,
        surfaceBackground: surface ? getComputedStyle(surface).backgroundColor : null,
        htmlTheme: document.documentElement.dataset.theme,
        htmlSurface: document.documentElement.dataset.surface,
      };
    });
    expect(isolated.providerColorScheme).toBe("light");
    expect(isolated.providerBackground).toBe("rgb(243, 242, 200)");
    expect(isolated.surfaceBackground).toBe("rgb(243, 242, 200)");
    expect(isolated.htmlTheme).toBe("light");
    expect(isolated.htmlSurface).toBe("public");
  }

  await page.emulateMedia({ colorScheme: null });
  expectNoBrowserErrors(errors, "public landing/login isolation");
});

test("Settings Appearance persists shared preferences, resets, tolerates corrupt storage and keeps portals isolated", async ({ page }) => {
  const errors = trackBrowserErrors(page);
  await page.setViewportSize({ width: 1360, height: 900 });
  await signIn(page, `appearance.${Date.now()}@example.com`, "Appearance Browser", "/settings");
  await page.waitForURL("**/settings");
  await page.getByRole("tab", { name: "Appearance" }).click();
  await page.waitForURL(/\/settings\?tab=appearance/);
  await page.getByRole("heading", { name: "Appearance" }).waitFor();

  const readState = () =>
    page.evaluate(() => {
      const root = document.querySelector<HTMLElement>(
        ".kt-design:not([data-shared-design-portal-root])",
      );
      return {
        mode: root?.dataset.mode ?? null,
        accent: root?.dataset.accent ?? null,
        density: root?.dataset.density ?? null,
        contrast: root?.dataset.contrast ?? null,
        motion: root?.dataset.motion ?? null,
        ui: root?.style.getPropertyValue("--kt-ui").trim() ?? "",
        htmlTheme: document.documentElement.dataset.theme ?? null,
        htmlSurface: document.documentElement.dataset.surface ?? null,
        stored: Object.fromEntries(
          Object.keys(localStorage)
            .filter((key) => key.startsWith("kasitek-spectra-"))
            .map((key) => [key, localStorage.getItem(key)]),
        ),
      };
    });

  let state = await readState();
  expect(state).toMatchObject({
    mode: "dark",
    accent: "spectra",
    density: "comfortable",
    contrast: null,
    motion: null,
    ui: "0.875rem",
    htmlTheme: "dark",
    htmlSurface: "console",
  });

  await page.getByRole("group", { name: "Colour mode" }).getByRole("button", { name: "Light", exact: true }).click();
  await page.getByRole("group", { name: "Density" }).getByRole("button", { name: "Compact", exact: true }).click();
  await page.getByRole("group", { name: "Contrast" }).getByRole("button", { name: "High", exact: true }).click();
  await page.getByRole("group", { name: "Motion" }).getByRole("button", { name: "Reduced", exact: true }).click();
  await page.getByRole("button", { name: "Increase interface size" }).click();
  await expect.poll(async () => (await readState()).mode).toBe("light");
  state = await readState();
  expect(state).toMatchObject({
    mode: "light",
    accent: "spectra",
    density: "compact",
    contrast: "high",
    motion: "reduce",
    ui: "0.9375rem",
    htmlTheme: "light",
  });
  expect(state.stored["kasitek-spectra-theme"]).toBe("light");
  expect(state.stored["kasitek-spectra-density"]).toBe("compact");
  expect(state.stored["kasitek-spectra-contrast"]).toBe("high");
  expect(state.stored["kasitek-spectra-motion"]).toBe("reduce");
  expect(state.stored["kasitek-spectra-ui-size"]).toBe("15");

  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await page.getByRole("menu", { name: "Account menu" }).waitFor();
  const portal = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>(
      ".kt-design[data-shared-design-portal-root]",
    );
    const content = document.querySelector<HTMLElement>(".kt-menu.kt-account-menu");
    return host && content
      ? {
          mode: host.dataset.mode,
          accent: host.dataset.accent,
          density: host.dataset.density,
          contrast: host.dataset.contrast,
          motion: host.dataset.motion,
          ui: host.style.getPropertyValue("--kt-ui").trim(),
          menuMode: content.dataset.mode,
          menuAccent: content.dataset.accent,
          menuDensity: content.dataset.density,
          menuContrast: content.dataset.contrast,
          menuMotion: content.dataset.motion,
          menuUi: content.style.getPropertyValue("--kt-ui").trim(),
          font: getComputedStyle(content).fontFamily,
        }
      : null;
  });
  expect(portal).toMatchObject({
    mode: "light",
    accent: "spectra",
    density: "compact",
    contrast: "high",
    motion: "reduce",
    ui: "0.9375rem",
    menuMode: "light",
    menuAccent: "spectra",
    menuDensity: "compact",
    menuContrast: "high",
    menuMotion: "reduce",
    menuUi: "0.9375rem",
  });
  expect(portal?.font).toContain("KTGeist");
  await page.keyboard.press("Escape");

  await page.reload();
  await page.getByRole("heading", { name: "Appearance" }).waitFor();
  state = await readState();
  expect(state).toMatchObject({
    mode: "light",
    density: "compact",
    contrast: "high",
    motion: "reduce",
    ui: "0.9375rem",
    htmlTheme: "light",
  });

  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect.poll(async () => (await readState()).mode).toBe("dark");
  state = await readState();
  expect(state).toMatchObject({
    mode: "dark",
    accent: "spectra",
    density: "comfortable",
    contrast: null,
    motion: null,
    ui: "0.875rem",
    htmlTheme: "dark",
  });
  expect(Object.keys(state.stored)).toHaveLength(0);

  await page.evaluate(() => {
    localStorage.setItem("kasitek-spectra-theme", "neon");
    localStorage.setItem("kasitek-spectra-accent", "blue");
    localStorage.setItem("kasitek-spectra-density", "dense");
    localStorage.setItem("kasitek-spectra-ui-size", "nope");
    localStorage.setItem("kasitek-spectra-contrast", "extreme");
    localStorage.setItem("kasitek-spectra-motion", "slow");
  });
  await page.reload();
  await page.getByRole("heading", { name: "Appearance" }).waitFor();
  state = await readState();
  expect(state).toMatchObject({
    mode: "dark",
    accent: "spectra",
    density: "comfortable",
    contrast: null,
    motion: null,
    ui: "0.875rem",
    htmlTheme: "dark",
  });

  // Public sign-in/landing stay light even after a light console preference.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-spectra-")) localStorage.removeItem(key);
    }
    localStorage.setItem("kasitek-spectra-theme", "light");
  });
  await page.reload();
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
  for (const path of ["/", "/login"]) {
    await page.goto(path);
    await page.locator(path === "/" ? ".evals-landing h1" : ".spectra-auth h1").waitFor();
    const publicSurface = await page.evaluate(() => {
      const provider = document.querySelector<HTMLElement>(".spectra-public-surface");
      const surface = document.querySelector<HTMLElement>(".evals-landing, .spectra-auth");
      return {
        colorScheme: provider ? getComputedStyle(provider).colorScheme : null,
        background: surface ? getComputedStyle(surface).backgroundColor : null,
        htmlSurface: document.documentElement.dataset.surface,
        htmlTheme: document.documentElement.dataset.theme,
      };
    });
    expect(publicSurface).toEqual({
      colorScheme: "light",
      background: "rgb(243, 242, 200)",
      htmlSurface: "public",
      htmlTheme: "light",
    });
  }
  expectNoBrowserErrors(errors, "settings appearance and public isolation");
});

test("real Ory login reaches the managed console and a real paired direct workspace with shared provider tokens", async ({ page }) => {
  const errors = trackBrowserErrors(page);
  await page.setViewportSize({ width: 1360, height: 900 });
  await signIn(page, `design.proof.${Date.now()}@example.com`, "Design Proof Browser", "/overview");
  await page.waitForURL("**/overview");
  await expect(page.locator("h1").first()).toBeVisible();
  await expectNoHorizontalOverflow(page, "managed overview");
  const managed = await page.evaluate(() => {
    const root = [...document.querySelectorAll<HTMLElement>(".kt-design")].find((element) => element.contains(document.querySelector("h1"))) ?? document.querySelector<HTMLElement>(".kt-design");
    if (!root) return null;
    const style = getComputedStyle(root);
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;color:var(--kt-accent);";
    root.appendChild(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return {
      mode: root.dataset.mode,
      accent: root.dataset.accent,
      density: root.dataset.density,
      fontFamily: style.fontFamily,
      colorScheme: style.colorScheme,
      accentColor: accent,
      toastMounts: document.querySelectorAll("[data-sonner-toaster], section[aria-label^='Notifications']").length,
      bodyHasKtDesign: document.body.classList.contains("kt-design"),
    };
  });
  expect(managed, "shared provider root mounted on managed console").not.toBeNull();
  expect(managed!.accent).toBe("spectra");
  expect(managed!.mode).toBe("dark");
  expect(managed!.colorScheme).toBe("dark");
  expect(managed!.accentColor).toBe(DARK_ACCENT);
  expect(managed!.fontFamily).toContain("KTGeist");
  expect(managed!.toastMounts, "shared Toaster mounted").toBeGreaterThanOrEqual(1);
  expect(managed!.bodyHasKtDesign, "console must not use a body.kt-design portal hack").toBe(false);
  await shot(page, "design-proof-real-managed-overview");

  const session = await apiJson<{ workspaces: Array<{ id: string }> }>(page, "/api/session");
  const workspaceId = session.body.workspaces?.[0]?.id;
  expect(workspaceId, "real managed workspace available after Ory sign-in").toBeTruthy();

  const fixture = await startDirectFixture({ workspaceName: "Design proof direct", token: "design-proof-direct-token" });
  try {
    await pairFixture(page, fixture, { name: "Design proof direct", workspaceId: workspaceId! });
    await page.waitForURL("**/direct");
    await expect(page.getByRole("heading", { name: "Design proof direct" }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, "direct workspace");
    const directProvider = await page.evaluate(() => {
      const root = [...document.querySelectorAll<HTMLElement>(".kt-design")].find((element) => element.contains(document.querySelector("h1"))) ?? document.querySelector<HTMLElement>(".kt-design");
      if (!root) return null;
      return {
        mode: root.dataset.mode,
        accent: root.dataset.accent,
        bodyHasKtDesign: document.body.classList.contains("kt-design"),
      };
    });
    expect(directProvider, "shared provider root mounted on direct workspace").not.toBeNull();
    expect(directProvider!.accent).toBe("spectra");
    expect(directProvider!.mode).toBe("dark");
    expect(directProvider!.bodyHasKtDesign).toBe(false);
    await shot(page, "design-proof-real-direct-workspace");
  } finally {
    await fixture.close();
  }

  expectNoBrowserErrors(errors, "real managed/direct design proof");
});
