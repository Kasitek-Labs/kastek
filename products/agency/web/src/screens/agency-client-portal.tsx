"use client";

import { Link, useParams } from "react-router-dom";
import { useGetAgencyClientSummary } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export default function AgencyClientPortal() {
  const params = useParams();
  const businessId = params.id ?? "";
  const { data, isLoading } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });

  if (isLoading || !data) return <Skeleton className="h-32 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link to={`/portal/${encodeURIComponent(data.client.slug)}`} target="_blank" rel="noreferrer">Open portal</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/app/settings?tab=Brand">Portal settings</Link>
        </Button>
      </div>
      <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
        The portal uses the agency identity and the client workspace name.
      </p>
    </div>
  );
}
