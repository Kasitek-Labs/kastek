"use client";

import * as React from "react";
import { PiLock as LockIcon, PiWarning as TriangleAlertIcon } from "react-icons/pi";

import { Badge } from "./badge.js";
import { Button } from "./button.js";
import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export type FeedbackTone = "info" | "success" | "warning" | "error";
export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";
export type DesignTone = "neutral" | "success" | "warning" | "danger" | "info";

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface NoticeProps
  extends Omit<React.ComponentPropsWithoutRef<"div">, "children" | "title"> {
  tone?: FeedbackTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
}

/** Shared callout with Spectra-compatible `info/success/warning/error` tones. */
export function Notice({
  tone = "info",
  title,
  children,
  className,
  role,
  ...props
}: NoticeProps) {
  const resolvedRole = role ?? (tone === "error" ? "alert" : "status");
  return (
    <div
      {...props}
      data-slot="notice"
      data-tone={tone}
      role={resolvedRole}
      className={cn("kt-callout kt-notice", `kt-notice-${tone}`, className)}
    >
      {title ? <strong className="kt-notice-title">{title}</strong> : null}
      {children}
    </div>
  );
}

export interface ErrorBannerProps {
  error: unknown;
  onRetry?: () => void;
  retryLabel?: React.ReactNode;
  className?: string;
}

export function ErrorBanner({
  error,
  onRetry,
  retryLabel = "Retry",
  className,
}: ErrorBannerProps) {
  if (!error) return null;
  const message = errorText(error);
  return (
    <Notice
      tone="error"
      role="alert"
      className={cn("kt-error-banner", className)}
    >
      <span>{message}</span>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
        >
          {retryLabel}
        </Button>
      ) : null}
    </Notice>
  );
}

function statusToneFor(status: string): StatusTone {
  const normalized = status.trim().toLowerCase();
  if (
    [
      "passed",
      "pass",
      "succeeded",
      "success",
      "active",
      "online",
      "complete",
      "completed",
      "ok",
      "healthy",
      "approved",
      "published",
      "resolved",
      "promoted",
      "available",
      "connected",
      "ready",
    ].includes(normalized)
  ) {
    return "success";
  }
  if (
    [
      "failed",
      "fail",
      "failure",
      "error",
      "errored",
      "cancelled",
      "canceled",
      "rejected",
      "revoked",
      "offline",
      "quarantined",
      "invalid",
      "blocked",
      "regressed",
      "denied",
      "disconnected",
      "destructive",
    ].includes(normalized)
  ) {
    return "danger";
  }
  if (
    [
      "pending",
      "warning",
      "warn",
      "paused",
      "queued",
      "stale",
      "draft",
      "degraded",
      "waiting",
      "archived",
      "retrying",
      "reconnecting",
    ].includes(normalized)
  ) {
    return "warning";
  }
  if (
    [
      "running",
      "starting",
      "connecting",
      "in_progress",
      "in-progress",
      "validating",
      "loading",
      "syncing",
      "promoting",
    ].includes(normalized)
  ) {
    return "info";
  }
  return "neutral";
}

export interface StatusPillProps {
  status: string;
  tone?: StatusTone;
  label?: React.ReactNode;
  className?: string;
  title?: string;
}

export function StatusPill({
  status,
  tone,
  label,
  className,
  title,
}: StatusPillProps) {
  const resolvedTone = tone ?? statusToneFor(status);
  const text = label ?? status.replaceAll("_", " ");
  const variant = resolvedTone === "danger" ? "destructive" : "secondary";
  return (
    <span
      data-slot="status-pill"
      data-status={status}
      data-tone={resolvedTone}
      title={title}
    >
      <Badge
        variant={variant}
        className={cn("kt-status-pill", `kt-status-pill-${resolvedTone}`, className)}
      >
        {text}
      </Badge>
    </span>
  );
}

function roleTone(role: string): StatusTone {
  const normalized = role.trim().toLowerCase();
  if (normalized === "owner" || normalized === "admin") return "accent";
  if (normalized === "editor" || normalized === "member") return "info";
  return "neutral";
}

export interface RolePillProps {
  role: string;
  tone?: StatusTone;
  className?: string;
}

export function RolePill({ role, tone, className }: RolePillProps) {
  return (
    <StatusPill
      status={role}
      tone={tone ?? roleTone(role)}
      label={role}
      className={cn("kt-role-pill", className)}
    />
  );
}

export interface EmptyStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Alias for description, matching the legacy Spectra EmptyState API. */
  children?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  headingLevel?: 2 | 3 | 4;
  tone?: "accent" | "neutral" | "danger" | "info" | "success" | "warning";
  className?: string;
}

export function EmptyState({
  title,
  description,
  children,
  icon,
  actions,
  headingLevel = 3,
  tone,
  className,
}: EmptyStateProps) {
  const kit = useDesignPilotKit();
  const body = description ?? children;
  if (kit) {
    return (
      <kit.EmptyState
        data-slot="empty-state"
        title={title}
        description={body}
        icon={icon}
        actions={actions}
        headingLevel={headingLevel}
        tone={tone}
        className={className}
      />
    );
  }
  return (
    <div data-slot="empty-state" className={cn("kt-empty-state", className)}>
      {icon !== null && icon !== undefined ? (
        <span
          className="kt-empty-icon"
          data-tone={tone ?? "accent"}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      {React.createElement(
        `h${headingLevel}`,
        { className: "kt-empty-title" },
        title,
      )}
      {body ? <p className="kt-empty-desc">{body}</p> : null}
      {actions ? <div className="kt-empty-actions">{actions}</div> : null}
    </div>
  );
}

export interface LoadingProps {
  label?: React.ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** Inline loading status with a tokenized spinner and visible label. */
export function Loading({
  label = "Loading…",
  size = "sm",
  className,
}: LoadingProps) {
  return (
    <Spinner
      size={size}
      className={cn("kt-loading", className)}
      data-slot="loading"
      role="status"
      aria-live="polite"
    >
      {label}
    </Spinner>
  );
}

export interface SpinnerProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "children"> {
  size?: "sm" | "md" | "lg";
  label?: string;
  children?: React.ReactNode;
  "data-slot"?: string;
}

export function Spinner({
  size = "md",
  label,
  children,
  className,
  role,
  "aria-label": ariaLabel,
  "data-slot": dataSlot,
  ...props
}: SpinnerProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Spinner
        {...props}
        size={size}
        label={label}
        className={className}
        role={role}
        aria-label={ariaLabel}
        data-slot={dataSlot ?? "spinner"}
      >
        {children}
      </kit.Spinner>
    );
  }
  return (
    <span
      {...props}
      data-slot={dataSlot ?? "spinner"}
      role={role ?? "status"}
      aria-label={ariaLabel ?? label ?? (children ? undefined : "Loading")}
      className={cn("kt-spinner-wrap", className)}
    >
      <span className="kt-spinner" data-size={size} aria-hidden="true" />
      {children ? <span className="kt-spinner-text">{children}</span> : null}
    </span>
  );
}

export interface CalloutProps
  extends Omit<React.ComponentPropsWithoutRef<"div">, "title"> {
  tone?: DesignTone;
  title?: React.ReactNode;
}

export function Callout({
  tone = "info",
  title,
  children,
  className,
  ...props
}: CalloutProps) {
  return (
    <div
      {...props}
      data-slot="callout"
      data-tone={tone}
      className={cn("kt-callout", className)}
    >
      {title ? <strong className="kt-notice-title">{title}</strong> : null}
      {children}
    </div>
  );
}

export interface ErrorStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  code?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  headingLevel?: 2 | 3 | 4;
  className?: string;
  onRetry?: () => void;
  retryLabel?: React.ReactNode;
}

export function ErrorState({
  title,
  description,
  code,
  icon,
  actions,
  headingLevel = 3,
  className,
  onRetry,
  retryLabel = "Retry",
}: ErrorStateProps) {
  const kit = useDesignPilotKit();
  const resolvedActions =
    actions ??
    (onRetry ? (
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    ) : undefined);
  const resolvedIcon =
    icon === null ? null : (icon ?? <TriangleAlertIcon aria-hidden="true" />);
  if (kit) {
    return (
      <kit.ErrorState
        data-slot="error-state"
        title={title}
        description={description}
        code={code}
        icon={resolvedIcon}
        actions={resolvedActions}
        headingLevel={headingLevel}
        className={className}
      />
    );
  }
  return (
    <div data-slot="error-state" className={cn("kt-error-state", className)}>
      {resolvedIcon !== null ? (
        <span className="kt-empty-icon" data-tone="danger" aria-hidden="true">
          {resolvedIcon}
        </span>
      ) : null}
      <div className="kt-error-copy">
        {React.createElement(
          `h${headingLevel}`,
          { className: "kt-empty-title" },
          title,
        )}
        {description ? <p className="kt-empty-desc">{description}</p> : null}
        {code ? <code className="kt-error-code">{code}</code> : null}
      </div>
      {resolvedActions ? (
        <div className="kt-error-actions">{resolvedActions}</div>
      ) : null}
    </div>
  );
}

export interface PermissionDeniedProps
  extends Omit<React.ComponentPropsWithoutRef<"div">, "title" | "children"> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: readonly React.ReactNode[];
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

export function PermissionDenied({
  title = "Access required",
  description,
  icon,
  actions,
  meta,
  headingLevel = 3,
  className,
  ...props
}: PermissionDeniedProps) {
  const kit = useDesignPilotKit();
  const uid = React.useId();
  const headingId = `kt-denied-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { "aria-labelledby": labelledBy, ...rest } = props;
  const resolvedIcon =
    icon === null ? null : (icon ?? <LockIcon aria-hidden="true" />);
  if (kit) {
    return (
      <kit.PermissionDenied
        {...rest}
        title={title}
        description={description}
        icon={resolvedIcon}
        actions={actions}
        meta={meta}
        headingLevel={headingLevel}
        className={className}
        data-slot="permission-denied"
        aria-labelledby={labelledBy}
      />
    );
  }
  return (
    <div
      {...rest}
      data-slot="permission-denied"
      className={cn("kt-denied", className)}
      aria-labelledby={labelledBy ?? headingId}
    >
      {resolvedIcon !== null ? (
        <span className="kt-empty-icon" data-tone="info" aria-hidden="true">
          {resolvedIcon}
        </span>
      ) : null}
      {React.createElement(
        `h${headingLevel}`,
        { id: headingId, className: "kt-denied-title" },
        title,
      )}
      {description ? <p className="kt-denied-desc">{description}</p> : null}
      {actions ? <div className="kt-empty-actions">{actions}</div> : null}
      {meta && meta.length > 0 ? (
        <div className="kt-denied-meta">
          {meta.map((item, index) => (
            <React.Fragment key={index}>
              {index > 0 ? (
                <span className="kt-denied-sep" aria-hidden="true" />
              ) : null}
              <span>{item}</span>
            </React.Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface UnsupportedPanelProps {
  message: React.ReactNode;
  replacement?: React.ReactNode;
  className?: string;
}

/** Shared warning callout for capability-gated/unsupported workflows. */
export function UnsupportedPanel({
  message,
  replacement,
  className,
}: UnsupportedPanelProps) {
  return (
    <Notice tone="warning" role="status" className={cn("kt-unsupported-panel", className)}>
      <div>
        <strong>Not supported in this mode.</strong> {message}
        {replacement ? (
          <div className="kt-unsupported-replacement">
            <span className="kt-muted">What to use instead: </span>
            {replacement}
          </div>
        ) : null}
      </div>
    </Notice>
  );
}
