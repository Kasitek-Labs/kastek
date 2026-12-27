"use client";

import * as React from "react";

import { Input } from "./input.js";
import { useDesignPilotKit } from "./pilot-kit.js";
import { Popover } from "./popover.js";
import { cn } from "./utils.js";

export interface FieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  htmlFor?: string;
  className?: string;
  labelClassName?: string;
  children?: React.ReactNode;
}

/**
 * Lightweight labelled field shell for custom controls. Form fields with
 * built-in validation should prefer TextField/PasswordField/NumberInput or
 * ValidatedField, which delegate to the design system field implementations.
 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  className,
  labelClassName,
  children,
}: FieldProps) {
  const id = React.useId();
  const noteId = hint || error ? `${id}-note` : undefined;
  return (
    <div data-slot="field" className={cn("kt-field", className)}>
      {label ? (
        <label
          htmlFor={htmlFor}
          className={cn("kt-field-label", labelClassName)}
        >
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <span id={noteId} role="alert" className="kt-field-note kt-error">
          {error}
        </span>
      ) : hint ? (
        <span id={noteId} className="kt-field-note kt-muted">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export interface FieldGroupProps
  extends Omit<React.ComponentPropsWithoutRef<"fieldset">, "title"> {
  label?: React.ReactNode;
  description?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  columns?: 1 | 2 | 3;
}

export function FieldGroup({ columns = 1, ...props }: FieldGroupProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.FieldGroup columns={columns} {...props} />;
  }
  const { label, description, hint, error, className, children, ...rest } =
    props;
  return (
    <fieldset
      data-slot="field-group"
      data-columns={columns}
      className={cn("kt-fieldgroup", className)}
      {...rest}
    >
      {label ? <legend className="kt-fieldgroup-legend">{label}</legend> : null}
      {description ? (
        <p className="kt-fieldgroup-desc">{description}</p>
      ) : null}
      <div className="kt-fieldgroup-fields">{children}</div>
      {error ? (
        <span role="alert" className="kt-field-note kt-error">
          {error}
        </span>
      ) : hint ? (
        <span className="kt-field-note kt-muted">{hint}</span>
      ) : null}
    </fieldset>
  );
}

export interface TextFieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "children"> {
  label: string;
  hint?: string;
  error?: string;
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField({ label, hint, error, className, id, ...props }, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return (
        <kit.TextField
          ref={ref}
          label={label}
          hint={hint}
          error={error}
          id={id}
          className={className}
          {...props}
        />
      );
    }
    const generated = React.useId();
    const inputId = id ?? `${generated}-input`;
    const noteId = hint || error ? `${generated}-note` : undefined;
    return (
      <div data-slot="text-field" className="kt-field">
        <label htmlFor={inputId}>{label}</label>
        <Input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={noteId}
          className={className}
          {...props}
        />
        {error ? (
          <span id={noteId} role="alert" className="kt-field-note kt-error">
            {error}
          </span>
        ) : hint ? (
          <span id={noteId} className="kt-field-note kt-muted">
            {hint}
          </span>
        ) : null}
      </div>
    );
  },
);

export interface PasswordFieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "children" | "type"> {
  label: string;
  hint?: string;
  error?: string;
}

export const PasswordField = React.forwardRef<
  HTMLInputElement,
  PasswordFieldProps
>(function PasswordField({ label, hint, error, className, id, ...props }, ref) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.PasswordField
        ref={ref}
        label={label}
        hint={hint}
        error={error}
        id={id}
        className={className}
        {...props}
      />
    );
  }
  const generated = React.useId();
  const inputId = id ?? `${generated}-input`;
  const noteId = hint || error ? `${generated}-note` : undefined;
  return (
    <div data-slot="password-field" className="kt-field kt-password">
      <label htmlFor={inputId}>{label}</label>
      <Input
        ref={ref}
        type="password"
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteId}
        className={className}
        {...props}
      />
      {error ? (
        <span id={noteId} role="alert" className="kt-field-note kt-error">
          {error}
        </span>
      ) : hint ? (
        <span id={noteId} className="kt-field-note kt-muted">
          {hint}
        </span>
      ) : null}
    </div>
  );
});

export interface NumberInputProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "type" | "value" | "defaultValue" | "onChange" | "min" | "max" | "step" | "size" | "prefix" | "suffix"
  > {
  value?: number | null;
  defaultValue?: number | null;
  onChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  size?: "sm" | "md";
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return <kit.NumberInput ref={ref} {...props} />;
    }
    const {
      value,
      defaultValue,
      onChange,
      label,
      hint,
      error,
      prefix,
      suffix,
      size,
      precision,
      ...rest
    } = props;
    const [internal, setInternal] = React.useState<string>(
      defaultValue != null ? String(defaultValue) : value != null ? String(value) : "",
    );
    const current = value !== undefined ? (value != null ? String(value) : "") : internal;
    return (
      <Field label={label} hint={hint} error={error}>
        <Input
          ref={ref}
          type="number"
          value={current}
          onChange={(event) => {
            const raw = event.target.value;
            if (value === undefined) setInternal(raw);
            onChange?.(raw.trim() === "" ? null : Number(raw));
          }}
          {...rest}
        />
      </Field>
    );
  },
);

export interface SearchFieldProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "type" | "value" | "defaultValue" | "onChange" | "size"
  > {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onSearch?: (value: string) => void;
  onClear?: () => void;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  loading?: boolean;
  clearable?: boolean;
  size?: "sm" | "md";
}

export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  function SearchField(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return <kit.SearchField ref={ref} {...props} />;
    }
    const {
      value,
      defaultValue,
      onChange,
      onSearch,
      onClear,
      label,
      hint,
      error,
      loading,
      clearable,
      size,
      onKeyDown,
      ...rest
    } = props;
    const [internal, setInternal] = React.useState(defaultValue ?? "");
    const current = value !== undefined ? value : internal;
    return (
      <Field label={label} hint={hint} error={error}>
        <Input
          ref={ref}
          {...rest}
          type="search"
          value={current}
          onChange={(event) => {
            if (value === undefined) setInternal(event.target.value);
            onChange?.(event.target.value);
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
            if (event.key === "Enter") onSearch?.(current);
            if (event.key === "Escape" && clearable && current) {
              if (value === undefined) setInternal("");
              onChange?.("");
              onClear?.();
            }
          }}
        />
      </Field>
    );
  },
);

export interface ValidatedFieldProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "value" | "defaultValue" | "onChange" | "size"
  > {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  validate?: (
    value: string,
    context: { signal: AbortSignal; fieldId: string },
  ) => string | null | undefined | void | Promise<string | null | undefined | void>;
  validateOn?: "blur" | "change";
  debounce?: number;
  required?: boolean;
  clearable?: boolean;
  validMessage?: React.ReactNode;
  containerClassName?: string;
  onValidate?: (result: {
    status: "idle" | "validating" | "valid" | "invalid";
    error: string | null;
    value: string;
  }) => void;
}

export const ValidatedField = React.forwardRef<
  HTMLInputElement,
  ValidatedFieldProps
>(function ValidatedField(props, ref) {
  const kit = useDesignPilotKit();
  if (kit) {
    return <kit.ValidatedField ref={ref} {...props} />;
  }
  const {
    label,
    hint,
    error,
    value,
    defaultValue,
    onChange,
    validate,
    validateOn,
    debounce,
    required,
    clearable,
    validMessage,
    containerClassName,
    onValidate,
    ...rest
  } = props;
  return (
    <TextField
      ref={ref}
      label={typeof label === "string" ? label : ""}
      hint={typeof hint === "string" ? hint : undefined}
      error={typeof error === "string" ? error : undefined}
      value={value}
      defaultValue={defaultValue}
      onChange={(event) => onChange?.(event.target.value)}
      required={required}
      {...rest}
    />
  );
});

export interface MultiSelectOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  description?: string;
  group?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  keywords?: string;
}

export interface MultiSelectProps<T extends string = string>
  extends Omit<
    React.ComponentPropsWithoutRef<"button">,
    "value" | "defaultValue" | "onChange" | "type" | "children" | "role"
  > {
  options: readonly MultiSelectOption<T>[];
  value?: readonly T[];
  defaultValue?: readonly T[];
  onChange?: (value: T[], options: MultiSelectOption<T>[]) => void;
  label?: React.ReactNode;
  placeholder?: string;
  name?: string;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  max?: number;
  emptyMessage?: string;
  placement?:
    | "top"
    | "top-start"
    | "top-end"
    | "right"
    | "right-start"
    | "right-end"
    | "bottom"
    | "bottom-start"
    | "bottom-end"
    | "left"
    | "left-start"
    | "left-end";
  matchWidth?: boolean;
  size?: "sm" | "md";
  clearable?: boolean;
  showChips?: boolean;
}

export function MultiSelect<T extends string = string>({
  options,
  value,
  defaultValue,
  onChange,
  label,
  placeholder = "Select options…",
  name,
  disabled = false,
  invalid = false,
  required = false,
  hint,
  error,
  max,
  emptyMessage = "No options",
  placement = "bottom-start",
  matchWidth = true,
  size = "md",
  clearable = true,
  showChips = true,
  className,
  id,
  onClick,
  onKeyDown,
  onBlur,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  ...props
}: MultiSelectProps<T>) {
  const reactId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const baseId = `kt-multiselect-${reactId}`;
  const triggerId = id ?? `${baseId}-trigger`;
  const labelId = `${baseId}-label`;
  const listboxId = `${baseId}-listbox`;
  const noteId = hint || error ? `${baseId}-note` : undefined;
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const typeahead = React.useRef({ query: "", at: 0 });
  const [uncontrolled, setUncontrolled] = React.useState<T[]>(() =>
    Array.from(new Set(defaultValue ?? [])),
  );
  const current = React.useMemo<T[]>(
    () => Array.from(new Set(value !== undefined ? value : uncontrolled)),
    [value, uncontrolled],
  );
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);

  const selectedOptions = React.useMemo(
    () =>
      current
        .map((entry) => options.find((option) => option.value === entry))
        .filter((option): option is MultiSelectOption<T> => Boolean(option)),
    [current, options],
  );

  function optionDisabled(option: MultiSelectOption<T>) {
    if (option.disabled) return true;
    if (
      max !== undefined &&
      current.length >= max &&
      !current.includes(option.value)
    ) {
      return true;
    }
    return false;
  }

  const enabled = React.useMemo(
    () =>
      options.reduce<number[]>((list, option, index) => {
        if (!optionDisabled(option)) list.push(index);
        return list;
      }, []),
    // optionDisabled closes over current, max and options.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [options, current, max],
  );
  const activeIndex = enabled.includes(active) ? active : (enabled[0] ?? -1);

  const closeList = React.useCallback(() => {
    setOpen(false);
    setActive(-1);
    typeahead.current = { query: "", at: 0 };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const firstSelected = options.findIndex(
      (option) => current.includes(option.value) && !optionDisabled(option),
    );
    setActive(firstSelected >= 0 ? firstSelected : (enabled[0] ?? -1));
    // Reset the active option only when the list transitions to open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    if (disabled && open) closeList();
  }, [disabled, open, closeList]);

  function optionLabelText(option: MultiSelectOption<T>) {
    return typeof option.label === "string" || typeof option.label === "number"
      ? String(option.label)
      : option.value;
  }

  function optionSearchText(option: MultiSelectOption<T>) {
    return [option.value, optionLabelText(option), option.keywords ?? ""]
      .join(" ")
      .toLowerCase();
  }

  function openList(fromEnd = false) {
    if (disabled) return;
    const firstSelected = options.findIndex(
      (option) => current.includes(option.value) && !optionDisabled(option),
    );
    const fallback = fromEnd
      ? (enabled[enabled.length - 1] ?? -1)
      : (enabled[0] ?? -1);
    setActive(firstSelected >= 0 ? firstSelected : fallback);
    setOpen(true);
  }

  function stepActive(direction: 1 | -1) {
    if (!enabled.length) return;
    const position = enabled.indexOf(activeIndex);
    const next =
      position < 0
        ? enabled[0]
        : enabled[(position + direction + enabled.length) % enabled.length];
    setActive(next);
  }

  function matchTypeahead(char: string) {
    const now = Date.now();
    const state = typeahead.current;
    const fresh = now - state.at > 600;
    const repeated =
      !fresh && state.query === char.repeat(state.query.length + 1);
    state.query =
      fresh || repeated ? char.toLowerCase() : state.query + char.toLowerCase();
    state.at = now;
    const query = state.query;
    if (!query || !options.length) return -1;
    const start =
      activeIndex >= 0
        ? activeIndex + (query.length === 1 || repeated ? 1 : 0)
        : 0;
    for (let step = 0; step < options.length; step += 1) {
      const index = (start + step) % options.length;
      const option = options[index];
      if (
        !optionDisabled(option) &&
        optionSearchText(option).startsWith(query)
      ) {
        return index;
      }
    }
    return -1;
  }

  function toggleOption(option: MultiSelectOption<T>) {
    if (optionDisabled(option)) return;
    const selected = current.includes(option.value);
    const next = selected
      ? current.filter((entry) => entry !== option.value)
      : [...current, option.value];
    const nextOptions = next
      .map((entry) => options.find((item) => item.value === entry))
      .filter((item): item is MultiSelectOption<T> => Boolean(item));
    if (value === undefined) setUncontrolled(next);
    onChange?.(next, nextOptions);
  }

  function clearSelection() {
    if (value === undefined) setUncontrolled([]);
    onChange?.([], []);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    const key = event.key;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        openList(key === "ArrowUp");
      } else if (
        key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const index = matchTypeahead(key);
        if (index >= 0) {
          event.preventDefault();
          setActive(index);
          setOpen(true);
        }
      }
      return;
    }
    if (key === "ArrowDown") {
      event.preventDefault();
      stepActive(1);
    } else if (key === "ArrowUp") {
      event.preventDefault();
      stepActive(-1);
    } else if (key === "Home") {
      event.preventDefault();
      if (enabled.length) setActive(enabled[0]);
    } else if (key === "End") {
      event.preventDefault();
      if (enabled.length) setActive(enabled[enabled.length - 1]);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      event.stopPropagation();
      const option = activeIndex >= 0 ? options[activeIndex] : undefined;
      if (option) toggleOption(option);
    } else if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeList();
    } else if (key === "Tab") {
      closeList();
    } else if (
      key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const index = matchTypeahead(key);
      if (index >= 0) {
        event.preventDefault();
        setActive(index);
      }
    }
  }

  let lastGroup: string | undefined;
  const items: React.ReactNode[] = [];
  options.forEach((option, index) => {
    if (option.group && option.group !== lastGroup) {
      items.push(
        <div
          key={`group-${option.group}-${index}`}
          className="kt-multiselect-group"
          role="presentation"
        >
          {option.group}
        </div>,
      );
      lastGroup = option.group;
    } else if (!option.group) {
      lastGroup = undefined;
    }
    const selected = current.includes(option.value);
    const isActive = index === activeIndex;
    const isDisabled = optionDisabled(option);
    items.push(
      <button
        key={option.value}
        id={`${baseId}-opt-${index}`}
        type="button"
        role="option"
        aria-selected={selected}
        aria-disabled={isDisabled || undefined}
        disabled={isDisabled}
        data-active={isActive || undefined}
        data-selected={selected || undefined}
        className="kt-multiselect-option"
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={() => {
          if (!isDisabled && activeIndex !== index) setActive(index);
        }}
        onClick={() => toggleOption(option)}
      >
        <span className="kt-multiselect-check" aria-hidden="true">
          {selected ? "✓" : null}
        </span>
        {option.icon ? (
          <span className="kt-multiselect-icon" aria-hidden="true">
            {option.icon}
          </span>
        ) : null}
        <span className="kt-multiselect-option-label">{option.label}</span>
        {option.description ? (
          <span className="kt-multiselect-option-desc">
            {option.description}
          </span>
        ) : null}
      </button>,
    );
  });

  const summary = selectedOptions.length
    ? selectedOptions.map(optionLabelText).join(", ")
    : placeholder;
  const describedBy = [ariaDescribedBy, noteId].filter(Boolean).join(" ") || undefined;
  const showFooter = max !== undefined || (clearable && current.length > 0);

  return (
    <div
      className={cn("kt-field kt-multiselect", className)}
      data-open={open || undefined}
      data-size={size}
      data-invalid={invalid || !!error || undefined}
    >
      {label ? (
        <label className="kt-field-label" htmlFor={triggerId} id={labelId}>
          {label}
        </label>
      ) : null}
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          else closeList();
        }}
        placement={placement}
        matchWidth={matchWidth}
        role="listbox"
        label={ariaLabel}
        id={listboxId}
        unstyled
        className="kt-multiselect-menu"
        anchorStyle={{ display: "block", width: "100%" }}
        contentProps={{
          "aria-multiselectable": true,
          "aria-labelledby": label ? labelId : ariaLabelledBy,
          "aria-describedby": describedBy,
        }}
        trigger={
          <button
            {...props}
            ref={triggerRef}
            id={triggerId}
            type="button"
            role="combobox"
            className="kt-input kt-multiselect-trigger"
            aria-labelledby={ariaLabelledBy ?? (label ? labelId : undefined)}
            aria-label={ariaLabel}
            aria-invalid={invalid || !!error || undefined}
            aria-required={required || undefined}
            aria-describedby={describedBy}
            aria-activedescendant={
              open && activeIndex >= 0 ? `${baseId}-opt-${activeIndex}` : undefined
            }
            disabled={disabled}
            onClick={(event) => {
              onClick?.(event);
              if (event.defaultPrevented) event.stopPropagation();
            }}
            onKeyDown={handleKeyDown}
            onBlur={onBlur}
          >
            <span
              className="kt-multiselect-value"
              data-placeholder={!selectedOptions.length || undefined}
            >
              {summary}
            </span>
            <svg
              className="kt-multiselect-chevron"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 6l4 4 4-4" />
            </svg>
          </button>
        }
      >
        <div className="kt-multiselect-list">
          {items.length ? (
            items
          ) : (
            <div className="kt-multiselect-empty" role="status">
              {emptyMessage}
            </div>
          )}
        </div>
        {showFooter ? (
          <div className="kt-multiselect-footer">
            {max !== undefined ? (
              <span className="kt-multiselect-count">
                {current.length} of {max} selected
              </span>
            ) : (
              <span />
            )}
            {clearable && current.length > 0 ? (
              <button
                type="button"
                className="kt-multiselect-clear"
                onClick={clearSelection}
              >
                Clear
              </button>
            ) : null}
          </div>
        ) : null}
      </Popover>
      {showChips && selectedOptions.length > 0 ? (
        <ul
          className="kt-chip-list kt-multiselect-chips"
          aria-label="Selected options"
        >
          {selectedOptions.map((option) => (
            <li key={option.value} className="kt-chip">
              <span className="kt-chip-label">{option.label}</span>
              <button
                type="button"
                className="kt-chip-remove"
                aria-label={`Remove ${optionLabelText(option)}`}
                disabled={disabled}
                onClick={() => {
                  toggleOption(option);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hint || error ? (
        <span
          id={noteId}
          role={error ? "alert" : undefined}
          className={cn("kt-field-note", error ? "kt-error" : "kt-muted")}
        >
          {error ?? hint}
        </span>
      ) : null}
      {name
        ? current.map((entry) => (
            <input key={entry} type="hidden" name={name} value={entry} />
          ))
        : null}
    </div>
  );
}

export interface TagInputProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "value" | "defaultValue" | "onChange" | "type" | "size"
  > {
  value?: readonly string[];
  defaultValue?: readonly string[];
  onChange?: (tags: string[]) => void;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  placeholder?: string;
  max?: number;
  minLength?: number;
  maxLength?: number;
  allowDuplicates?: boolean;
  validateTag?: (tag: string) => string | null | undefined;
  suggestions?: readonly string[];
  name?: string;
  clearable?: boolean;
  required?: boolean;
}

export const TagInput = React.forwardRef<HTMLInputElement, TagInputProps>(
  function TagInput(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) return <kit.TagInput ref={ref} {...props} />;
    const {
      label,
      hint,
      error,
      value,
      defaultValue,
      onChange,
      placeholder,
      max,
      minLength,
      maxLength,
      allowDuplicates,
      validateTag,
      suggestions,
      name,
      clearable,
      required,
      ...rest
    } = props;
    const [internal, setInternal] = React.useState<string[]>(() => [
      ...(defaultValue ?? []),
    ]);
    const tags = value !== undefined ? Array.from(value) : internal;
    const [text, setText] = React.useState(tags.join(", "));
    const commit = (raw: string) => {
      const next = raw
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .filter(
          (tag, index, list) =>
            (allowDuplicates || list.indexOf(tag) === index) &&
            !validateTag?.(tag),
        );
      if (value === undefined) setInternal(next);
      onChange?.(next);
    };
    return (
      <Field label={label} hint={hint} error={error}>
        <Input
          {...rest}
          ref={ref}
          name={name}
          required={required}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            commit(event.target.value);
          }}
        />
        {tags.length > 0 && clearable ? (
          <div className="kt-chip-list" aria-label="Selected tags">
            {tags.map((tag) => (
              <span key={tag} className="kt-chip">
                <span className="kt-chip-label">{tag}</span>
                <button
                  type="button"
                  className="kt-chip-remove"
                  aria-label={`Remove ${tag}`}
                  onClick={() => {
                    const next = tags.filter((entry) => entry !== tag);
                    if (value === undefined) setInternal(next);
                    onChange?.(next);
                    setText(next.join(", "));
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {max !== undefined || minLength !== undefined || maxLength !== undefined ? (
          <span className="kt-field-note kt-muted">
            {tags.length}
            {max !== undefined ? ` / ${max}` : ""} tags
          </span>
        ) : null}
        {suggestions && suggestions.length > 0 ? (
          <span className="kt-field-note kt-muted">
            Suggestions: {suggestions.join(", ")}
          </span>
        ) : null}
      </Field>
    );
  },
);

export interface SliderProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "type" | "value" | "defaultValue" | "onChange" | "min" | "max" | "step"
  > {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  showValue?: boolean;
  formatValue?: (value: number) => string;
  marks?: readonly { value: number; label?: React.ReactNode }[];
}

export function Slider(props: SliderProps) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.Slider {...props} />;
  const {
    label,
    hint,
    error,
    value,
    defaultValue,
    onChange,
    min,
    max,
    step,
    showValue,
    formatValue,
    marks,
    ...rest
  } = props;
  const [internal, setInternal] = React.useState(defaultValue ?? min ?? 0);
  const current = value ?? internal;
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
    >
      <input
        {...rest}
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (value === undefined) setInternal(next);
          onChange?.(next);
        }}
      />
      {showValue ? (
        <output>{formatValue ? formatValue(current) : String(current)}</output>
      ) : null}
      {marks && marks.length > 0 ? (
        <div className="kt-slider-marks" aria-hidden="true">
          {marks.map((mark) => (
            <span key={mark.value}>{mark.label}</span>
          ))}
        </div>
      ) : null}
    </Field>
  );
}
