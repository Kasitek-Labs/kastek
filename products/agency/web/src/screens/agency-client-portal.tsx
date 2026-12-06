"use client";

import { Link, useParams } from "react-router-dom";
import { Copy, ExternalLink } from "lucide-react";
import { useGetAgencyClientSummary } from "@workspace/api-client-react";
import { Button } from "@kasitek-labs/ui/button";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { InitialsAvatar, PageHeader, PageSection, WorkspacePage } from "@/components/engagement-ui";

export default function AgencyClientPortal() {
  const params = useParams();
  const businessId = params.id ?? "";
  const { data, isLoading, error } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });

  const link = data ? `${window.location.origin}/portal/${encodeURIComponent(data.client.slug)}` : "";

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Portal link copied" });
    } catch {
      toast({ title: "Could not copy the link" });
    }
  }

  return (
    <WorkspacePage>
      <PageHeader
        title="Portal"
        description="The branded portal for this client's customers."
        action={
          data ? (
            <Button asChild>
              <a href={link} target="_blank" rel="noreferrer">
                <ExternalLink />
                Open portal
              </a>
            </Button>
          ) : null
        }
      />

      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error instanceof Error ? error.message : "Could not load the portal."}
        </p>
      ) : null}

      {isLoading || !data ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <>
          <PageSection title="Portal link" description="Share this with the client's customers.">
            <div className="flex flex-col gap-3 border-y border-border py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <code className="min-w-0 truncate text-sm text-muted-foreground">{link}</code>
              <Button type="button" variant="outline" onClick={() => void copyLink()}>
                <Copy />
                Copy link
              </Button>
            </div>
          </PageSection>

          <PageSection title="Design" description="The portal uses the agency identity and the client workspace name.">
            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-4">
              <div className="flex min-w-0 items-center gap-3">
                <InitialsAvatar name={data.client.displayName} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{data.client.displayName}</p>
                  <p className="truncate text-sm text-muted-foreground">{data.client.slug}</p>
                </div>
              </div>
              <Button asChild variant="outline">
                <Link to="/app/settings?tab=Brand">Edit portal design</Link>
              </Button>
            </div>
          </PageSection>
        </>
      )}
    </WorkspacePage>
  );
}
