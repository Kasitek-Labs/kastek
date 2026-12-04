"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { ChevronRight, KeyRound, Monitor } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { AgencyShell } from "@/components/agency-shell";
import { AppearanceSettings } from "@/components/appearance-settings";
import { ColourInput } from "@/components/colour-input";
import { LogoUpload } from "@/components/logo-upload";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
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
const settingsTabs = [...settingsSections, "Appearance"] as const;

function ConfirmSettingsAction({
  label,
  title,
  description,
  busy,
  disabled,
  onConfirm,
}: {
  label: "Remove" | "Revoke";
  title: string;
  description: string;
  busy: boolean;
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={title.slice(0, -1)}
          disabled={disabled}
          loading={busy}
          loadingLabel={label === "Remove" ? "Removing…" : "Revoking…"}
          className="h-9 text-destructive hover:text-destructive"
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            onClick={onConfirm}
          >
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function AgencySettingsScreen() {
  const router = useRouter();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = settingsTabs.find((tab) => tab.toLowerCase() === searchParams.get("tab")) ?? "Brand";
  const { refresh } = useAgencyContext();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [domainSettings, setDomainSettings] = useState<{ hostedDomain: string | null; domains: Domain[] }>();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [sessions, setSessions] = useState<Session[]>();
  const [loadErrors, setLoadErrors] = useState<Partial<Record<SettingsSection, string>>>({});
  const [newDomain, setNewDomain] = useState("");
  const [actionErrors, setActionErrors] = useState<Partial<Record<SettingsSection, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);

  function setActionError(section: SettingsSection, message: string) {
    setActionErrors((errors) => ({ ...errors, [section]: message }));
  }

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
    if (!branding || busy || uploadingLogo || uploadingFavicon) return;
    setBusy("brand");
    setActionError("Brand", "");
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
      toast({ title: "Brand saved" });
    } catch (reason) {
      setActionError("Brand", reason instanceof Error ? reason.message : "Could not save brand.");
    } finally {
      setBusy(null);
    }
  }

  async function addDomain(event: FormEvent) {
    event.preventDefault();
    if (busy || !newDomain.trim()) return;
    setBusy("domain-add");
    setActionError("Domains", "");
    try {
      await tenantFetch("/api/agency/domains", {
        method: "POST",
        body: JSON.stringify({ domain: newDomain }),
      });
      setNewDomain("");
      await loadSection("Domains");
      toast({ title: "Domain added" });
    } catch (reason) {
      setActionError("Domains", reason instanceof Error ? reason.message : "Could not add the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function verifyDomain(id: string) {
    setBusy(`verify-${id}`);
    setActionError("Domains", "");
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        body: "{}",
      });
      await loadSection("Domains");
    } catch (reason) {
      setActionError("Domains", reason instanceof Error ? reason.message : "Could not verify the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function makePrimary(id: string) {
    setBusy(`primary-${id}`);
    setActionError("Domains", "");
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}/primary`, {
        method: "POST",
        body: "{}",
      });
      await loadSection("Domains");
      toast({ title: "Primary domain updated" });
    } catch (reason) {
      setActionError("Domains", reason instanceof Error ? reason.message : "Could not set the primary domain.");
    } finally {
      setBusy(null);
    }
  }

  async function removeDomain(id: string) {
    setBusy(`remove-${id}`);
    setActionError("Domains", "");
    try {
      await tenantFetch(`/api/agency/domains/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Domains");
      toast({ title: "Domain removed" });
    } catch (reason) {
      setActionError("Domains", reason instanceof Error ? reason.message : "Could not remove the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function addPasskey() {
    setBusy("passkey");
    setActionError("Passkeys", "");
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
      toast({ title: "Passkey added" });
    } catch {
      setActionError("Passkeys", "Passkey setup was cancelled or is unavailable.");
    } finally {
      setBusy(null);
    }
  }

  async function removePasskey(id: string) {
    setBusy(`passkey-${id}`);
    setActionError("Passkeys", "");
    try {
      await tenantFetch(`/api/agency/session/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Passkeys");
      toast({ title: "Passkey removed" });
    } catch (reason) {
      setActionError("Passkeys", reason instanceof Error ? reason.message : "Could not remove the passkey.");
    } finally {
      setBusy(null);
    }
  }

  async function revokeSession(id: string) {
    setBusy(`session-${id}`);
    setActionError("Sessions", "");
    try {
      await tenantFetch(`/api/agency/session/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      await loadSection("Sessions");
      toast({ title: "Session revoked" });
    } catch (reason) {
      setActionError("Sessions", reason instanceof Error ? reason.message : "Could not revoke the session.");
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

  function sectionActionError(section: SettingsSection) {
    const message = actionErrors[section];
    return message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null;
  }

  return (
    <AgencyShell mode="agency">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10 lg:px-12 lg:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Settings</h1>
        <Tabs
          value={activeTab}
          onValueChange={(tab) => {
            const nextParams = new URLSearchParams(searchParams);
            if (tab === "Brand") nextParams.delete("tab");
            else nextParams.set("tab", tab.toLowerCase());
            setSearchParams(nextParams, { replace: true });
          }}
          className="mt-6 min-w-0 gap-0"
        >
          <div className="overflow-x-auto border-b border-border">
            <TabsList
              aria-label="Agency settings"
              className="h-auto min-w-full justify-start gap-0 rounded-none bg-transparent p-0 sm:gap-3"
            >
              {settingsTabs.map((tab) => (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  className="h-11 shrink-0 rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-1.5 text-xs text-muted-foreground data-[state=active]:border-ring data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none sm:flex-none sm:px-3 sm:text-sm dark:data-[state=active]:border-ring dark:data-[state=active]:bg-transparent"
                >
                  {tab}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value="Brand" forceMount className="pt-6 data-[state=inactive]:hidden">
            {branding ? (
              <form onSubmit={saveBrand}>
                <fieldset disabled={busy === "brand"} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="agency-brand-name">Display name</Label>
                    <Input
                      id="agency-brand-name"
                      required
                      minLength={2}
                      maxLength={80}
                      value={branding.displayName}
                      onChange={(event) => setBranding({ ...branding, displayName: event.target.value })}
                      className="h-10"
                    />
                  </div>
                  <div className="grid gap-5 lg:grid-cols-2 lg:gap-x-6">
                    <LogoUpload
                      compact
                      label="Logo"
                      value={branding.logoUrl}
                      onChange={(url) => setBranding((current) => current && { ...current, logoUrl: url })}
                      onUploadingChange={setUploadingLogo}
                      uploadUrl="/api/agency/branding/logo"
                      disabled={Boolean(busy)}
                    />
                    <LogoUpload
                      compact
                      label="Favicon"
                      value={branding.faviconUrl}
                      onChange={(url) => setBranding((current) => current && { ...current, faviconUrl: url })}
                      onUploadingChange={setUploadingFavicon}
                      uploadUrl="/api/agency/branding/favicon"
                      disabled={Boolean(busy)}
                    />
                    <div className="space-y-2">
                      <Label htmlFor="agency-primary">Primary colour</Label>
                      <ColourInput
                        id="agency-primary"
                        value={branding.primaryColor || "#0f766e"}
                        onChange={(primaryColor) => setBranding({ ...branding, primaryColor })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="agency-secondary">Secondary colour</Label>
                      <ColourInput
                        id="agency-secondary"
                        value={branding.secondaryColor || "#e0f2f1"}
                        onChange={(secondaryColor) => setBranding({ ...branding, secondaryColor })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="agency-support">Support email</Label>
                      <Input
                        id="agency-support"
                        type="email"
                        value={branding.supportEmail || ""}
                        onChange={(event) => setBranding({ ...branding, supportEmail: event.target.value })}
                        className="h-10"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="agency-sender">Email sender name</Label>
                      <Input
                        id="agency-sender"
                        value={branding.emailSenderName || ""}
                        onChange={(event) => setBranding({ ...branding, emailSenderName: event.target.value })}
                        className="h-10"
                      />
                    </div>
                  </div>
                </fieldset>
                <div className="mt-7 flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
                  <div className="mr-auto empty:hidden">{sectionActionError("Brand")}</div>
                  <Button
                    type="submit"
                    size="lg"
                    loading={busy === "brand"}
                    loadingLabel="Saving…"
                    disabled={Boolean(busy) || uploadingLogo || uploadingFavicon}
                  >
                    Save brand
                  </Button>
                </div>
              </form>
            ) : sectionStatus("Brand")}
          </TabsContent>

          <TabsContent value="Domains" className="space-y-5 pt-6">
            {domainSettings && !loadErrors.Domains ? (
              <>
                <dl className="space-y-1">
                  <dt className="text-sm text-muted-foreground">Hosted domain</dt>
                  <dd className="break-all text-sm font-medium">{domainSettings.hostedDomain || "Not configured"}</dd>
                </dl>
                <form onSubmit={addDomain} className="space-y-2">
                  <Label htmlFor="agency-custom-domain">Custom domain</Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="agency-custom-domain"
                      value={newDomain}
                      onChange={(event) => setNewDomain(event.target.value)}
                      placeholder="app.youragency.com"
                      className="h-10 min-w-0 grow basis-48 sm:max-w-96"
                      disabled={Boolean(busy)}
                    />
                    <Button
                      type="submit"
                      size="lg"
                      disabled={Boolean(busy) || !newDomain.trim()}
                      loading={busy === "domain-add"}
                      loadingLabel="Adding…"
                    >
                      Add domain
                    </Button>
                  </div>
                  {sectionActionError("Domains")}
                </form>
                {domainSettings.domains.length ? (
                  <ul className="divide-y divide-border border-y border-border">
                    {domainSettings.domains.map((domain) => (
                      <li key={domain.id} className="space-y-2 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="break-all text-sm font-medium">{domain.domain}</p>
                            <p className="text-sm capitalize text-muted-foreground">
                              {domain.dnsStatus}{domain.isPrimary ? " · primary" : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9 shadow-none"
                              onClick={() => void verifyDomain(domain.id)}
                              disabled={Boolean(busy)}
                              loading={busy === `verify-${domain.id}`}
                              loadingLabel="Checking…"
                            >
                              Verify
                            </Button>
                            {domain.dnsStatus === "verified" && !domain.isPrimary ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-9"
                                onClick={() => void makePrimary(domain.id)}
                                disabled={Boolean(busy)}
                                loading={busy === `primary-${domain.id}`}
                                loadingLabel="Updating…"
                              >
                                Make primary
                              </Button>
                            ) : null}
                            <ConfirmSettingsAction
                              label="Remove"
                              title={`Remove ${domain.domain}?`}
                              description="This domain will stop opening your agency console."
                              busy={busy === `remove-${domain.id}`}
                              disabled={Boolean(busy)}
                              onConfirm={() => void removeDomain(domain.id)}
                            />
                          </div>
                        </div>
                        <details className="group">
                          <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 rounded text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                            <ChevronRight aria-hidden="true" className="size-4 group-open:rotate-90" />
                            DNS records
                          </summary>
                          <dl className="space-y-2 py-2 text-sm text-muted-foreground">
                            <div className="flex items-baseline gap-3">
                              <dt className="w-14 shrink-0 font-medium text-foreground">TXT</dt>
                              <dd className="min-w-0 break-all font-mono text-xs">
                                {domain.verification.txtName} = {domain.verification.txtValue}
                              </dd>
                            </div>
                            <div className="flex items-baseline gap-3">
                              <dt className="w-14 shrink-0 font-medium text-foreground">CNAME</dt>
                              <dd className="min-w-0 break-all font-mono text-xs">
                                {domain.domain} → {domain.verification.cnameTarget || "portal host"}
                              </dd>
                            </div>
                          </dl>
                        </details>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No custom domains</p>}
              </>
            ) : sectionStatus("Domains")}
          </TabsContent>

          <TabsContent value="Passkeys" className="space-y-4 pt-6">
            {!passkeys || loadErrors.Passkeys ? sectionStatus("Passkeys") : (
              <>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <div className="mr-auto empty:hidden">{sectionActionError("Passkeys")}</div>
                  <Button
                    type="button"
                    onClick={() => void addPasskey()}
                    disabled={Boolean(busy)}
                    loading={busy === "passkey"}
                    loadingLabel="Waiting…"
                  >
                    Add passkey
                  </Button>
                </div>
                {passkeys.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No passkeys yet</p>
                ) : (
                  <ul className="divide-y divide-border border-y border-border">
                    {passkeys.map((passkey) => (
                      <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <div className="flex min-w-0 items-start gap-3 text-sm">
                          <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                          <div className="min-w-0">
                            <p className="break-words font-medium">{passkey.name || "Passkey"}</p>
                            <p className="text-muted-foreground">
                              {passkey.lastUsedAt ? `Last used ${new Date(passkey.lastUsedAt).toLocaleDateString()}` : "Not used yet"}
                            </p>
                          </div>
                        </div>
                        <ConfirmSettingsAction
                          label="Remove"
                          title={`Remove ${passkey.name || "passkey"}?`}
                          description="This passkey will no longer work for sign-in."
                          busy={busy === `passkey-${passkey.id}`}
                          disabled={Boolean(busy)}
                          onConfirm={() => void removePasskey(passkey.id)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="Sessions" className="space-y-4 pt-6">
            {sectionActionError("Sessions")}
            {sessions && !loadErrors.Sessions ? (
              sessions.length ? (
                <ul className="divide-y divide-border border-y border-border">
                  {sessions.map((session) => (
                    <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="flex items-start gap-3 text-sm">
                        <Monitor aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <div>
                          <p className="font-medium">
                            <span className="capitalize">{session.authMethod.replaceAll("_", " ")}</span>
                            {session.current ? " · this device" : ""}
                          </p>
                          <p className="text-muted-foreground">
                            {new Date(session.lastUsedAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      {!session.current ? (
                        <ConfirmSettingsAction
                          label="Revoke"
                          title="Revoke session?"
                          description="This will sign the other device out."
                          busy={busy === `session-${session.id}`}
                          disabled={Boolean(busy)}
                          onConfirm={() => void revokeSession(session.id)}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No active sessions</p>
            ) : sectionStatus("Sessions")}
          </TabsContent>
          <TabsContent value="Appearance" className="pt-6">
            <AppearanceSettings embedded />
          </TabsContent>
        </Tabs>
      </div>
    </AgencyShell>
  );
}
