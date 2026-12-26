"use client";

import * as React from "react";
import { PiMagnifyingGlass } from "react-icons/pi";

import { Checkbox } from "../checkbox.js";
import { Input } from "../input.js";
import { Label } from "../label.js";
import { useDesignPilotKit } from "../pilot-kit.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";

/**
 * Content Studio control adapters.
 *
 * Existing shared UI controls (Button, Input, Textarea, Badge, Card, Select,
 * Checkbox, Tabs, DropdownMenu, Table, Dialog, AlertDialog) adapt themselves
 * to the design pilot. These helpers cover the remaining bespoke Content
 * Studio controls and keep the original legacy markup when the pilot is off.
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
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <div className={wrapperClassName}>
        <kit.SearchField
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
  return (
    <div className={wrapperClassName}>
      <PiMagnifyingGlass className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
      <Input
        aria-label={ariaLabel}
        placeholder={placeholder}
        className={cn("pl-9", inputClassName)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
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

/** Thin options wrapper over the shared Radix Select adapter (styled by the pilot). */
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

/** Native checkbox outside the pilot; shared Checkbox adapter inside the pilot. */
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
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <label className={labelClassName}>
        <Checkbox
          checked={checked}
          onCheckedChange={(next) => onChange(next === true)}
          disabled={disabled}
          id={id}
          name={name}
          className={inputClassName}
        />
        {label}
      </label>
    );
  }
  return (
    <label className={labelClassName}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
        id={id}
        name={name}
        className={inputClassName}
      />
      {label}
    </label>
  );
}

export type ContentLabelProps = React.ComponentProps<"label">;

/** Raw label outside the pilot; shared Label adapter inside the pilot. */
export function ContentLabel({ className, children, ...props }: ContentLabelProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <Label className={className} {...props}>
        {children}
      </Label>
    );
  }
  return (
    <label className={className} {...props}>
      {children}
    </label>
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
  legacyClassName?: string;
};

/** Preserves bespoke button markup off; uses the scoped kit Button when on. */
export function ContentButton({
  className,
  legacyClassName,
  type = "button",
  variant = "ghost",
  size = "md",
  loading = false,
  children,
  disabled,
  ...props
}: ContentButtonProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Button
        {...props}
        type={type}
        className={className}
        variant={variant}
        size={size}
        loading={loading}
        disabled={disabled}
      >
        {children}
      </kit.Button>
    );
  }
  return (
    <button
      {...props}
      type={type}
      className={legacyClassName ?? className}
      disabled={disabled || loading}
    >
      {children}
    </button>
  );
}
