import { expect, type Locator, type Page } from "@playwright/test";

type Scope = Page | Locator;

function pageOf(scope: Scope): Page {
  return typeof (scope as Page).goto === "function"
    ? (scope as Page)
    : (scope as Locator).page();
}

function exactFor(label: string | RegExp): boolean {
  return typeof label === "string";
}

export type OptionTarget =
  | string
  | RegExp
  | { label?: string | RegExp; name?: string | RegExp; exact?: boolean };

function optionName(option: OptionTarget): string | RegExp {
  if (typeof option === "string" || option instanceof RegExp) return option;
  const value = option.label ?? option.name;
  if (value === undefined) throw new Error("Option target needs label or name");
  return value;
}

/**
 * Open a shared Radix Select trigger by its accessible label and choose the
 * option by visible label/name. Replaces native selectOption() assertions
 * without weakening the selected-state checks.
 */
export async function selectSharedOption(
  scope: Scope,
  label: string | RegExp,
  option: OptionTarget,
): Promise<void> {
  const trigger = scope.getByRole("combobox", { name: label, exact: exactFor(label) }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const page = pageOf(scope);
  const name = optionName(option);
  const exact =
    typeof option === "object" && !(option instanceof RegExp) && option.exact !== undefined
      ? option.exact
      : typeof name === "string" && !/[.*+?()[\]{}|]/.test(name)
        ? false
        : undefined;
  const item = page.getByRole("option", { name, ...(exact !== undefined ? { exact } : {}) }).first();
  await expect(item).toBeVisible();
  await item.click();
}

/** Read the option labels exposed by an open shared Select (then close it). */
export async function readSharedOptions(
  scope: Scope,
  label: string | RegExp,
): Promise<string[]> {
  const trigger = scope.getByRole("combobox", { name: label, exact: exactFor(label) }).first();
  await trigger.click();
  const page = pageOf(scope);
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const labels = await options.allInnerTexts();
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  return labels.map((text) => text.trim());
}

/** Toggle an option in a shared MultiSelect by its accessible label. */
export async function toggleSharedMultiOption(
  scope: Scope,
  label: string | RegExp,
  option: string | RegExp,
): Promise<void> {
  const trigger = scope.getByRole("combobox", { name: label, exact: exactFor(label) }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const page = pageOf(scope);
  const item = page.getByRole("option", { name: option }).first();
  await expect(item).toBeVisible();
  const selected = (await item.getAttribute("aria-selected")) === "true";
  if (!selected) await item.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: option })).toHaveCount(0);
}

/** Select a single option in a shared MultiSelect, replacing prior choices. */
export async function selectSharedMultiOption(
  scope: Scope,
  label: string | RegExp,
  option: string | RegExp,
): Promise<void> {
  const trigger = scope.getByRole("combobox", { name: label, exact: exactFor(label) }).first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  const page = pageOf(scope);
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const count = await options.count();
  for (let index = 0; index < count; index += 1) {
    const item = options.nth(index);
    if ((await item.getAttribute("aria-selected")) === "true") {
      await item.click();
    }
  }
  const target = page.getByRole("option", { name: option }).first();
  await expect(target).toBeVisible();
  await target.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: option })).toHaveCount(0);
}
