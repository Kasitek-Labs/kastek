"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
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
const rowClass = "grid gap-2 py-4 sm:grid-cols-[minmax(9rem,2fr)_minmax(0,3fr)] sm:items-start sm:gap-6";
const labelClass = "sm:pt-3";
const inputClass = "h-10 shadow-none";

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

  return (
    <AgencyShell mode="agency">
      <section aria-labelledby="new-client-title" className="mx-auto w-full max-w-3xl px-4 py-7 sm:px-8 sm:py-10 lg:py-14">
        <Link href="/app/businesses" className="inline-flex min-h-9 items-center gap-2 rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Clients
        </Link>
        <h1 id="new-client-title" className="mb-6 mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">New client</h1>
        {sessionStatus === "loading" ? (
          <div role="status" className="space-y-5 border-t border-border py-5">
            <span className="sr-only">Loading new client form</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : sessionStatus === "error" ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-border py-4">
            <p role="alert" className="text-sm text-destructive">Could not load the new client form.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSessionStatus("loading");
                setSessionAttempt((previous) => previous + 1);
              }}
            >
              Retry
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit}>
            <fieldset disabled={saving} className="min-w-0 divide-y divide-border border-y border-border">
              <div className={rowClass}>
                <Label htmlFor="business-name" className={labelClass}>Client name</Label>
                <div>
                  <Input
                    id="business-name"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (nameError) setNameError("");
                    }}
                    aria-invalid={!!nameError}
                    aria-describedby={nameError ? "business-name-error" : undefined}
                    className={inputClass}
                  />
                  {nameError && <p id="business-name-error" role="alert" className="mt-2 text-sm text-destructive">{nameError}</p>}
                </div>
              </div>
              <div className={rowClass}>
                <Label htmlFor="business-timezone" className={labelClass}>Reporting time zone</Label>
                <div>
                  <Input
                    id="business-timezone"
                    list="reporting-time-zones"
                    maxLength={64}
                    value={timezone}
                    onChange={(event) => {
                      setTimezone(event.target.value);
                      if (timezoneError) setTimezoneError("");
                    }}
                    aria-invalid={!!timezoneError}
                    aria-describedby={timezoneError ? "business-timezone-error" : undefined}
                    autoComplete="off"
                    className={inputClass}
                  />
                  <datalist id="reporting-time-zones">
                    {Array.from(new Set([browserTimezone, "UTC", ...timezones])).map((zone) => <option key={zone} value={zone} />)}
                  </datalist>
                  {timezoneError && <p id="business-timezone-error" role="alert" className="mt-2 text-sm text-destructive">{timezoneError}</p>}
                </div>
              </div>
              <div className={rowClass}>
                <Label htmlFor="business-color" className={labelClass}>Brand colour</Label>
                <ColourInput id="business-color" value={primaryColor} onChange={setPrimaryColor} className="w-full sm:max-w-48" />
              </div>
            </fieldset>
            {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}
            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <Button asChild variant="ghost" className="min-h-10">
                <Link href="/app/businesses">Cancel</Link>
              </Button>
              <Button type="submit" loading={saving} loadingLabel="Creating…" className="min-h-10">
                Create client
              </Button>
            </div>
          </form>
        )}
      </section>
    </AgencyShell>
  );
}
