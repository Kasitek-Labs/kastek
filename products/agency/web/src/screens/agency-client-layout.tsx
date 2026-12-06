"use client";

import { Link, Outlet, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useGetAgencyClientSummary } from "@workspace/api-client-react";
import { Button } from "@kasitek-labs/ui/button";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { ClientHubShell } from "@/components/client-hub-shell";
import { EmbeddedWorkspaceProvider } from "@/lib/embedded-workspace";
import { tenantFetch } from "@/lib/api";

export default function AgencyClientLayout() {
  const params = useParams();
  const businessId = params.id ?? "";
  const { data, isLoading, error } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });
  const { data: businesses } = useQuery({
    queryKey: ["agency", "businesses"],
    queryFn: () =>
      tenantFetch<{ businesses: Array<{ id: string; displayName: string }> }>("/api/agency/businesses").then(
        (payload) => payload.businesses,
      ),
  });
  const base = `/clients/${encodeURIComponent(businessId)}`;

  if (error) {
    return (
      <div className="dashboard-theme grid min-h-dvh place-items-center bg-background p-6">
        <div className="max-w-md space-y-4 text-center">
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load the client."}
          </p>
          <Button asChild variant="outline">
            <Link to="/clients">Clients</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="dashboard-theme min-h-dvh bg-background p-4 sm:p-8">
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="mt-6 h-64 w-full" />
      </div>
    );
  }

  return (
    <EmbeddedWorkspaceProvider clientId={data.client.id} clientSlug={data.client.slug}>
      <ClientHubShell
        client={{
          id: data.client.id,
          displayName: data.client.displayName,
          website:
            data.brief.website?.replace(/^https?:\/\//, "") ||
            data.client.primaryContact?.email ||
            null,
        }}
        businesses={businesses ?? []}
        businessId={businessId}
        basePath={base}
      >
        <Outlet />
      </ClientHubShell>
    </EmbeddedWorkspaceProvider>
  );
}
