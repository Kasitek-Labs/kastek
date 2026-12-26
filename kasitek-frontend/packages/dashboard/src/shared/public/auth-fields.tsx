import * as React from "react";

import styles from "./auth-pages.module.css";

type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
  disabled?: boolean;
  readOnly?: boolean;
  name?: string;
};

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(
    {
      id,
      label,
      value,
      onChange,
      type = "text",
      autoComplete,
      placeholder,
      error,
      hint,
      disabled,
      readOnly,
      name,
    },
    ref,
  ) {
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <input
          ref={ref}
          id={id}
          name={name ?? id}
          className={styles.input}
          type={type}
          value={value}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        {error ? (
          <p id={`${id}-error`} className={styles.fieldError} role="alert">
            {error}
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className={styles.hint}>
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);

type PasswordFieldProps = Omit<TextFieldProps, "type" | "readOnly">;

export const PasswordField = React.forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField(
    {
      id,
      label,
      value,
      onChange,
      autoComplete,
      error,
      hint,
      disabled,
      name,
    },
    ref,
  ) {
    const [visible, setVisible] = React.useState(false);
    return (
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor={id}>
            {label}
          </label>
        </div>
        <div className={styles.passwordWrap}>
          <input
            ref={ref}
            id={id}
            name={name ?? id}
            className={styles.input}
            type={visible ? "text" : "password"}
            value={value}
            autoComplete={autoComplete}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            onChange={(event) => onChange(event.target.value)}
          />
          <button
            type="button"
            className={styles.passwordToggle}
            onClick={() => setVisible((current) => !current)}
            disabled={disabled}
            aria-controls={id}
            aria-pressed={visible}
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          >
            {visible ? "Hide" : "Show"}
          </button>
        </div>
        {error ? (
          <p id={`${id}-error`} className={styles.fieldError} role="alert">
            {error}
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className={styles.hint}>
            {hint}
          </p>
        ) : null}
      </div>
    );
  },
);
