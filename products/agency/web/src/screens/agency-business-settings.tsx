"use client";

import { AgencyShell } from "@/components/agency-shell";
import { useEffect, useState, type FormEvent } from "react";
import Link from "@/lib/link";
import { notifyAgencyBusinessesChanged, openAgencyWorkspace, tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Business = {
  id: string;
  slug: string;
  displayName: string;
  status: string;
};

export default function AgencyBusinessSettingsScreen({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [business, setBusiness] = useState<Business | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void tenantFetch<{ business: Business }>(`/api/agency/businesses/${encodeURIComponent(businessId)}`)
      .then((result) => {
        if (!active) return;
        setBusiness(result.business);
        setDisplayName(result.business.displayName);
      })
      .catch(() => { if (active) router.replace("/app/businesses"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [businessId, router]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const result = await tenantFetch<{ business: Business }>(
        `/api/agency/businesses/${encodeURIComponent(businessId)}/branding`,
        { method: "PATCH", body: JSON.stringify({ displayName }) },
      );
      setBusiness(result.business);
      setDisplayName(result.business.displayName);
      notifyAgencyBusinessesChanged();
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the client.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !business)
    return (
      <main className="grid min-h-[calc(100dvh-4rem)] place-items-center bg-background text-muted-foreground">
        <p role="status">Loading client…</p>
      </main>
    );

  return (
    <AgencyShell mode="agency">
      <main className="min-h-[calc(100dvh-4rem)] bg-background px-4 py-7 text-foreground sm:px-7 sm:py-10 lg:px-12 lg:py-14">
        <div className="mx-auto max-w-3xl">
          <Link href="/app/businesses" className="inline-flex min-h-9 items-center gap-2 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Clients
          </Link>

          <header className="mt-5 flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{business.displayName}</h1>
                <Badge variant={business.status === "active" ? "default" : "outline"}>{business.status === "active" ? "Active" : business.status}</Badge>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Rename this client or open its workspace.</p>
            </div>
            <Button type="button" className="min-h-10" onClick={() => openAgencyWorkspace(business.slug)}>Open workspace</Button>
          </header>

          <form onSubmit={save} className="mt-8 overflow-hidden rounded-lg border border-border bg-card">
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <h2 className="text-sm font-semibold">Client name</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Used in the agency console and client workspace.</p>
            </div>
            <div className="grid gap-2 px-5 py-5 sm:px-6">
              <Label htmlFor="business-display-name">Name</Label>
              <Input id="business-display-name" required minLength={2} maxLength={80} value={displayName} onChange={(event) => { setDisplayName(event.target.value); setSaved(false); }} className="h-10 shadow-none" />
            </div>
            {saved ? <p role="status" className="mx-5 mb-4 flex items-center gap-2 text-sm text-primary sm:mx-6"><Check className="size-4" aria-hidden="true" />Client saved.</p> : null}
            {error ? <p role="alert" className="mx-5 mb-4 text-sm text-destructive sm:mx-6">{error}</p> : null}
            <div className="flex justify-end border-t border-border px-5 py-4 sm:px-6">
              <Button type="submit" loading={saving} loadingLabel="Saving…" className="min-h-10">Save changes</Button>
            </div>
          </form>
        </div>
      </main>
    </AgencyShell>
  );
}
