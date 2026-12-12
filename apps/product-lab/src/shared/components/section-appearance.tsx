import type { CSSProperties } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { appearanceOptions, useTheme } from "@/shared/theme";
import "./section-appearance.css";

const groups = {
  glass: [
    { title: "Glass", settings: ["glass", "transparency"] },
    { title: "Wallpaper", settings: ["blur", "overlay", "opacity"] },
  ],
  layout: [{ title: "Layout", settings: ["gap", "radius"] }],
} as const;

export function SectionAppearance({ group }: { group: keyof typeof groups }) {
  const { appearance, setAppearance } = useTheme();

  return groups[group].map(({ title, settings }) => (
    <section className="lab-appearance-group" key={title} aria-label={title}>
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="px-2 text-xs text-muted-foreground"
          aria-label={`Reset ${title.toLowerCase()}`}
          disabled={settings.every((key) => appearance[key] === appearanceOptions[key].initial)}
          onClick={() =>
            settings.forEach((key) => setAppearance(key, appearanceOptions[key].initial))
          }
        >
          Reset
        </Button>
      </div>
      {settings.map((key) => {
        const { label, min, max, unit } = appearanceOptions[key];
        const value = appearance[key];
        const progress = ((value - min) / (max - min)) * 100;
        return (
          <label className="lab-appearance-row" key={key}>
            <span>{label}</span>
            <span className="lab-appearance-value" aria-hidden>
              {value}
              {unit}
            </span>
            <input
              className="lab-appearance-range"
              type="range"
              min={min}
              max={max}
              value={value}
              style={{ "--progress": `${progress}%` } as CSSProperties}
              aria-valuetext={`${value}${unit === "px" ? " pixels" : "%"}`}
              onChange={(event) => setAppearance(key, event.target.valueAsNumber)}
            />
          </label>
        );
      })}
    </section>
  ));
}
