"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getAgencyChannelAppsQueryKey,
  useDeleteAgencyChannelApp,
  useListAgencyChannelApps,
  useUpsertAgencyChannelApp,
  type AgencyChannelAppProvider,
  type AgencyChannelProviderApp,
} from "@workspace/api-client-react";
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
} from "@kasitek-labs/ui/alert-dialog";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button, buttonVariants } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Switch } from "@kasitek-labs/ui/switch";
import { toast } from "@/hooks/use-toast";

const PROVIDERS: Array<{
  provider: AgencyChannelAppProvider;
  label: string;
  hint: string;
}> = [
  { provider: "meta", label: "Meta (Facebook & Instagram)", hint: "App ID and App Secret from Meta for Developers" },
  { provider: "instagram", label: "Instagram Business", hint: "Instagram Login OAuth app credentials" },
  { provider: "threads", label: "Threads", hint: "Threads API app credentials" },
  { provider: "linkedin", label: "LinkedIn", hint: "LinkedIn Developer app with Community Management / Share permissions" },
  { provider: "tiktok", label: "TikTok", hint: "TikTok for Developers Content Posting app" },
  { provider: "x", label: "X", hint: "X OAuth 2.0 Client ID and Client Secret" },
  { provider: "bluesky", label: "Bluesky", hint: "ATProto OAuth client metadata & private JWK" },
];

export function AgencyChannelsSettings() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useListAgencyChannelApps();
  const upsertApp = useUpsertAgencyChannelApp();
  const deleteApp = useDeleteAgencyChannelApp();

  const [editingProvider, setEditingProvider] = useState<AgencyChannelAppProvider | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [formError, setFormError] = useState("");

  function openEditor(provider: AgencyChannelAppProvider, existing?: AgencyChannelProviderApp) {
    setEditingProvider(provider);
    setClientId(existing?.clientId ?? "");
    setClientSecret("");
    setCallbackUrl(existing?.callbackUrl ?? "");
    setEnabled(existing?.enabled ?? true);
    setFormError("");
  }

  async function saveApp(event: FormEvent) {
    event.preventDefault();
    if (!editingProvider) return;
    setFormError("");
    try {
      await upsertApp.mutateAsync({
        provider: editingProvider,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        callbackUrl: callbackUrl.trim() || null,
        enabled,
      });
      await queryClient.invalidateQueries({ queryKey: getAgencyChannelAppsQueryKey() });
      setEditingProvider(null);
      toast({ title: "Channel app saved" });
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Could not save provider app.");
    }
  }

  async function removeApp(provider: AgencyChannelAppProvider) {
    try {
      await deleteApp.mutateAsync(provider);
      await queryClient.invalidateQueries({ queryKey: getAgencyChannelAppsQueryKey() });
      toast({ title: "Channel app removed" });
    } catch (reason) {
      toast({
        title: "Could not remove channel app",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  if (isLoading) {
    return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  }

  if (isError) {
    return <p role="alert" className="text-sm text-destructive">Could not load channel apps.</p>;
  }

  const byProvider = new Map<AgencyChannelAppProvider, AgencyChannelProviderApp>();
  for (const app of data?.providerApps ?? []) {
    byProvider.set(app.provider, app);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">Social OAuth apps</p>
        <p className="text-sm text-muted-foreground">
          Client workspaces use these app credentials when connecting social accounts.
        </p>
      </div>

      {data?.configured === false ? (
        <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          Channels service is not connected in this environment. Set{" "}
          <code className="font-mono text-xs text-foreground">CHANNELS_SERVICE_URL</code> and{" "}
          <code className="font-mono text-xs text-foreground">CHANNELS_SERVICE_SECRET</code> to enable social publishing.
        </div>
      ) : null}

      <ul className="divide-y divide-border border-y border-border">
        {PROVIDERS.map(({ provider, label, hint }) => {
          const existing = byProvider.get(provider);
          return (
            <li
              key={provider}
              className="flex flex-wrap items-center justify-between gap-3 py-3.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{label}</span>
                  {existing ? (
                    <Badge variant={existing.enabled ? "default" : "outline"}>
                      {existing.enabled ? "Configured" : "Disabled"}
                    </Badge>
                  ) : (
                    <Badge variant="outline">Kasitek default</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {existing ? `Client ID: ${existing.clientId}` : hint}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={data?.configured === false}
                  onClick={() => openEditor(provider, existing)}
                >
                  {existing ? "Edit" : "Configure"}
                </Button>
                {existing ? (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={deleteApp.isPending}
                      >
                        Remove
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remove {label} credentials?</AlertDialogTitle>
                        <AlertDialogDescription>
                          New connections will fall back to Kasitek defaults until configured again.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          className={buttonVariants({ variant: "destructive" })}
                          onClick={() => void removeApp(provider)}
                        >
                          Remove
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog
        open={Boolean(editingProvider)}
        onOpenChange={(open) => {
          if (!open) setEditingProvider(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Configure {PROVIDERS.find((p) => p.provider === editingProvider)?.label}
            </DialogTitle>
            <DialogDescription>
              Credentials are stored encrypted and never sent back to the browser.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveApp} className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="byoa-client-id">Client / App ID</Label>
              <Input
                id="byoa-client-id"
                required
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                placeholder="App ID or Client ID"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="byoa-client-secret">Client Secret</Label>
              <Input
                id="byoa-client-secret"
                type="password"
                required
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                placeholder="Paste app secret"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="byoa-callback-url">Callback URL (optional)</Label>
              <Input
                id="byoa-callback-url"
                type="url"
                value={callbackUrl}
                onChange={(event) => setCallbackUrl(event.target.value)}
                placeholder="https://portal.agency.com/api/tenant/api/workspace/channels/oauth/..."
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <Label htmlFor="byoa-enabled" className="cursor-pointer">
                Enabled for client workspaces
              </Label>
              <Switch
                id="byoa-enabled"
                checked={enabled}
                onCheckedChange={setEnabled}
              />
            </div>
            {formError ? (
              <p role="alert" className="text-sm text-destructive">{formError}</p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingProvider(null)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={upsertApp.isPending} loadingLabel="Saving…">
                Save credentials
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
