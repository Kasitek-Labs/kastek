import * as React from "react";
import { ArrowLeft, Search } from "@/shared/icons";
import { Link } from "react-router";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";
import { cn } from "@kasitek-labs/ui/utils";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";

export function LabPageLayout({ children }: { children: React.ReactNode }) {
  return <div className="lab-section-stack">{children}</div>;
}

export function LabPage({
  title,
  description,
  actions,
  toolbar,
  summary,
  children,
  className,
  backHref,
  backLabel,
}: {
  title: React.ReactNode;
  description?: string;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  summary?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <section className={cn("lab-page-surface", className)}>
      <header className="lab-page-head lab-page-header">
        <div className="min-w-0">
          {backHref ? (
            <Link to={backHref} className="lab-page-back">
              <ArrowLeft className="size-3.5" />
              {backLabel ?? "Back"}
            </Link>
          ) : null}
          <h1 className="lab-page-title">{title}</h1>
          {description ? <p className="lab-page-description">{description}</p> : null}
        </div>
        {actions}
      </header>
      {toolbar}
      {summary}
      {children ? <div className="lab-page-body">{children}</div> : null}
    </section>
  );
}

export function LabTableSurface({
  children,
  footer,
}: {
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section className="lab-table-surface">
      {children}
      {footer ? <footer className="lab-list-footer">{footer}</footer> : null}
    </section>
  );
}

export function LabSearch({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
}) {
  return (
    <div className="lab-search">
      <Search className="size-4 shrink-0" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
      />
    </div>
  );
}

export function LabStatStrip({
  items,
}: {
  items: Array<{ label: string; value: React.ReactNode; hint?: string }>;
}) {
  return (
    <dl className="lab-stat-strip">
      {items.map((item) => (
        <div className="lab-stat-strip-item" key={item.label} title={item.hint}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LabStatGrid({ children }: { children: React.ReactNode }) {
  return <div className="lab-stats-grid">{children}</div>;
}

export function LabStatCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  href?: string;
}) {
  const content = (
    <>
      <div className="lab-stat-card-head">
        <span>{label}</span>
        {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" /> : null}
      </div>
      <p className="lab-stat-value">{value}</p>
      {hint ? <p className="lab-stat-hint">{hint}</p> : null}
    </>
  );

  if (href) {
    return (
      <Link to={href} className="lab-stat-card">
        {content}
      </Link>
    );
  }

  return <div className="lab-stat-card">{content}</div>;
}

export function LabPill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "danger";
}) {
  return (
    <span className="lab-pill" data-tone={tone}>
      {children}
    </span>
  );
}

export function LabEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="lab-empty-state">
      {Icon ? <Icon className="size-8 text-muted-foreground" /> : null}
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}

export function LabDetailSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Drawer
        open={open}
        onClose={() => onOpenChange(false)}
        title={title}
        description={description}
        footer={footer}
      >
        {children}
      </kit.Drawer>
    );
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[min(440px,94vw)] gap-0 overflow-y-auto p-6 sm:max-w-[440px]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        <div className="mt-5">{children}</div>
        {footer ? <div className="mt-6 border-t pt-4">{footer}</div> : null}
      </SheetContent>
    </Sheet>
  );
}
