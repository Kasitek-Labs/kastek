"use client";

import * as React from "react";

import { Button } from "./button.js";
import { cn } from "./utils.js";

export interface CopyFieldProps {
  value: string;
  /** Short noun used for the idle action label: `Copy {label}`. */
  label: string;
  copyLabel?: React.ReactNode;
  copiedLabel?: React.ReactNode;
  failedLabel?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  valueClassName?: string;
  buttonClassName?: string;
  /** Milliseconds before copied/failed feedback resets. Defaults to 1500. */
  feedbackDuration?: number;
  onCopy?: (value: string) => void;
}

type CopyStatus = "idle" | "copied" | "error";

async function writeClipboard(value: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  if (typeof document === "undefined") throw new Error("Clipboard unavailable");
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    const ok = typeof document.execCommand === "function" && document.execCommand("copy");
    if (!ok) throw new Error("Clipboard unavailable");
  } finally {
    textarea.remove();
  }
}

/**
 * Read-only value with an explicit copy action and visible copied/failure
 * feedback. The value is never logged or persisted by the adapter.
 */
export function CopyField({
  value,
  label,
  copyLabel,
  copiedLabel = "Copied",
  failedLabel = "Copy failed",
  disabled = false,
  className,
  valueClassName,
  buttonClassName,
  feedbackDuration = 1500,
  onCopy,
}: CopyFieldProps) {
  const [status, setStatus] = React.useState<CopyStatus>("idle");
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const scheduleReset = React.useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    if (feedbackDuration > 0) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setStatus("idle");
      }, feedbackDuration);
    }
  }, [feedbackDuration]);

  const handleCopy = React.useCallback(async () => {
    if (disabled) return;
    try {
      await writeClipboard(value);
      setStatus("copied");
      onCopy?.(value);
    } catch {
      setStatus("error");
    }
    scheduleReset();
  }, [disabled, onCopy, scheduleReset, value]);

  const buttonText =
    status === "copied"
      ? copiedLabel
      : status === "error"
        ? failedLabel
        : copyLabel ?? `Copy ${label}`;

  return (
    <div
      data-slot="copy-field"
      data-state={status}
      className={cn("kt-copy-field", className)}
    >
      <code
        className={cn("kt-copy-field-value", valueClassName)}
        data-slot="copy-field-value"
      >
        {value}
      </code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn("kt-copy-field-button", buttonClassName)}
        disabled={disabled}
        onClick={() => {
          void handleCopy();
        }}
      >
        {buttonText}
      </Button>
      <span className="kt-sr-only" role="status" aria-live="polite">
        {status === "copied"
          ? `${label} copied`
          : status === "error"
            ? `Could not copy ${label}`
            : ""}
      </span>
    </div>
  );
}
