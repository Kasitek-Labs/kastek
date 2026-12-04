"use client";

import { AgencyShell } from "@/components/agency-shell";
import { useEffect, useState, type FormEvent } from "react";
import Link from "@/lib/link";
import { notifyAgencyBusinessesChanged, openAgencyWorkspace, tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { ArrowLeft, ArrowUpRight, Check, Copy, Globe2 } from "lucide-react";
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
  const [reportingTimezone, setReportingTimezone] = useState("UTC");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void tenantFetch<{ business: Business; reportingTimezone: string }>(`/api/agency/businesses/${encodeURIComponent(businessId)}`)
      .then((result) => {
        if (!active) return;
        setBusiness(result.business);
        setDisplayName(result.business.displayName);
        setReportingTimezone(result.reportingTimezone || "UTC");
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

  async function copyPortalLink() {
    if (!business) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/portal/${business.slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy the portal link.");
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
        <div className="mx-auto max-w-6xl">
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
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Manage this client workspace and how its team accesses it.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" className="min-h-10">
                <Link href={`/portal/${encodeURIComponent(business.slug)}`}>Preview portal <ArrowUpRight className="size-4" aria-hidden="true" /></Link>
              </Button>
              <Button type="button" className="min-h-10" onClick={() => openAgencyWorkspace(business.slug)}>Open workspace</Button>
            </div>
          </header>

          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
            <form onSubmit={save} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
              <div className="border-b border-border px-5 py-4 sm:px-6">
                <h2 className="text-sm font-semibold">Client details</h2>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">The name and reporting settings for this client workspace.</p>
              </div>
              <div className="grid gap-5 px-5 py-5 sm:px-6">
                <div className="grid gap-2">
                  <Label htmlFor="business-display-name">Client name</Label>
                  <Input id="business-display-name" required minLength={2} maxLength={80} value={displayName} onChange={(event) => { setDisplayName(event.target.value); setSaved(false); }} className="h-10 shadow-none" />
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label>Workspace link</Label>
                    <Input value={`/portal/${business.slug}`} readOnly className="h-10 bg-muted font-mono text-xs shadow-none" aria-label="Workspace link" />
                  </div>
                  <div className="grid gap-2">
                    <Label>Reporting time zone</Label>
                    <Input value={reportingTimezone} readOnly className="h-10 bg-muted shadow-none" aria-label="Reporting time zone" />
                  </div>
                </div>
              </div>
              {saved ? <p role="status" className="mx-5 mb-4 flex items-center gap-2 text-sm text-primary sm:mx-6"><Check className="size-4" aria-hidden="true" />Client saved.</p> : null}
              {error ? <p role="alert" className="mx-5 mb-4 text-sm text-destructive sm:mx-6">{error}</p> : null}
              <div className="flex justify-end border-t border-border px-5 py-4 sm:px-6">
                <Button type="submit" loading={saving} loadingLabel="Saving…" className="min-h-10">Save changes</Button>
              </div>
            </form>

            <aside className="min-w-0 space-y-4">
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Client portal</h2>
                  <Globe2 className="size-4 text-muted-foreground" aria-hidden="true" />
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">Share this link with the client team.</p>
                <code className="mt-3 block overflow-hidden text-ellipsis rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">/portal/{business.slug}</code>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void copyPortalLink()}>
                  <Copy className="size-3.5" aria-hidden="true" /> {copied ? "Copied" : "Copy link"}
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <h2 className="text-sm font-semibold">Portal design</h2>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">The agency portal design applies to every client workspace.</p>
                <Link href="/app/settings?tab=Brand" className="mt-3 inline-flex text-xs font-medium underline underline-offset-4">Edit portal design</Link>
              </div>
            </aside>
          </div>
        </div>
      </main>
    </AgencyShell>
  );
}
