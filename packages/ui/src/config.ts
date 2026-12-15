import { FEATURE_REGISTRY, type FeatureId } from "./features.js";

export type { FeatureId } from "./features.js";

/**
 * Runtime app configuration (Plan 03 Workstream A).
 *
 * Each app creates one config at its entry point and injects it into the
 * shared UI. Demo and Real resolve the same feature registry differently:
 * - lab:   every feature visible (experiments included)
 * - demo:  experimental features hidden (client-facing demo profile)
 * - real:  only integrated/stable features enabled
 * Per-feature overrides (Demo LabPanel toggles) layer on top in Lab mode.
 */

export type AppProfile = "lab" | "demo" | "real";

export type AppConfig = {
  profile: AppProfile;
  features: Record<FeatureId, boolean>;
};

export function resolveAppConfig(
  profile: AppProfile,
  overrides?: Partial<Record<FeatureId, boolean>>,
): AppConfig {
  const features = {} as Record<FeatureId, boolean>;
  for (const id of Object.keys(FEATURE_REGISTRY) as FeatureId[]) {
    const state = FEATURE_REGISTRY[id].state;
    features[id] =
      profile === "lab"
        ? true
        : profile === "demo"
          ? state !== "experimental"
          : state === "integrated" || state === "stable";
  }
  return { profile, features: { ...features, ...overrides } };
}

export function isFeatureEnabled(config: AppConfig, id: FeatureId): boolean {
  return config.features[id] ?? true;
}
