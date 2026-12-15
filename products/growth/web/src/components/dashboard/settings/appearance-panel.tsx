import { ACCENTS } from "@kasitek-labs/ui/appearance";
import { AppearanceSettings } from "@kasitek-labs/ui/screens/appearance-settings";
import {
  setAccent,
  setDensity,
  setInterfacePreference,
  setTheme,
  useAppearance,
} from "@/lib/appearance";

/**
 * Production appearance adapter (Plan 03 C6): shared
 * @kasitek-labs/ui AppearanceSettings driven by the real appearance
 * store/persistence. Replaces the former per-app panel render.
 */
export function AppearancePanel() {
  const preferences = useAppearance();

  return (
    <AppearanceSettings
      theme={preferences.theme}
      accentId={preferences.accent}
      accents={ACCENTS.map((accent) => ({ id: accent.id, name: accent.name, swatch: accent.swatch }))}
      density={preferences.density}
      interfacePreferences={preferences.interface}
      onThemeChange={setTheme}
      onAccentChange={(id) => setAccent(id as (typeof ACCENTS)[number]["id"])}
      onDensityChange={setDensity}
      onInterfaceChange={(key, checked) => setInterfacePreference(key, checked)}
    />
  );
}
