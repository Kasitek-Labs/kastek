"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil } from "lucide-react";
import {
  getWorkspaceBriefQueryKey,
  useGetWorkspaceBrief,
  useSaveWorkspaceBrief,
  type WorkspaceBrief,
} from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ProtectedRoute } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS } from "@/lib/tenant-access";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Progress } from "@kasitek-labs/ui/progress";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { EmptyPanel, PageHeader, WorkspacePage } from "@/components/engagement-ui";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { id: "business", label: "The business" },
  { id: "audience", label: "Audience" },
  { id: "offers", label: "Offers" },
  { id: "goals", label: "Goals" },
  { id: "channels", label: "Channels" },
  { id: "brand-voice", label: "Brand voice" },
] as const;

const SECTION_IDS = SECTIONS.map((section) => section.id);

function list(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function updatedLabel(updatedAt: string | null, updatedByName: string | null) {
  if (!updatedAt) return "Not updated yet";
  const updated = new Date(updatedAt);
  const day =
    updated.toDateString() === new Date().toDateString()
      ? "today"
      : updated.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  return `Updated ${day}${updatedByName ? ` by ${updatedByName}` : ""}`;
}

function websiteHref(value: string) {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

function websiteLabel(value: string) {
  return value.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function useActiveSection() {
  const [active, setActive] = useState<string>(SECTION_IDS[0]);
  useEffect(() => {
    const container = document.getElementById("main-content");
    function update() {
      let current = SECTION_IDS[0];
      for (const id of SECTION_IDS) {
        const element = document.getElementById(id);
        if (element && element.getBoundingClientRect().top <= 160) current = id;
      }
      setActive(current);
    }
    update();
    if (container) container.addEventListener("scroll", update, { passive: true });
    else window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      if (container) container.removeEventListener("scroll", update);
      else window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return active;
}

function ProfileSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-24 border-b border-border py-6 first:pt-0 last:border-b-0 last:pb-0"
    >
      <h2 id={`${id}-heading`} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-3 text-[15px] leading-7">{children}</div>
    </section>
  );
}

function EmptyValue() {
  return <p className="text-muted-foreground">Not added yet.</p>;
}

function ProfileTags({ values }: { values: string[] }) {
  if (!values.length) return <EmptyValue />;
  return (
    <div className="flex flex-wrap gap-2">
      {values.map((value) => (
        <Badge key={value} variant="outline" className="rounded-md px-3 py-1.5 text-sm font-normal">
          {value}
        </Badge>
      ))}
    </div>
  );
}

export default function WorkspaceBriefScreen() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useGetWorkspaceBrief();
  const saveBrief = useSaveWorkspaceBrief();
  const activeSection = useActiveSection();
  const [businessSummary, setBusinessSummary] = useState("");
  const [audience, setAudience] = useState("");
  const [offers, setOffers] = useState("");
  const [channels, setChannels] = useState("");
  const [goals, setGoals] = useState("");
  const [brandVoice, setBrandVoice] = useState("");
  const [website, setWebsite] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [saveError, setSaveError] = useState("");

  function applyDraft(source: WorkspaceBrief | undefined) {
    setBusinessSummary(source?.businessSummary ?? "");
    setAudience(source?.audience ?? "");
    setOffers(source?.offers.join(", ") ?? "");
    setChannels(source?.channels.join(", ") ?? "");
    setGoals(source?.goals.join(", ") ?? "");
    setBrandVoice(source?.brandVoice ?? "");
    setWebsite(source?.website ?? "");
  }

  useEffect(() => {
    if (data) applyDraft(data);
  }, [data]);

  function openEditor() {
    applyDraft(data);
    setSaveError("");
    setEditorOpen(true);
  }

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
      setEditorOpen(false);
      toast({ title: "Business profile saved" });
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : "Could not save the business profile.");
    }
  }

  const completed = data
    ? [
        data.businessSummary.trim(),
        data.audience.trim(),
        data.offers.length > 0,
        data.goals.length > 0,
        data.channels.length > 0,
        data.brandVoice.trim(),
      ].filter(Boolean).length
    : 0;
  const complete = completed === SECTIONS.length;
  const hasContent = Boolean(
    data &&
      (data.businessSummary.trim() ||
        data.audience.trim() ||
        data.offers.length ||
        data.goals.length ||
        data.channels.length ||
        data.brandVoice.trim() ||
        data.website),
  );

  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.brief}>
      <Layout>
        <WorkspacePage>
          <PageHeader
            title="Business profile"
            description={data ? updatedLabel(data.updatedAt, data.updatedByName) : undefined}
            action={
              <Button type="button" onClick={openEditor} disabled={isLoading || Boolean(error) || !data}>
                <Pencil />
                Edit profile
              </Button>
            }
          />

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error instanceof Error ? error.message : "Could not load the business profile."}
            </p>
          ) : null}

          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : !hasContent ? (
            <EmptyPanel
              title="No business profile yet"
              description="Add the client context before planning work."
              action={<Button type="button" onClick={openEditor}>Add profile</Button>}
            />
          ) : (
            <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_240px]">
              <article className="min-w-0">
                <ProfileSection id="business" title="The business">
                  {data?.businessSummary.trim() ? (
                    <p className="whitespace-pre-wrap">{data.businessSummary}</p>
                  ) : (
                    <EmptyValue />
                  )}
                  {data?.website ? (
                    <a
                      href={websiteHref(data.website)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      {websiteLabel(data.website)}
                    </a>
                  ) : null}
                </ProfileSection>

                <ProfileSection id="audience" title="Audience">
                  {data?.audience.trim() ? (
                    <p className="whitespace-pre-wrap">{data.audience}</p>
                  ) : (
                    <EmptyValue />
                  )}
                </ProfileSection>

                <ProfileSection id="offers" title="Offers">
                  <ProfileTags values={data?.offers ?? []} />
                </ProfileSection>

                <ProfileSection id="goals" title="Goals">
                  {data?.goals.length ? (
                    <ul className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
                      {data.goals.map((goal) => (
                        <li key={goal}>{goal}</li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyValue />
                  )}
                </ProfileSection>

                <ProfileSection id="channels" title="Channels">
                  <ProfileTags values={data?.channels ?? []} />
                </ProfileSection>

                <ProfileSection id="brand-voice" title="Brand voice">
                  {data?.brandVoice.trim() ? (
                    <p className="whitespace-pre-wrap border-l-2 border-primary pl-4">{data.brandVoice}</p>
                  ) : (
                    <EmptyValue />
                  )}
                </ProfileSection>
              </article>

              <aside className="hidden xl:block">
                <div className="sticky top-8">
                  <nav aria-label="On this page">
                    <p className="text-sm font-semibold">On this page</p>
                    <ul className="mt-3 border-l border-border">
                      {SECTIONS.map(({ id, label }) => (
                        <li key={id}>
                          <a
                            href={`#${id}`}
                            aria-current={activeSection === id ? "location" : undefined}
                            className={cn(
                              "-ml-px block border-l-2 py-1.5 pl-4 text-sm transition-colors",
                              activeSection === id
                                ? "border-ring bg-muted/60 font-medium text-foreground"
                                : "border-transparent text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                  <div className="mt-6 border-t border-border pt-6">
                    <div className="flex items-start gap-3">
                      <CheckCircle2
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 size-5",
                          complete ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground",
                        )}
                      />
                      <div>
                        <p className="text-sm font-semibold">{complete ? "Profile complete" : "Profile incomplete"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {completed} of {SECTIONS.length} sections
                        </p>
                      </div>
                    </div>
                    <Progress value={(completed / SECTIONS.length) * 100} className="mt-3 h-1.5" />
                  </div>
                </div>
              </aside>
            </div>
          )}
        </WorkspacePage>

        <Dialog open={editorOpen} onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setSaveError("");
        }}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Edit business profile</DialogTitle>
              <DialogDescription>Used across campaigns and deliverables.</DialogDescription>
            </DialogHeader>
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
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
                  type="text"
                  inputMode="url"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  placeholder="https://example.com"
                />
              </div>
              {saveError ? (
                <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                  {saveError}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={saveBrief.isPending} loadingLabel="Saving...">
                  Save changes
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </Layout>
    </ProtectedRoute>
  );
}
