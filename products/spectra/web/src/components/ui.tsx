import type { ReactNode } from "react";
import { ProductMark } from "@kasitek-labs/ui/brand";
import { CopyField as SharedCopyField } from "@kasitek-labs/ui/copy-field";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@kasitek-labs/ui/dialog";
import {
  EmptyState as SharedEmptyState,
  ErrorBanner as SharedErrorBanner,
  Loading as SharedLoading,
  Notice as SharedNotice,
  RolePill as SharedRolePill,
  StatusPill as SharedStatusPill,
  errorText as sharedErrorText,
} from "@kasitek-labs/ui/feedback";

/*
 * Spectra domain wrappers over public @kasitek-labs/ui adapters. Local names
 * stay the single import surface for pages while the shared package owns the
 * visual implementation, tone mapping, roles and feedback behavior.
 */

export function SpectraMark({ size = 28 }: { size?: number }) {
  return (
    <span className="spectra-mark" aria-hidden="true" style={{ display: "inline-flex" }}>
      <ProductMark product="spectra" size={size} surface="auto" />
    </span>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <SpectraMark size={24} />
      <span className="brand-name">Spectra</span>
      <span className="brand-by">by KasiTek</span>
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  return (
    <SharedStatusPill
      status={status}
      className={`status-pill status-${status.replace(/[^a-z_]/g, "-")}`}
    />
  );
}

export function RolePill({ role }: { role: string }) {
  return <SharedRolePill role={role} className={`role-pill role-${role}`} />;
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <SharedErrorBanner
      error={error}
      onRetry={onRetry}
      className="banner banner-error"
    />
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
}) {
  // Keep the `banner` hook for the approved public auth surface and existing
  // status assertions; shared Callout styling still comes from the design layer.
  return (
    <SharedNotice tone={tone} className={`banner banner-${tone}`}>
      {children}
    </SharedNotice>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <SharedEmptyState
      className="empty"
      title={<strong>{title}</strong>}
      description={children}
    />
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <SharedLoading label={label} className="loading" />;
}

// Shared Radix Dialog wrapper: keeps the existing Modal API for all callsites,
// including title naming, overlay/Escape close, focus trap/restore and busy
// guards enforced by callers that ignore onClose while in flight.
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-describedby={undefined} className={wide ? "sm:max-w-3xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="stack">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

export function CopyField({ value, label }: { value: string; label: string }) {
  // Keep `.copy-field code` for screenshot masking and invite token assertions.
  return <SharedCopyField value={value} label={label} className="copy-field" />;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${Math.round(value * 1000) / 10}%`;
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `$${value.toFixed(4)}`;
}

export function errorText(error: unknown): string {
  return sharedErrorText(error);
}
