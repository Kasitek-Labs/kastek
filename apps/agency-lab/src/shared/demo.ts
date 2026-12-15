// Demo profile helpers (Plan 02 §6). A Demo build is the Lab build in
// --mode demo (VITE_KASITEK_DEMO=true via .env.demo): simulation controls
// are hidden, experimental routes redirect away, storage scopes under a
// demo namespace, and a one-click reset restores seeded fixtures.
export const IS_DEMO = import.meta.env.VITE_KASITEK_DEMO === "true";

export const DEMO_SCENARIO_VERSION = "marketing-lab-v1";

export function demoScopeKey(base: string): string {
  return IS_DEMO ? base.replace("kasitek-lab:marketing:", "kasitek-lab:demo:marketing:") : base;
}

export function resetDemoStorage(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:")) localStorage.removeItem(key);
    }
  } catch {
    // Storage unavailable: reload still restores seeded in-memory fixtures.
  }
}

import { resolveAppConfig, type AppConfig, type FeatureId } from "@kasitek-labs/ui/config";

const FEATURE_OVERRIDES_KEY = "kasitek-lab:feature-overrides";

function loadFeatureOverrides(): Partial<Record<FeatureId, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(FEATURE_OVERRIDES_KEY) ?? "{}") as Partial<Record<FeatureId, boolean>>;
  } catch {
    return {};
  }
}

/** Runtime app config for this Demo/Lab instance (Plan 03 Workstream A). */
export const APP_CONFIG: AppConfig = resolveAppConfig(
  IS_DEMO ? "demo" : "lab",
  IS_DEMO ? undefined : loadFeatureOverrides(),
);

export function isFeatureEnabled(id: FeatureId): boolean {
  return APP_CONFIG.features[id] ?? true;
}

export function setFeatureOverride(id: FeatureId, enabled: boolean): void {
  try {
    const overrides = loadFeatureOverrides();
    overrides[id] = enabled;
    localStorage.setItem(FEATURE_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Storage unavailable: toggle applies to this load only via reload fallback.
  }
}
