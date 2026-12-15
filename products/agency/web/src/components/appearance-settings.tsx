import { AppearanceSettings as SharedAppearanceSettings } from "@kasitek-labs/ui/screens/appearance-settings";
import {
  THEME_PRESETS,
  setDensity,
  setInterfacePreference,
  setPalette,
  setTheme,
  useAppearance,
} from "@/lib/appearance";

/**
 * Agency appearance adapter (Plan 03 C6): shared
 * @kasitek-labs/ui AppearanceSettings driven by the Agency appearance
 * store (palette ids map onto the shared accent options).
 */
export function AppearanceSettings({ embedded = false }: { embedded?: boolean }) {
  const prefs = useAppearance();

  return (
    <div className={embedded ? undefined : "rounded-lg border border-border bg-card px-5 py-2 sm:px-6"}>
      {!embedded && <h2 className="pt-3 text-base font-semibold">Appearance</h2>}
      <SharedAppearanceSettings
        theme={prefs.theme}
        accentId={prefs.palette}
        accents={THEME_PRESETS.map((preset) => ({
          id: preset.id,
          name: preset.name,
          swatch: preset.light.accent,
        }))}
        density={prefs.density}
        interfacePreferences={prefs.interface}
        onThemeChange={setTheme}
        onAccentChange={(id) => setPalette(id as (typeof THEME_PRESETS)[number]["id"])}
        onDensityChange={setDensity}
        onInterfaceChange={(key, checked) => setInterfacePreference(key, checked)}
      />
    </div>
  );
}
