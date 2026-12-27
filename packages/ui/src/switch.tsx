import * as React from "react";
import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export interface SwitchProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function Switch({
  checked = false,
  onCheckedChange,
  className,
  onClick,
  ...props
}: SwitchProps) {
  const kit = useDesignPilotKit();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-state={checked ? "checked" : "unchecked"}
      data-slot="switch"
      className={cn(
        kit
          ? "kt-form-switch"
          : "inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent p-0.5 shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50",
        kit ? undefined : checked ? "bg-primary" : "bg-input",
        className,
      )}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        onCheckedChange?.(!checked);
      }}
    >
      <span
        aria-hidden="true"
        data-slot="switch-thumb"
        className={
          kit
            ? "kt-form-switch-thumb"
            : cn(
                "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform",
                checked ? "translate-x-4" : "translate-x-0",
              )
        }
      />
    </button>
  );
}
