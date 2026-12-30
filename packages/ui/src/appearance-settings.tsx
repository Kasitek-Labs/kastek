"use client";

import * as React from "react";
import type { Appearance as DesignAppearance } from "@kasitek/design";

import {
  DEFAULT_SHARED_APPEARANCE,
  normalizeSharedAppearance,
  type SharedDesignAccent,
  type SharedDesignAppearance,
  type SharedDesignContrast,
  type SharedDesignDensity,
  type SharedDesignMotion,
  type SharedDesignTheme,
} from "./design-appearance.js";
import { useDesignKit, useSharedDesignContext } from "./pilot-kit.js";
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

function toDesignAppearance(value: SharedDesignAppearance): DesignAppearance {
  return {
    mode: value.theme,
    accent: value.accent,
    density: value.density,
    uiSize: value.uiSize,
    contentSize: value.contentSize,
    codeSize: value.codeSize,
    contrast: value.contrast,
    motion: value.motion,
  };
}

/**
 * Shared appearance controls delegated directly to @kasitek/design's
 * AppearanceSettings and wired to SharedDesignProvider storage/context by
 * default. Preserves resetAppearance() storage cleanup when uncontrolled.
 */
export function AppearanceSettings({
  value,
  onChange,
  resetTo,
  showReset = true,
  resetLabel = "Reset to defaults",
  className,
}: AppearanceSettingsProps) {
  const kit = useDesignKit();
  const shared = useSharedDesignContext();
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

  function handleDesignChange(next: DesignAppearance) {
    emit(
      normalizeSharedAppearance(
        {
          ...current,
          ...next,
          theme: next.mode,
        },
        current,
      ),
    );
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

  const resetTarget = toDesignAppearance(
    normalizeSharedAppearance(
      {
        ...DEFAULT_SHARED_APPEARANCE,
        ...base,
        ...(resetTo ?? {}),
      },
      base,
    ),
  );

  return (
    <div
      data-slot="appearance-settings"
      className={cn("kt-preferences", className)}
    >
      <kit.AppearanceSettings
        value={toDesignAppearance(current)}
        onChange={handleDesignChange}
        resetTo={resetTarget}
        showReset={false}
      />
      {showReset ? (
        <div className="kt-pref-footer">
          <kit.Button type="button" size="sm" onClick={reset}>
            {resetLabel}
          </kit.Button>
        </div>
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
