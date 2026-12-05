import { useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { getAgencyWorkspaceSlug } from "@/lib/api";

export const CAMPAIGN_STATUSES = ["draft", "active", "paused", "completed", "archived"] as const;
export const DELIVERABLE_STATUSES = [
  "draft",
  "internal_review",
  "changes_requested",
  "client_review",
  "approved",
  "scheduled",
  "published",
  "archived",
] as const;

const LABELS: Record<string, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
  internal_review: "Internal review",
  changes_requested: "Changes requested",
  client_review: "Awaiting approval",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
  submitted: "Submitted",
  social_post: "Social post",
  ad_creative: "Ad creative",
  email: "Email",
  landing_page: "Landing page",
  blog_post: "Blog post",
  report: "Report",
  other: "Other",
};

export function statusLabel(status: string) {
  return LABELS[status] ?? status.replaceAll("_", " ");
}

export function StatusBadge({ status }: { status: string }) {
  const variant =
    status === "client_review" || status === "changes_requested"
      ? "destructive"
      : status === "approved" || status === "published" || status === "completed" || status === "active"
        ? "default"
        : status === "scheduled" || status === "internal_review"
          ? "secondary"
          : "outline";
  return <Badge variant={variant}>{statusLabel(status)}</Badge>;
}

export function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {back ? <div className="mb-2">{back}</div> : null}
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {description ? <p className="mt-2 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap gap-3">{action}</div> : null}
    </header>
  );
}

export function EmptyPanel({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty className="border border-border bg-card py-10">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "No date";
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "No date";
  return new Date(value).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBudget(value: string | null, currency: string) {
  if (!value) return "No budget";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return `${currency} ${value}`;
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency || "USD",
    maximumFractionDigits: 0,
  }).format(amount / 100);
}


export function AssetThumbnail({
  url,
  filename,
  className = "h-40 w-full",
}: {
  url: string;
  filename: string;
  className?: string;
}) {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const slug = getAgencyWorkspaceSlug();
    void fetch(url, {
      credentials: "include",
      headers: slug ? { "x-kasitek-tenant-slug": slug } : undefined,
    })
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("Could not load asset"))))
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch(() => {
        if (active) setSource(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  return source ? (
    <img src={source} alt="" className={`${className} bg-muted object-cover`} />
  ) : (
    <div className={`${className} grid place-items-center bg-muted/40 px-3 text-center text-xs text-muted-foreground`}>{filename}</div>
  );
}
