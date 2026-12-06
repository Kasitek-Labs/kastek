"use client";

import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useGetAgencyClientSummary } from "@workspace/api-client-react";
import { AgencyShell } from "@/components/agency-shell";
import { Button } from "@kasitek-labs/ui/button";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { EmbeddedWorkspaceProvider } from "@/lib/embedded-workspace";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { PageHeader } from "@/components/engagement-ui";

const tabs = [
  ["", "Overview"],
  ["campaigns", "Campaigns"],
  ["work", "Work"],
  ["approvals", "Approvals"],
  ["reports", "Reports"],
  ["team", "Team"],
  ["portal", "Portal"],
  ["brief", "Business profile"],
] as const;

export default function AgencyClientLayout() {
  const params = useParams();
  const businessId = params.id ?? "";
  const location = useLocation();
  const tabsRef = useRef<HTMLElement>(null);
  const { data, isLoading, error } = useGetAgencyClientSummary(businessId, { enabled: !!businessId });
  const router = useRouter();
  const { data: businesses } = useQuery({
    queryKey: ["agency", "businesses"],
    queryFn: () =>
      tenantFetch<{ businesses: Array<{ id: string; displayName: string }> }>("/api/agency/businesses").then(
        (payload) => payload.businesses,
      ),
  });
  const base = `/app/businesses/${encodeURIComponent(businessId)}`;

  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [location.pathname]);

  if (error) {
    return (
      <AgencyShell mode="agency">
        <div className="p-4 sm:p-8">
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load the client."}
          </p>
        </div>
      </AgencyShell>
    );
  }

  if (isLoading || !data) {
    return (
      <AgencyShell mode="agency">
        <div className="space-y-4 p-4 sm:p-8">
          <Skeleton className="h-12 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </AgencyShell>
    );
  }

  return (
    <AgencyShell mode="agency">
      <EmbeddedWorkspaceProvider clientId={data.client.id} clientSlug={data.client.slug}>
        <div className="space-y-8 p-4 sm:p-8">
          <Link to="/app/businesses" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" />
            Clients
          </Link>
          <PageHeader
            title={data.client.displayName}
            description={
              data.brief.website?.replace(/^https?:\/\//, "") ||
              data.client.primaryContact?.email ||
              "No primary contact"
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                {businesses && businesses.length > 1 ? (
                  <select
                    aria-label="Select client"
                    value={businessId}
                    onChange={(event) => router.push(`/app/businesses/${encodeURIComponent(event.target.value)}`)}
                    className="h-10 max-w-56 rounded-md border border-input bg-card px-3 text-sm"
                  >
                    {businesses.map((business) => (
                      <option key={business.id} value={business.id}>{business.displayName}</option>
                    ))}
                  </select>
                ) : null}
                <Button asChild variant="outline">
                  <Link to={`${base}/settings`}>Settings</Link>
                </Button>
              </div>
            }
          />
          <nav ref={tabsRef} aria-label="Client sections" className="flex gap-1 overflow-x-auto border-b border-border">
            {tabs.map(([slug, label]) => (
              <NavLink
                key={slug || "overview"}
                to={slug ? `${base}/${slug}` : base}
                end={!slug}
                className={({ isActive }) =>
                  `shrink-0 border-b-2 px-3 py-2.5 text-sm transition-colors ${
                    isActive
                      ? "border-ring font-semibold text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <Outlet />
        </div>
      </EmbeddedWorkspaceProvider>
    </AgencyShell>
  );
}
