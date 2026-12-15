import {
  CheckIcon,
  MoonIcon,
  SunIcon,
} from "../shell/icons.js";
import type { Density, InterfacePreferences, ThemeMode } from "../appearance.js";
import { Switch } from "../switch.js";
import { cn } from "../utils.js";

/**
 * Shared Appearance settings section (Plan 03 C6).
 * One appearance panel for Lab, production Growth, and Agency: theme
 * mode, accent color, density, and interface preferences, driven
 * entirely by adapter-supplied options and values (per-app persistence
 * and accent catalogs stay in the adapters). Lab-only glass/layout
 * slider groups plug in through `children`.
 */

export type AppearanceAccentOption = { id: string; name: string; swatch: string };

export type AppearanceSettingsProps = {
  theme: ThemeMode;
  accentId: string;
  accents: AppearanceAccentOption[];
  density: Density;
  interfacePreferences: InterfacePreferences;
  onThemeChange: (mode: ThemeMode) => void;
  onAccentChange: (id: string) => void;
  onDensityChange: (density: Density) => void;
  onInterfaceChange: (key: keyof InterfacePreferences, checked: boolean) => void;
  showDensity?: boolean;
  showInterface?: boolean;
  children?: React.ReactNode;
};

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const INTERFACE_SWITCHES: { key: keyof InterfacePreferences; title: string; description: string }[] = [
  { key: "reduceMotion", title: "Reduce motion", description: "Limit animations." },
  { key: "liveIndicators", title: "Show live indicators", description: "Show real-time activity." },
  { key: "weekStartsMonday", title: "Week starts on Monday", description: "For calendars and weekly reports." },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="lab-section space-y-3 p-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function AppearanceSettings({
  theme,
  accentId,
  accents,
  density,
  interfacePreferences,
  onThemeChange,
  onAccentChange,
  onDensityChange,
  onInterfaceChange,
  showDensity = true,
  showInterface = true,
  children,
}: AppearanceSettingsProps) {
  const selectedAccent = accents.find((accent) => accent.id === accentId);

  return (
    <div className="space-y-4">
      <Section title="Theme">
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3" role="group" aria-label="Theme">
          {MODES.map((mode) => {
            const selected = theme === mode.id;
            const Icon = mode.id === "dark" ? MoonIcon : SunIcon;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onThemeChange(mode.id)}
                className={cn(
                  "flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                  selected
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-foreground hover:bg-secondary/60",
                )}
              >
                <Icon className="size-4 shrink-0" />
                {mode.label}
                {selected ? <CheckIcon className="ml-auto size-4 shrink-0" /> : null}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Accent color">
        <div className="flex flex-wrap items-center gap-3">
          {accents.map((accent) => {
            const selected = accent.id === accentId;
            return (
              <button
                key={accent.id}
                type="button"
                title={accent.name}
                aria-label={`${accent.name} accent`}
                aria-pressed={selected}
                onClick={() => onAccentChange(accent.id)}
                className="relative grid size-8 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                style={{ backgroundColor: accent.swatch }}
              >
                {selected ? (
                  <>
                    <span
                      className="absolute -inset-1 rounded-lg border-2"
                      style={{ borderColor: accent.swatch }}
                    />
                    <CheckIcon className="size-3.5 text-white drop-shadow" strokeWidth={3.5} />
                  </>
                ) : null}
              </button>
            );
          })}
          {selectedAccent ? (
            <span className="text-xs text-muted-foreground">{selectedAccent.name}</span>
          ) : null}
        </div>
      </Section>

      {showDensity ? (
        <Section title="Density">
          <div className="w-fit rounded-md bg-secondary p-0.5" role="group" aria-label="Density">
            {(["comfortable", "compact"] as const).map((option) => {
              const active = density === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDensityChange(option)}
                  className={cn(
                    "rounded-sm px-3.5 py-1.5 text-xs font-medium capitalize transition-colors",
                    active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              );
            })}
          </div>
        </Section>
      ) : null}

      {showInterface ? (
        <Section title="Interface">
          <div className="divide-y divide-border">
            {INTERFACE_SWITCHES.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div>
                  <div className="text-[13px] font-medium text-foreground">{item.title}</div>
                  <div className="text-xs text-muted-foreground">{item.description}</div>
                </div>
                <Switch
                  checked={interfacePreferences[item.key]}
                  onCheckedChange={(value) => onInterfaceChange(item.key, value === true)}
                  aria-label={item.title}
                />
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {children}
    </div>
  );
}
