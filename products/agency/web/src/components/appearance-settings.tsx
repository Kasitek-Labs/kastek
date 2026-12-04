import { useId, type ReactNode } from "react";
import { AlignJustify, Check, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ACCENTS,
  setAccent,
  setDensity,
  setTheme,
  setInterfacePreference,
  useAppearance,
  type ThemeMode,
} from "@/lib/appearance";
import { cn } from "@/lib/utils";

const themes = { light: "Light", dark: "Dark", system: "System" } as const;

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

function ThemeSample({ dark }: { dark: boolean }) {
  return (
    <span className={cn(
      "absolute inset-0 grid grid-cols-[27%_1fr]",
      dark ? "bg-[#222326] text-white" : "bg-white text-black",
    )}>
      <span className="flex flex-col gap-1 bg-current/5 p-1.5 sm:p-2">
        <span className="size-2 rounded-[2px] bg-current/30" />
        <span className="h-0.5 w-3/4 rounded-full bg-current/15" />
        <span className="h-0.5 w-1/2 rounded-full bg-current/15" />
      </span>
      <span className="flex flex-col gap-1.5 p-2 sm:p-3">
        <span className="h-1 w-2/5 rounded-full bg-current/25" />
        <span className="h-0.5 w-11/12 rounded-full bg-current/15" />
        <span className="h-0.5 w-4/5 rounded-full bg-current/15" />
        <span className="h-0.5 w-11/12 rounded-full bg-current/15" />
      </span>
    </span>
  );
}

function ThemePreview({ theme }: { theme: ThemeMode }) {
  return (
    <span aria-hidden="true" className="relative block aspect-[2/1] w-full overflow-hidden rounded-sm border border-border">
      <ThemeSample dark={theme === "dark"} />
      {theme === "system" && (
        <span className="absolute inset-0 [clip-path:polygon(64%_0,100%_0,100%_100%,43%_100%)]">
          <ThemeSample dark />
        </span>
      )}
    </span>
  );
}

export function AppearanceSettings({ embedded = false }: { embedded?: boolean }) {
  const prefs = useAppearance();
  const motionId = useId();

  return (
    <div className={embedded ? undefined : "rounded-lg border border-border bg-card px-5 py-2 sm:px-6"}>
      {!embedded && <h2 className="pt-3 text-base font-semibold">Appearance</h2>}
      <div className="divide-y divide-border">
        <AppearanceRow label="Theme">
          <div className="grid max-w-xl grid-cols-3 gap-2 sm:gap-3">
            {(Object.keys(themes) as ThemeMode[]).map((theme) => (
              <Button
                key={theme}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={prefs.theme === theme}
                onClick={() => setTheme(theme)}
                className="relative h-auto min-w-0 flex-col gap-2 border-border bg-transparent p-2 text-xs shadow-none aria-pressed:border-ring aria-pressed:ring-1 aria-pressed:ring-ring sm:p-2.5 sm:text-sm"
              >
                <ThemePreview theme={theme} />
                {prefs.theme === theme && (
                  <span aria-hidden="true" className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-ring text-background sm:right-1.5 sm:top-1.5 sm:size-5">
                    <Check className="size-3" />
                  </span>
                )}
                {themes[theme]}
              </Button>
            ))}
          </div>
        </AppearanceRow>
        <AppearanceRow label="Accent colour">
          <div className="flex flex-wrap gap-x-2 gap-y-1 sm:gap-x-3">
            {ACCENTS.map((accent) => (
              <Button
                key={accent.id}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={prefs.accent === accent.id}
                onClick={() => setAccent(accent.id)}
                className="group h-auto min-w-12 flex-col gap-2 px-1 py-2 text-xs hover:bg-transparent sm:min-w-16 sm:text-sm"
              >
                <span
                  aria-hidden="true"
                  className="size-7 rounded-full ring-offset-2 ring-offset-background group-hover:ring-1 group-hover:ring-muted-foreground group-aria-pressed:ring-2 group-aria-pressed:ring-ring sm:size-8"
                  style={{ backgroundColor: accent.swatch }}
                />
                {accent.name}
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
