"use client";

import { AgencyShell } from "@/components/agency-shell";
import { useEffect, useState, type FormEvent } from "react";
import Link from "@/lib/link";
import { notifyAgencyBusinessesChanged, tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { ArrowLeft, Check, Mail } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@kasitek-labs/ui/alert-dialog";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";

type Business = {
  id: string;
  slug: string;
  displayName: string;
  status: string;
  primaryContact?: { id: string; name: string | null; email: string };
  invite?: { email: string; state: "pending" | "accepted" | "revoked" | "expired"; sentAt: string; expiresAt: string };
};

export default function AgencyBusinessSettingsScreen({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [business, setBusiness] = useState<Business | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);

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

  async function resendInvite() {
    if (!business?.primaryContact) return;
    setError("");
    try {
      const result = await tenantFetch<{ business: Business; adminInvite: { emailSent: boolean; activationUrl?: string | null } }>(
        `/api/agency/businesses/${encodeURIComponent(businessId)}/invite`,
        { method: "POST" },
      );
      setBusiness(result.business);
      setInviteLink(result.adminInvite.emailSent ? null : result.adminInvite.activationUrl ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not resend the invite.");
    }
  }

  async function archiveClient() {
    if (archiving) return;
    setArchiving(true);
    setError("");
    try {
      await tenantFetch(`/api/agency/businesses/${encodeURIComponent(businessId)}/archive`, { method: "POST", body: JSON.stringify({}) });
      router.replace("/app/businesses");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not archive the client.");
      setArchiving(false);
    }
  }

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

          <header className="mt-5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{business.displayName}</h1>
              <Badge variant={business.status === "active" ? "default" : "outline"}>{business.status === "active" ? "Active" : business.status}</Badge>
            </div>
          </header>

          <form onSubmit={save} className="mt-8 overflow-hidden rounded-lg border border-border bg-card">
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <h2 className="text-sm font-semibold">Client name</h2>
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

          <section aria-labelledby="client-admin-title" className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <h2 id="client-admin-title" className="text-sm font-semibold">Client admin</h2>
            </div>
            <div className="px-5 py-5 sm:px-6">
              {business.primaryContact ? (
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><Mail className="size-4" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{business.primaryContact.name || business.primaryContact.email}</p>
                      <p className="truncate text-xs text-muted-foreground">{business.primaryContact.email}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {business.invite ? <Badge variant={business.invite.state === "accepted" ? "default" : business.invite.state === "pending" ? "secondary" : "outline"}>{business.invite.state === "pending" ? "Invite pending" : business.invite.state}</Badge> : null}
                    <Button type="button" variant="outline" size="sm" onClick={() => void resendInvite()}>Resend invite</Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No client admin</p>
              )}
              {inviteLink ? <a href={inviteLink} className="mt-4 inline-flex text-xs font-medium underline underline-offset-4">Open invite link</a> : null}
            </div>
          </section>

          <section aria-labelledby="danger-title" className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-destructive/30 bg-card px-5 py-4 sm:px-6">
            <h2 id="danger-title" className="text-sm font-semibold">Danger zone</h2>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="destructive" disabled={archiving}>{archiving ? "Archiving…" : "Archive client"}</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Archive {business.displayName}?</AlertDialogTitle>
                  <AlertDialogDescription>This removes workspace access and pending invites. Records are kept.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void archiveClient()}>Archive</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </section>
        </div>
      </main>
    </AgencyShell>
  );
}
