import { Button } from "@kasitek-labs/ui/button";
import { appearanceOptions, useTheme } from "@/shared/theme";

const groups = {
  layout: ["gap", "radius"],
  glass: ["glass", "transparency", "blur", "overlay", "opacity"],
} as const;

export function SectionAppearance({ group }: { group: keyof typeof groups }) {
  const { appearance, setAppearance } = useTheme();
  const settings = groups[group];

  return (
    <div className="mt-4 space-y-4 border-t pt-4">
      {settings.map((key) => {
        const { label, min, max, unit } = appearanceOptions[key];
        return (
          <label className="block" key={key}>
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs tabular-nums text-muted-foreground" aria-hidden>
                {appearance[key]}
                {unit}
              </span>
            </span>
            <input
              type="range"
              min={min}
              max={max}
              value={appearance[key]}
              aria-valuetext={`${appearance[key]}${unit === "px" ? " pixels" : "%"}`}
              onChange={(event) => setAppearance(key, event.target.valueAsNumber)}
              className="mt-1 block h-8 w-full cursor-pointer accent-[var(--brand)]"
            />
          </label>
        );
      })}
      <Button
        size="sm"
        variant="outline"
        disabled={settings.every((key) => appearance[key] === appearanceOptions[key].initial)}
        onClick={() =>
          settings.forEach((key) => setAppearance(key, appearanceOptions[key].initial))
        }
      >
        Reset {group}
      </Button>
    </div>
  );
}
