import { expect, test } from "@playwright/test";

test("landing and sign-in use the approved Geist Evals typography", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto("/");
  await page.locator(".evals-landing h1").waitFor();
  const landing = await page.evaluate(async () => {
    await document.fonts.ready;
    const h1 = document.querySelector<HTMLElement>(".evals-landing h1")!;
    const sheet = document.querySelector<HTMLElement>(".evals-landing .sheet")!;
    const style = getComputedStyle(h1);
    const sheetStyle = getComputedStyle(sheet);
    return {
      loaded: [...document.fonts]
        .filter((face) => face.family.replace(/["']/g, "") === "Geist Evals")
        .map((face) => ({ status: face.status, weight: face.weight })),
      check: document.fonts.check('515 100px "Geist Evals"'),
      family: style.fontFamily,
      weight: style.fontWeight,
      size: style.fontSize,
      letterSpacing: style.letterSpacing,
      sheetFamily: sheetStyle.fontFamily,
      sheetBackground: sheetStyle.backgroundColor,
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

  await page.goto("/login");
  await page.locator(".spectra-auth h1").waitFor();
  const auth = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.querySelector<HTMLElement>(".spectra-auth")!;
    const h1 = root.querySelector<HTMLElement>("h1")!;
    const card = root.querySelector<HTMLElement>(".spectra-auth-card")!;
    const style = getComputedStyle(h1);
    const rootStyle = getComputedStyle(root);
    return {
      check: document.fonts.check('515 52px "Geist Evals"'),
      rootFamily: rootStyle.fontFamily,
      rootBackground: rootStyle.backgroundColor,
      family: style.fontFamily,
      weight: style.fontWeight,
      size: style.fontSize,
      letterSpacing: style.letterSpacing,
      cardBackground: getComputedStyle(card).backgroundColor,
    };
  });
  expect(auth.check).toBe(true);
  expect(auth.rootFamily).toContain("Geist Evals");
  expect(auth.family).toContain("Geist Evals");
  expect(auth.rootBackground).toBe("rgb(243, 242, 200)");
  expect(auth.weight).toBe("515");
  expect(auth.size).toBe("52px");
  expect(auth.letterSpacing).not.toBe("normal");
  expect(auth.cardBackground).toBe("rgb(248, 247, 216)");
});
