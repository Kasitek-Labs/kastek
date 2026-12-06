import { useId, type ReactNode } from "react";
import { AlignJustify, Check, Menu } from "lucide-react";
import { Button } from "@kasitek-labs/ui/button";
import { Switch } from "@kasitek-labs/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  THEME_PRESETS,
  setDensity,
  setPalette,
  setTheme,
  setInterfacePreference,
  useAppearance,
  type ThemeMode,
} from "@/lib/appearance";

const modes = { light: "Light", dark: "Dark", system: "System" } as const;
type PalettePreset = (typeof THEME_PRESETS)[number];
type PaletteColours = PalettePreset["light" | "dark"];

function AppearanceRow({ label, children }: { label: string; children: ReactNode }) {
  const labelId = useId();

  return (
    <div className="grid gap-3 py-5 lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[11rem_minmax(0,1fr)]">
      <span id={labelId} className="text-sm font-semibold lg:pt-2">{label}</span>
      <div role="group" aria-labelledby={labelId} className="min-w-0">
        {children}
      </div>
    </div>
  );
}

function ThemeSample({ colours }: { colours: PaletteColours }) {
  return (
    <span
      className="absolute inset-0 grid grid-cols-[27%_1fr]"
      style={{ backgroundColor: colours.background, color: colours.accent }}
    >
      <span className="flex flex-col gap-1 p-1.5 sm:p-2" style={{ backgroundColor: colours.sidebar }}>
        <span className="size-2 rounded-[2px] bg-current/60" />
        <span className="h-0.5 w-3/4 rounded-full bg-current/25" />
        <span className="h-0.5 w-1/2 rounded-full bg-current/25" />
      </span>
      <span className="flex flex-col gap-1.5 p-2 sm:p-3">
        <span className="h-1 w-2/5 rounded-full bg-current/70" />
        <span className="h-0.5 w-11/12 rounded-full bg-current/25" />
        <span className="h-0.5 w-4/5 rounded-full bg-current/25" />
        <span className="h-0.5 w-11/12 rounded-full bg-current/25" />
      </span>
    </span>
  );
}

function ModePreview({ mode, palette }: { mode: ThemeMode; palette: PalettePreset }) {
  return (
    <span aria-hidden="true" className="relative block aspect-[2/1] w-full overflow-hidden rounded-sm border border-border">
      <ThemeSample colours={mode === "dark" ? palette.dark : palette.light} />
      {mode === "system" && (
        <span className="absolute inset-0 [clip-path:polygon(64%_0,100%_0,100%_100%,43%_100%)]">
          <ThemeSample colours={palette.dark} />
        </span>
      )}
    </span>
  );
}

function PalettePreview({ palette }: { palette: PalettePreset }) {
  return (
    <span aria-hidden="true" className="grid h-6 w-12 shrink-0 grid-cols-2 overflow-hidden rounded-sm border border-border sm:w-16">
      {[palette.light, palette.dark].map((colours) => (
        <span
          key={colours.background}
          className="grid grid-cols-[1fr_1fr_2fr]"
          style={{ backgroundColor: colours.background }}
        >
          <span style={{ backgroundColor: colours.sidebar }} />
          <span />
          <span style={{ backgroundColor: colours.accent }} />
        </span>
      ))}
    </span>
  );
}

export function AppearanceSettings({ embedded = false }: { embedded?: boolean }) {
  const prefs = useAppearance();
  const motionId = useId();
  const palette = THEME_PRESETS.find((preset) => preset.id === prefs.palette) ?? THEME_PRESETS[0];

  return (
    <div className={embedded ? undefined : "rounded-lg border border-border bg-card px-5 py-2 sm:px-6"}>
      {!embedded && <h2 className="pt-3 text-base font-semibold">Appearance</h2>}
      <div className="divide-y divide-border">
        <AppearanceRow label="Mode">
          <div className="grid max-w-xl grid-cols-3 gap-2 sm:gap-3">
            {(Object.keys(modes) as ThemeMode[]).map((mode) => (
              <Button
                key={mode}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={prefs.theme === mode}
                onClick={() => setTheme(mode)}
                className="relative h-auto min-w-0 flex-col gap-2 border-border bg-transparent p-2 text-xs shadow-none aria-pressed:border-ring aria-pressed:ring-1 aria-pressed:ring-ring sm:p-2.5 sm:text-sm"
              >
                <ModePreview mode={mode} palette={palette} />
                {prefs.theme === mode && (
                  <span aria-hidden="true" className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-ring text-background sm:right-1.5 sm:top-1.5 sm:size-5">
                    <Check className="size-3" />
                  </span>
                )}
                {modes[mode]}
              </Button>
            ))}
          </div>
        </AppearanceRow>
        <AppearanceRow label="Theme">
          <div className="grid max-w-xl grid-cols-2 gap-1.5 sm:gap-x-3 lg:grid-cols-3">
            {THEME_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={prefs.palette === preset.id}
                onClick={() => setPalette(preset.id)}
                className="h-11 min-w-0 justify-start gap-1.5 px-1.5 text-xs font-normal aria-pressed:bg-accent aria-pressed:font-medium sm:gap-2 sm:px-2 sm:text-sm"
              >
                <PalettePreview palette={preset} />
                <span className="min-w-0 truncate">{preset.name}</span>
                {prefs.palette === preset.id && (
                  <Check aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-ring" />
                )}
              </Button>
            ))}
          </div>
        </AppearanceRow>
        <AppearanceRow label="Density">
          <ToggleGroup
            type="single"
            aria-label="Interface density"
            value={prefs.density}
            onValueChange={(value) => {
              if (value === "comfortable" || value === "compact") setDensity(value);
            }}
            className="inline-flex max-w-full justify-start gap-0 divide-x divide-border rounded-md border border-input"
          >
            <ToggleGroupItem value="comfortable" className="h-10 rounded-none rounded-l-md px-2 text-xs sm:px-3 sm:text-sm">
              <Menu aria-hidden="true" />
              Comfortable
            </ToggleGroupItem>
            <ToggleGroupItem value="compact" className="h-10 rounded-none rounded-r-md px-2 text-xs sm:px-3 sm:text-sm">
              <AlignJustify aria-hidden="true" />
              Compact
            </ToggleGroupItem>
          </ToggleGroup>
        </AppearanceRow>
        <div className="grid grid-cols-[1fr_auto] items-center gap-3 py-5 lg:grid-cols-[9rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[11rem_minmax(0,1fr)]">
          <label htmlFor={motionId} className="text-sm font-semibold">Reduce motion</label>
          <Switch
            id={motionId}
            checked={prefs.interface.reduceMotion}
            onCheckedChange={(checked) => setInterfacePreference("reduceMotion", checked)}
            className="justify-self-start"
          />
        </div>
      </div>
    </div>
  );
}
