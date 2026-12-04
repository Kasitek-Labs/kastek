"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { AgencyShell } from "@/components/agency-shell";
import { LogoUpload } from "@/components/logo-upload";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { TenantApiError, tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";

type Branding = {
  displayName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  supportEmail: string | null;
  emailSenderName: string | null;
};

type Domain = {
  id: string;
  domain: string;
  isPrimary: boolean;
  dnsStatus: string;
  verifiedAt: string | null;
  verification: { txtName: string; txtValue: string; cnameTarget: string | null };
};

type Passkey = {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

type Session = {
  id: string;
  current: boolean;
  authMethod: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

const settingsSections = ["Brand", "Domains", "Passkeys", "Sessions"] as const;
type SettingsSection = (typeof settingsSections)[number];

export default function AgencySettingsScreen() {
  const router = useRouter();
  const { displayName, refresh } = useAgencyContext();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [domainSettings, setDomainSettings] = useState<{ hostedDomain: string | null; domains: Domain[] }>();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [sessions, setSessions] = useState<Session[]>();
  const [loadErrors, setLoadErrors] = useState<Partial<Record<SettingsSection, string>>>({});
  const [newDomain, setNewDomain] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const loadSection = useCallback(async (section: SettingsSection, signal?: AbortSignal) => {
    const loaders = {
      Brand: async () => {
        const result = await tenantFetch<{ branding: Branding }>("/api/agency/branding", { signal });
        if (!signal?.aborted) setBranding(result.branding);
      },
      Domains: async () => {
        const result = await tenantFetch<{ hostedDomain: string | null; domains: Domain[] }>("/api/agency/domains", { signal });
        if (!signal?.aborted) setDomainSettings(result);
      },
      Passkeys: async () => {
        const result = await tenantFetch<{ passkeys: Passkey[] }>("/api/agency/session/passkeys", { signal });
        if (!signal?.aborted) setPasskeys(result.passkeys);
      },
      Sessions: async () => {
        const result = await tenantFetch<{ sessions: Session[] }>("/api/agency/session/sessions", { signal });
        if (!signal?.aborted) setSessions(result.sessions);
      },
    };
    setLoadErrors((errors) => ({ ...errors, [section]: undefined }));
    try {
      await loaders[section]();
    } catch (reason) {
      if (signal?.aborted) return;
      if (reason instanceof TenantApiError && reason.status === 401) {
        router.replace("/login");
        return;
      }
      setLoadErrors((errors) => ({ ...errors, [section]: `Could not load ${section.toLowerCase()}.` }));
    }
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    for (const section of settingsSections) void loadSection(section, controller.signal);
    return () => controller.abort();
  }, [loadSection]);

  async function saveBrand(event: FormEvent) {
    event.preventDefault();
    if (!branding) return;
    setBusy("brand");
    setError("");
    setSaved("");
    try {
      await tenantFetch("/api/agency/branding", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: branding.displayName,
          logoUrl: branding.logoUrl || null,
          faviconUrl: branding.faviconUrl || null,
          primaryColor: branding.primaryColor || null,
          secondaryColor: branding.secondaryColor || null,
          supportEmail: branding.supportEmail || null,
          emailSenderName: branding.emailSenderName || null,
        }),
      });
      await refresh();
      setSaved("Branding saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save branding.");
    } finally {
      setBusy(null);
    }
  }

  async function addDomain(event: FormEvent) {
    event.preventDefault();
    setBusy("domain-add");
    setError("");
    try {
      await tenantFetch("/api/agency/domains", {
        method: "POST",
        body: JSON.stringify({ domain: newDomain }),
      });
      setNewDomain("");
      await loadSection("Domains");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function verifyDomain(id: string) {
    setBusy(`verify-${id}`);
    setError("");
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        body: "{}",
      });
      await loadSection("Domains");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not verify the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function makePrimary(id: string) {
    setBusy(`primary-${id}`);
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}/primary`, {
        method: "POST",
        body: "{}",
      });
      await loadSection("Domains");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not set the primary domain.");
    } finally {
      setBusy(null);
    }
  }

  async function removeDomain(id: string) {
    setBusy(`remove-${id}`);
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Domains");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function addPasskey() {
    setBusy("passkey");
    setError("");
    try {
      const { flowId, options } = await tenantFetch<{
        flowId: string;
        options: Parameters<typeof startRegistration>[0]["optionsJSON"];
      }>("/api/agency/auth/passkey/register/options", {
        method: "POST",
        body: "{}",
      });
      const response = await startRegistration({ optionsJSON: options });
      await tenantFetch("/api/agency/auth/passkey/register/verify", {
        method: "POST",
        body: JSON.stringify({ flowId, response }),
      });
      await loadSection("Passkeys");
      setSaved("Passkey added.");
    } catch {
      setError("Passkey setup was cancelled or is unavailable.");
    } finally {
      setBusy(null);
    }
  }

  async function removePasskey(id: string) {
    setBusy(`passkey-${id}`);
    try {
      await tenantFetch(`/api/agency/session/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Passkeys");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the passkey.");
    } finally {
      setBusy(null);
    }
  }

  async function revokeSession(id: string) {
    setBusy(`session-${id}`);
    try {
      await tenantFetch(`/api/agency/session/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Sessions");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not revoke the session.");
    } finally {
      setBusy(null);
    }
  }

  function sectionStatus(section: SettingsSection) {
    const message = loadErrors[section];
    if (!message) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p role="alert">{message}</p>
        <button type="button" className="underline" onClick={() => void loadSection(section)}>
          Retry {section.toLowerCase()}
        </button>
      </div>
    );
  }

  return (
    <AgencyShell mode="agency">
      <main className="min-h-[calc(100dvh-4rem)] bg-background px-4 py-8 text-foreground sm:px-7">
        <div className="mx-auto max-w-3xl space-y-8">
          <header>
            <h1 className="text-3xl font-semibold tracking-tight">Brand & domains</h1>
            <p className="mt-2 text-muted-foreground">
              Your agency's sign-in, console and default domain.
            </p>
          </header>

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {saved ? (
            <p role="status" className="rounded-md bg-secondary/40 p-3 text-sm">
              {saved}
            </p>
          ) : null}

          {branding ? (
            <form onSubmit={saveBrand} className="space-y-4 rounded-lg border border-border bg-card p-6">
              <h2 className="text-lg font-semibold">Brand</h2>
              <div>
                <label htmlFor="agency-brand-name" className="text-sm font-medium">
                  Display name
                </label>
                <input
                  id="agency-brand-name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={branding.displayName}
                  onChange={(event) => setBranding({ ...branding, displayName: event.target.value })}
                  className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="agency-primary" className="text-sm font-medium">
                    Primary colour
                  </label>
                  <input
                    id="agency-primary"
                    type="color"
                    value={branding.primaryColor || "#0f766e"}
                    onChange={(event) => setBranding({ ...branding, primaryColor: event.target.value })}
                    className="mt-2 h-12 w-full cursor-pointer rounded-md border border-input bg-card p-1 sm:w-24"
                  />
                </div>
                <div>
                  <label htmlFor="agency-secondary" className="text-sm font-medium">
                    Secondary colour
                  </label>
                  <input
                    id="agency-secondary"
                    type="color"
                    value={branding.secondaryColor || "#e0f2f1"}
                    onChange={(event) => setBranding({ ...branding, secondaryColor: event.target.value })}
                    className="mt-2 h-12 w-full cursor-pointer rounded-md border border-input bg-card p-1 sm:w-24"
                  />
                </div>
              </div>
              <LogoUpload
                label="Logo"
                value={branding.logoUrl}
                onChange={(url) => setBranding({ ...branding, logoUrl: url })}
                uploadUrl="/api/agency/branding/logo"
              />
              <LogoUpload
                label="Favicon"
                value={branding.faviconUrl}
                onChange={(url) => setBranding({ ...branding, faviconUrl: url })}
                uploadUrl="/api/agency/branding/favicon"
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="agency-support" className="text-sm font-medium">
                    Support email
                  </label>
                  <input
                    id="agency-support"
                    type="email"
                    value={branding.supportEmail || ""}
                    onChange={(event) => setBranding({ ...branding, supportEmail: event.target.value })}
                    className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
                  />
                </div>
                <div>
                  <label htmlFor="agency-sender" className="text-sm font-medium">
                    Email sender name
                  </label>
                  <input
                    id="agency-sender"
                    value={branding.emailSenderName || ""}
                    onChange={(event) => setBranding({ ...branding, emailSenderName: event.target.value })}
                    className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy === "brand"}
                className="rounded-md bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {busy === "brand" ? "Saving…" : "Save brand"}
              </button>
            </form>
          ) : (
            <section className="space-y-4 rounded-lg border border-border bg-card p-6">
              <h2 className="text-lg font-semibold">Brand</h2>
              {sectionStatus("Brand")}
            </section>
          )}

          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <h2 className="text-lg font-semibold">Domains</h2>
            {domainSettings && !loadErrors.Domains ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Hosted domain: <span className="text-foreground">{domainSettings.hostedDomain || "not configured"}</span>
                </p>
                <form onSubmit={addDomain} className="flex flex-wrap gap-3">
                  <input
                    aria-label="Custom domain"
                    value={newDomain}
                    onChange={(event) => setNewDomain(event.target.value)}
                    placeholder="app.youragency.com"
                    className="min-w-0 flex-1 rounded-md border border-input bg-card px-4 py-3 outline-none focus:border-ring"
                  />
                  <button
                    type="submit"
                    disabled={busy === "domain-add" || !newDomain.trim()}
                    className="rounded-md border border-input px-5 py-3 text-sm font-medium hover:bg-secondary disabled:opacity-50"
                  >
                    {busy === "domain-add" ? "Adding…" : "Add domain"}
                  </button>
                </form>
                <div className="space-y-4">
                  {domainSettings.domains.map((domain) => (
                    <div key={domain.id} className="rounded-md border border-border p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-medium">{domain.domain}</p>
                          <p className="text-sm capitalize text-muted-foreground">
                            {domain.dnsStatus}
                            {domain.isPrimary ? " · primary" : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void verifyDomain(domain.id)}
                            disabled={busy === `verify-${domain.id}`}
                            className="rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50"
                          >
                            {busy === `verify-${domain.id}` ? "Checking…" : "Verify"}
                          </button>
                          {domain.dnsStatus === "verified" && !domain.isPrimary ? (
                            <button
                              type="button"
                              onClick={() => void makePrimary(domain.id)}
                              disabled={busy === `primary-${domain.id}`}
                              className="rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50"
                            >
                              Make primary
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void removeDomain(domain.id)}
                            disabled={busy === `remove-${domain.id}`}
                            className="rounded-md border border-input px-3 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <dl className="mt-3 space-y-1 text-xs text-muted-foreground">
                        <div>
                          <dt className="inline font-medium text-foreground">TXT </dt>
                          <dd className="inline break-all">
                            {domain.verification.txtName} = {domain.verification.txtValue}
                          </dd>
                        </div>
                        <div>
                          <dt className="inline font-medium text-foreground">CNAME </dt>
                          <dd className="inline break-all">
                            {domain.domain} → {domain.verification.cnameTarget || "portal host"}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              </>
            ) : sectionStatus("Domains")}
          </section>

          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Passkeys</h2>
              <button
                type="button"
                onClick={() => void addPasskey()}
                disabled={busy === "passkey" || !passkeys || !!loadErrors.Passkeys}
                className="rounded-md border border-input px-4 py-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-50"
              >
                {busy === "passkey" ? "Waiting…" : "Add passkey"}
              </button>
            </div>
            {!passkeys || loadErrors.Passkeys ? sectionStatus("Passkeys") : passkeys.length === 0 ? (
              <p className="text-sm text-muted-foreground">No passkeys yet.</p>
            ) : (
              <ul className="space-y-2">
                {passkeys.map((passkey) => (
                  <li key={passkey.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      {passkey.name || "Passkey"}
                      <span className="ml-2 text-muted-foreground">
                        {passkey.lastUsedAt ? "used" : "not used yet"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void removePasskey(passkey.id)}
                      disabled={busy === `passkey-${passkey.id}`}
                      className="text-destructive hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <h2 className="text-lg font-semibold">Sessions</h2>
            {sessions && !loadErrors.Sessions ? (
              <ul className="space-y-2">
                {sessions.map((session) => (
                  <li key={session.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      {session.authMethod}
                      {session.current ? " · this device" : ""}
                      <span className="ml-2 text-muted-foreground">
                        {new Date(session.lastUsedAt).toLocaleString()}
                      </span>
                    </span>
                    {!session.current ? (
                      <button
                        type="button"
                        onClick={() => void revokeSession(session.id)}
                        disabled={busy === `session-${session.id}`}
                        className="text-destructive hover:underline disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : sectionStatus("Sessions")}
          </section>

          <p className="text-sm text-muted-foreground">
            {displayName} · Agency-owned identity
          </p>
        </div>
      </main>
    </AgencyShell>
  );
}
