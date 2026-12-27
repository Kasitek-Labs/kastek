"use client";

import * as React from "react";
import {
  PiCheck as CheckIcon,
  PiEye as EyeIcon,
  PiEyeSlash as EyeSlashIcon,
  PiMagnifyingGlass as SearchIcon,
  PiMinus as MinusIcon,
  PiPlus as PlusIcon,
  PiX as XIcon,
} from "react-icons/pi";

import { Input } from "./input.js";
import { useDesignPilotKit } from "./pilot-kit.js";
import { Popover } from "./popover.js";
import { cn } from "./utils.js";

type ValidationStatus = "idle" | "validating" | "valid" | "invalid";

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

function safeId(prefix: string, uid: string) {
  return prefix + "-" + uid.replace(/[^a-zA-Z0-9_-]/g, "");
}

function textOf(value: React.ReactNode, fallback: string) {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : fallback;
}

function clampNumber(value: number, min: number, max: number) {
  let next = value;
  if (next < min) next = min;
  if (next > max) next = max;
  return next;
}

function decimalsOf(step: number) {
  const text = String(step);
  if (text.includes("e-")) return Number(text.split("e-")[1]) || 0;
  const dot = text.indexOf(".");
  return dot >= 0 ? Math.min(8, text.length - dot - 1) : 0;
}

function roundNumber(value: number, decimals: number) {
  const factor = 10 ** Math.max(0, Math.min(8, decimals));
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseNumberDraft(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function FieldNote({
  id,
  hint,
  error,
  valid,
  className,
}: {
  id?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  valid?: React.ReactNode;
  className?: string;
}) {
  if (!error && !hint && !valid) return null;
  if (error) {
    return (
      <span
        id={id}
        role="alert"
        className={cn("kt-field-note kt-error", className)}
      >
        {error}
      </span>
    );
  }
  if (valid) {
    return (
      <span id={id} className={cn("kt-field-note kt-field-valid", className)}>
        {valid}
      </span>
    );
  }
  return (
    <span id={id} className={cn("kt-field-note kt-muted", className)}>
      {hint}
    </span>
  );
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
  const kit = useDesignPilotKit();
  const uid = React.useId();
  if (kit) {
    return (
      <kit.FieldGroup
        data-slot="field-group"
        columns={columns}
        {...props}
      />
    );
  }
  const {
    label,
    description,
    hint,
    error,
    className,
    children,
    "aria-describedby": ariaDescribedBy,
    ...rest
  } = props;
  const baseId = safeId("kt-fieldgroup", uid);
  const descId = description ? `${baseId}-desc` : undefined;
  const noteId = hint || error ? `${baseId}-note` : undefined;
  return (
    <fieldset
      data-slot="field-group"
      data-columns={columns}
      className={cn("kt-fieldgroup", className)}
      aria-describedby={joinIds(ariaDescribedBy, descId, noteId)}
      {...rest}
    >
      {label ? <legend className="kt-fieldgroup-legend">{label}</legend> : null}
      {description ? (
        <p id={descId} className="kt-fieldgroup-desc">
          {description}
        </p>
      ) : null}
      <div className="kt-fieldgroup-fields">{children}</div>
      <FieldNote id={noteId} hint={hint} error={error} />
    </fieldset>
  );
}

export interface TextFieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "children"> {
  label: string;
  hint?: string;
  error?: string;
}

function TextFieldFallback({
  label,
  hint,
  error,
  className,
  id,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: TextFieldProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const generated = React.useId();
  const inputId = id ?? generated;
  const noteId = hint || error ? `${inputId}-note` : undefined;
  return (
    <div data-slot="text-field" className="kt-field">
      <label htmlFor={inputId}>{label}</label>
      <Input
        ref={inputRef}
        {...props}
        id={inputId}
        className={className}
        aria-invalid={error ? true : ariaInvalid}
        aria-describedby={joinIds(ariaDescribedBy, noteId)}
      />
      <FieldNote id={noteId} hint={hint} error={error} />
    </div>
  );
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return (
        <FieldSlot slot="text-field">
          <kit.TextField ref={ref} {...props} data-slot="input" />
        </FieldSlot>
      );
    }
    return <TextFieldFallback {...props} inputRef={ref} />;
  },
);

export interface PasswordFieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "children" | "type"> {
  label: string;
  hint?: string;
  error?: string;
}

function PasswordFieldFallback({
  label,
  hint,
  error,
  className,
  id,
  disabled,
  readOnly,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: PasswordFieldProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const generated = React.useId();
  const inputId = id ?? generated;
  const noteId = hint || error ? `${inputId}-note` : undefined;
  const [visible, setVisible] = React.useState(false);
  return (
    <div data-slot="password-field" className="kt-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="kt-password relative">
        <Input
          ref={inputRef}
          {...props}
          type={visible ? "text" : "password"}
          id={inputId}
          className={className}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={error ? true : ariaInvalid}
          aria-describedby={joinIds(ariaDescribedBy, noteId)}
        />
        <button
          type="button"
          className="kt-password-toggle absolute end-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={inputId}
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? (
            <EyeSlashIcon aria-hidden="true" />
          ) : (
            <EyeIcon aria-hidden="true" />
          )}
        </button>
      </div>
      <FieldNote id={noteId} hint={hint} error={error} />
    </div>
  );
}

export const PasswordField = React.forwardRef<
  HTMLInputElement,
  PasswordFieldProps
>(function PasswordField(props, ref) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <FieldSlot slot="password-field">
        <kit.PasswordField ref={ref} {...props} data-slot="input" />
      </FieldSlot>
    );
  }
  return <PasswordFieldFallback {...props} inputRef={ref} />;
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

function NumberInputFallback({
  value,
  defaultValue = null,
  onChange,
  min,
  max,
  step = 1,
  precision,
  label,
  hint,
  error,
  prefix,
  suffix,
  size = "md",
  id,
  name,
  className,
  disabled = false,
  readOnly = false,
  onBlur,
  onKeyDown,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: NumberInputProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const uid = React.useId();
  const baseId = safeId("kt-number", uid);
  const inputId = id ?? `${baseId}-input`;
  const noteId = `${baseId}-note`;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const decimals =
    precision !== undefined && Number.isFinite(precision) && precision >= 0
      ? Math.floor(precision)
      : decimalsOf(safeStep);
  const [uncontrolled, setUncontrolled] = React.useState<number | null>(
    defaultValue,
  );
  const current = value !== undefined ? value : uncontrolled;
  const format = React.useCallback(
    (entry: number | null) => {
      if (entry === null || !Number.isFinite(entry)) return "";
      return String(roundNumber(entry, decimals));
    },
    [decimals],
  );
  const [text, setText] = React.useState(() => format(current));
  const [localError, setLocalError] = React.useState<string | null>(null);
  const committedRef = React.useRef(current);
  const inputRefLocal = React.useRef<HTMLInputElement | null>(null);
  React.useImperativeHandle(
    inputRef,
    () => inputRefLocal.current as HTMLInputElement,
  );

  React.useEffect(() => {
    if (current !== committedRef.current) {
      committedRef.current = current;
      setText(format(current));
      setLocalError(null);
    }
  }, [current, format]);

  function emit(next: number | null, nextText?: string) {
    const normalized = next === null ? null : roundNumber(next, decimals);
    committedRef.current = normalized;
    if (value === undefined) setUncontrolled(normalized);
    onChange?.(normalized);
    if (nextText !== undefined) setText(nextText);
    else setText(format(normalized));
  }

  function commitClamped(raw: number | null) {
    if (raw === null) {
      emit(null);
      return;
    }
    const bounded = roundNumber(
      clampNumber(raw, min ?? -Infinity, max ?? Infinity),
      decimals,
    );
    emit(bounded);
  }

  function stepBy(direction: 1 | -1, multiplier = 1) {
    if (disabled || readOnly) return;
    const draft = parseNumberDraft(text);
    const base =
      typeof draft === "number"
        ? draft
        : current !== null && Number.isFinite(current)
          ? current
          : (min ?? 0);
    const next = roundNumber(base + direction * safeStep * multiplier, decimals);
    setLocalError(null);
    commitClamped(next);
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    setText(raw);
    const parsed = parseNumberDraft(raw);
    if (parsed === undefined) return;
    setLocalError(null);
    if (parsed === null) {
      emit(null, raw);
      return;
    }
    const rounded = roundNumber(parsed, decimals);
    committedRef.current = rounded;
    if (value === undefined) setUncontrolled(rounded);
    onChange?.(rounded);
  }

  function finalizeDraft() {
    const raw = text.trim();
    if (!raw) {
      setLocalError(null);
      commitClamped(null);
      return;
    }
    const parsed = parseNumberDraft(raw);
    if (parsed === undefined || parsed === null) {
      setLocalError("Enter a number.");
      return;
    }
    setLocalError(null);
    commitClamped(parsed);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      stepBy(1, event.shiftKey ? 10 : 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      stepBy(-1, event.shiftKey ? 10 : 1);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      stepBy(1, 10);
    } else if (event.key === "PageDown") {
      event.preventDefault();
      stepBy(-1, 10);
    } else if (event.key === "Home" && min !== undefined) {
      event.preventDefault();
      setLocalError(null);
      commitClamped(min);
    } else if (event.key === "End" && max !== undefined) {
      event.preventDefault();
      setLocalError(null);
      commitClamped(max);
    } else if (event.key === "Enter") {
      if (readOnly) return;
      event.preventDefault();
      finalizeDraft();
    } else if (event.key === "Escape") {
      if (readOnly) return;
      event.preventDefault();
      setText(format(current));
      setLocalError(null);
    }
  }

  const message = error ?? localError;
  const hasMessage = Boolean(message);
  const describedBy = joinIds(
    ariaDescribedBy,
    hint || hasMessage ? noteId : undefined,
  );
  const fieldName = textOf(label, "value").toLowerCase();
  const draftParsed = parseNumberDraft(text);
  const baseValue =
    typeof draftParsed === "number"
      ? draftParsed
      : current !== null && Number.isFinite(current)
        ? current
        : null;
  const decrementDisabled =
    disabled ||
    readOnly ||
    (min !== undefined && baseValue !== null && baseValue <= min);
  const incrementDisabled =
    disabled ||
    readOnly ||
    (max !== undefined && baseValue !== null && baseValue >= max);

  return (
    <div
      data-slot="number-input"
      className={cn("kt-field kt-numberinput", className)}
      data-size={size}
      data-invalid={hasMessage || undefined}
    >
      {label ? <label htmlFor={inputId}>{label}</label> : null}
      <div className="kt-numberinput-control">
        {prefix ? (
          <span className="kt-numberinput-affix" aria-hidden="true">
            {prefix}
          </span>
        ) : null}
        <Input
          {...props}
          ref={inputRefLocal}
          id={inputId}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          className="kt-numberinput-input"
          value={text}
          disabled={disabled}
          readOnly={readOnly}
          autoComplete="off"
          aria-valuenow={
            current !== null && Number.isFinite(current) ? current : undefined
          }
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuetext={current !== null ? format(current) : undefined}
          aria-invalid={hasMessage || ariaInvalid || undefined}
          aria-describedby={describedBy}
          onChange={handleChange}
          onBlur={(event) => {
            onBlur?.(event);
            if (disabled || readOnly) return;
            finalizeDraft();
          }}
          onKeyDown={handleKeyDown}
        />
        {suffix ? (
          <span
            className="kt-numberinput-affix kt-numberinput-suffix"
            aria-hidden="true"
          >
            {suffix}
          </span>
        ) : null}
        <div className="kt-numberinput-steps">
          <button
            type="button"
            aria-label={`Decrease ${fieldName}`}
            disabled={decrementDisabled}
            className="kt-numberinput-step inline-flex size-8 items-center justify-center rounded-md border border-input bg-transparent"
            onClick={() => stepBy(-1)}
          >
            <MinusIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Increase ${fieldName}`}
            disabled={incrementDisabled}
            className="kt-numberinput-step inline-flex size-8 items-center justify-center rounded-md border border-input bg-transparent"
            onClick={() => stepBy(1)}
          >
            <PlusIcon aria-hidden="true" />
          </button>
        </div>
      </div>
      <FieldNote id={noteId} hint={hint} error={message} />
      {name ? (
        <input
          type="hidden"
          name={name}
          value={current !== null ? format(current) : ""}
        />
      ) : null}
    </div>
  );
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return (
        <FieldSlot slot="number-input">
          <kit.NumberInput ref={ref} {...props} data-slot="input" />
        </FieldSlot>
      );
    }
    return <NumberInputFallback {...props} inputRef={ref} />;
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

function SearchFieldFallback({
  value,
  defaultValue = "",
  onChange,
  onSearch,
  onClear,
  label,
  hint,
  error,
  loading = false,
  clearable = true,
  size = "md",
  id,
  className,
  disabled = false,
  readOnly = false,
  onKeyDown,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: SearchFieldProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const uid = React.useId();
  const baseId = safeId("kt-search", uid);
  const inputId = id ?? `${baseId}-input`;
  const noteId = `${baseId}-note`;
  const [internal, setInternal] = React.useState(defaultValue);
  const current = value !== undefined ? value : internal;
  const inputRefLocal = React.useRef<HTMLInputElement | null>(null);
  React.useImperativeHandle(
    inputRef,
    () => inputRefLocal.current as HTMLInputElement,
  );

  function update(next: string) {
    if (value === undefined) setInternal(next);
    onChange?.(next);
  }

  function clear() {
    if (disabled || readOnly) return;
    update("");
    onClear?.();
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === "Escape" && current && clearable && !readOnly) {
      event.preventDefault();
      clear();
    } else if (event.key === "Enter" && onSearch) {
      event.preventDefault();
      onSearch(current);
    }
  }

  const describedBy = joinIds(
    ariaDescribedBy,
    hint || error ? noteId : undefined,
  );

  return (
    <div
      data-slot="search-field"
      className="kt-field kt-searchfield"
      data-size={size}
      data-loading={loading || undefined}
    >
      {label ? <label htmlFor={inputId}>{label}</label> : null}
      <div className="kt-searchfield-control">
        <SearchIcon className="kt-searchfield-icon" aria-hidden="true" />
        <Input
          {...props}
          ref={inputRefLocal}
          id={inputId}
          type="search"
          className={cn("kt-searchfield-input", className)}
          value={current}
          disabled={disabled}
          readOnly={readOnly}
          autoComplete="off"
          spellCheck={false}
          aria-busy={loading || undefined}
          aria-invalid={error ? true : ariaInvalid}
          aria-describedby={describedBy}
          onChange={(event) => update(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        {loading ? (
          <span
            className="kt-spinner kt-searchfield-spinner"
            aria-hidden="true"
          />
        ) : null}
        {clearable && current && !disabled && !readOnly ? (
          <button
            type="button"
            className="kt-searchfield-clear inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
            aria-label="Clear search"
            onClick={clear}
          >
            <XIcon aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <FieldNote id={noteId} hint={hint} error={error} />
      {loading ? (
        <span className="kt-sr" role="status">
          Searching…
        </span>
      ) : null}
    </div>
  );
}

export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  function SearchField(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return (
        <FieldSlot slot="search-field">
          <kit.SearchField ref={ref} {...props} data-slot="input" />
        </FieldSlot>
      );
    }
    return <SearchFieldFallback {...props} inputRef={ref} />;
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

function ValidatedFieldFallback({
  label,
  hint,
  error,
  value,
  defaultValue = "",
  onChange,
  validate,
  validateOn = "blur",
  debounce = 0,
  required = false,
  clearable = false,
  validMessage,
  containerClassName,
  onValidate,
  id,
  className,
  disabled = false,
  readOnly = false,
  onBlur,
  onKeyDown,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: ValidatedFieldProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const uid = React.useId();
  const baseId = safeId("kt-validated", uid);
  const inputId = id ?? `${baseId}-input`;
  const noteId = `${baseId}-note`;
  const [internal, setInternal] = React.useState(defaultValue);
  const current = value !== undefined ? value : internal;
  const [status, setStatus] = React.useState<ValidationStatus>("idle");
  const [localError, setLocalError] = React.useState<string | null>(null);
  const inputRefLocal = React.useRef<HTMLInputElement | null>(null);
  React.useImperativeHandle(
    inputRef,
    () => inputRefLocal.current as HTMLInputElement,
  );
  const currentRef = React.useRef(current);
  currentRef.current = current;
  const validateRef = React.useRef(validate);
  validateRef.current = validate;
  const onValidateRef = React.useRef(onValidate);
  onValidateRef.current = onValidate;
  const requiredRef = React.useRef(required);
  requiredRef.current = required;
  const runRef = React.useRef(0);
  const controllerRef = React.useRef<AbortController | null>(null);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const lastSettledValue = React.useRef<string | null>(null);
  const lastValueRef = React.useRef(current);

  const notify = React.useCallback(
    (nextStatus: ValidationStatus, nextError: string | null, val: string) => {
      onValidateRef.current?.({
        status: nextStatus,
        error: nextError,
        value: val,
      });
    },
    [],
  );

  const runValidation = React.useCallback(
    (val: string) => {
      if (timerRef.current !== undefined) {
        clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      controllerRef.current?.abort();
      const run = ++runRef.current;
      const controller = new AbortController();
      controllerRef.current = controller;
      const empty = !val.trim();
      if (requiredRef.current && empty) {
        lastSettledValue.current = val;
        setStatus("invalid");
        setLocalError("This field is required.");
        notify("invalid", "This field is required.", val);
        return;
      }
      const validator = validateRef.current;
      if (!validator) {
        lastSettledValue.current = val;
        setStatus("idle");
        setLocalError(null);
        notify("idle", null, val);
        return;
      }
      lastSettledValue.current = null;
      setStatus("validating");
      setLocalError(null);
      notify("validating", null, val);
      Promise.resolve()
        .then(() => validator(val, { signal: controller.signal, fieldId: baseId }))
        .then((result) => {
          if (run !== runRef.current || controller.signal.aborted) return;
          const message =
            typeof result === "string" && result.trim()
              ? result.trim()
              : null;
          lastSettledValue.current = val;
          if (message) {
            setStatus("invalid");
            setLocalError(message);
            notify("invalid", message, val);
          } else {
            setStatus("valid");
            setLocalError(null);
            notify("valid", null, val);
          }
        })
        .catch((cause: unknown) => {
          if (run !== runRef.current || controller.signal.aborted) return;
          if (
            cause instanceof Error &&
            (cause.name === "AbortError" || cause.message === "AbortError")
          ) {
            return;
          }
          const message =
            cause instanceof Error && cause.message
              ? cause.message
              : "Couldn't validate this value. Try again.";
          lastSettledValue.current = val;
          setStatus("invalid");
          setLocalError(message);
          notify("invalid", message, val);
        });
    },
    [baseId, notify],
  );

  React.useEffect(
    () => () => {
      if (timerRef.current !== undefined) clearTimeout(timerRef.current);
      controllerRef.current?.abort();
      runRef.current += 1;
    },
    [],
  );

  React.useEffect(() => {
    if (current === lastValueRef.current) return;
    lastValueRef.current = current;
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    controllerRef.current?.abort();
    controllerRef.current = null;
    runRef.current += 1;
    lastSettledValue.current = null;
    setLocalError(null);
    setStatus("idle");
    if (validateOn === "change") {
      if (debounce > 0) {
        timerRef.current = setTimeout(() => runValidation(current), debounce);
      } else {
        runValidation(current);
      }
    }
  }, [current, validateOn, debounce, runValidation]);

  function update(next: string) {
    setLocalError(null);
    setStatus("idle");
    if (value === undefined) setInternal(next);
    onChange?.(next);
  }

  function clear() {
    if (disabled || readOnly) return;
    update("");
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function handleBlur(event: React.FocusEvent<HTMLInputElement>) {
    onBlur?.(event);
    if (event.defaultPrevented || disabled || readOnly) return;
    if (status === "validating") return;
    if (
      lastSettledValue.current === currentRef.current &&
      (status === "valid" || status === "invalid")
    ) {
      return;
    }
    runValidation(currentRef.current);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === "Enter") {
      if (status !== "validating") runValidation(currentRef.current);
    } else if (event.key === "Escape" && clearable && currentRef.current) {
      event.preventDefault();
      clear();
    }
  }

  const message = error ?? localError;
  const hasMessage =
    message !== null && message !== undefined && message !== "";
  const effectiveStatus = hasMessage ? "invalid" : status;
  const showValid = effectiveStatus === "valid" && Boolean(validMessage);
  const noteContent = hasMessage
    ? message
    : showValid
      ? validMessage
      : hint;
  const describedBy = joinIds(
    ariaDescribedBy,
    noteContent ? noteId : undefined,
  );

  return (
    <div
      data-slot="validated-field"
      className={cn("kt-field kt-validated", containerClassName)}
      data-status={effectiveStatus}
      data-validating={status === "validating" || undefined}
    >
      {label ? <label htmlFor={inputId}>{label}</label> : null}
      <div className="kt-validated-control">
        <Input
          {...props}
          ref={inputRefLocal}
          id={inputId}
          className={cn("kt-validated-input", className)}
          value={current}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-required={required || undefined}
          aria-invalid={hasMessage || ariaInvalid || undefined}
          aria-busy={status === "validating" || undefined}
          aria-describedby={describedBy || undefined}
          onChange={(event) => update(event.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
        <span className="kt-validated-actions">
          {status === "validating" ? (
            <span className="kt-validated-spinner" aria-hidden="true">
              <span className="kt-spinner" />
            </span>
          ) : effectiveStatus === "valid" ? (
            <CheckIcon className="kt-validated-check" aria-hidden="true" />
          ) : null}
          {clearable && current && !disabled && !readOnly ? (
            <button
              type="button"
              className="kt-validated-clear inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
              aria-label="Clear field"
              onClick={clear}
            >
              <XIcon aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </div>
      {hasMessage ? (
        <span id={noteId} role="alert" className="kt-field-note kt-error">
          {message}
        </span>
      ) : showValid ? (
        <span id={noteId} className="kt-field-note kt-field-valid">
          {validMessage}
        </span>
      ) : hint ? (
        <span id={noteId} className="kt-field-note kt-muted">
          {hint}
        </span>
      ) : null}
      <span className="kt-sr" role="status" aria-live="polite">
        {status === "validating"
          ? "Checking…"
          : effectiveStatus === "valid"
            ? "Valid."
            : ""}
      </span>
    </div>
  );
}

export const ValidatedField = React.forwardRef<
  HTMLInputElement,
  ValidatedFieldProps
>(function ValidatedField(props, ref) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <FieldSlot slot="validated-field">
        <kit.ValidatedField ref={ref} {...props} data-slot="input" />
      </FieldSlot>
    );
  }
  return <ValidatedFieldFallback {...props} inputRef={ref} />;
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

function TagInputFallback({
  value,
  defaultValue,
  onChange,
  label,
  hint,
  error,
  placeholder = "Add a tag…",
  max,
  minLength,
  maxLength,
  allowDuplicates = false,
  validateTag,
  suggestions,
  name,
  clearable = true,
  required = false,
  id,
  className,
  disabled = false,
  readOnly = false,
  onKeyDown,
  onBlur,
  onFocus,
  onPaste,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  inputRef,
  ...props
}: TagInputProps & { inputRef?: React.ForwardedRef<HTMLInputElement> }) {
  const uid = React.useId();
  const baseId = safeId("kt-taginput", uid);
  const inputId = id ?? `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const noteId = `${baseId}-note`;
  const [uncontrolled, setUncontrolled] = React.useState<string[]>(() => [
    ...(defaultValue ?? []),
  ]);
  const current = value !== undefined ? Array.from(value) : uncontrolled;
  const [text, setText] = React.useState("");
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [focused, setFocused] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [activeSuggestion, setActiveSuggestion] = React.useState(-1);
  const inputRefLocal = React.useRef<HTMLInputElement | null>(null);
  React.useImperativeHandle(
    inputRef,
    () => inputRefLocal.current as HTMLInputElement,
  );
  const hasSuggestions = Boolean(suggestions && suggestions.length > 0);
  const filteredSuggestions = React.useMemo(() => {
    if (!suggestions || !suggestions.length) return [];
    const query = text.trim().toLowerCase();
    return suggestions
      .filter((suggestion) => {
        const lower = suggestion.toLowerCase();
        if (
          !allowDuplicates &&
          current.some((tag) => tag.toLowerCase() === lower)
        ) {
          return false;
        }
        return !query || lower.includes(query);
      })
      .slice(0, 6);
  }, [suggestions, text, current, allowDuplicates]);
  const showSuggestions =
    hasSuggestions && focused && !dismissed && filteredSuggestions.length > 0;
  const activeSuggestionIndex = showSuggestions
    ? filteredSuggestions[activeSuggestion] !== undefined
      ? activeSuggestion
      : -1
    : -1;

  function updateTags(next: string[]) {
    if (value === undefined) setUncontrolled(next);
    onChange?.(next);
  }

  function commitCandidates(candidates: readonly string[]) {
    const next = [...current];
    let failure: string | null = null;
    let added = false;
    for (const candidate of candidates) {
      const tag = candidate.trim();
      if (!tag) continue;
      if (
        !allowDuplicates &&
        next.some((entry) => entry.toLowerCase() === tag.toLowerCase())
      ) {
        failure = `"${tag}" is already added.`;
        continue;
      }
      if (max !== undefined && next.length >= max) {
        failure = `You can add up to ${max} tags.`;
        break;
      }
      if (minLength !== undefined && tag.length < minLength) {
        failure = `Tags need at least ${minLength} characters.`;
        continue;
      }
      if (maxLength !== undefined && tag.length > maxLength) {
        failure = `Tags can be up to ${maxLength} characters.`;
        continue;
      }
      const custom = validateTag?.(tag);
      if (custom) {
        failure = custom;
        continue;
      }
      next.push(tag);
      added = true;
    }
    if (added) updateTags(next);
    setLocalError(failure);
    if (failure) return false;
    if (!added && candidates.some((candidate) => candidate.trim())) {
      return false;
    }
    return true;
  }

  function addSingle(raw: string) {
    const cleared = commitCandidates([raw]);
    if (cleared) {
      setText("");
      setActiveSuggestion(-1);
      setDismissed(false);
    }
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function removeTag(index: number) {
    if (disabled || readOnly) return;
    const next = current.filter((_, position) => position !== index);
    updateTags(next);
    setLocalError(null);
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function clearAll() {
    if (disabled || readOnly) return;
    updateTags([]);
    setText("");
    setLocalError(null);
    inputRefLocal.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === ",") {
      if (text.trim()) {
        event.preventDefault();
        addSingle(text);
      }
      return;
    }
    if (event.key === "Enter") {
      if (readOnly) return;
      event.preventDefault();
      if (activeSuggestionIndex >= 0) {
        addSingle(filteredSuggestions[activeSuggestionIndex]);
        return;
      }
      if (text.trim()) {
        addSingle(text);
      } else if (required && current.length === 0) {
        setLocalError("Add at least one tag.");
      }
      return;
    }
    if (
      event.key === "Backspace" &&
      text === "" &&
      current.length > 0 &&
      !disabled &&
      !readOnly
    ) {
      event.preventDefault();
      removeTag(current.length - 1);
      return;
    }
    if (showSuggestions) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveSuggestion((index) =>
          index < filteredSuggestions.length - 1 ? index + 1 : 0,
        );
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveSuggestion((index) =>
          index <= 0 ? filteredSuggestions.length - 1 : index - 1,
        );
      } else if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(true);
        setActiveSuggestion(-1);
      } else if (event.key === "Tab") {
        setDismissed(true);
        setActiveSuggestion(-1);
      }
    }
  }

  const message = error ?? localError;
  const hasMessage = Boolean(message);
  const describedBy = joinIds(
    ariaDescribedBy,
    hint || hasMessage ? noteId : undefined,
  );

  return (
    <div
      data-slot="tag-input"
      className="kt-field kt-taginput"
      data-disabled={disabled ? "true" : undefined}
    >
      {label ? <label htmlFor={inputId}>{label}</label> : null}
      <div className="kt-taginput-wrap">
        <div
          className="kt-taginput-box"
          data-invalid={hasMessage || undefined}
          onClick={() => {
            if (!disabled) inputRefLocal.current?.focus({ preventScroll: true });
          }}
        >
          {current.length > 0 ? (
            <ul className="kt-chip-list kt-taginput-chips" aria-label="Tags">
              {current.map((tag, index) => (
                <li key={tag + index} className="kt-chip">
                  <span className="kt-chip-label">{tag}</span>
                  <button
                    type="button"
                    className="kt-chip-remove"
                    aria-label={`Remove ${tag}`}
                    disabled={disabled || readOnly}
                    onClick={(event) => {
                      event.stopPropagation();
                      removeTag(index);
                    }}
                  >
                    <XIcon aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="kt-taginput-entry">
            <Input
              {...props}
              ref={inputRefLocal}
              id={inputId}
              type="text"
              className={cn("kt-taginput-input", className)}
              value={text}
              placeholder={current.length ? "" : placeholder}
              disabled={disabled}
              readOnly={readOnly}
              autoComplete="off"
              aria-invalid={hasMessage || ariaInvalid || undefined}
              aria-required={required || undefined}
              aria-describedby={describedBy || undefined}
              role={hasSuggestions ? "combobox" : undefined}
              aria-expanded={hasSuggestions ? showSuggestions : undefined}
              aria-controls={showSuggestions ? listboxId : undefined}
              aria-autocomplete={hasSuggestions ? "list" : undefined}
              aria-activedescendant={
                activeSuggestionIndex >= 0
                  ? `${baseId}-sug-${activeSuggestionIndex}`
                  : undefined
              }
              onChange={(event) => {
                setText(event.target.value);
                setLocalError(null);
                setActiveSuggestion(-1);
                setDismissed(false);
              }}
              onFocus={(event) => {
                onFocus?.(event);
                setFocused(true);
                setDismissed(false);
              }}
              onBlur={(event) => {
                onBlur?.(event);
                setFocused(false);
                setDismissed(true);
                setActiveSuggestion(-1);
                if (event.currentTarget.value.trim()) {
                  const cleared = commitCandidates([
                    event.currentTarget.value,
                  ]);
                  if (cleared) setText("");
                }
                if (required && current.length === 0 && !text.trim()) {
                  setLocalError("Add at least one tag.");
                }
              }}
              onKeyDown={handleKeyDown}
              onPaste={(event) => {
                onPaste?.(event);
                if (event.defaultPrevented || disabled || readOnly) return;
                const clipboard = event.clipboardData.getData("text");
                if (!/[\n,;]/.test(clipboard)) return;
                event.preventDefault();
                const parts = clipboard.split(/[\n,;]+/);
                if (commitCandidates(parts)) setText("");
              }}
            />
            {clearable && current.length > 0 && !disabled && !readOnly ? (
              <button
                type="button"
                className="kt-taginput-clear inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                aria-label="Clear all tags"
                onClick={(event) => {
                  event.stopPropagation();
                  clearAll();
                }}
              >
                <XIcon aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        {showSuggestions ? (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Tag suggestions"
            className="kt-taginput-suggestions"
          >
            {filteredSuggestions.map((suggestion, index) => (
              <div
                key={suggestion}
                id={`${baseId}-sug-${index}`}
                role="option"
                aria-selected={index === activeSuggestionIndex}
                data-active={index === activeSuggestionIndex || undefined}
                className="kt-taginput-suggestion"
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => {
                  if (activeSuggestionIndex !== index) {
                    setActiveSuggestion(index);
                  }
                }}
                onClick={() => addSingle(suggestion)}
              >
                {suggestion}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <FieldNote id={noteId} hint={hint} error={message} />
      {name
        ? current.map((tag, index) => (
            <input
              key={tag + index}
              type="hidden"
              name={name}
              value={tag}
            />
          ))
        : null}
    </div>
  );
}

export const TagInput = React.forwardRef<HTMLInputElement, TagInputProps>(
  function TagInput(props, ref) {
    const kit = useDesignPilotKit();
    if (kit) {
      return (
        <FieldSlot slot="tag-input">
          <kit.TagInput ref={ref} {...props} data-slot="input" />
        </FieldSlot>
      );
    }
    return <TagInputFallback {...props} inputRef={ref} />;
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

function SliderFallback({
  value,
  defaultValue,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  hint,
  error,
  showValue = true,
  formatValue,
  marks,
  id,
  disabled = false,
  className,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...props
}: SliderProps) {
  const uid = React.useId();
  const baseId = safeId("kt-slider", uid);
  const inputId = id ?? `${baseId}-input`;
  const noteId = `${baseId}-note`;
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const [internal, setInternal] = React.useState(() =>
    clampNumber(
      defaultValue !== undefined ? defaultValue : safeMin,
      safeMin,
      safeMax,
    ),
  );
  const raw =
    value !== undefined && Number.isFinite(value) ? value : internal;
  const current = clampNumber(raw, safeMin, safeMax);
  const percent =
    safeMax === safeMin
      ? 0
      : ((current - safeMin) / (safeMax - safeMin)) * 100;
  const boundedPercent = clampNumber(percent, 0, 100);
  const display = formatValue ? formatValue(current) : String(current);
  const message = error;
  const describedBy = joinIds(
    ariaDescribedBy,
    hint || message ? noteId : undefined,
  );
  const fillStyle = {
    "--kt-slider-fill": `${boundedPercent}%`,
  } as React.CSSProperties;

  return (
    <div
      data-slot="slider"
      className={cn("kt-field kt-slider", className)}
      data-disabled={disabled ? "true" : undefined}
    >
      {label || showValue ? (
        <div className="kt-slider-head">
          {label ? <label htmlFor={inputId}>{label}</label> : <span />}
          {showValue ? (
            <output
              htmlFor={inputId}
              className="kt-slider-value"
              aria-hidden="true"
            >
              {display}
            </output>
          ) : null}
        </div>
      ) : null}
      <input
        {...props}
        data-slot="slider-input"
        id={inputId}
        type="range"
        className="kt-slider-input"
        style={fillStyle}
        value={current}
        min={safeMin}
        max={safeMax}
        step={safeStep}
        disabled={disabled}
        aria-valuetext={formatValue ? display : undefined}
        aria-invalid={message || ariaInvalid ? true : undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => {
          const next = clampNumber(
            Number(event.target.value),
            safeMin,
            safeMax,
          );
          if (value === undefined) setInternal(next);
          onChange?.(next);
        }}
      />
      {marks && marks.length > 0 ? (
        <div className="kt-slider-marks" aria-hidden="true">
          {marks.map((mark, index) => {
            const position =
              safeMax === safeMin
                ? 0
                : clampNumber(
                    ((mark.value - safeMin) / (safeMax - safeMin)) * 100,
                    0,
                    100,
                  );
            return (
              <span
                key={`${mark.value}-${index}`}
                className="kt-slider-mark"
                data-edge={
                  position <= 0 ? "min" : position >= 100 ? "max" : undefined
                }
                style={{ insetInlineStart: `${position}%` }}
              >
                {mark.label ?? mark.value}
              </span>
            );
          })}
        </div>
      ) : null}
      <FieldNote id={noteId} hint={hint} error={message} />
    </div>
  );
}

export function Slider(props: SliderProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <FieldSlot slot="slider">
        <kit.Slider {...props} data-slot="slider-input" />
      </FieldSlot>
    );
  }
  return <SliderFallback {...props} />;
}
