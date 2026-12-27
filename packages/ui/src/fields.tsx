"use client";

import * as React from "react";

import { useDesignKit } from "./pilot-kit.js";
import { Popover } from "./popover.js";
import { cn } from "./utils.js";

function FieldSlot({
  slot,
  children,
}: {
  slot: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot={slot} style={{ display: "contents" }}>
      {children}
    </div>
  );
}

function joinIds(...values: Array<string | null | undefined | false>) {
  return values.filter(Boolean).join(" ") || undefined;
}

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
  const content =
    noteId === undefined
      ? children
      : React.Children.map(children, (node) => {
          if (!React.isValidElement(node)) return node;
          const childProps = node.props as {
            "aria-describedby"?: string;
            "aria-invalid"?: boolean | "true" | "false";
          };
          return React.cloneElement(
            node as React.ReactElement<Record<string, unknown>>,
            {
              "aria-describedby": joinIds(
                childProps["aria-describedby"],
                noteId,
              ),
              ...(error && childProps["aria-invalid"] === undefined
                ? { "aria-invalid": true }
                : {}),
            },
          );
        });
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
      {content}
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
  const kit = useDesignKit();
  return (
    <kit.FieldGroup
      data-slot="field-group"
      columns={columns}
      {...props}
    />
  );
}

export interface TextFieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "children"> {
  label: string;
  hint?: string;
  error?: string;
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(props, ref) {
    const kit = useDesignKit();
    return (
      <FieldSlot slot="text-field">
        <kit.TextField ref={ref} {...props} data-slot="input" />
      </FieldSlot>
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
>(function PasswordField(props, ref) {
  const kit = useDesignKit();
  return (
    <FieldSlot slot="password-field">
      <kit.PasswordField ref={ref} {...props} data-slot="input" />
    </FieldSlot>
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
    const kit = useDesignKit();
    return (
      <FieldSlot slot="number-input">
        <kit.NumberInput ref={ref} {...props} data-slot="input" />
      </FieldSlot>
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
    const kit = useDesignKit();
    return (
      <FieldSlot slot="search-field">
        <kit.SearchField ref={ref} {...props} data-slot="input" />
      </FieldSlot>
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
  const kit = useDesignKit();
  return (
    <FieldSlot slot="validated-field">
      <kit.ValidatedField ref={ref} {...props} data-slot="input" />
    </FieldSlot>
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
      data-slot="multi-select"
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
    const kit = useDesignKit();
    return (
      <FieldSlot slot="tag-input">
        <kit.TagInput ref={ref} {...props} data-slot="input" />
      </FieldSlot>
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
  const kit = useDesignKit();
  return (
    <FieldSlot slot="slider">
      <kit.Slider {...props} data-slot="slider-input" />
    </FieldSlot>
  );
}
