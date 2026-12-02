"use client";

import { AgencyShell } from "@/components/agency-shell";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "@/lib/navigation";
import { tenantFetch } from "@/lib/api";
import { useAgencyContext } from "@/lib/agency-context-provider";

const CREATE_REQUEST_KEY = "kasitek.agency.create-business-request";

function idempotencyKeyFor(name: string, timezone: string, color: string) {
  const fingerprint = JSON.stringify({
    name: name.trim(),
    timezone: timezone.trim(),
    color: color.toLowerCase(),
  });
  const stored = window.sessionStorage.getItem(CREATE_REQUEST_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as { fingerprint?: unknown; key?: unknown };
      if (parsed.fingerprint === fingerprint && typeof parsed.key === "string")
        return parsed.key;
    } catch {}
  }
  const key = crypto.randomUUID();
  window.sessionStorage.setItem(
    CREATE_REQUEST_KEY,
    JSON.stringify({ fingerprint, key }),
  );
  return key;
}

export default function AgencyOnboardingScreen() {
  const router = useRouter();
  const { displayName } = useAgencyContext();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [primaryColor, setPrimaryColor] = useState("#0f766e");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {}
    void tenantFetch<{ identity: { email: string } }>("/api/agency/session")
      .then((result) => setEmail(result.identity.email))
      .catch(() => router.replace("/login"))
      .finally(() => setLoading(false));
  }, [router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const key = idempotencyKeyFor(name, timezone, primaryColor);
      const result = await tenantFetch<{ business: { id: string } }>(
        "/api/agency/businesses",
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({ name, reportingTimezone: timezone, primaryColor }),
        },
      );
      window.sessionStorage.removeItem(CREATE_REQUEST_KEY);
      router.replace(`/app/businesses/${encodeURIComponent(result.business.id)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the business.");
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <main className="grid min-h-[calc(100dvh-4rem)] place-items-center bg-background text-muted-foreground">
        Loading…
      </main>
    );

  return (
    <AgencyShell mode="agency">
      <main className="min-h-[calc(100dvh-4rem)] bg-background px-4 py-8 text-foreground sm:px-7">
        <div className="mx-auto max-w-2xl">
          <p className="text-sm text-muted-foreground">{displayName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Create a business</h1>
          <p className="mt-2 text-muted-foreground">
            Add a client workspace. You can change its branding later.
          </p>
          <form onSubmit={onSubmit} className="mt-8 space-y-5 rounded-lg border border-border bg-card p-6">
            <div>
              <label htmlFor="business-name" className="text-sm font-medium">
                Business name
              </label>
              <input
                id="business-name"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="business-timezone" className="text-sm font-medium">
                  Reporting time zone
                </label>
                <input
                  id="business-timezone"
                  value={timezone}
                  onChange={(event) => setTimezone(event.target.value)}
                  className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
                />
              </div>
              <div>
                <label htmlFor="business-color" className="text-sm font-medium">
                  Brand colour
                </label>
                <input
                  id="business-color"
                  type="color"
                  value={primaryColor}
                  onChange={(event) => setPrimaryColor(event.target.value)}
                  className="mt-2 h-12 w-full cursor-pointer rounded-md border border-input bg-card p-1 sm:w-24"
                />
              </div>
            </div>
            {email ? (
              <p className="text-sm text-muted-foreground">
                Signed in as <span className="text-foreground">{email}</span>
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={saving || name.trim().length < 2}
              className="rounded-md bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Creating…" : "Create business"}
            </button>
          </form>
        </div>
      </main>
    </AgencyShell>
  );
}
