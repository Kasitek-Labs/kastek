import * as React from "react";
import { ArrowLeftIcon, SearchIcon } from "./shell/icons.js";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./sheet.js";
import { cn } from "./utils.js";

/**
 * Shared page chrome (Plan 02 whole-frontend extraction): the Lab page
 * layout primitives, generalized for production use. Navigation links
 * render as plain anchors unless the host passes onNavigateItem (Lab and
 * router-based apps inject their navigate function).
 */

type NavigateItem = (href: string) => void;

export function PageLayout({ children }: { children: React.ReactNode }) {
  return <div className="lab-section-stack">{children}</div>;
}

export function Page({
  title,
  description,
  actions,
  toolbar,
  summary,
  children,
  className,
  backHref,
  backLabel,
  onNavigateItem,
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
  onNavigateItem?: NavigateItem;
}) {
  return (
    <section className={cn("lab-page-surface", className)}>
      <header className="lab-page-head lab-page-header">
        <div className="min-w-0">
          {backHref ? (
            <a
              href={backHref}
              className="lab-page-back"
              onClick={(event) => {
                if (!onNavigateItem) return;
                event.preventDefault();
                onNavigateItem(backHref);
              }}
            >
              <ArrowLeftIcon className="size-3.5" />
              {backLabel ?? "Back"}
            </a>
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

export function TableSurface({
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

export function PageSearch({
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
      <SearchIcon className="size-4 shrink-0" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
      />
    </div>
  );
}

export function StatStrip({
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

export function StatGrid({ children }: { children: React.ReactNode }) {
  return <div className="lab-stats-grid">{children}</div>;
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
  onNavigateItem,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  href?: string;
  onNavigateItem?: NavigateItem;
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
      <a
        href={href}
        className="lab-stat-card"
        onClick={(event) => {
          if (!onNavigateItem) return;
          event.preventDefault();
          onNavigateItem(href);
        }}
      >
        {content}
      </a>
    );
  }

  return <div className="lab-stat-card">{content}</div>;
}

export function Pill({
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

export function EmptyState({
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

export function DetailSheet({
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
