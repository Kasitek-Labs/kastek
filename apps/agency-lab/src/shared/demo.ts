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
