"use client";

import { useListClientWork } from "@workspace/api-client-react";
import { ProtectedRoute } from "@/lib/auth";
import { ClientLayout } from "@/components/client-layout";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmptyPanel, formatDateTime, PageHeader, statusLabel } from "@/components/engagement-ui";

export default function ClientWorkScreen() {
  const { data, isLoading, error } = useListClientWork();

  return (
    <ProtectedRoute audience="client">
      <ClientLayout>
        <div className="space-y-8">
          <PageHeader title="Work" description="Published work from your workspace." />
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load published work."}
            </p>
          ) : null}
          {isLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : data?.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {data.map((item) => {
                const caption = typeof item.content.caption === "string"
                  ? item.content.caption
                  : typeof item.content.bodyMarkdown === "string"
                    ? item.content.bodyMarkdown
                    : typeof item.content.primaryText === "string"
                      ? item.content.primaryText
                      : typeof item.content.text === "string"
                        ? item.content.text
                        : "";
                return (
                  <article key={item.id} className="rounded-lg border border-border bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="font-semibold">{item.title}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">{[item.campaignName || "Standalone", statusLabel(item.type), item.channel].filter(Boolean).join(" · ")}</p>
                      </div>
                      <span className="text-xs text-muted-foreground">{formatDateTime(item.updatedAt)}</span>
                    </div>
                    {caption ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted-foreground">{caption}</p> : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyPanel title="No published work yet" description="Published deliverables will appear here." />
          )}
        </div>
      </ClientLayout>
    </ProtectedRoute>
  );
}
