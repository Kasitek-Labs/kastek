"use client";

import * as React from "react";

import { Button } from "./button.js";
import {
  DEFAULT_SHARED_APPEARANCE,
  SHARED_DESIGN_ACCENTS,
  SHARED_DESIGN_SIZE_MAX,
  SHARED_DESIGN_SIZE_MIN,
  normalizeSharedAppearance,
  type SharedDesignAccent,
  type SharedDesignAppearance,
  type SharedDesignContrast,
  type SharedDesignDensity,
  type SharedDesignMotion,
  type SharedDesignTheme,
} from "./design-appearance.js";
import { useSharedDesignContext } from "./pilot-kit.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select.js";
import { cn } from "./utils.js";

export interface AppearanceSettingsProps {
  /** Controlled appearance; defaults to the active SharedDesignProvider state. */
  value?: Partial<SharedDesignAppearance>;
  onChange?: (value: SharedDesignAppearance) => void;
  /** Reset target; defaults to the provider defaults or shared defaults. */
  resetTo?: Partial<SharedDesignAppearance>;
  /** Hide the reset button when the host renders its own footer. */
  showReset?: boolean;
  resetLabel?: React.ReactNode;
  className?: string;
}

type ChoiceKey = "theme" | "accent" | "density" | "contrast" | "motion";
type SizeKey = "uiSize" | "contentSize" | "codeSize";

const SIZE_ROWS: readonly [SizeKey, string, string][] = [
  ["uiSize", "Interface", "interface"],
  ["contentSize", "Content", "content"],
  ["codeSize", "Code", "code"],
];

const CHOICES: readonly {
  key: ChoiceKey;
  label: string;
  options: readonly { value: string; label: string }[];
}[] = [
  {
    key: "theme",
    label: "Colour mode",
    options: [
      { value: "system", label: "System" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
  },
  {
    key: "accent",
    label: "Accent",
    options: SHARED_DESIGN_ACCENTS.map((accent) => ({
      value: accent,
      label: accent[0].toUpperCase() + accent.slice(1),
    })),
  },
  {
    key: "density",
    label: "Density",
    options: [
      { value: "comfortable", label: "Comfortable" },
      { value: "compact", label: "Compact" },
    ],
  },
  {
    key: "contrast",
    label: "Contrast",
    options: [
      { value: "system", label: "System" },
      { value: "normal", label: "Normal" },
      { value: "high", label: "High" },
    ],
  },
  {
    key: "motion",
    label: "Motion",
    options: [
      { value: "system", label: "System" },
      { value: "reduce", label: "Reduced" },
    ],
  },
];

/**
 * Shared appearance controls wired to SharedDesignProvider storage/context by
 * default. Uses the shared Radix Select adapter instead of the upstream native
 * floating select so it stays inside the single Radix overlay stack.
 */
export function AppearanceSettings({
  value,
  onChange,
  resetTo,
  showReset = true,
  resetLabel = "Reset to defaults",
  className,
}: AppearanceSettingsProps) {
  const shared = useSharedDesignContext();
  const id = React.useId();
  const [internal, setInternal] = React.useState<SharedDesignAppearance>(() =>
    normalizeSharedAppearance({
      ...DEFAULT_SHARED_APPEARANCE,
      ...(value ?? {}),
    }),
  );

  const controlled = value !== undefined;
  const base = shared?.defaults ?? DEFAULT_SHARED_APPEARANCE;
  const current: SharedDesignAppearance = controlled
    ? normalizeSharedAppearance(
        {
          ...base,
          ...value,
        },
        base,
      )
    : shared
      ? shared.appearance
      : internal;

  const emit = React.useCallback(
    (next: SharedDesignAppearance) => {
      const normalized = normalizeSharedAppearance(next, base);
      if (!controlled) {
        if (shared) {
          shared.setAppearance(normalized);
        } else {
          setInternal(normalized);
        }
      }
      onChange?.(normalized);
    },
    [base, controlled, onChange, shared],
  );

  function stepSize(key: SizeKey, delta: -1 | 1) {
    const raw = Number.isFinite(current[key]) ? current[key] : base[key];
    const next = Math.min(
      SHARED_DESIGN_SIZE_MAX,
      Math.max(SHARED_DESIGN_SIZE_MIN, raw + delta),
    );
    if (next !== current[key]) {
      emit({ ...current, [key]: next });
    }
  }

  function reset() {
    if (!controlled && shared && resetTo === undefined) {
      shared.resetAppearance();
      onChange?.(normalizeSharedAppearance(base, DEFAULT_SHARED_APPEARANCE));
      return;
    }
    emit(
      normalizeSharedAppearance(
        {
          ...DEFAULT_SHARED_APPEARANCE,
          ...base,
          ...(resetTo ?? {}),
        },
        base,
      ),
    );
  }

  return (
    <div
      data-slot="appearance-settings"
      className={cn("kt-preferences", className)}
    >
      {CHOICES.map((choice) => {
        const labelId = `${id}-${choice.key}-label`;
        const currentValue = current[choice.key] ?? DEFAULT_SHARED_APPEARANCE[choice.key];
        return (
          <div className="kt-preference" key={choice.key} role="group" aria-labelledby={labelId}>
            <span id={labelId}>{choice.label}</span>
            <Select
              value={currentValue}
              onValueChange={(next) =>
                emit(
                  normalizeSharedAppearance(
                    {
                      ...current,
                      [choice.key]: next,
                    },
                    current,
                  ) as SharedDesignAppearance,
                )
              }
            >
              <SelectTrigger
                aria-labelledby={labelId}
                className="kt-preference-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {choice.options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
      <fieldset>
        <legend>Text size</legend>
        {SIZE_ROWS.map(([key, label, lowerLabel]) => {
          const labelId = `${id}-${key}-label`;
          const size = current[key];
          return (
            <div
              className="kt-preference"
              key={key}
              role="group"
              aria-labelledby={labelId}
            >
              <span id={labelId}>{label}</span>
              <div className="kt-stepper">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={size <= SHARED_DESIGN_SIZE_MIN}
                  aria-label={`Decrease ${lowerLabel} size`}
                  onClick={() => stepSize(key, -1)}
                >
                  −
                </Button>
                <output
                  id={`${id}-${key}-value`}
                  aria-labelledby={labelId}
                >
                  {size} px
                </output>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={size >= SHARED_DESIGN_SIZE_MAX}
                  aria-label={`Increase ${lowerLabel} size`}
                  onClick={() => stepSize(key, 1)}
                >
                  +
                </Button>
              </div>
            </div>
          );
        })}
      </fieldset>
      {showReset ? (
        <Button type="button" size="sm" onClick={reset}>
          {resetLabel}
        </Button>
      ) : null}
    </div>
  );
}

// Re-export the choice types so consumers can type handlers without importing
// the runtime-free appearance helper module directly.
export type {
  SharedDesignAccent,
  SharedDesignAppearance,
  SharedDesignContrast,
  SharedDesignDensity,
  SharedDesignMotion,
  SharedDesignTheme,
};
