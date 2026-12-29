import test from "node:test";
import assert from "node:assert/strict";

import {
  DASHBOARD_APPEARANCE_STORAGE_KEYS,
  migrateLegacyDashboardAppearance,
} from "../src/shared/theme";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const storage: Storage = {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
  return { storage, map };
}

function createMockRoot() {
  const dataset: Record<string, string | undefined> = { labAccent: "amber" };
  const attributes = new Set<string>(["data-reduce-motion"]);
  const props = new Map<string, string>([
    ["--lab-accent-override", "#fbbf24"],
    ["--lab-accent-soft-override", "rgba(251,191,36,0.16)"],
    ["--lab-glass-strength", "45"],
    ["--lab-page-transparency", "20"],
    ["--lab-section-gap", "16px"],
    ["--lab-section-radius", "14px"],
    ["--keep-me", "ok"],
  ]);

  const root = {
    dataset,
    removeAttribute(name: string) {
      attributes.delete(name);
    },
    style: {
      removeProperty(name: string) {
        props.delete(name);
        return "";
      },
    },
  } as unknown as HTMLElement;

  return { root, dataset, attributes, props };
}

test("migrateLegacyDashboardAppearance migrates theme and motion, removes retired keys, and clears DOM overrides", () => {
  const { storage, map } = createMemoryStorage({
    "kasitek-lab-theme": "dark",
    "kasitek-lab-reduce-motion": "1",
    "kasitek-lab-accent": "amber",
    "kasitek-lab-glass": "45",
    "kasitek-lab-page-transparency": "20",
    "kasitek-lab-gap": "16",
    "kasitek-lab-radius": "14",
    "unrelated-key": "keep",
  });
  const { root, dataset, attributes, props } = createMockRoot();

  migrateLegacyDashboardAppearance(storage, root);

  assert.equal(map.get(DASHBOARD_APPEARANCE_STORAGE_KEYS.theme), "dark");
  assert.equal(map.get(DASHBOARD_APPEARANCE_STORAGE_KEYS.motion), "reduce");
  assert.equal(map.get("unrelated-key"), "keep");

  for (const retiredKey of [
    "kasitek-lab-theme",
    "kasitek-lab-reduce-motion",
    "kasitek-lab-accent",
    "kasitek-lab-glass",
    "kasitek-lab-page-transparency",
    "kasitek-lab-gap",
    "kasitek-lab-radius",
  ]) {
    assert.equal(map.has(retiredKey), false, `expected ${retiredKey} to be removed`);
  }

  assert.equal("labAccent" in dataset, false);
  assert.equal(attributes.has("data-reduce-motion"), false);
  for (const prop of [
    "--lab-accent-override",
    "--lab-accent-soft-override",
    "--lab-glass-strength",
    "--lab-page-transparency",
    "--lab-section-gap",
    "--lab-section-radius",
  ]) {
    assert.equal(props.has(prop), false, `expected ${prop} to be removed`);
  }
  assert.equal(props.get("--keep-me"), "ok");
});

test("migrateLegacyDashboardAppearance does not overwrite existing shared keys and ignores invalid legacy values", () => {
  const { storage, map } = createMemoryStorage({
    [DASHBOARD_APPEARANCE_STORAGE_KEYS.theme]: "light",
    "kasitek-lab-theme": "dark",
    "kasitek-lab-reduce-motion": "0",
    "kasitek-lab-accent": "emerald",
  });
  const { root } = createMockRoot();

  migrateLegacyDashboardAppearance(storage, root);

  assert.equal(map.get(DASHBOARD_APPEARANCE_STORAGE_KEYS.theme), "light");
  assert.equal(map.get(DASHBOARD_APPEARANCE_STORAGE_KEYS.motion), "system");
  assert.equal(map.has("kasitek-lab-theme"), false);
  assert.equal(map.has("kasitek-lab-reduce-motion"), false);
  assert.equal(map.has("kasitek-lab-accent"), false);

  const invalid = createMemoryStorage({
    "kasitek-lab-theme": "sepia",
    "kasitek-lab-reduce-motion": "maybe",
  });
  migrateLegacyDashboardAppearance(invalid.storage, null);
  assert.equal(invalid.map.has(DASHBOARD_APPEARANCE_STORAGE_KEYS.theme), false);
  assert.equal(invalid.map.has(DASHBOARD_APPEARANCE_STORAGE_KEYS.motion), false);
  assert.equal(invalid.map.has("kasitek-lab-theme"), false);
  assert.equal(invalid.map.has("kasitek-lab-reduce-motion"), false);
});
