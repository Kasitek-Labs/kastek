"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Globe2 } from "lucide-react";
import { AgencyShell } from "@/components/agency-shell";
import { ColourInput } from "@/components/colour-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { notifyAgencyBusinessesChanged, TenantApiError, tenantFetch } from "@/lib/api";
import Link from "@/lib/link";
import { useRouter } from "@/lib/navigation";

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

const timezones = Intl.supportedValuesOf?.("timeZone") ?? [];

function validateTimezone(input: string) {
  const timezone = input.trim() || "UTC";
  if (!/^[A-Za-z0-9/_+\-]{1,64}$/.test(timezone)) return "Enter a valid time zone.";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return "";
  } catch {
    return "Enter a valid time zone.";
  }
}

function initials(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "").join("").toUpperCase() || "NC";
}

export default function AgencyOnboardingScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [browserTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [timezone, setTimezone] = useState(browserTimezone);
  const [timezoneError, setTimezoneError] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#0f766e");
  const [error, setError] = useState("");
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
    const nextNameError = name.trim().length < 2 ? "Enter at least two characters." : "";
    const nextTimezoneError = validateTimezone(timezone);
    setNameError(nextNameError);
    setTimezoneError(nextTimezoneError);
    if (nextNameError || nextTimezoneError) {
      event.currentTarget.querySelector<HTMLInputElement>(
        nextNameError ? "#business-name" : "#business-timezone",
      )?.focus();
      return;
    }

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
      notifyAgencyBusinessesChanged();
      router.replace(`/app/businesses/${encodeURIComponent(result.business.id)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the client.");
    } finally {
      setSaving(false);
    }
  }

  const previewName = name.trim() || "New client";

  return (
    <AgencyShell mode="agency">
      <section aria-labelledby="new-client-title" className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-8 sm:py-10 lg:px-12 lg:py-14">
        <Link href="/app/businesses" className="inline-flex min-h-9 items-center gap-2 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Clients
        </Link>

        <div className="mt-5 max-w-2xl">
          <p className="text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">New client</p>
          <h1 id="new-client-title" className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Create a client workspace</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Set up the workspace and its customer-facing portal. You can add the client team after creation.
          </p>
        </div>

        {sessionStatus === "loading" ? (
          <div role="status" className="mt-8 space-y-5 border-t border-border py-5">
            <span className="sr-only">Loading new client form</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : sessionStatus === "error" ? (
          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border py-4">
            <p role="alert" className="text-sm text-destructive">Could not load the new client form.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => { setSessionStatus("loading"); setSessionAttempt((previous) => previous + 1); }}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
            <form onSubmit={onSubmit} className="min-w-0">
              <fieldset disabled={saving} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
                <div className="border-b border-border px-5 py-4 sm:px-6">
                  <h2 className="text-sm font-semibold">Client details</h2>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">The name and time zone used across the client workspace.</p>
                </div>
                <div className="grid gap-5 px-5 py-5 sm:px-6">
                  <div className="grid gap-2">
                    <Label htmlFor="business-name">Client name</Label>
                    <Input
                      id="business-name"
                      required
                      maxLength={80}
                      value={name}
                      onChange={(event) => { setName(event.target.value); if (nameError) setNameError(""); }}
                      aria-invalid={!!nameError}
                      aria-describedby={nameError ? "business-name-error" : "business-name-help"}
                      placeholder="Harbor Dental"
                      className="h-10 shadow-none"
                    />
                    {nameError ? <p id="business-name-error" role="alert" className="text-sm text-destructive">{nameError}</p>
                      : <p id="business-name-help" className="text-xs text-muted-foreground">This appears in the workspace and its portal.</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="business-timezone">Reporting time zone</Label>
                    <Input
                      id="business-timezone"
                      list="reporting-time-zones"
                      maxLength={64}
                      value={timezone}
                      onChange={(event) => { setTimezone(event.target.value); if (timezoneError) setTimezoneError(""); }}
                      aria-invalid={!!timezoneError}
                      aria-describedby={timezoneError ? "business-timezone-error" : "business-timezone-help"}
                      autoComplete="off"
                      className="h-10 shadow-none"
                    />
                    <datalist id="reporting-time-zones">
                      {Array.from(new Set([browserTimezone, "UTC", ...timezones])).map((zone) => <option key={zone} value={zone} />)}
                    </datalist>
                    {timezoneError ? <p id="business-timezone-error" role="alert" className="text-sm text-destructive">{timezoneError}</p>
                      : <p id="business-timezone-help" className="text-xs text-muted-foreground">Used for reports and scheduled activity.</p>}
                  </div>
                </div>
                <div className="border-t border-border px-5 py-4 sm:px-6">
                  <h2 className="text-sm font-semibold">Portal brand</h2>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">Choose the accent colour clients see when they open their portal.</p>
                  <div className="mt-4 grid gap-2">
                    <Label htmlFor="business-color">Primary colour</Label>
                    <ColourInput id="business-color" value={primaryColor} onChange={setPrimaryColor} className="w-full sm:max-w-48" />
                  </div>
                </div>
              </fieldset>
              {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
              <div className="mt-4 flex flex-wrap justify-end gap-3">
                <Button asChild variant="ghost" className="min-h-10"><Link href="/app/businesses">Cancel</Link></Button>
                <Button type="submit" loading={saving} loadingLabel="Creating…" className="min-h-10">Create client <ArrowRight className="size-4" aria-hidden="true" /></Button>
              </div>
            </form>

            <aside className="min-w-0 space-y-4" aria-label="Client preview">
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">Portal preview</span>
                  <Globe2 className="size-4 text-muted-foreground" aria-hidden="true" />
                </div>
                <div className="mt-4 overflow-hidden rounded-md border border-border bg-background">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                    <span className="grid size-7 place-items-center rounded-full text-[10px] font-semibold text-white" style={{ backgroundColor: primaryColor }}>{initials(previewName)}</span>
                    <span className="truncate text-xs font-medium">{previewName}</span>
                  </div>
                  <div className="px-4 py-7">
                    <p className="text-[10px] font-medium tracking-[0.12em] text-muted-foreground uppercase">Client portal</p>
                    <p className="mt-2 font-serif text-xl leading-tight tracking-tight">Welcome to {previewName}.</p>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">Sign in to access your workspace, reports and conversations.</p>
                    <span className="mt-4 inline-flex min-h-8 items-center rounded px-3 text-[11px] font-semibold text-white" style={{ backgroundColor: primaryColor }}>Sign in</span>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">The portal address is created from the client name.</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <h2 className="text-sm font-semibold">What happens next</h2>
                <ol className="mt-3 space-y-3 text-xs leading-5 text-muted-foreground">
                  <li className="flex gap-3"><Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" /><span>Workspace created</span></li>
                  <li className="flex gap-3"><span className="mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border border-border text-[8px] font-semibold">2</span><span>Add the client team and portal branding</span></li>
                  <li className="flex gap-3"><span className="mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border border-border text-[8px] font-semibold">3</span><span>Share the workspace link with the client</span></li>
                </ol>
              </div>
            </aside>
          </div>
        )}
      </section>
    </AgencyShell>
  );
}
