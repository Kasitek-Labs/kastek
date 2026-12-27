import { expect, type Locator, type Page } from "@playwright/test";

type OptionMatcher = string | RegExp;

type MatcherPayload =
  | { kind: "string"; value: string }
  | { kind: "regex"; source: string; flags: string };

function matcherPayload(option: OptionMatcher): MatcherPayload {
  return typeof option === "string"
    ? { kind: "string", value: option }
    : { kind: "regex", source: option.source, flags: option.flags };
}

async function isNativeSelect(control: Locator) {
  return control.evaluate((node) => node.tagName === "SELECT");
}

async function nativeOptionValue(control: Locator, option: OptionMatcher) {
  const value = await control.evaluate((node, arg) => {
    const select = node as HTMLSelectElement;
    const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
    const matches = (text: string) => {
      const normalized = normalize(text);
      if (arg.kind === "string") return normalized === normalize(arg.value);
      return new RegExp(arg.source, arg.flags).test(normalized);
    };
    const options = Array.from(select.options);
    const byLabel = options.find(
      (entry) => matches(entry.label) || matches(entry.textContent ?? ""),
    );
    if (byLabel) return byLabel.value;
    if (arg.kind === "string") {
      const byValue = options.find((entry) => entry.value === arg.value);
      if (byValue) return byValue.value;
    }
    return null;
  }, matcherPayload(option));
  if (value === null) {
    throw new Error(`No native select option matched ${String(option)}`);
  }
  return value;
}

function optionLocator(page: Page, option: OptionMatcher) {
  return typeof option === "string"
    ? page.getByRole("option", { name: option, exact: true })
    : page.getByRole("option", { name: option });
}

/**
 * Select an option from either a retained native select or a compound Select
 * trigger. The option is always matched against the visible option name.
 */
export async function selectVisibleOption(control: Locator, option: OptionMatcher) {
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  if (await isNativeSelect(control)) {
    const value = await nativeOptionValue(control, option);
    await control.selectOption({ value });
    return;
  }
  await control.click();
  const optionControl = optionLocator(control.page(), option);
  await expect(optionControl.first()).toBeVisible();
  await optionControl.first().click();
}

/** Assert the displayed selected option for either control implementation. */
export async function expectSelectedOption(control: Locator, expected: OptionMatcher) {
  await expect(control).toBeVisible();
  if (await isNativeSelect(control)) {
    const selected = await control.evaluate((node) => {
      const select = node as HTMLSelectElement;
      const option = select.selectedOptions[0] ?? select.options[select.selectedIndex];
      return option ? option.label || option.textContent || "" : "";
    });
    const normalized = selected.replace(/\s+/g, " ").trim();
    if (typeof expected === "string") {
      expect(normalized).toBe(expected.replace(/\s+/g, " ").trim());
    } else {
      expect(normalized).toMatch(expected);
    }
    return;
  }
  await expect(control).toContainText(expected);
}

/** Assert exactly one visible option matches, opening compound controls if needed. */
export async function expectSingleSelectOption(control: Locator, option: OptionMatcher) {
  await expect(control).toBeVisible();
  if (await isNativeSelect(control)) {
    const count = await control.evaluate((node, arg) => {
      const select = node as HTMLSelectElement;
      const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
      const matches = (text: string) => {
        const normalized = normalize(text);
        if (arg.kind === "string") return normalized === normalize(arg.value);
        return new RegExp(arg.source, arg.flags).test(normalized);
      };
      return Array.from(select.options).filter(
        (entry) => matches(entry.label) || matches(entry.textContent ?? ""),
      ).length;
    }, matcherPayload(option));
    expect(count).toBe(1);
    return;
  }
  if ((await control.getAttribute("aria-expanded")) !== "true") {
    await control.click();
  }
  const options = optionLocator(control.page(), option);
  await expect(options).toHaveCount(1);
  await expect(options.first()).toBeVisible();
  await control.page().keyboard.press("Escape");
}
