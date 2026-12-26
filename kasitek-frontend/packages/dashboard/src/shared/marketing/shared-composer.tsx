import { ArticleBody, ArticleEditor, ChannelGuide, ReuseOptions } from "./channel-tools";
import {
  capabilityTargetForItem,
  destinationReady,
  evaluateChannelCapability,
  reuseFields,
  sourceFields,
  type ReuseField,
} from "./channel-capabilities";
import { defaultConfig } from "./delivery-engine";
import {
  batchReviewKey,
  directPreview,
  templateLanguagesFor,
  whatsappTemplateButtons,
  type DirectConfigWithReview,
} from "./direct-preview";
import { EmailSections, RecipientFields } from "./direct-fields";
import * as React from "react";
import {
  ArrowLeft,
  FileText,
  Globe,
  Image as ImageIcon,
  Mail,
  Megaphone,
  MessageCircle,
  Send,
} from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import { LabPill } from "@/shared/components/lab-page";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { connectionToDestinationHealth } from "./lab-state";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { CampaignLinkSelect } from "./campaign-linking";
import type {
  CampaignPhaseKey,
  ChannelFormat,
  MarketingCampaign,
  MarketingDeliverable,
} from "./marketing-types";

const CHANNEL_TONE: Record<ChannelFormat, string> = {
  social: "bg-rose-600 text-white",
  ad: "bg-indigo-600 text-white",
  email: "bg-sky-600 text-white",
  whatsapp: "bg-emerald-600 text-white",
  blog: "bg-amber-600 text-white",
  landing_page: "bg-teal-600 text-white",
};

export function channelToneClass(format: ChannelFormat) {
  return CHANNEL_TONE[format];
}

export function ChannelFormatIcon({
  format,
  className = "size-4",
}: {
  format: ChannelFormat;
  className?: string;
}) {
  switch (format) {
    case "social":
      return <ImageIcon className={className} />;
    case "ad":
      return <Megaphone className={className} />;
    case "email":
      return <Mail className={className} />;
    case "whatsapp":
      return <MessageCircle className={className} />;
    case "blog":
      return <FileText className={className} />;
    case "landing_page":
      return <Globe className={className} />;
  }
}

const ALL_FORMATS: ChannelFormat[] = ["social", "ad", "email", "whatsapp", "blog", "landing_page"];
const EMPTY_SELECT_VALUE = "__empty__";

import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  assetUrl,
  canEdit,
  dayLabel,
  editPatch,
  reviewKey,
  reviewStagesForPolicy,
  submissionError,
  whatsappTemplates,
  type EditorialFields,
} from "./editorial";
import { mediaAltText } from "./editorial-library";
import { ideaKey, VariantComparison, variantsForIdea } from "./content-variants";
import { applyScheduleDates } from "./campaign-planning";
import { zoneFor } from "./delivery-engine";
import { resolveTimeZone } from "../lib/timezone";
import { SocialComposer } from "./social-composer";
import "./editorial.css";
import "./social.css";

type Item = MarketingDeliverable;
type Props = {
  brandName: string;
  campaign?: MarketingCampaign | null;
  initialFormat?: ChannelFormat | null;
  initialPhaseKey?: CampaignPhaseKey;
  editingDeliverable?: Item | null;
  onDone: (saved?: Item) => void;
  onCancel?: () => void;
  variant?: Item;
  templateId?: string;
  initialDate?: string;
  initialSeriesId?: string;
  onOpenPublish?: () => void;
  onDraftCreated?: (id: string) => void;
};
export function Preview({
  item,
  brandName,
  sampleBody,
}: {
  item: Item;
  brandName: string;
  sampleBody?: string;
}) {
  const { media, library, campaigns, series, workspaceTimeZone, state } = useMarketingStore();
  const [slide, setSlide] = React.useState(0);
  const [emailView, setEmailView] = React.useState<"mobile" | "desktop">("mobile");
  const attachments = item.editorial?.mediaIds ?? [];
  const index = slide < attachments.length ? slide : 0;
  const current = media.find((a) => a.id === attachments[index]);
  const url = current ? assetUrl(current, library) : item.thumbnail;
  const alt = current
    ? mediaAltText(library, current.id) || current.name
    : item.headline || item.title || "Cover";
  const campaign = campaigns.find((c) => c.id === item.campaignId);
  const itemSeries = series.find((s) => s.id === item.seriesId);
  const zone = itemSeries
    ? resolveTimeZone(itemSeries.timezone, workspaceTimeZone)
    : campaign
      ? zoneFor(campaign)
      : workspaceTimeZone;
  const channel = item.channelLabel.toLowerCase();
  const isInstagram =
    item.format === "social" &&
    (channel.includes("instagram") ||
      item.destinations?.some(
        (d) => d.provider === "instagram" || d.label.toLowerCase().includes("instagram"),
      ));
  const isFacebook =
    item.format === "social" &&
    (channel.includes("facebook") ||
      item.destinations?.some(
        (d) => d.provider === "facebook" || d.label.toLowerCase().includes("facebook"),
      ));
  const isLinkedIn =
    ["social", "blog"].includes(item.format) &&
    (channel.includes("linkedin") ||
      item.destinations?.some(
        (d) => d.provider === "linkedin" || d.label.toLowerCase().includes("linkedin"),
      ));
  const placement = item.editorial?.placement ?? "Feed";
  const instagramFrame =
    placement === "Reel" || placement === "Story"
      ? "mx-auto aspect-[9/16] w-full max-w-[220px]"
      : placement === "Carousel"
        ? "aspect-[4/5]"
        : "aspect-square";
  const whatsappConfig = item.editorial?.directConfig ?? state.delivery.config[item.id];
  const whatsappLanguage = whatsappConfig?.language ?? "English (ZA)";
  const whatsappSender = whatsappConfig?.sender ?? "Business +27 00 000 0000";
  const whatsappBody = sampleBody ?? item.body;
  const unresolvedWhatsapp =
    item.format === "whatsapp"
      ? [
          ...new Set(
            Array.from(whatsappBody.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g), (match) => match[1]),
          ),
        ]
      : [];
  const adAttempts = state.delivery.attempts.filter(
    (a) => a.deliverableId === item.id && ["exported", "completed", "published"].includes(a.status),
  );
  const adReceipt = adAttempts.find((a) => a.providerRef)?.providerRef;
  const landingChecks = [
    {
      label: "Destination URL",
      ok: destinationReady(item.destinationUrl),
    },
    { label: "Headline", ok: !!item.headline?.trim() },
    { label: "Body copy", ok: !!item.body.trim() },
    { label: "Call to action", ok: !!item.ctaLabel?.trim() },
    { label: "Media (optional)", ok: attachments.length > 0 || !!item.thumbnail },
  ];
  return (
    <div className="lab-glass-card min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
        <span className="flex items-center gap-2">
          <ChannelFormatIcon format={item.format} />
          {item.channelLabel}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {isInstagram && <LabPill tone="info">Instagram · {placement}</LabPill>}
          {isFacebook && <LabPill tone="info">Facebook Page</LabPill>}
          {isLinkedIn && <LabPill tone="info">LinkedIn</LabPill>}
          {item.format === "email" && (
            <LabPill tone="info">Email · {emailView === "mobile" ? "Mobile" : "Desktop"}</LabPill>
          )}
        </div>
      </div>
      {item.format === "email" && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Email preview width">
          <Button
            size="sm"
            variant={emailView === "mobile" ? "default" : "outline"}
            aria-pressed={emailView === "mobile"}
            onClick={() => setEmailView("mobile")}
          >
            Mobile
          </Button>
          <Button
            size="sm"
            variant={emailView === "desktop" ? "default" : "outline"}
            aria-pressed={emailView === "desktop"}
            onClick={() => setEmailView("desktop")}
          >
            Desktop
          </Button>
        </div>
      )}
      <div
        className={
          item.format === "email"
            ? "mx-auto w-full " + (emailView === "mobile" ? "max-w-[375px]" : "max-w-[640px]")
            : ""
        }
      >
        <div className="space-y-3 rounded-xl border bg-background/60 p-4 text-sm">
          <div className="flex items-center gap-2 text-xs font-medium">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              {brandName.slice(0, 2).toUpperCase()}
            </span>
            {item.format === "whatsapp"
              ? whatsappSender
              : item.format === "email"
                ? `${item.editorial?.sender || brandName} · ${item.editorial?.replyTo || "Reply to"}`
                : `${item.editorial?.account || item.editorial?.author || brandName} · ${
                    item.editorial?.placement || CHANNEL_META[item.format].shortLabel
                  }`}
          </div>
          {isFacebook && (
            <p className="text-xs text-muted-foreground">
              Facebook Page · {item.editorial?.account || brandName}
            </p>
          )}
          {item.format === "whatsapp" && (
            <div className="space-y-1 rounded-lg bg-emerald-500/10 p-2 text-xs">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <span>Template · {item.templateName || "Not selected"}</span>
                <span>Language · {whatsappLanguage}</span>
              </div>
              {unresolvedWhatsapp.length > 0 && (
                <p role="alert" className="text-amber-700 dark:text-amber-300">
                  Missing fallback for {unresolvedWhatsapp.map((key) => `{{${key}}}`).join(", ")}
                </p>
              )}
              {whatsappConfig && Object.keys(whatsappConfig.fields).length > 0 && (
                <p className="text-muted-foreground">
                  Fallbacks ·{" "}
                  {Object.entries(whatsappConfig.fields)
                    .map(([key, value]) => `${key}: ${value.fallback || "not set"}`)
                    .join(" · ")}
                </p>
              )}
            </div>
          )}
          {item.format === "blog" && (
            <div className="space-y-1 rounded-lg border bg-background/60 p-3 text-xs">
              <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
                Search preview
              </span>
              <strong className="block text-sm text-foreground">
                {item.headline || item.title}
              </strong>
              <span className="block break-all text-emerald-700 dark:text-emerald-300">
                {brandName.toLowerCase().replace(/[^a-z0-9]+/g, "")}.example/
                {item.editorial?.slug || "slug"}
              </span>
              <p className="text-muted-foreground">
                {item.editorial?.metadata || "No meta description"}
              </p>
              <p>
                By {item.editorial?.author || item.owner}
                {item.scheduledDate ? ` · ${dayLabel(item.scheduledDate)}` : ""}
              </p>
            </div>
          )}
          {item.headline && item.format !== "blog" && (
            <h3 className="font-semibold">{item.headline}</h3>
          )}
          {item.format === "email" && <small>{item.editorial?.preheader}</small>}
          {item.format === "blog" && item.headline && (
            <h3 className="font-semibold">{item.headline}</h3>
          )}
          {url && (
            <div
              className={
                isInstagram ? instagramFrame + " overflow-hidden rounded-lg border bg-muted" : ""
              }
            >
              {url.startsWith("data:video") ? (
                <video
                  controls
                  className={isInstagram ? "h-full w-full object-cover" : "max-h-64 w-full"}
                  src={url}
                />
              ) : (
                <img
                  src={url}
                  alt={alt}
                  className={
                    isInstagram
                      ? "h-full w-full object-cover"
                      : "max-h-64 w-full rounded-lg object-cover"
                  }
                />
              )}
            </div>
          )}
          {isInstagram && (
            <p className="text-[11px] text-muted-foreground">
              {placement === "Carousel"
                ? `Carousel order · Cover first · ${attachments.length || 1} slide${attachments.length === 1 ? "" : "s"} · 4:5 crop`
                : placement === "Reel"
                  ? "Reel · 9:16 cover"
                  : placement === "Story"
                    ? "Story · 9:16 safe zone"
                    : "Feed · 4:5 or 1:1 crop"}
            </p>
          )}
          {isLinkedIn && attachments.length > 1 && (
            <p className="text-[11px] text-muted-foreground">
              LinkedIn document · {attachments.length} pages · formatting preserved
            </p>
          )}
          {attachments.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {attachments.map((id, i) => (
                <Button
                  key={id}
                  variant={i === index ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSlide(i)}
                >
                  {i === 0 ? "Cover" : `Slide ${i + 1}`}
                </Button>
              ))}
            </div>
          )}
          <div
            className={
              item.format === "whatsapp"
                ? "rounded-lg bg-emerald-500/10 p-3 whitespace-pre-wrap"
                : "whitespace-pre-wrap"
            }
          >
            {item.format === "blog" ? (
              <ArticleBody body={item.body} />
            ) : item.format === "whatsapp" ? (
              whatsappBody || "—"
            ) : (
              (sampleBody ?? item.body) || "—"
            )}
          </div>
          {item.format === "whatsapp" && (
            <div className="space-y-1 border-t pt-2 text-xs">
              <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
                Template buttons
              </span>
              <div className="flex flex-wrap gap-1.5">
                {whatsappTemplateButtons(item).map((button, buttonIndex) => (
                  <span
                    key={`${button.type}-${button.label}-${buttonIndex}`}
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1"
                  >
                    <span aria-hidden="true">{button.type === "URL" ? "↗" : "↩"}</span>
                    <span>{button.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {button.type === "URL" ? "URL" : "Quick reply"}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {item.ctaLabel && item.format !== "whatsapp" && (
            <span className="block font-semibold text-primary">{item.ctaLabel}</span>
          )}
          {isFacebook && (item.headline || item.destinationUrl) && (
            <div className="space-y-1 rounded-lg border bg-background/70 p-3 text-xs">
              <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
                Facebook Page link card
              </span>
              <strong className="block text-sm text-foreground">
                {item.headline || item.title}
              </strong>
              <span className="block break-all text-muted-foreground">
                {item.destinationUrl || "No destination URL"}
              </span>
              {item.ctaLabel && <span className="text-primary">{item.ctaLabel}</span>}
            </div>
          )}
          {isLinkedIn && (
            <p className="rounded-lg border bg-background/60 p-2 text-xs text-muted-foreground">
              Formatting preserves line breaks · posting as {item.editorial?.account || brandName}
            </p>
          )}
          {item.format === "email" && (
            <p className="border-t pt-2 text-xs text-muted-foreground">
              Reply to {item.editorial?.replyTo} · <u>Unsubscribe</u>
            </p>
          )}
          {item.format === "ad" && (
            <div className="space-y-1 rounded-lg border bg-background/60 p-2 text-xs">
              <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
                Ad preview · {item.editorial?.placement || "Placement"}
              </span>
              <p>Sponsored · {item.editorial?.targeting || "No targeting set"}</p>
              {attachments.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  {attachments.map((id) => {
                    const asset = media.find((m) => m.id === id);
                    const src = asset && assetUrl(asset, library);
                    return (
                      asset && (
                        <figure key={id} className="min-w-0">
                          {src &&
                            (asset.kind === "Video" ? (
                              <video controls src={src} className="w-full" />
                            ) : (
                              <img
                                src={src}
                                alt={mediaAltText(library, id) || asset.name}
                                className="w-full"
                              />
                            ))}
                          <figcaption className="truncate">{asset.name}</figcaption>
                        </figure>
                      )
                    );
                  })}
                </div>
              )}
              {adReceipt ? (
                <p className="font-mono text-foreground">Paused export receipt · {adReceipt}</p>
              ) : (
                <p className="text-muted-foreground">Paused export only · No live spend</p>
              )}
            </div>
          )}
          {item.format === "landing_page" && (
            <div className="space-y-1 rounded-lg border bg-background/60 p-2 text-xs">
              <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
                Landing readiness
              </span>
              <ul className="space-y-1">
                {landingChecks.map((check) => (
                  <li key={check.label} className="flex items-center gap-1.5">
                    <span aria-hidden="true">{check.ok ? "✓" : "•"}</span>
                    <span className={check.ok ? "" : "text-muted-foreground"}>
                      {check.label} {check.ok ? "ready" : "missing"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">Manual completion after verification</p>
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {dayLabel(item.scheduledDate)} {item.scheduledDate && item.scheduledTime}{" "}
        {item.scheduledDate && zone} · v{item.version}
      </p>
      {[item.templateName, item.recipientSegment, item.destinationUrl, item.utmTag]
        .filter(Boolean)
        .map((s, i) => (
          <p key={i} className="text-xs">
            {s}
          </p>
        ))}
      {campaign && (
        <div className="space-y-1 border-t pt-3 text-xs">
          <strong>{campaign.name}</strong>
          <p>
            {campaign.brief.offerSummary} · {campaign.brief.windowLabel}
          </p>
          <p>{campaign.brief.exclusions}</p>
          {campaign.brief.promoCode && (
            <p>
              Code {campaign.brief.promoCode} ·{" "}
              {item.body.includes(campaign.brief.promoCode)
                ? "Present in copy"
                : "Missing from copy"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
export function SharedComposer(props: Props) {
  const { actor, library, mutate } = useMarketingStore();
  const { editingDeliverable: original, campaign, variant: source, templateId } = props;
  const key = JSON.stringify([
    actor,
    original?.id,
    source?.id,
    campaign?.id,
    templateId,
    props.initialDate,
    props.initialPhaseKey,
    props.initialFormat,
  ]);
  const recovered = library.autosaves?.[key];
  const template = library.templates.find((t) => t.id === templateId);
  const [format, setFormat] = React.useState(
    original?.format ?? recovered?.format ?? template?.format ?? props.initialFormat,
  );
  const [selected, setSelected] = React.useState<readonly ReuseField[]>(reuseFields);
  const picked = source && sourceFields(source, selected, format ?? "social");
  const variant =
    source && picked
      ? {
          ...source,
          ...picked,
          editorial: { ideaId: source.editorial?.ideaId ?? source.id, mediaIds: picked.mediaIds },
          seriesId: undefined,
        }
      : undefined;
  const socialFormat =
    original?.format === "social" ||
    format === "social" ||
    (!format && template?.format === "social");
  if (socialFormat)
    return (
      <SocialComposer
        itemId={original?.id}
        newContext={{
          date: props.initialDate,
          seriesId: props.initialSeriesId ?? variant?.seriesId,
          campaignId: campaign?.id ?? variant?.campaignId ?? undefined,
        }}
        variant={variant}
        templateId={templateId}
        initialPhaseKey={props.initialPhaseKey}
        campaign={campaign}
        brandName={props.brandName}
        onClose={props.onCancel ?? (() => undefined)}
        onOpenPublish={props.onOpenPublish ?? (() => props.onDone())}
        onDraftCreated={(id) => {
          if (props.onDraftCreated) props.onDraftCreated(id);
        }}
      />
    );
  if (original && !["owner", "editor"].includes(actor))
    return (
      <div className="lab-section-stack">
        <Preview item={original} brandName={props.brandName} />
        <Button variant="outline" onClick={props.onCancel}>
          Back
        </Button>
      </div>
    );
  if (!["owner", "editor"].includes(actor))
    return <div className="lab-glass-card">Editing requires an editor or owner.</div>;
  if (original && !canEdit(original))
    return (
      <div className="lab-section-stack">
        <Preview item={original} brandName={props.brandName} />
        <Button variant="outline" onClick={props.onCancel}>
          Back
        </Button>
      </div>
    );
  if (recovered && original && original.version !== recovered.version)
    return (
      <div className="lab-glass-card space-y-2">
        <p>Newer version available</p>
        <pre className="whitespace-pre-wrap">{recovered.body}</pre>
        <Button
          onClick={() =>
            mutate("Discard stale recovery", (draft) => {
              delete draft.library.autosaves?.[key];
            })
          }
        >
          Load latest
        </Button>
      </div>
    );
  if (!format)
    return (
      <div className="lab-glass-card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{variant ? "Create variant" : "Choose a format"}</h2>
          {props.onCancel && (
            <Button variant="ghost" onClick={props.onCancel}>
              Cancel
            </Button>
          )}
        </div>
        {source && <ReuseOptions source={source} selected={selected} change={setSelected} />}
        <ChannelGuide />
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))]">
          {ALL_FORMATS.map((f) => (
            <Button
              key={f}
              type="button"
              variant="outline"
              className="flex h-auto w-full flex-col items-stretch justify-start space-y-3 whitespace-normal rounded-xl border bg-background/40 p-4 text-left font-normal shadow-none hover:bg-background/40 hover:text-inherit"
              onClick={() => setFormat(f)}
            >
              <span className={"grid size-9 place-items-center rounded-xl " + CHANNEL_TONE[f]}>
                <ChannelFormatIcon format={f} />
              </span>
              <strong className="block text-sm">{CHANNEL_META[f].label}</strong>
              <span className="block text-xs text-muted-foreground">
                {CHANNEL_META[f].description}
              </span>
            </Button>
          ))}
        </div>
      </div>
    );
  return (
    <Editor
      key={key}
      {...props}
      variant={variant}
      storageKey={key}
      format={format}
      onCancel={props.onCancel ?? (() => setFormat(null))}
    />
  );
}

function Editor({
  brandName,
  editingDeliverable: original,
  campaign,
  variant,
  templateId,
  initialDate,
  initialSeriesId,
  initialPhaseKey,
  format,
  storageKey,
  onDone,
  onCancel,
}: Props & { storageKey: string; format: ChannelFormat }) {
  const {
    state,
    actor,
    library,
    media,
    campaigns,
    series,
    connections,
    mutate,
    templates,
    now,
    workspaceTimeZone,
    deliverables,
    linkItemToCampaign,
    unlinkItemFromCampaign,
    copyItemToCampaign,
  } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [compareOpen, setCompareOpen] = React.useState(false);
  const recovered = library.autosaves?.[storageKey];
  const [item, setItem] = React.useState<Item>(() => {
    if (recovered) return recovered;
    const template = library.templates.find((t) => t.id === templateId);
    const linkedSeries = series.find((s) => s.id === initialSeriesId);
    const active =
      campaign ?? campaigns.find((c) => c.id === (variant?.campaignId ?? linkedSeries?.campaignId));
    const seedDate = initialDate ?? linkedSeries?.nextDate ?? "";
    const socialConns = connections.filter((c) => c.kind === "Social");
    const defaultSocialDests =
      format === "social"
        ? socialConns
            .filter((c) => c.status !== "disconnected")
            .slice(0, 2)
            .map((c) => ({
              id: "dest:" + c.provider,
              provider: c.provider,
              label: c.name,
              account: c.selectedAccount,
              accountId: c.id,
              health: connectionToDestinationHealth(c.status),
            }))
        : undefined;
    return {
      id: crypto.randomUUID(),
      campaignId: active?.id ?? null,
      seriesId: initialSeriesId ?? variant?.seriesId,
      phaseKey: initialPhaseKey ?? variant?.phaseKey ?? active?.phases[0]?.key,
      format,
      channelLabel:
        linkedSeries?.channelLabel ??
        (defaultSocialDests?.length
          ? defaultSocialDests.map((d) => d.label).join(" · ")
          : CHANNEL_META[format].defaultChannel),
      destinations: defaultSocialDests,
      status: "draft",
      version: 1,
      owner: linkedSeries?.owner ?? actor,
      comments: [],
      title: variant
        ? variant.title + " · " + CHANNEL_META[format].shortLabel
        : linkedSeries
          ? `${linkedSeries.name} · ${dayLabel(seedDate)}`
          : (template?.name ?? ""),
      body: variant?.body ?? template?.body ?? "",
      headline: variant?.headline ?? template?.headline,
      ctaLabel: variant?.ctaLabel,
      destinationUrl: variant ? variant.destinationUrl : active?.brief.landingUrl,
      scheduledDate: seedDate,
      scheduledDayLabel: dayLabel(seedDate),
      scheduledTime: linkedSeries?.scheduledTime ?? "09:00",
      ...original,
      editorial: {
        ideaId: variant?.editorial?.ideaId ?? variant?.id,
        mediaIds:
          format === "whatsapp" ? [] : (variant?.editorial?.mediaIds ?? template?.mediaIds ?? []),
        placement: format === "social" ? "Feed" : undefined,
        sender: format === "email" ? brandName : undefined,
        replyTo: format === "email" ? "hello@example.test" : undefined,
        ...original?.editorial,
      },
    };
  });
  const [error, setError] = React.useState("");
  const [saved, setSaved] = React.useState(recovered ? "Recovered draft" : "");
  const [tested, setTested] = React.useState(false);
  const [sampleId, setSampleId] = React.useState("");
  const config = item.editorial?.directConfig ?? state.delivery.config[item.id] ?? defaultConfig();
  const preview = directPreview(state, item, config);
  const sample = preview?.samples.find((row) => row.id === sampleId) ?? preview?.samples[0];
  const storedReviewKey =
    (item.editorial?.directConfig as DirectConfigWithReview | undefined)?.batchReviewedKey ?? "";
  const [batchReviewedKey, setBatchReviewedKey] = React.useState(storedReviewKey);
  const effectiveReviewKey = batchReviewedKey || storedReviewKey;
  const currentBatchKey = preview ? batchReviewKey(item, config, preview.snapshotHash) : "";
  const batchReviewConfirmed = Boolean(
    format === "whatsapp" && effectiveReviewKey && effectiveReviewKey === currentBatchKey,
  );
  const batchReviewInvalidated = Boolean(
    format === "whatsapp" && effectiveReviewKey && effectiveReviewKey !== currentBatchKey,
  );
  const capabilityTarget = capabilityTargetForItem(item);
  const capabilityEval = evaluateChannelCapability(
    capabilityTarget.provider,
    capabilityTarget.accountType,
    capabilityTarget.format,
  );
  const e = item.editorial!;
  const active = campaigns.find((c) => c.id === item.campaignId);
  const itemSeries = series.find((s) => s.id === item.seriesId);
  const scheduleZone = itemSeries
    ? resolveTimeZone(itemSeries.timezone, workspaceTimeZone)
    : active
      ? zoneFor(active)
      : workspaceTimeZone;
  const files = e.mediaIds ?? [];
  function patch(changes: Partial<Item>) {
    const next = { ...item, ...changes };
    setItem(next);
    setError("");
    setTested(false);
    const ok = mutate("", (draft) => {
      (draft.library.autosaves ??= {})[storageKey] = next;
    });
    setSaved(ok ? "Autosaved" : "Unsaved changes");
  }
  function fields(changes: Partial<EditorialFields>) {
    patch({ editorial: { ...e, ...changes } });
  }
  async function applyCampaignLink(next: string | null, phaseKey?: CampaignPhaseKey) {
    if (!["owner", "editor"].includes(actor)) return;
    const selected = campaigns.find((campaign) => campaign.id === next);
    const resolvedPhase = next ? (phaseKey ?? selected?.phases[0]?.key) : undefined;
    if (original && deliverables.some((entry) => entry.id === original.id)) {
      const result = await awaitChange(
        next
          ? linkItemToCampaign(original.id, next, resolvedPhase)
          : unlinkItemFromCampaign(original.id),
      );
      if (!result.ok) {
        setError(result.error ?? "Could not update campaign link.");
        return;
      }
    }
    const nextItem = { ...item, campaignId: next, phaseKey: resolvedPhase };
    setItem(nextItem);
    setError("");
    toast.success(next ? "Linked to campaign" : "Unlinked from campaign");
  }
  async function copyToCampaign(target: string) {
    if (!original) return;
    const result = await awaitChange(copyItemToCampaign(original.id, target));
    if (!result.ok) {
      setError(result.error ?? "Could not copy content.");
      return;
    }
    const name = campaigns.find((campaign) => campaign.id === target)?.name ?? "campaign";
    toast.success("Copied to " + name + " as a new draft");
  }
  function save(status: "draft" | "needs_review" | "approved") {
    const problem =
      submissionError(item, templates) ??
      (!capabilityEval.supported ? capabilityEval.reason : undefined) ??
      preview?.blockedReason ??
      (preview?.missing.length ? "Add missing fallback values before review." : undefined) ??
      (format === "whatsapp" && !batchReviewConfirmed
        ? "Confirm batch review before scheduling."
        : undefined);
    if (status !== "draft" && problem) {
      setError(problem);
      return;
    }
    if (item.campaignId && (!active || !active.phases.some((p) => p.key === item.phaseKey))) {
      setError("Select an available campaign phase.");
      return;
    }
    const changes = original ? editPatch(original) : undefined;
    const updated: Item = {
      ...item,
      title: item.title.trim() || "Untitled draft",
      status,
      scheduledDayLabel: dayLabel(item.scheduledDate),
      version: changes?.version ?? 1,
      editorial: { ...e, history: changes?.editorial.history, reviewKey: undefined },
    };
    if (status !== "draft") updated.editorial!.reviewKey = undefined;
    if (status === "approved")
      updated.editorial!.decisions = [
        ...(e.decisions ?? []),
        {
          actor,
          at: new Date(now).toISOString(),
          version: updated.version,
          result: "Approved",
          reason: "Solo review",
        },
      ];
    const ok = mutate(updated.title + " · " + STATUS_META[status].label, (draft) => {
      if (!["owner", "editor"].includes(draft.actor)) throw Error("Editing unavailable");
      if (status === "approved" && (draft.actor !== "owner" || draft.library.policy !== "solo"))
        throw Error("Review required");
      if (status === "needs_review") {
        updated.editorial!.reviewStages = reviewStagesForPolicy(draft.library.policy);
        delete updated.editorial!.decisions;
      }
      const campaign = active ? draft.campaigns.find((c) => c.id === active.id) : undefined;
      if (campaign && updated.scheduledDate) {
        applyScheduleDates(campaign, updated.scheduledDate, updated.phaseKey);
        campaign.brief.windowLabel = campaign.dateRange;
      }
      if (status !== "draft") updated.editorial!.reviewKey = reviewKey(updated, campaign);
      if (original) {
        const current = draft.deliverables.find((i) => i.id === original.id);
        if (!current || current.version !== item.version || !canEdit(current))
          throw Error("Content changed. Reload before saving.");
        Object.assign(current, updated, { comments: current.comments });
      } else draft.deliverables.unshift(updated);
      if (updated.editorial?.directConfig)
        draft.delivery.config[updated.id] = updated.editorial.directConfig;
      delete draft.library.autosaves?.[storageKey];
    });
    if (ok) {
      toast.success(STATUS_META[status].label);
      onDone(updated);
    } else setError("Save failed. Your changes are still here.");
  }
  function field(
    label: string,
    value: string | undefined,
    change: (v: string) => void,
    type = "text",
  ) {
    const fieldId = "composer-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return (
      <div className="grid gap-1.5">
        <Label htmlFor={fieldId} className="leading-snug">
          {label}
        </Label>
        <Input
          id={fieldId}
          type={type}
          value={value ?? ""}
          onChange={(ev) => change(ev.target.value)}
        />
      </div>
    );
  }
  const direct = format === "whatsapp" || format === "email";
  const channelValue = item.channelLabel || CHANNEL_META[format].defaultChannel;
  const compareGroup = variantsForIdea(item, deliverables);
  const canCompare =
    compareGroup.length > 1 || compareGroup.some((deliverable) => deliverable.id !== item.id);
  const compareIdeaId = ideaKey(item);
  return (
    <div className="editorial-columns">
      <div className="lab-glass-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            <ArrowLeft />
            Back
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{CHANNEL_META[format].label}</h2>
            {canCompare && (
              <Button variant="outline" size="sm" onClick={() => setCompareOpen(true)}>
                Compare variants
              </Button>
            )}
          </div>
          <span role="status" className="text-xs text-muted-foreground">
            {saved}
          </span>
        </div>
        {capabilityEval.capability && (
          <section
            aria-label="Channel capability"
            className="grid gap-1.5 rounded-lg border bg-background/50 p-3 text-xs sm:grid-cols-2"
          >
            <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
              <strong>
                {capabilityEval.capability.provider} · {capabilityEval.capability.accountType} ·{" "}
                {capabilityEval.capability.format}
              </strong>
              <LabPill tone={capabilityEval.supported ? "success" : "warning"}>
                {capabilityEval.supported ? "Supported" : "Unsupported"}
              </LabPill>
            </div>
            <p>
              <span className="text-muted-foreground">Timing:</span>{" "}
              {capabilityEval.capability.timingRules}
            </p>
            <p>
              <span className="text-muted-foreground">Preview:</span>{" "}
              {capabilityEval.capability.previewFidelity}
            </p>
            <p>
              <span className="text-muted-foreground">Permissions:</span>{" "}
              {capabilityEval.capability.requiredPermissions.join(", ")}
            </p>
            <p>
              <span className="text-muted-foreground">Outcome:</span>{" "}
              {capabilityEval.capability.outcomeSignals}
            </p>
            {!capabilityEval.supported && (
              <div role="alert" className="text-destructive sm:col-span-2">
                <p>{capabilityEval.reason}</p>
                <p className="text-muted-foreground">{capabilityEval.safeDraftNote}</p>
              </div>
            )}
          </section>
        )}
        <div className="editorial-fields">
          {field("Internal title", item.title, (title) => patch({ title }))}
          <div className="grid gap-1.5">
            <Label htmlFor="composer-channel" className="leading-snug">
              Channel
            </Label>
            <Select value={channelValue} onValueChange={(value) => patch({ channelLabel: value })}>
              <SelectTrigger id="composer-channel" className="cs-select" aria-label="Channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from(new Set([channelValue, ...CHANNEL_META[format].channels])).map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <CampaignLinkSelect
              label="Campaign"
              campaignId={item.campaignId}
              item={{
                id: original?.id,
                title: item.title,
                format: item.format,
                status: original?.status ?? item.status,
                scheduledDate: item.scheduledDate,
                scheduledTime: item.scheduledTime,
                campaignId: item.campaignId,
              }}
              showLabel={false}
              onApply={applyCampaignLink}
              onCopy={original ? copyToCampaign : undefined}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="composer-series" className="leading-snug">
              Editorial series
            </Label>
            <Select
              value={item.seriesId ?? EMPTY_SELECT_VALUE}
              onValueChange={(value) =>
                patch({ seriesId: value === EMPTY_SELECT_VALUE ? undefined : value })
              }
            >
              <SelectTrigger
                id="composer-series"
                className="cs-select"
                aria-label="Editorial series"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_SELECT_VALUE}>
                  None (standalone or campaign only)
                </SelectItem>
                {series.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                    {!s.active ? " (Paused)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {active && (
            <div className="grid gap-1.5">
              <Label htmlFor="composer-phase" className="leading-snug">
                Campaign phase
              </Label>
              <Select
                value={item.phaseKey ?? ""}
                onValueChange={(value) => patch({ phaseKey: value as CampaignPhaseKey })}
              >
                <SelectTrigger
                  id="composer-phase"
                  className="cs-select"
                  aria-label="Campaign phase"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {active.phases.map((p) => (
                    <SelectItem key={p.id} value={p.key}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {field(
            "Target day",
            item.scheduledDate,
            (scheduledDate) => patch({ scheduledDate }),
            "date",
          )}
          {field(
            "Time · " + scheduleZone,
            item.scheduledTime,
            (scheduledTime) => patch({ scheduledTime }),
            "time",
          )}
          {field("Account", e.account ?? brandName, (account) => fields({ account }))}
          {format === "social" && (
            <div className="grid gap-1.5">
              <Label htmlFor="composer-format" className="leading-snug">
                Format
              </Label>
              <Select
                value={e.placement ?? "Feed"}
                onValueChange={(value) => fields({ placement: value })}
              >
                <SelectTrigger id="composer-format" className="cs-select" aria-label="Format">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["Feed", "Carousel", "Story", "Reel"].map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {format === "social" && (
            <div className="col-span-full space-y-2 rounded-lg border bg-secondary/15 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <strong className="font-medium text-foreground">Publication destinations</strong>
                <span className="text-muted-foreground">
                  One creative · independent publishing per account
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {connections
                  .filter((c) => c.kind === "Social")
                  .map((conn) => {
                    const currentDests = item.destinations ?? [];
                    const checked = currentDests.some((d) => d.provider === conn.provider);
                    const toggleDest = () => {
                      const nextDests = checked
                        ? currentDests.filter((d) => d.provider !== conn.provider)
                        : [
                            ...currentDests,
                            {
                              id: item.id + ":" + conn.provider,
                              provider: conn.provider,
                              label: conn.name,
                              account: conn.selectedAccount,
                              accountId: conn.id,
                              health: connectionToDestinationHealth(conn.status),
                            },
                          ];
                      patch({
                        destinations: nextDests,
                        channelLabel: nextDests.length
                          ? nextDests.map((d) => d.label).join(" · ")
                          : item.channelLabel,
                      });
                    };
                    return (
                      <label
                        key={conn.id}
                        className="flex items-start gap-2 rounded-md border bg-background/70 p-2 text-xs font-normal"
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={checked}
                          onCheckedChange={() => toggleDest()}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-foreground">{conn.name}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {conn.status === "disconnected"
                              ? "Not connected"
                              : conn.selectedAccount}
                            {conn.status === "expired" ? " · Expired access" : ""}
                          </span>
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>
          )}
          {format === "whatsapp" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="composer-whatsapp-template" className="leading-snug">
                  Approved WhatsApp template
                </Label>
                <Select
                  value={item.templateName || EMPTY_SELECT_VALUE}
                  onValueChange={(selectedTemplate) => {
                    const nextName =
                      selectedTemplate === EMPTY_SELECT_VALUE ? "" : selectedTemplate;
                    const approvedMatches = templates.filter(
                      (t) => t.name === nextName && t.status === "APPROVED",
                    );
                    const matched =
                      approvedMatches.find((t) => t.language === config.language) ??
                      approvedMatches[0];
                    const nextLang =
                      matched?.language ??
                      (templateLanguagesFor(nextName, templates).includes(config.language)
                        ? config.language
                        : "English (ZA)");
                    const nextConfig: DirectConfigWithReview = {
                      ...config,
                      language: nextLang,
                      fields: {},
                      ...(effectiveReviewKey ? { batchReviewedKey: effectiveReviewKey } : {}),
                    };
                    patch({
                      templateName: nextName,
                      body: matched?.body ?? (nextName ? item.body : ""),
                      editorial: { ...e, directConfig: nextConfig },
                    });
                  }}
                >
                  <SelectTrigger
                    id="composer-whatsapp-template"
                    className="cs-select"
                    aria-label="Approved WhatsApp template"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT_VALUE}>Choose template</SelectItem>
                    {Array.from(
                      new Set([
                        ...templates.filter((t) => t.status === "APPROVED").map((t) => t.name),
                        ...whatsappTemplates,
                      ]),
                    ).map((name) => {
                      const langs = Array.from(
                        new Set(
                          templates
                            .filter((t) => t.name === name && t.status === "APPROVED")
                            .map((t) => t.language),
                        ),
                      );
                      return (
                        <SelectItem key={name} value={name}>
                          {langs.length ? `${name} · ${langs.join(", ")}` : name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="composer-template-language" className="leading-snug">
                  Template language
                </Label>
                <Select
                  value={config.language}
                  onValueChange={(nextLang) => {
                    const variantTpl = templates.find(
                      (t) =>
                        t.name === item.templateName &&
                        t.status === "APPROVED" &&
                        t.language === nextLang,
                    );
                    const nextConfig: DirectConfigWithReview = {
                      ...config,
                      language: nextLang,
                      ...(effectiveReviewKey ? { batchReviewedKey: effectiveReviewKey } : {}),
                    };
                    patch({
                      ...(variantTpl ? { body: variantTpl.body } : {}),
                      editorial: { ...e, directConfig: nextConfig },
                    });
                  }}
                >
                  <SelectTrigger
                    id="composer-template-language"
                    className="cs-select"
                    aria-label="Template language"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {templateLanguagesFor(item.templateName, templates).map((lang) => (
                      <SelectItem key={lang} value={lang}>
                        {lang}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          {direct &&
            field("Audience label", item.recipientSegment, (recipientSegment) =>
              patch({ recipientSegment }),
            )}
          {format !== "whatsapp" &&
            field(format === "email" ? "Subject" : "Headline", item.headline, (headline) =>
              patch({ headline }),
            )}
          {format === "email" && (
            <>
              {field("Sender", e.sender, (sender) => fields({ sender }))}
              {field("Reply to", e.replyTo, (replyTo) => fields({ replyTo }), "email")}
              {field("Preheader", e.preheader, (preheader) => fields({ preheader }))}
            </>
          )}
          {format === "ad" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="composer-ad-placement" className="leading-snug">
                  Placement
                </Label>
                <Select
                  value={e.placement || EMPTY_SELECT_VALUE}
                  onValueChange={(value) =>
                    fields({ placement: value === EMPTY_SELECT_VALUE ? "" : value })
                  }
                >
                  <SelectTrigger
                    id="composer-ad-placement"
                    className="cs-select"
                    aria-label="Placement"
                  >
                    <SelectValue placeholder="Choose placement" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT_VALUE}>Choose placement</SelectItem>
                    {Array.from(new Set(["Feed", "Story", "Reel", e.placement])).map((value) =>
                      value ? (
                        <SelectItem key={value} value={value}>
                          {value}
                        </SelectItem>
                      ) : null,
                    )}
                  </SelectContent>
                </Select>
              </div>
              {field("Targeting", e.targeting, (targeting) => fields({ targeting }))}
            </>
          )}
          {format === "blog" && (
            <>
              {field("Author", e.author, (author) => fields({ author }))}
              {field("Slug", e.slug, (slug) => fields({ slug }))}
              {field("Meta description", e.metadata, (metadata) => fields({ metadata }))}
            </>
          )}
        </div>
        {active && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              patch({
                body: [
                  item.body,
                  active.brief.offerSummary,
                  active.brief.promoCode,
                  active.brief.windowLabel,
                ]
                  .filter(Boolean)
                  .join("\n"),
                destinationUrl: active.brief.landingUrl,
                utmTag: "utm_campaign=" + active.brief.utmCampaign,
              })
            }
          >
            Insert offer
          </Button>
        )}
        {format === "blog" ? (
          <ArticleEditor body={item.body} change={(body) => patch({ body })} />
        ) : format === "email" ? (
          <EmailSections body={item.body} change={(body) => patch({ body })} />
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="composer-body" className="leading-snug">
              {format === "social" ? "Caption" : "Body"}
            </Label>
            <Textarea
              id="composer-body"
              rows={6}
              className="min-h-32"
              value={item.body}
              onChange={(ev) => patch({ body: ev.target.value })}
            />
          </div>
        )}
        {preview && (
          <RecipientFields
            item={item}
            config={config}
            preview={preview}
            selected={sample?.id ?? ""}
            select={(id) => {
              setSampleId(id);
              setTested(false);
            }}
            change={(directConfig) => {
              const nextConfig: DirectConfigWithReview = {
                ...directConfig,
                ...(effectiveReviewKey ? { batchReviewedKey: effectiveReviewKey } : {}),
              };
              fields({ directConfig: nextConfig });
            }}
          />
        )}
        {format !== "whatsapp" && (
          <div className="space-y-2">
            <div className="editorial-select">
              <Label htmlFor="composer-media" className="leading-snug">
                Media
              </Label>
              <Select value="" onValueChange={(value) => fields({ mediaIds: [...files, value] })}>
                <SelectTrigger id="composer-media" className="cs-select" aria-label="Media">
                  <SelectValue placeholder="Attach from library" />
                </SelectTrigger>
                <SelectContent>
                  {media
                    .filter((m) => !library.archived.includes(m.id) && !files.includes(m.id))
                    .map((m) => (
                      <SelectItem value={m.id} key={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {files.map((id, i) => (
              <div key={id} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex-1">
                  {i === 0 ? "Cover · " : ""}
                  {media.find((m) => m.id === id)?.name}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!i}
                  onClick={() => {
                    const ids = [...files];
                    [ids[i - 1], ids[i]] = [id, ids[i - 1]];
                    fields({ mediaIds: ids });
                  }}
                >
                  Move earlier
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => fields({ mediaIds: files.filter((v) => v !== id) })}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="editorial-fields">
          {field("Call to action", item.ctaLabel, (ctaLabel) => patch({ ctaLabel }))}
          {field(
            "Destination URL",
            item.destinationUrl,
            (destinationUrl) => patch({ destinationUrl }),
            "url",
          )}
          {field("Tracking", item.utmTag, (utmTag) => patch({ utmTag }))}
          {field("Reviewer", e.reviewer, (reviewer) => fields({ reviewer }))}
          {field("Review due", e.due, (due) => fields({ due }), "date")}
        </div>
        {direct && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const message =
                    submissionError(item, templates) ??
                    preview?.blockedReason ??
                    (!sample
                      ? "No eligible recipients."
                      : preview?.missing.length
                        ? "Add missing fallback values."
                        : undefined);
                  setError(message ?? "");
                  setTested(!message);
                }}
              >
                Test preview
              </Button>
              {format === "whatsapp" && (
                <Button
                  variant={batchReviewConfirmed ? "secondary" : "default"}
                  size="sm"
                  disabled={Boolean(preview?.blockedReason || preview?.missing.length || !sample)}
                  onClick={() => {
                    const message =
                      submissionError(item, templates) ??
                      preview?.blockedReason ??
                      (preview?.missing.length ? "Add missing fallback values." : undefined);
                    if (message) {
                      setError(message);
                      return;
                    }
                    setBatchReviewedKey(currentBatchKey);
                    const nextConfig: DirectConfigWithReview = {
                      ...config,
                      batchReviewedKey: currentBatchKey,
                    };
                    fields({ directConfig: nextConfig });
                    toast.success("Batch review confirmed");
                  }}
                >
                  Confirm batch review
                </Button>
              )}
              {format === "whatsapp" &&
                (batchReviewConfirmed ? (
                  <LabPill tone="success">Batch review confirmed</LabPill>
                ) : batchReviewInvalidated ? (
                  <LabPill tone="warning">Batch review invalidated</LabPill>
                ) : (
                  <LabPill tone="neutral">Batch review pending</LabPill>
                ))}
            </div>
            {format === "whatsapp" && batchReviewInvalidated && (
              <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
                Batch review invalidated — confirm batch review again before scheduling.
              </p>
            )}
            {tested && sample && (
              <section
                aria-label="Test preview card"
                className="space-y-1.5 rounded-lg border bg-background/60 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>Test preview · {sample.name}</strong>
                  <span className="text-muted-foreground">
                    {format === "whatsapp"
                      ? `${item.templateName || "No template"} · ${config.language}`
                      : config.sender}
                  </span>
                </div>
                <p role="status" className="whitespace-pre-wrap">
                  Simulated test · {sample.name} · {sample.body}
                </p>
                {format === "whatsapp" && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {whatsappTemplateButtons(item).map((button, buttonIndex) => (
                      <span
                        key={`${button.type}-${button.label}-${buttonIndex}`}
                        className="rounded border px-2 py-0.5 text-[11px]"
                      >
                        {button.type === "URL" ? `↗ ${button.label}` : `↩ ${button.label}`}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
          <Button
            variant="ghost"
            onClick={async () => {
              if (
                (await confirm({
                  title: "Discard changes?",
                  confirmLabel: "Discard",
                  variant: "destructive",
                })) &&
                mutate("Discard changes", (d) => {
                  delete d.library.autosaves?.[storageKey];
                })
              )
                onCancel?.();
            }}
          >
            Discard
          </Button>
          <Button variant="outline" onClick={() => save("draft")}>
            Save draft
          </Button>
          <Button onClick={() => save("needs_review")}>
            <Send />
            Submit for review
          </Button>
          {actor === "owner" && library.policy === "solo" && (
            <Button onClick={() => save("approved")}>Approve now</Button>
          )}
        </div>
      </div>
      <Preview item={item} brandName={brandName} sampleBody={sample?.body} />
      <Dialog open={compareOpen} onOpenChange={setCompareOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Compare variants</DialogTitle>
            <DialogDescription>
              Compare destinations, copy and delivery, then apply linked or independent edits.
            </DialogDescription>
          </DialogHeader>
          <VariantComparison
            ideaId={compareIdeaId}
            activeId={original?.id}
            onBack={() => setCompareOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
