import { Check } from "@/shared/icons";

import { Button } from "@kasitek-labs/ui/button";
import { cn } from "@kasitek-labs/ui/utils";

import { LAB_ACCENTS } from "@/shared/accent-presets";
import { useTheme } from "@/shared/theme";

export function AccentPicker({
  showLabel = true,
  className,
}: {
  showLabel?: boolean;
  className?: string;
}) {
  const { accent, hasCustomAccent, setAccent, resetAccent, accentPreset } =
    useTheme();

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {LAB_ACCENTS.map((preset) => {
        const selected = hasCustomAccent && preset.id === accent;
        return (
          <button
            key={preset.id}
            type="button"
            title={preset.name}
            aria-label={`${preset.name} accent`}
            aria-pressed={selected}
            onClick={() => setAccent(preset.id)}
            className="relative grid size-8 place-items-center rounded-md border border-black/10 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lab-line)] focus-visible:ring-offset-2"
            style={{
              backgroundColor: preset.swatch,
              boxShadow: selected
                ? `0 0 0 2px var(--kt-surface), 0 0 0 4px ${preset.swatch}`
                : undefined,
            }}
          >
            {selected ? (
              <Check
                className="relative size-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]"
                strokeWidth={3.5}
              />
            ) : null}
          </button>
        );
      })}
      {showLabel ? (
        <span className="ml-1 text-xs capitalize text-muted-foreground">
          {hasCustomAccent ? accentPreset.name : "Product default"}
        </span>
      ) : null}
      {showLabel && hasCustomAccent ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Reset accent"
          onClick={resetAccent}
        >
          Reset
        </Button>
      ) : null}
    </div>
  );
}
