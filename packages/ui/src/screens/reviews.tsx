import * as React from "react";
import { SearchXIcon } from "../shell/icons.js";

import { Button } from "../button.js";
import { EmptyState, Page, PageLayout, Pill } from "../page.js";
import { Skeleton } from "../skeleton.js";
import { cn } from "../utils.js";

/**
 * Shared Reviews/Approvals screen (Plan 03 C14).
 * One approval-queue list for agency workspace and client-portal
 * surfaces: status tabs with counts, due-date rows, loading/error/
 * empty states. Adapters supply deliverable records and navigation
 * (agency workspace approvals, client portal approvals); the Lab
 * editorial review queue remains the campaigns-workspace surface
 * (Content Studio slot graduation is tracked separately).
 */

export type SharedReviewItem = {
  id: string;
  title: string;
  metaLabel?: string;
  dueLabel?: string;
  status: string;
  statusLabel?: string;
};

export type ReviewsScreenProps = {
  title?: string;
  description?: string;
  items: SharedReviewItem[];
  tabs: { value: string; label: string }[];
  initialTab?: string;
  emptyByTab?: Record<string, { title: string; description?: string }>;
  defaultEmpty?: { title: string; description?: string };
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpenItem: (id: string) => void;
  headerActions?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
  backHref?: string;
  /** Render without Page chrome (embedded in a host shell, e.g. client portal). */
  bare?: boolean;
};

function statusTone(status: string): "success" | "warning" | "info" | "danger" | "neutral" {
  const lower = status.toLowerCase();
  if (lower.includes("approved")) return "success";
  if (lower.includes("changes")) return "warning";
  if (lower.includes("review") || lower.includes("pending")) return "info";
  if (lower.includes("reject") || lower.includes("fail")) return "danger";
  return "neutral";
}

export function ReviewsScreen({
  title = "Approvals",
  description,
  items,
  tabs,
  initialTab,
  emptyByTab,
  defaultEmpty,
  loading = false,
  error,
  onRetry,
  onOpenItem,
  headerActions,
  onNavigateItem,
  backHref,
  bare = false,
}: ReviewsScreenProps) {
  const [tab, setTab] = React.useState(initialTab ?? tabs[0]?.value ?? "all");
  const visible = items.filter((item) => tab === "all" || item.status === tab);
  const empty = emptyByTab?.[tab] ?? defaultEmpty ?? { title: "Nothing here yet" };

  const body = (
    <>
      {error ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span>{error}</span>
          {onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
          ) : null}
        </div>
      ) : null}

      {tabs.length > 1 ? (
        <nav className="lab-tabs mb-3" aria-label="Review status">
          {tabs.map((option) => (
            <button
              key={option.value}
              type="button"
              className={cn("lab-tab", tab === option.value && "is-active")}
              aria-current={tab === option.value ? "page" : undefined}
              aria-pressed={tab === option.value}
              onClick={() => setTab(option.value)}
            >
              {option.label}
              <span className="lab-tab-count">{items.filter((i) => i.status === option.value).length}</span>
            </button>
          ))}
        </nav>
      ) : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : visible.length ? (
        <div className="lab-section divide-y">
          {visible.map((item) => (
            <button
              key={item.id}
              type="button"
              className="flex w-full flex-col gap-2 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 md:flex-row md:items-center md:justify-between md:gap-6"
              onClick={() => onOpenItem(item.id)}
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{item.title}</p>
                {item.metaLabel ? <p className="mt-0.5 text-sm text-muted-foreground">{item.metaLabel}</p> : null}
              </div>
              <div className="flex items-center gap-4">
                {item.dueLabel ? <span className="text-sm text-muted-foreground">{item.dueLabel}</span> : null}
                <Pill tone={statusTone(item.status)}>{item.statusLabel ?? item.status.replaceAll("_", " ")}</Pill>
              </div>
            </button>
          ))}
        </div>
      ) : !error ? (
        <EmptyState icon={SearchXIcon} title={empty.title} description={empty.description} />
      ) : null}
    </>
  );

  if (bare) return body;

  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        actions={headerActions}
        backHref={backHref}
        backLabel="Back"
        onNavigateItem={onNavigateItem}
      >
        {body}
      </Page>
    </PageLayout>
  );
}
