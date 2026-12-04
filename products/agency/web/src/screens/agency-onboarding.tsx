"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Mail } from "lucide-react";
import { AgencyShell } from "@/components/agency-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { notifyAgencyBusinessesChanged, TenantApiError, tenantFetch } from "@/lib/api";
import Link from "@/lib/link";
import { useRouter } from "@/lib/navigation";

const CREATE_REQUEST_KEY = "kasitek.agency.create-business-request";

type CreatedClient = {
  business: { id: string; displayName: string };
  adminInvite: { email: string; state: string; emailSent: boolean; activationUrl?: string | null; expiresAt?: string | null } | null;
};

function idempotencyKeyFor(name: string, adminName: string, adminEmail: string, timezone: string) {
  const fingerprint = JSON.stringify({
    name: name.trim(),
    adminName: adminName.trim(),
    adminEmail: adminEmail.trim().toLowerCase(),
    timezone: timezone.trim(),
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
  window.sessionStorage.setItem(CREATE_REQUEST_KEY, JSON.stringify({ fingerprint, key }));
  return key;
}

const timezones = Array.from(new Set([
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  "UTC",
  ...(Intl.supportedValuesOf?.("timeZone") ?? []),
])).sort((left, right) => left.localeCompare(right));

export default function AgencyOnboardingScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [errors, setErrors] = useState<{ name?: string; adminName?: string; adminEmail?: string }>({});
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedClient | null>(null);
  const [sessionStatus, setSessionStatus] = useState<"loading" | "ready" | "error">("loading");
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void tenantFetch("/api/agency/session", { signal: controller.signal })
      .then(() => {
        if (!controller.signal.aborted) setSessionStatus("ready");
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof TenantApiError && reason.status === 401) {
          router.replace("/login");
          return;
        }
        setSessionStatus("error");
      });
    return () => controller.abort();
  }, [router, sessionAttempt]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || sessionStatus !== "ready") return;
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Enter at least two characters.";
    if (adminName.trim().length < 2) next.adminName = "Enter the client admin's name.";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail.trim())) next.adminEmail = "Enter a valid email address.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      event.currentTarget.querySelector<HTMLInputElement>(next.name ? "#business-name" : next.adminName ? "#client-admin-name" : "#client-admin-email")?.focus();
      return;
    }

    setSaving(true);
    setError("");
    try {
      const key = idempotencyKeyFor(name, adminName, adminEmail, timezone);
      const result = await tenantFetch<CreatedClient>("/api/agency/businesses", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({ name, adminName, adminEmail, reportingTimezone: timezone }),
      });
      window.sessionStorage.removeItem(CREATE_REQUEST_KEY);
      notifyAgencyBusinessesChanged();
      setCreated(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the client.");
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setCreated(null);
    setName("");
    setAdminName("");
    setAdminEmail("");
    setErrors({});
    setError("");
  }

  return (
    <AgencyShell mode="agency">
      <section aria-labelledby="new-client-title" className="mx-auto w-full max-w-3xl px-4 py-7 sm:px-8 sm:py-10 lg:px-12 lg:py-14">
        <Link href="/app/businesses" className="inline-flex min-h-9 items-center gap-2 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Clients
        </Link>

        {created ? (
          <div className="mt-6 rounded-lg border border-border bg-card p-6 sm:p-8">
            <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><Check className="size-5" aria-hidden="true" /></span>
            <h1 id="new-client-title" className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">{created.business.displayName} is ready</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">The client workspace has been created.</p>
            {created.adminInvite ? (
              <div className="mt-5 rounded-md border border-border bg-background p-4">
                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{created.adminInvite.emailSent ? `Invite sent to ${created.adminInvite.email}` : `Invite created for ${created.adminInvite.email}`}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{created.adminInvite.emailSent ? "They can use the link in the email to set a password and open the workspace." : "Email delivery is not configured here. Use the invite link below."}</p>
                    {created.adminInvite.activationUrl ? <a href={created.adminInvite.activationUrl} className="mt-3 inline-flex text-xs font-medium underline underline-offset-4">Open invite link</a> : null}
                  </div>
                </div>
              </div>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3">
              <Button type="button" onClick={() => router.push(`/app/businesses/${encodeURIComponent(created.business.id)}`)}>Open client</Button>
              <Button type="button" variant="outline" onClick={reset}>Create another</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-5">
              <p className="text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">New client</p>
              <h1 id="new-client-title" className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Create a client workspace</h1>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">Set up the workspace and invite its first admin.</p>
            </div>

            {sessionStatus === "loading" ? (
              <div role="status" className="mt-8 space-y-5 border-t border-border py-5">
                <span className="sr-only">Loading new client form</span>
                <Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" />
              </div>
            ) : sessionStatus === "error" ? (
              <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border py-4">
                <p role="alert" className="text-sm text-destructive">Could not load the new client form.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => { setSessionStatus("loading"); setSessionAttempt((previous) => previous + 1); }}>Retry</Button>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="mt-8 max-w-2xl">
                <fieldset disabled={saving} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
                  <div className="border-b border-border px-5 py-4 sm:px-6">
                    <h2 className="text-sm font-semibold">Client</h2>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">The workspace name and reporting time zone.</p>
                  </div>
                  <div className="grid gap-5 px-5 py-5 sm:px-6">
                    <div className="grid gap-2">
                      <Label htmlFor="business-name">Client name</Label>
                      <Input id="business-name" required maxLength={80} value={name} onChange={(event) => { setName(event.target.value); setErrors((current) => ({ ...current, name: undefined })); }} aria-invalid={!!errors.name} aria-describedby={errors.name ? "business-name-error" : undefined} placeholder="Harbor Dental" className="h-10 shadow-none" />
                      {errors.name ? <p id="business-name-error" role="alert" className="text-sm text-destructive">{errors.name}</p> : null}
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="business-timezone">Reporting time zone</Label>
                      <Select value={timezone} onValueChange={setTimezone}>
                        <SelectTrigger id="business-timezone" className="h-10 w-full"><SelectValue /></SelectTrigger>
                        <SelectContent className="max-h-80">
                          {timezones.map((zone) => <SelectItem key={zone} value={zone}>{zone.replaceAll("_", " ")}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">Used for reports and scheduled activity.</p>
                    </div>
                  </div>
                  <div className="border-t border-border px-5 py-4 sm:px-6">
                    <h2 className="text-sm font-semibold">Client admin</h2>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">This person receives the workspace invite.</p>
                  </div>
                  <div className="grid gap-5 px-5 py-5 sm:grid-cols-2 sm:px-6">
                    <div className="grid gap-2">
                      <Label htmlFor="client-admin-name">Admin name</Label>
                      <Input id="client-admin-name" required maxLength={120} value={adminName} onChange={(event) => { setAdminName(event.target.value); setErrors((current) => ({ ...current, adminName: undefined })); }} aria-invalid={!!errors.adminName} aria-describedby={errors.adminName ? "client-admin-name-error" : undefined} placeholder="Jordan Mokoena" className="h-10 shadow-none" />
                      {errors.adminName ? <p id="client-admin-name-error" role="alert" className="text-sm text-destructive">{errors.adminName}</p> : null}
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="client-admin-email">Admin email</Label>
                      <Input id="client-admin-email" type="email" required maxLength={320} value={adminEmail} onChange={(event) => { setAdminEmail(event.target.value); setErrors((current) => ({ ...current, adminEmail: undefined })); }} aria-invalid={!!errors.adminEmail} aria-describedby={errors.adminEmail ? "client-admin-email-error" : undefined} placeholder="jordan@harbordental.com" className="h-10 shadow-none" />
                      {errors.adminEmail ? <p id="client-admin-email-error" role="alert" className="text-sm text-destructive">{errors.adminEmail}</p> : null}
                    </div>
                  </div>
                </fieldset>
                {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
                <div className="mt-4 flex flex-wrap justify-end gap-3">
                  <Button asChild variant="ghost" className="min-h-10"><Link href="/app/businesses">Cancel</Link></Button>
                  <Button type="submit" loading={saving} loadingLabel="Creating…" className="min-h-10">Create client <ArrowRight className="size-4" aria-hidden="true" /></Button>
                </div>
              </form>
            )}
          </>
        )}
      </section>
    </AgencyShell>
  );
}
