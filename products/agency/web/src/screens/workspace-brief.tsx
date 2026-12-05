"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  getWorkspaceBriefQueryKey,
  useGetWorkspaceBrief,
  useSaveWorkspaceBrief,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { PageHeader } from "@/components/engagement-ui";

function list(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function WorkspaceBriefScreen() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceBrief();
  const saveBrief = useSaveWorkspaceBrief();
  const [businessSummary, setBusinessSummary] = useState("");
  const [audience, setAudience] = useState("");
  const [offers, setOffers] = useState("");
  const [channels, setChannels] = useState("");
  const [goals, setGoals] = useState("");
  const [brandVoice, setBrandVoice] = useState("");
  const [website, setWebsite] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!data) return;
    setBusinessSummary(data.businessSummary);
    setAudience(data.audience);
    setOffers(data.offers.join(", "));
    setChannels(data.channels.join(", "));
    setGoals(data.goals.join(", "));
    setBrandVoice(data.brandVoice);
    setWebsite(data.website ?? "");
  }, [data]);

  async function save() {
    setSaveError("");
    try {
      await saveBrief.mutateAsync({
        businessSummary,
        audience,
        offers: list(offers),
        channels: list(channels),
        goals: list(goals),
        brandVoice,
        website: website.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceBriefQueryKey() });
      toast({ title: "Brief saved" });
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : "Could not save the brief.");
    }
  }

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.brief}>
      <Layout>
        <div className="mx-auto max-w-4xl space-y-8 p-4 sm:p-8">
          <PageHeader
            title="Client brief"
            description="The context every campaign and deliverable uses."
            action={
              <Button type="button" onClick={() => void save()} disabled={saveBrief.isPending || isLoading}>
                {saveBrief.isPending ? "Saving..." : "Save brief"}
              </Button>
            }
          />

          {saveError ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {saveError}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load the brief."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <div className="space-y-6 rounded-lg border border-border bg-card p-5 sm:p-6">
              <div className="grid gap-2">
                <Label htmlFor="brief-summary">Business summary</Label>
                <Textarea
                  id="brief-summary"
                  value={businessSummary}
                  onChange={(event) => setBusinessSummary(event.target.value)}
                  placeholder="What the business does and who it serves."
                  className="min-h-24"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="brief-audience">Audience</Label>
                <Textarea
                  id="brief-audience"
                  value={audience}
                  onChange={(event) => setAudience(event.target.value)}
                  placeholder="Who the work needs to reach."
                  className="min-h-20"
                />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="brief-offers">Offers and products</Label>
                  <Input
                    id="brief-offers"
                    value={offers}
                    onChange={(event) => setOffers(event.target.value)}
                    placeholder="Cleanings, Implants, Whitening"
                  />
                  <p className="text-xs text-muted-foreground">Comma-separated.</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="brief-channels">Channels</Label>
                  <Input
                    id="brief-channels"
                    value={channels}
                    onChange={(event) => setChannels(event.target.value)}
                    placeholder="Meta, Google, Email"
                  />
                  <p className="text-xs text-muted-foreground">Comma-separated.</p>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="brief-goals">Goals</Label>
                <Input
                  id="brief-goals"
                  value={goals}
                  onChange={(event) => setGoals(event.target.value)}
                  placeholder="More consultations, Lower cost per lead"
                />
                <p className="text-xs text-muted-foreground">Comma-separated.</p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="brief-voice">Brand voice</Label>
                <Textarea
                  id="brief-voice"
                  value={brandVoice}
                  onChange={(event) => setBrandVoice(event.target.value)}
                  placeholder="How the brand should sound."
                  className="min-h-20"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="brief-website">Website</Label>
                <Input
                  id="brief-website"
                  type="url"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  placeholder="https://example.com"
                />
              </div>
              <div className="flex justify-end border-t border-border pt-5">
                <Button type="button" onClick={() => void save()} disabled={saveBrief.isPending}>
                  {saveBrief.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                  {saveBrief.isPending ? "Saving..." : "Save brief"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
