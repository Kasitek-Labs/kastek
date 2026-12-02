"use client";

import { AgencyShell } from "@/components/agency-shell";
import { useEffect, useState, type FormEvent } from "react";
import Link from "@/lib/link";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { notifyAgencyBusinessesChanged } from "@/lib/api";

type Business = {
  id: string;
  slug: string;
  displayName: string;
  status: string;
  branding: {
    primaryColor: string | null;
    secondaryColor: string | null;
    logoUrl: string | null;
  };
};

export default function AgencyBusinessSettingsScreen({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [business, setBusiness] = useState<Business | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#0f766e");
  const [secondaryColor, setSecondaryColor] = useState("#e0f2f1");
  const [logoUrl, setLogoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void tenantFetch<{ business: Business }>(
      `/api/agency/businesses/${encodeURIComponent(businessId)}`,
    )
      .then((result) => {
        if (!active) return;
        setBusiness(result.business);
        setDisplayName(result.business.displayName);
        setPrimaryColor(result.business.branding.primaryColor || "#0f766e");
        setSecondaryColor(result.business.branding.secondaryColor || "#e0f2f1");
        setLogoUrl(result.business.branding.logoUrl || "");
      })
      .catch(() => {
        if (active) router.replace("/app/businesses");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessId, router]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const result = await tenantFetch<{ business: Business }>(
        `/api/agency/businesses/${encodeURIComponent(businessId)}/branding`,
        {
          method: "PATCH",
          body: JSON.stringify({
            displayName,
            primaryColor,
            secondaryColor,
            logoUrl: logoUrl.trim() || null,
          }),
        },
      );
      setBusiness(result.business);
      notifyAgencyBusinessesChanged();
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save branding.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !business)
    return (
      <main className="grid min-h-[calc(100dvh-4rem)] place-items-center bg-background text-muted-foreground">
        Loading business…
      </main>
    );

  return (
    <AgencyShell mode="agency">
      <main className="min-h-[calc(100dvh-4rem)] bg-background px-4 py-8 text-foreground sm:px-7">
        <div className="mx-auto max-w-3xl">
          <Link href="/app/businesses" className="text-sm text-muted-foreground hover:text-foreground">
            Businesses
          </Link>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight">{business.displayName}</h1>
          <p className="mt-2 text-muted-foreground">
            Business settings and client-facing branding.
          </p>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            <Link
              href={`/portal/${encodeURIComponent(business.slug)}`}
              className="rounded-md border border-input px-4 py-2.5 font-medium hover:bg-secondary"
            >
              Preview portal
            </Link>
          </div>
          <form onSubmit={save} className="mt-8 grid gap-6 rounded-lg border border-border bg-card p-6">
            <div>
              <label htmlFor="business-display-name" className="text-sm font-medium">
                Business name
              </label>
              <input
                id="business-display-name"
                required
                minLength={2}
                maxLength={80}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="business-primary" className="text-sm font-medium">
                  Primary colour
                </label>
                <input
                  id="business-primary"
                  type="color"
                  value={primaryColor}
                  onChange={(event) => setPrimaryColor(event.target.value)}
                  className="mt-2 h-12 w-full cursor-pointer rounded-md border border-input bg-card p-1 sm:w-24"
                />
              </div>
              <div>
                <label htmlFor="business-secondary" className="text-sm font-medium">
                  Secondary colour
                </label>
                <input
                  id="business-secondary"
                  type="color"
                  value={secondaryColor}
                  onChange={(event) => setSecondaryColor(event.target.value)}
                  className="mt-2 h-12 w-full cursor-pointer rounded-md border border-input bg-card p-1 sm:w-24"
                />
              </div>
            </div>
            <div>
              <label htmlFor="business-logo" className="text-sm font-medium">
                Logo URL <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <input
                id="business-logo"
                type="url"
                value={logoUrl}
                onChange={(event) => setLogoUrl(event.target.value)}
                placeholder="https://example.com/logo.png"
                className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
              />
            </div>
            {saved ? (
              <p role="status" className="text-sm text-primary">
                Branding saved.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={saving}
              className="w-fit rounded-md bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save branding"}
            </button>
          </form>
        </div>
      </main>
    </AgencyShell>
  );
}
