"use client";

import * as React from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog.js";
import { cn } from "./utils.js";

export interface ConfirmDialogProps {
  /** Controlled open state. Omit for uncontrolled use with a trigger elsewhere. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called when the dialog is dismissed by Cancel, Escape or the overlay. */
  onCancel?: () => void;
  /** Called whenever the dialog closes, including after a successful confirm. */
  onClose?: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  cancelLabel?: React.ReactNode;
  /** Show the pending label and disable both actions while a confirm is in flight. */
  busy?: boolean;
  busyLabel?: React.ReactNode;
  /** Destructive styling for the confirm action. */
  danger?: boolean;
  /** Alias for `danger`. */
  tone?: "default" | "danger";
  /** Called on confirm. A returned promise keeps the dialog open until it settles. */
  onConfirm: () => void | Promise<void>;
  /** Keep the dialog open after a successful confirm. Defaults to false. */
  closeOnConfirm?: boolean;
  /** Focus the safe Cancel action by default. */
  initialFocus?: "cancel" | "confirm";
  /** Additional class names for the dialog content. */
  className?: string;
  /** Additional class names for the dialog content (kept for compatibility). */
  contentClassName?: string;
  /** Additional class names for the confirm action. */
  actionClassName?: string;
  /** Additional class names for the cancel action. */
  cancelClassName?: string;
  onError?: (error: unknown) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Shared confirmation dialog built on Radix AlertDialog. Supports pending
 * state, destructive styling and async error display without native dialogs.
 */
export function ConfirmDialog({
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  onCancel,
  onClose,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  busy = false,
  busyLabel = "Working…",
  danger = false,
  tone,
  onConfirm,
  closeOnConfirm = true,
  initialFocus = "cancel",
  className,
  contentClassName,
  actionClassName,
  cancelClassName,
  onError,
  onEscapeKeyDown,
}: ConfirmDialogProps) {
  const controlled = openProp !== undefined;
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const open = controlled ? openProp : internalOpen;
  const [internalBusy, setInternalBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const pending = busy || internalBusy;
  const pendingRef = React.useRef(pending);
  pendingRef.current = pending;
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (!controlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  const finishClose = React.useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose, setOpen]);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next && pendingRef.current) return;
      if (!next) setError(null);
      setOpen(next);
      if (!next) {
        onCancel?.();
        onClose?.();
      }
    },
    [onCancel, onClose, setOpen],
  );

  const handleConfirm = React.useCallback(async () => {
    if (pendingRef.current) return;
    setError(null);
    let result: void | Promise<void>;
    try {
      result = onConfirm();
    } catch (caught) {
      setError(messageOf(caught));
      onError?.(caught);
      return;
    }
    if (result && typeof (result as Promise<void>).then === "function") {
      setInternalBusy(true);
      try {
        await result;
      } catch (caught) {
        if (mountedRef.current) {
          setInternalBusy(false);
          setError(messageOf(caught));
        }
        onError?.(caught);
        return;
      }
      if (mountedRef.current) setInternalBusy(false);
    }
    if (closeOnConfirm) finishClose();
  }, [closeOnConfirm, finishClose, onConfirm, onError]);

  const isDanger = danger || tone === "danger";

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        className={cn("kt-confirm-dialog", className, contentClassName)}
        onEscapeKeyDown={(event) => {
          if (pendingRef.current) {
            event.preventDefault();
            return;
          }
          onEscapeKeyDown?.(event);
        }}
        onOpenAutoFocus={(event) => {
          if (initialFocus === "confirm") {
            const root = event.currentTarget as HTMLElement | null;
            const action = root?.querySelector<HTMLElement>(
              '[data-slot="alert-dialog-action"]',
            );
            if (action) {
              event.preventDefault();
              action.focus({ preventScroll: true });
            }
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription asChild>
              <div>{description}</div>
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {children ? <div className="kt-confirm-body">{children}</div> : null}
        {error ? (
          <p className="kt-confirm-error" role="alert">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel
            type="button"
            disabled={pending}
            className={cancelClassName}
          >
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            tone={isDanger ? "danger" : "default"}
            disabled={pending}
            aria-busy={pending || undefined}
            className={actionClassName}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
          >
            {pending ? busyLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
