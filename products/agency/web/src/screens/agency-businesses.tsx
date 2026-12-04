"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Ellipsis, Search } from "lucide-react";
import { AgencyShell } from "@/components/agency-shell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { openAgencyWorkspace, TenantApiError, tenantFetch } from "@/lib/api";
import Link from "@/lib/link";
import { useRouter } from "@/lib/navigation";

type Business = {
  id: string;
  slug: string;
  displayName: string;
  branding?: {
    primaryColor: string | null;
  } | null;
};

function ClientRow({ business }: { business: Business }) {
  const { id, slug, displayName } = business;
  const initials = displayName.trim().split(/\s+/).slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
  const colour = business.branding?.primaryColor;

  return (
    <li className="flex min-w-0 items-center gap-1 border-b border-border hover:bg-accent/40">
      <Link
        href={`/app/businesses/${encodeURIComponent(id)}`}
        className="flex min-h-[calc(var(--density-table-row)+16px)] min-w-0 flex-1 items-center gap-3 rounded-sm px-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        aria-label={`Manage ${displayName}`}
      >
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-xs font-semibold text-foreground"
          style={colour ? { backgroundColor: `color-mix(in srgb, ${colour} 42%, #121212)`, color: "#fff" } : undefined}
        >
          {initials}
        </span>
        <span className="min-w-0 flex-1 wrap-anywhere py-2 text-sm font-medium sm:text-base">{displayName}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="mr-1" aria-label={`Actions for ${displayName}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/app/businesses/${encodeURIComponent(id)}`}>Manage client</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <button type="button" className="w-full text-left" onClick={() => openAgencyWorkspace(slug)}>Open workspace</button>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/portal/${encodeURIComponent(slug)}`}>Preview portal</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

export default function AgencyBusinessesScreen() {
  const router = useRouter();
  const [businesses, setBusinesses] = useState<Business[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void tenantFetch<{ businesses: Business[] }>("/api/agency/businesses", { signal: controller.signal })
      .then(({ businesses }) => {
        if (!controller.signal.aborted) setBusinesses(businesses);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof TenantApiError && reason.status === 401) {
          router.replace("/login");
          return;
        }
        setError(true);
      });
    return () => controller.abort();
  }, [attempt, router]);

  const query = search.trim().toLowerCase();
  const visibleBusinesses = businesses?.filter(({ displayName }) => displayName.toLowerCase().includes(query));

  return (
    <AgencyShell mode="agency">
      <section aria-labelledby="clients-title" className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-8 sm:py-10 lg:px-12 lg:py-14">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 id="clients-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">Clients</h1>
          <Button asChild className="min-h-10">
            <Link href="/onboarding">Create client</Link>
          </Button>
        </header>
        {businesses?.length ? (
          <InputGroup className="mt-6 h-10 max-w-sm bg-transparent shadow-none dark:bg-transparent">
            <InputGroupAddon aria-hidden="true"><Search /></InputGroupAddon>
            <InputGroupInput
              aria-label="Search clients"
              placeholder="Search clients"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </InputGroup>
        ) : null}
        <div className="mt-6 border-t border-border">
          {error ? (
            <div className="flex flex-wrap items-center gap-3 py-4">
              <p role="alert" className="text-sm text-destructive">Could not load clients.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(false);
                  setAttempt((previous) => previous + 1);
                }}
              >
                Retry
              </Button>
            </div>
          ) : !visibleBusinesses ? (
            <div role="status" className="space-y-3 py-4">
              <span className="sr-only">Loading clients</span>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : visibleBusinesses.length ? (
            <ul aria-label="Clients">
              {visibleBusinesses.map((business) => <ClientRow key={business.id} business={business} />)}
            </ul>
          ) : (
            <p role="status" className="py-6 text-sm text-muted-foreground">
              {query ? "No matching clients" : "No clients yet"}
            </p>
          )}
        </div>
      </section>
    </AgencyShell>
  );
}
