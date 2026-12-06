"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlignCenter, Columns2, Globe, Monitor, Smartphone } from "lucide-react";
import type { PortalDesign, PortalEditorState } from "@kasitek-labs/contracts/agency-portal";
import { AgencyPortalView } from "@/components/agency-portal-view";
import { ColourInput } from "@/components/colour-input";
import { LogoUpload } from "@/components/logo-upload";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "@/hooks/use-toast";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { TenantApiError, tenantFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRouter } from "@/lib/navigation";
import { publishedAgencyPortalQueryKey } from "@/lib/use-published-agency-portal";
import { cn } from "@/lib/utils";

const editorEndpoint = "/api/agency/portal-editor";
const previewPages = [
  { value: "welcome", label: "Welcome" },
  { value: "sign-in", label: "Sign in" },
  { value: "workspace", label: "Workspace" },
] as const;

type PreviewPage = (typeof previewPages)[number]["value"];
type EditorSection = "identity" | "welcome" | "home";
type AssetField = "logoUrl" | "faviconUrl" | "coverImageUrl";

type FieldErrors = Partial<Record<"displayName" | "supportEmail", string>>;

const tabList = "h-auto w-full min-w-max justify-start rounded-none bg-transparent p-0";
const tabTrigger = "h-10 flex-none rounded-none border-x-0 border-t-0 border-b-2 border-transparent bg-transparent px-2.5 text-xs text-muted-foreground focus-visible:ring-inset data-[state=active]:border-ring data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-ring dark:data-[state=active]:bg-transparent sm:text-sm";

function EditorField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function sameDesign(first: PortalDesign, second: PortalDesign | null) {
  return second !== null && (Object.keys(first) as Array<keyof PortalDesign>)
    .every((key) => first[key] === second[key]);
}

function validateDesign(design: PortalDesign): FieldErrors {
  const errors: FieldErrors = {};
  if (design.displayName.trim().length < 2) errors.displayName = "Enter at least two characters.";
  if (design.supportEmail?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(design.supportEmail.trim())) {
    errors.supportEmail = "Enter a valid email address.";
  }
  return errors;
}

export function AgencyPortalEditor() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fieldPrefix = useId();
  const { agency } = useAuth();
  const { context, refresh } = useAgencyContext();
  const [saved, setSaved] = useState<PortalEditorState | null>(null);
  const [design, setDesign] = useState<PortalDesign | null>(null);
  const [activeSection, setActiveSection] = useState<EditorSection>("welcome");
  const [previewPage, setPreviewPage] = useState<PreviewPage>("welcome");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [loadError, setLoadError] = useState<"forbidden" | "retry" | null>(null);
  const [actionError, setActionError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState<"draft" | "publish" | null>(null);
  const [uploads, setUploads] = useState<Partial<Record<AssetField, boolean>>>({});
  const canManage = agency?.identity.role === "owner" || agency?.identity.role === "admin";
  const uploading = Object.values(uploads).some(Boolean);

  useEffect(() => {
    const controller = new AbortController();
    void tenantFetch<PortalEditorState>(editorEndpoint, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setSaved(result);
        setDesign(result.draft);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        if (reason instanceof TenantApiError && reason.status === 401) {
          router.replace("/login");
          return;
        }
        setLoadError(reason instanceof TenantApiError && reason.status === 403 ? "forbidden" : "retry");
      });
    return () => controller.abort();
  }, [retry, router]);

  function updateDesign<K extends keyof PortalDesign>(key: K, value: PortalDesign[K]) {
    setDesign((current) => current && { ...current, [key]: value });
    if (key === "displayName" || key === "supportEmail") {
      setFieldErrors((errors) => ({ ...errors, [key]: undefined }));
    }
  }

  function assetControl(key: AssetField, label: string, compact: boolean) {
    return (
      <LogoUpload
        label={label}
        compact={compact}
        disabled={!canManage || busy !== null}
        value={design?.[key] ?? null}
        onChange={(url) => updateDesign(key, url)}
        onUploadingChange={(active) => setUploads((current) => ({ ...current, [key]: active }))}
        uploadUrl={`${editorEndpoint}/assets`}
      />
    );
  }

  async function persist(action: "draft" | "publish") {
    if (!saved || !design || !canManage || busy || uploading) return;
    const errors = validateDesign(design);
    setActionError("");
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setActiveSection("identity");
      return;
    }
    setBusy(action);
    try {
      const result = await tenantFetch<PortalEditorState>(
        action === "draft" ? editorEndpoint : `${editorEndpoint}/publish`,
        {
          method: action === "draft" ? "PUT" : "POST",
          body: JSON.stringify({ design, revision: saved.revision }),
        },
      );
      setSaved(result);
      setDesign(result.draft);
      toast({ title: action === "draft" ? "Draft saved" : "Portal published" });
      if (action === "publish") {
        void queryClient.invalidateQueries({ queryKey: publishedAgencyPortalQueryKey });
        void refresh().catch(() => {});
      }
    } catch (reason) {
      if (reason instanceof TenantApiError && reason.status === 401) {
        router.replace("/login");
        return;
      }
      setActionError(reason instanceof Error ? reason.message : "Could not update the portal.");
    } finally {
      setBusy(null);
    }
  }

  if (loadError === "forbidden") {
    return <p role="alert" className="text-sm text-muted-foreground">Only agency owners and admins can edit the portal.</p>;
  }

  if (loadError === "retry") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p role="alert">Could not load the portal editor.</p>
        <Button type="button" variant="outline" onClick={() => { setLoadError(null); setRetry((attempt) => attempt + 1); }}>
          Retry
        </Button>
      </div>
    );
  }

  if (!saved || !design) return <p role="status" className="text-sm text-muted-foreground">Loading portal editor…</p>;

  const domain = context.agency?.primaryDomain || context.agency?.hostedDomain;
  const canSave = canManage && !busy && !uploading;
  const disabled = !canManage || busy !== null;
  const displayNameId = `${fieldPrefix}-name`;
  const supportEmailId = `${fieldPrefix}-support`;

  return (
    <section aria-label="Portal editor" className="min-w-0">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <h2 className="text-lg font-semibold">Portal editor</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!canSave || sameDesign(design, saved.draft)} loading={busy === "draft"} loadingLabel="Saving…" onClick={() => void persist("draft")}>
            Save draft
          </Button>
          <Button type="button" disabled={!canSave || sameDesign(design, saved.published)} loading={busy === "publish"} loadingLabel="Publishing…" onClick={() => void persist("publish")}>
            Publish
          </Button>
        </div>
      </header>
      {actionError && <p role="alert" className="mb-4 text-sm text-destructive">{actionError}</p>}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] xl:gap-6">
        <Tabs value={activeSection} onValueChange={(value) => setActiveSection(value as EditorSection)} className="min-w-0 gap-0 xl:border-e xl:border-border xl:pe-5">
          <div className="overflow-x-auto border-b border-border">
            <TabsList aria-label="Portal settings" className={tabList}>
              <TabsTrigger value="identity" className={tabTrigger}>Identity</TabsTrigger>
              <TabsTrigger value="welcome" className={tabTrigger}>Welcome</TabsTrigger>
              <TabsTrigger value="home" className={tabTrigger}>Home</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="identity" forceMount className="pt-5 data-[state=inactive]:hidden">
            <fieldset disabled={disabled} className="space-y-5">
              <EditorField id={displayNameId} label="Display name" error={fieldErrors.displayName}>
                <Input
                  id={displayNameId}
                  maxLength={80}
                  value={design.displayName}
                  aria-invalid={Boolean(fieldErrors.displayName)}
                  aria-describedby={fieldErrors.displayName ? `${displayNameId}-error` : undefined}
                  onChange={(event) => updateDesign("displayName", event.target.value)}
                />
              </EditorField>
              {assetControl("logoUrl", "Logo", true)}
              {assetControl("faviconUrl", "Favicon", true)}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <EditorField id={`${fieldPrefix}-primary`} label="Primary colour">
                  <ColourInput id={`${fieldPrefix}-primary`} value={design.primaryColor} onChange={(colour) => updateDesign("primaryColor", colour)} />
                </EditorField>
                <EditorField id={`${fieldPrefix}-secondary`} label="Secondary colour">
                  <ColourInput id={`${fieldPrefix}-secondary`} value={design.secondaryColor} onChange={(colour) => updateDesign("secondaryColor", colour)} />
                </EditorField>
              </div>
              <EditorField id={supportEmailId} label="Support email" error={fieldErrors.supportEmail}>
                <Input
                  id={supportEmailId}
                  type="email"
                  maxLength={254}
                  value={design.supportEmail ?? ""}
                  aria-invalid={Boolean(fieldErrors.supportEmail)}
                  aria-describedby={fieldErrors.supportEmail ? `${supportEmailId}-error` : undefined}
                  onChange={(event) => updateDesign("supportEmail", event.target.value)}
                />
              </EditorField>
              <EditorField id={`${fieldPrefix}-sender`} label="Email sender name">
                <Input id={`${fieldPrefix}-sender`} maxLength={120} value={design.emailSenderName ?? ""} onChange={(event) => updateDesign("emailSenderName", event.target.value)} />
              </EditorField>
            </fieldset>
          </TabsContent>

          <TabsContent value="welcome" forceMount className="pt-5 data-[state=inactive]:hidden">
            <fieldset disabled={disabled} className="space-y-5">
              <EditorField id={`${fieldPrefix}-headline`} label="Headline">
                <Input id={`${fieldPrefix}-headline`} maxLength={120} value={design.headline} onChange={(event) => updateDesign("headline", event.target.value)} />
              </EditorField>
              <EditorField id={`${fieldPrefix}-welcome`} label="Welcome message">
                <Textarea id={`${fieldPrefix}-welcome`} maxLength={400} rows={3} value={design.welcomeMessage} onChange={(event) => updateDesign("welcomeMessage", event.target.value)} />
              </EditorField>
              {assetControl("coverImageUrl", "Cover image", false)}
              <div className="space-y-2">
                <Label id={`${fieldPrefix}-layout`}>Layout</Label>
                <ToggleGroup
                  type="single"
                  aria-labelledby={`${fieldPrefix}-layout`}
                  value={design.layout}
                  disabled={disabled}
                  onValueChange={(value) => { if (value === "split" || value === "centred") updateDesign("layout", value); }}
                  className="grid grid-cols-2 gap-2"
                >
                  <ToggleGroupItem value="split" variant="outline" className="h-auto min-h-14 flex-col py-2 data-[state=on]:border-ring">
                    <Columns2 aria-hidden="true" />
                    Split
                  </ToggleGroupItem>
                  <ToggleGroupItem value="centred" variant="outline" className="h-auto min-h-14 flex-col py-2 data-[state=on]:border-ring">
                    <AlignCenter aria-hidden="true" />
                    Centred
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </fieldset>
          </TabsContent>

          <TabsContent value="home" className="pt-5">
            <fieldset disabled={disabled} className="space-y-5">
              <EditorField id={`${fieldPrefix}-home-headline`} label="Workspace headline">
                <Input id={`${fieldPrefix}-home-headline`} maxLength={120} value={design.homeHeadline} onChange={(event) => updateDesign("homeHeadline", event.target.value)} />
              </EditorField>
              <EditorField id={`${fieldPrefix}-home-message`} label="Workspace message">
                <Textarea id={`${fieldPrefix}-home-message`} maxLength={400} rows={3} value={design.homeMessage} onChange={(event) => updateDesign("homeMessage", event.target.value)} />
              </EditorField>
            </fieldset>
          </TabsContent>
        </Tabs>

        <Tabs value={previewPage} onValueChange={(value) => setPreviewPage(value as PreviewPage)} className="min-w-0 gap-0">
          <div className="flex flex-wrap items-center gap-x-3 border-b border-border">
            <h3 className="py-2 text-sm font-semibold">Live preview</h3>
            <ToggleGroup type="single" aria-label="Preview size" value={viewport} onValueChange={(value) => { if (value === "desktop" || value === "mobile") setViewport(value); }} className="order-1 ms-auto md:order-2">
              <ToggleGroupItem value="desktop" aria-label="Desktop" title="Desktop" className="size-9 px-0"><Monitor aria-hidden="true" /></ToggleGroupItem>
              <ToggleGroupItem value="mobile" aria-label="Mobile" title="Mobile" className="size-9 px-0"><Smartphone aria-hidden="true" /></ToggleGroupItem>
            </ToggleGroup>
            <div className="order-2 w-full min-w-0 overflow-x-auto md:order-1 md:w-auto">
              <TabsList aria-label="Preview page" className={cn(tabList, "w-auto")}>
                {previewPages.map((page) => (
                  <TabsTrigger key={page.value} value={page.value} className={tabTrigger}>{page.label}</TabsTrigger>
                ))}
              </TabsList>
            </div>
          </div>
          <div className="my-3 flex min-h-9 items-center gap-2 rounded-md border border-border bg-muted px-3 text-sm text-muted-foreground">
            <Globe className="size-4 shrink-0" aria-hidden="true" />
            <span className="break-all">{domain || "Portal domain not connected"}</span>
          </div>
          {previewPages.map((page) => (
            <TabsContent key={page.value} value={page.value} className="min-w-0">
              <div className={cn("mx-auto w-full overflow-hidden rounded-md border border-border", viewport === "mobile" && "max-w-[390px]")}>
                <div inert>
                  <AgencyPortalView design={design} page={page.value} preview />
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </section>
  );
}
