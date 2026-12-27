"use client";

import * as React from "react";

import { Button } from "../button.js";
import { Checkbox } from "../checkbox.js";
import { SearchField } from "../fields.js";
import { Label } from "../label.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";

/**
 * Content Studio control adapters.
 *
 * These helpers route the bespoke Content Studio controls through the shared
 * UI adapters so Content Studio uses the same canonical components and
 * semantics as the rest of the design system.
 */

export type ContentSearchFieldProps = {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  wrapperClassName?: string;
  inputClassName?: string;
  disabled?: boolean;
  loading?: boolean;
};

export function ContentSearchField({
  value,
  onChange,
  ariaLabel,
  placeholder,
  wrapperClassName,
  inputClassName,
  disabled,
  loading,
}: ContentSearchFieldProps) {
  return (
    <div className={wrapperClassName}>
      <SearchField
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(next) => onChange(next)}
        className={inputClassName}
        disabled={disabled}
        loading={loading}
      />
    </div>
  );
}

export type ContentSelectOption = {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
};

export type ContentSelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly ContentSelectOption[];
  ariaLabel?: string;
  ariaLabelledBy?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  triggerClassName?: string;
  size?: "sm" | "md";
};

/** Thin options wrapper over the shared Radix Select adapter. */
export function ContentSelect({
  value,
  onValueChange,
  options,
  ariaLabel,
  ariaLabelledBy,
  placeholder,
  disabled,
  id,
  triggerClassName,
  size,
}: ContentSelectProps) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={triggerClassName}
        size={size === "sm" ? "sm" : "default"}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type ContentCheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  labelClassName?: string;
  inputClassName?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
};

/** Shared Checkbox adapter inside the shared Label. */
export function ContentCheckbox({
  checked,
  onChange,
  label,
  labelClassName,
  inputClassName,
  disabled,
  id,
  name,
}: ContentCheckboxProps) {
  return (
    <Label className={labelClassName}>
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
        id={id}
        name={name}
        className={inputClassName}
      />
      {label}
    </Label>
  );
}

export type ContentLabelProps = React.ComponentProps<typeof Label>;

/** Shared Label adapter. */
export function ContentLabel({ className, children, ...props }: ContentLabelProps) {
  return (
    <Label className={className} {...props}>
      {children}
    </Label>
  );
}

export type ContentButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "type"
> & {
  type?: "button" | "submit" | "reset";
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
};

const contentButtonVariants = {
  primary: "default",
  secondary: "secondary",
  ghost: "ghost",
  danger: "destructive",
} as const;

const contentButtonSizes = {
  sm: "sm",
  md: "default",
  lg: "lg",
} as const;

/** Shared Button adapter with Content Studio variant and size names. */
export function ContentButton({
  className,
  type = "button",
  variant = "ghost",
  size = "md",
  loading = false,
  children,
  disabled,
  ...props
}: ContentButtonProps) {
  return (
    <Button
      {...props}
      type={type}
      className={className}
      variant={contentButtonVariants[variant]}
      size={contentButtonSizes[size]}
      loading={loading}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

export type ContentSegmentedOption<T extends string = string> = {
  value: T;
  label?: React.ReactNode;
  ariaLabel?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
};

export type ContentSegmentedControlProps<T extends string = string> = {
  options: readonly ContentSegmentedOption<T>[];
  label?: string;
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  size?: "sm" | "md";
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
};

/**
 * Canonical single-choice segmented control with radiogroup semantics and
 * roving focus. Matches the design kit's SegmentedControl contract without
 * branching on provider availability.
 */
export function ContentSegmentedControl<T extends string = string>({
  options,
  label,
  value,
  defaultValue,
  onChange,
  size = "md",
  fullWidth = false,
  disabled = false,
  className,
}: ContentSegmentedControlProps<T>) {
  const firstEnabled = options.find((option) => !option.disabled)?.value;
  const [internal, setInternal] = React.useState<T | undefined>(
    () => defaultValue ?? firstEnabled,
  );
  const current = value !== undefined ? value : internal;
  const selected =
    options.find((option) => option.value === current && !option.disabled)?.value ??
    firstEnabled;
  const buttons = React.useRef<Record<string, HTMLButtonElement | null>>({});

  function select(next: T, optionDisabled?: boolean) {
    if (disabled || optionDisabled) return;
    if (next !== selected) {
      if (value === undefined) setInternal(next);
      onChange?.(next);
    }
  }

  function onOptionKeyDown(event: React.KeyboardEvent, index: number) {
    if (disabled) return;
    const enabled = options
      .map((option, position) => ({ option, position }))
      .filter(({ option }) => !option.disabled);
    if (!enabled.length) return;
    const at = enabled.findIndex(({ position }) => position === index);
    if (at < 0) return;
    let next: (typeof enabled)[number] | undefined;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = enabled[(at + 1) % enabled.length];
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = enabled[(at - 1 + enabled.length) % enabled.length];
        break;
      case "Home":
        next = enabled[0];
        break;
      case "End":
        next = enabled[enabled.length - 1];
        break;
      default:
        return;
    }
    if (!next) return;
    event.preventDefault();
    select(next.option.value, next.option.disabled);
    buttons.current[next.option.value]?.focus({ preventScroll: true });
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="segmented-control"
      data-size={size}
      data-full-width={fullWidth ? "true" : "false"}
      className={cn("kt-segmented-control", className)}
    >
      {options.map((option, index) => {
        const checked = option.value === selected;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[option.value] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.ariaLabel}
            tabIndex={checked ? 0 : -1}
            disabled={disabled || option.disabled}
            className="kt-segment"
            onClick={() => select(option.value, option.disabled)}
            onKeyDown={(event) => onOptionKeyDown(event, index)}
          >
            {option.icon != null ? (
              <span className="kt-segment-icon" aria-hidden="true">
                {option.icon}
              </span>
            ) : null}
            {option.label != null ? (
              <span className="kt-segment-label">{option.label}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
