import * as React from "react";
import {
  ArrowLeft,
  Check,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Mail,
  Megaphone,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
} from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import { LabPill } from "@/shared/components/lab-page";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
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

const CONTENT_FORMATS: ChannelFormat[] = ["social", "email", "blog", "whatsapp", "ad"];

const fieldClass =
  "mt-1.5 w-full rounded-md border bg-background/70 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

type SharedComposerProps = {
  brandName: string;
  campaign?: MarketingCampaign | null;
  initialFormat?: ChannelFormat | null;
  initialPhaseKey?: CampaignPhaseKey;
  editingDeliverable?: MarketingDeliverable | null;
  onDone: (saved?: MarketingDeliverable) => void;
  onCancel?: () => void;
};

export function SharedComposer({
  brandName,
  campaign = null,
  initialFormat = null,
  initialPhaseKey,
  editingDeliverable = null,
  onDone,
  onCancel,
}: SharedComposerProps) {
  const { campaigns, createDeliverable, updateDeliverable } = useMarketingStore();

  const [format, setFormat] = React.useState<ChannelFormat | null>(
    editingDeliverable?.format ?? initialFormat ?? null,
  );
  const [linkedCampaignId, setLinkedCampaignId] = React.useState<string>(
    editingDeliverable?.campaignId ?? campaign?.id ?? "",
  );
  const activeCampaign = campaigns.find((item) => item.id === linkedCampaignId) ?? campaign ?? null;

  const [phaseKey, setPhaseKey] = React.useState<CampaignPhaseKey>(
    editingDeliverable?.phaseKey ?? initialPhaseKey ?? activeCampaign?.phases[0]?.key ?? "launch",
  );
  const [title, setTitle] = React.useState(editingDeliverable?.title ?? "");
  const [channelLabel, setChannelLabel] = React.useState(
    editingDeliverable?.channelLabel ??
      (initialFormat ? CHANNEL_META[initialFormat].defaultChannel : "Instagram · Facebook"),
  );
  const [headline, setHeadline] = React.useState(editingDeliverable?.headline ?? "");
  const [body, setBody] = React.useState(editingDeliverable?.body ?? "");
  const [ctaLabel, setCtaLabel] = React.useState(editingDeliverable?.ctaLabel ?? "Shop now");
  const [destinationUrl, setDestinationUrl] = React.useState(
    editingDeliverable?.destinationUrl ?? activeCampaign?.brief.landingUrl ?? "",
  );
  const [utmTag, setUtmTag] = React.useState(
    editingDeliverable?.utmTag ??
      (activeCampaign ? `utm_campaign=${activeCampaign.brief.utmCampaign}` : ""),
  );
  const [recipientSegment, setRecipientSegment] = React.useState(
    editingDeliverable?.recipientSegment ??
      activeCampaign?.brief.segments[0]?.name ??
      "Newsletter Subscribers",
  );
  const [suppressBuyers, setSuppressBuyers] = React.useState(
    editingDeliverable?.suppressBuyers ?? Boolean(activeCampaign?.suppressRecentBuyers),
  );
  const [templateName, setTemplateName] = React.useState(
    editingDeliverable?.templateName ?? "bfcm_vip_early_access",
  );
  const [scheduledDayLabel, setScheduledDayLabel] = React.useState(
    editingDeliverable?.scheduledDayLabel ?? "FRI 27 Nov",
  );
  const [scheduledTime, setScheduledTime] = React.useState(
    editingDeliverable?.scheduledTime ?? "09:00",
  );

  const [aiOpen, setAiOpen] = React.useState(false);
  const [aiPrompt, setAiPrompt] = React.useState("");
  const [aiDraft, setAiDraft] = React.useState("");

  function pickFormat(nextFormat: ChannelFormat) {
    setFormat(nextFormat);
    setChannelLabel(CHANNEL_META[nextFormat].defaultChannel);
    if (activeCampaign) {
      setDestinationUrl(activeCampaign.brief.landingUrl);
      setUtmTag(`utm_source=${nextFormat}&utm_campaign=${activeCampaign.brief.utmCampaign}`);
    }
  }

  function insertOfferFromBrief() {
    if (!activeCampaign) return;
    const snippet = `${activeCampaign.brief.offerSummary}. Use code ${activeCampaign.brief.promoCode} (${activeCampaign.brief.windowLabel}).`;
    setBody((current) => (current.trim() ? `${current.trim()}\n\n${snippet}` : snippet));
    if (!headline.trim()) {
      setHeadline(`${activeCampaign.name} · Code ${activeCampaign.brief.promoCode}`);
    }
    setDestinationUrl(activeCampaign.brief.landingUrl);
    setUtmTag(
      `utm_source=${format ?? "campaign"}&utm_campaign=${activeCampaign.brief.utmCampaign}`,
    );
    toast.success("Synced offer, promo code, URL & UTM from campaign brief.");
  }

  function generateAiSuggestion() {
    if (!format) return;
    const offer = activeCampaign
      ? `${activeCampaign.brief.offerSummary} with code ${activeCampaign.brief.promoCode}`
      : "our latest seasonal roast and morning brewing guide";
    const suggestions: Record<ChannelFormat, string> = {
      whatsapp: `Hi {{first_name}}, quick VIP heads-up from ${brandName}: ${offer}. Tap below before stock moves.`,
      email: `We kept first pick for our community — enjoy ${offer}. Every bag is roasted to order and ships fast.`,
      ad: `${activeCampaign ? activeCampaign.brief.offerSummary : "Freshly roasted specialty coffee"} · Use code ${activeCampaign?.brief.promoCode ?? "BREW15"} before the window closes.`,
      social: `Warm mornings, fresh roasts. ${activeCampaign ? `Our ${activeCampaign.name} is here — ${offer}.` : "Take five quiet minutes with your favourite pour-over today."}`,
      blog: `Here is everything you need to choose the right roast profile this season—plus how to unlock ${offer}.`,
      landing_page: `${activeCampaign ? activeCampaign.brief.offerSummary : "Limited seasonal drop"} — lock in your order online today with code ${activeCampaign?.brief.promoCode ?? "WELCOME10"}.`,
    };
    setAiDraft(suggestions[format]);
  }

  function handleSave(targetStatus: "draft" | "needs_review") {
    if (!format || !title.trim()) {
      toast.error("Add a title before saving.");
      return;
    }

    const segmentCount =
      activeCampaign?.brief.segments.find((item) => item.name === recipientSegment)?.count ??
      (format === "whatsapp" ? 1420 : 8600);

    if (editingDeliverable) {
      updateDeliverable(editingDeliverable.id, {
        title: title.trim(),
        campaignId: linkedCampaignId || null,
        phaseKey: linkedCampaignId ? phaseKey : undefined,
        channelLabel,
        headline,
        body,
        ctaLabel,
        destinationUrl,
        utmTag,
        recipientSegment:
          format === "email" || format === "whatsapp" ? recipientSegment : undefined,
        recipientCount: format === "email" || format === "whatsapp" ? segmentCount : undefined,
        suppressBuyers: format === "email" || format === "whatsapp" ? suppressBuyers : undefined,
        templateName: format === "whatsapp" ? templateName : undefined,
        scheduledDayLabel,
        scheduledTime,
        status: targetStatus,
        version: editingDeliverable.version + 1,
      });
      toast.success(
        targetStatus === "needs_review"
          ? `Sent "${title.trim()}" to Review.`
          : `Updated "${title.trim()}".`,
      );
      onDone({ ...editingDeliverable, title: title.trim(), status: targetStatus });
      return;
    }

    const saved = createDeliverable({
      campaignId: linkedCampaignId || null,
      phaseKey: linkedCampaignId ? phaseKey : undefined,
      title: title.trim(),
      format,
      channelLabel,
      headline,
      body,
      ctaLabel,
      destinationUrl,
      utmTag,
      recipientSegment: format === "email" || format === "whatsapp" ? recipientSegment : undefined,
      recipientCount: format === "email" || format === "whatsapp" ? segmentCount : undefined,
      suppressBuyers: format === "email" || format === "whatsapp" ? suppressBuyers : undefined,
      templateName: format === "whatsapp" ? templateName : undefined,
      scheduledDayLabel,
      scheduledTime,
      status: targetStatus,
    });
    onDone(saved);
  }

  const availableFormats = campaign ? ALL_FORMATS : CONTENT_FORMATS;

  if (!format) {
    return (
      <div className="lab-section-stack">
        <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">
              {campaign ? `Add deliverable to ${campaign.name}` : "What would you like to create?"}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {campaign
                ? "Uses KasiTek's shared creation tools with your campaign offer, code, and UTMs pinned beside the editor."
                : "Fast creation for everyday always-on content — powered by the same composers used in Campaigns."}
            </p>
          </div>
          {onCancel ? (
            <Button variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
        <div className="lab-section-grid sm:grid-cols-2 xl:grid-cols-3">
          {availableFormats.map((item) => {
            const meta = CHANNEL_META[item];
            return (
              <button
                key={item}
                type="button"
                onClick={() => pickFormat(item)}
                className="lab-glass-card flex items-start gap-3 text-left transition-colors hover:bg-muted/50"
              >
                <span className="rounded-lg bg-muted p-2.5 text-foreground">
                  <ChannelFormatIcon format={item} className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{meta.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {meta.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const meta = CHANNEL_META[format];

  return (
    <div className="lab-section-stack">
      <button
        type="button"
        className="inline-flex min-h-8 self-start items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => {
          if (editingDeliverable || onCancel) {
            onCancel?.();
          } else {
            setFormat(null);
          }
        }}
      >
        <ArrowLeft className="size-3.5" />
        {editingDeliverable ? "Back to list" : "Choose a different format"}
      </button>

      {activeCampaign ? (
        <div className="lab-glass-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                <ShieldCheck className="size-4 text-primary" />
                <span>Campaign Source of Truth · {activeCampaign.name}</span>
                <LabPill tone="info">Code: {activeCampaign.brief.promoCode}</LabPill>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                <strong className="text-foreground">{activeCampaign.brief.offerSummary}</strong> ·{" "}
                {activeCampaign.brief.windowLabel} ({activeCampaign.brief.timezone}) ·{" "}
                {activeCampaign.brief.exclusions}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={insertOfferFromBrief}>
              <Tag className="size-3.5" />
              Insert offer & UTMs
            </Button>
          </div>
        </div>
      ) : null}

      <div className="lab-section-grid items-start xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="lab-glass-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <ChannelFormatIcon format={format} className="size-3.5" />
                <span>
                  {editingDeliverable
                    ? `Editing ${meta.label.toLowerCase()}`
                    : `New ${meta.label.toLowerCase()}`}
                </span>
                {editingDeliverable ? (
                  <LabPill tone={STATUS_META[editingDeliverable.status].tone}>
                    {STATUS_META[editingDeliverable.status].label}
                  </LabPill>
                ) : null}
              </div>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">
                {editingDeliverable
                  ? editingDeliverable.title
                  : `Create ${meta.label.toLowerCase()}`}
              </h2>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-medium sm:col-span-2">
              Internal title
              <input
                className={fieldClass}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={`e.g. ${activeCampaign ? `${activeCampaign.name} · ` : ""}${meta.label}`}
              />
            </label>

            <label className="block text-xs font-medium">
              Channel
              <select
                className={fieldClass}
                value={channelLabel}
                onChange={(event) => setChannelLabel(event.target.value)}
              >
                {meta.channels.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            {activeCampaign ? (
              <label className="block text-xs font-medium">
                Campaign phase
                <select
                  className={fieldClass}
                  value={phaseKey}
                  onChange={(event) => setPhaseKey(event.target.value as CampaignPhaseKey)}
                >
                  {activeCampaign.phases.map((phase) => (
                    <option key={phase.id} value={phase.key}>
                      {phase.title} ({phase.window})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-xs font-medium">
                Link to campaign (optional)
                <select
                  className={fieldClass}
                  value={linkedCampaignId}
                  onChange={(event) => setLinkedCampaignId(event.target.value)}
                >
                  <option value="">Standalone always-on content</option>
                  {campaigns
                    .filter((item) => item.status !== "completed")
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>
            )}

            <label className="block text-xs font-medium">
              Target day
              <input
                className={fieldClass}
                value={scheduledDayLabel}
                onChange={(event) => setScheduledDayLabel(event.target.value)}
                placeholder="e.g. FRI 27 Nov"
              />
            </label>

            <label className="block text-xs font-medium">
              Time (SAST)
              <input
                className={fieldClass}
                value={scheduledTime}
                onChange={(event) => setScheduledTime(event.target.value)}
                placeholder="09:00"
              />
            </label>
          </div>

          {format === "whatsapp" ? (
            <div className="grid gap-4 rounded-lg border bg-background/40 p-4 sm:grid-cols-2">
              <label className="block text-xs font-medium">
                Approved WhatsApp template
                <select
                  className={fieldClass}
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                >
                  <option value="bfcm_vip_early_access">bfcm_vip_early_access (Approved)</option>
                  <option value="bfcm_last_call_6h">bfcm_last_call_6h (Approved)</option>
                  <option value="festive_vip_gift_drop">festive_vip_gift_drop (Approved)</option>
                  <option value="roastery_restock_alert">roastery_restock_alert (Approved)</option>
                </select>
              </label>
              <label className="block text-xs font-medium">
                Contacts segment
                <select
                  className={fieldClass}
                  value={recipientSegment}
                  onChange={(event) => setRecipientSegment(event.target.value)}
                >
                  <option value="VIP Customers + BFCM Waitlist">
                    VIP Customers + BFCM Waitlist (3,140)
                  </option>
                  <option value="VIP Customers (2+ orders)">
                    VIP Customers · 2+ orders (1,420)
                  </option>
                  <option value="Non-buyers from Waitlist & VIP">
                    Non-buyers from Waitlist & VIP (2,480)
                  </option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
                <input
                  type="checkbox"
                  checked={suppressBuyers}
                  onChange={(event) => setSuppressBuyers(event.target.checked)}
                />
                Suppress contacts who already purchased in this campaign
              </label>
            </div>
          ) : null}

          {format === "email" ? (
            <div className="grid gap-4 rounded-lg border bg-background/40 p-4 sm:grid-cols-2">
              <label className="block text-xs font-medium sm:col-span-2">
                Subject line
                <input
                  className={fieldClass}
                  value={headline}
                  onChange={(event) => setHeadline(event.target.value)}
                  placeholder="You're in first: 30% off starts now"
                />
              </label>
              <label className="block text-xs font-medium">
                Recipient list (from Contacts)
                <select
                  className={fieldClass}
                  value={recipientSegment}
                  onChange={(event) => setRecipientSegment(event.target.value)}
                >
                  <option value="VIP Customers + BFCM Waitlist">
                    VIP Customers + BFCM Waitlist (3,600)
                  </option>
                  <option value="All Subscribers (VIP buyers suppressed)">
                    All Subscribers (8,140)
                  </option>
                  <option value="Newsletter Subscribers">Newsletter Subscribers (8,600)</option>
                </select>
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={suppressBuyers}
                  onChange={(event) => setSuppressBuyers(event.target.checked)}
                />
                Suppress recent buyers
              </label>
            </div>
          ) : null}

          {format === "ad" || format === "landing_page" || format === "blog" ? (
            <div className="grid gap-4 rounded-lg border bg-background/40 p-4 sm:grid-cols-2">
              <label className="block text-xs font-medium sm:col-span-2">
                {format === "blog" ? "SEO headline" : "Primary headline"}
                <input
                  className={fieldClass}
                  value={headline}
                  onChange={(event) => setHeadline(event.target.value)}
                  placeholder="Headline shown to visitors"
                />
              </label>
              <label className="block text-xs font-medium">
                Destination URL
                <input
                  className={fieldClass}
                  value={destinationUrl}
                  onChange={(event) => setDestinationUrl(event.target.value)}
                  placeholder="https://fieldwork.co.za/black-friday"
                />
              </label>
              <label className="block text-xs font-medium">
                CTA label
                <input
                  className={fieldClass}
                  value={ctaLabel}
                  onChange={(event) => setCtaLabel(event.target.value)}
                  placeholder="Shop Black Friday"
                />
              </label>
              {format === "ad" ? (
                <label className="block text-xs font-medium sm:col-span-2">
                  UTM tracking parameters
                  <input
                    className={`${fieldClass} font-mono text-xs`}
                    value={utmTag}
                    onChange={(event) => setUtmTag(event.target.value)}
                    placeholder="utm_source=meta&utm_medium=paid_social&utm_campaign=bfcm_2026"
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          <label className="block text-xs font-medium">
            {format === "blog" ? "Article summary / outline" : "Body copy"}
            <textarea
              className={`${fieldClass} min-h-36`}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write your copy..."
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => setAiOpen(!aiOpen)}>
              <Sparkles className="size-4" />
              Draft with AI
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => handleSave("draft")}>
              Save draft
            </Button>
            <Button type="button" size="sm" onClick={() => handleSave("needs_review")}>
              <Send className="size-3.5" />
              Submit for review
            </Button>
          </div>

          {aiOpen ? (
            <div className="rounded-lg border bg-background/50 p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Sparkles className="size-4 text-primary" />
                AI drafting assistant
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Context: {brandName} · {meta.label} · {channelLabel}
                {activeCampaign ? ` · Offer: ${activeCampaign.brief.promoCode}` : ""}
              </p>
              <textarea
                className={`${fieldClass} min-h-20`}
                value={aiPrompt}
                onChange={(event) => setAiPrompt(event.target.value)}
                placeholder="Optional angle, e.g. Emphasize 40% off Roaster Bundles and courier cutoff"
              />
              <Button
                type="button"
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={generateAiSuggestion}
              >
                Generate copy
              </Button>
              {aiDraft ? (
                <div className="mt-3 border-t pt-3 text-sm">
                  <p className="leading-6 text-foreground">{aiDraft}</p>
                  <Button
                    type="button"
                    className="mt-2"
                    size="sm"
                    onClick={() => {
                      setBody(aiDraft);
                      setAiDraft("");
                      setAiOpen(false);
                    }}
                  >
                    <Check className="size-3.5" />
                    Apply to editor
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Channel-aware live preview */}
        <aside className="lab-glass-card space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Live channel preview</h3>
            <span className="text-[11px] text-muted-foreground">{channelLabel}</span>
          </div>

          {format === "whatsapp" ? (
            <div className="overflow-hidden rounded-xl border bg-background/50">
              <div className="flex items-center justify-between border-b bg-emerald-500/10 px-4 py-3 text-xs">
                <span className="font-medium text-foreground">{brandName} · Verified</span>
                <span className="font-mono text-[10px] text-muted-foreground">{templateName}</span>
              </div>
              <div className="space-y-3 p-4">
                <div className="rounded-xl rounded-tl-sm border bg-emerald-500/10 p-3.5 text-sm">
                  <p className="whitespace-pre-wrap text-xs leading-5 text-foreground">
                    {body || "Your WhatsApp message preview will appear here."}
                  </p>
                  <div className="mt-3 border-t border-emerald-500/20 pt-2 text-center text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {ctaLabel || "Shop now"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>Segment: {recipientSegment}</span>
                  {suppressBuyers ? <LabPill tone="success">Buyers suppressed</LabPill> : null}
                </div>
              </div>
            </div>
          ) : format === "email" ? (
            <div className="overflow-hidden rounded-xl border bg-background/50">
              <div className="border-b px-4 py-3 text-xs">
                <div className="font-medium text-foreground">{brandName}</div>
                <div className="mt-1 truncate text-muted-foreground">
                  Subject:{" "}
                  <strong className="text-foreground">
                    {headline || title || "Your subject line"}
                  </strong>
                </div>
              </div>
              <div className="space-y-3 p-5">
                <div className="rounded-lg bg-muted/60 px-4 py-6 text-center text-xs text-muted-foreground">
                  {activeCampaign ? `${activeCampaign.brief.offerSummary}` : "Email header visual"}
                </div>
                <p className="whitespace-pre-wrap text-xs leading-6 text-muted-foreground">
                  {body || "Your email body will appear here."}
                </p>
                <div className="pt-1">
                  <span className="inline-flex rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
                    {ctaLabel || "Read more"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border bg-background/50">
              <div className="flex items-center justify-between border-b px-4 py-3 text-xs font-medium">
                <span>
                  {brandName}
                  {format === "ad" ? (
                    <span className="ml-1.5 font-normal text-muted-foreground">· Sponsored</span>
                  ) : null}
                </span>
                <span className="text-muted-foreground">{channelLabel}</span>
              </div>
              <div className="flex aspect-[16/10] flex-col items-center justify-center gap-2 bg-muted/55 px-6 text-center text-muted-foreground">
                <ChannelFormatIcon format={format} className="size-7 opacity-60" />
                <span className="text-xs font-medium text-foreground">
                  {headline || title || `${meta.label} creative`}
                </span>
                {activeCampaign ? (
                  <span className="rounded-full bg-background/80 px-2.5 py-0.5 font-mono text-[10px]">
                    CODE: {activeCampaign.brief.promoCode}
                  </span>
                ) : null}
              </div>
              <div className="space-y-3 p-4">
                <p className="whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
                  {body || "Your copy preview will appear here."}
                </p>
                {destinationUrl ? (
                  <div className="flex items-center justify-between rounded-md border bg-muted/35 px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5 truncate text-muted-foreground">
                      <Link2 className="size-3.5 shrink-0" />
                      <span className="truncate">{destinationUrl}</span>
                    </span>
                    <span className="shrink-0 font-medium text-foreground">{ctaLabel}</span>
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {utmTag ? (
            <div className="rounded-lg border bg-background/40 p-3 text-[11px]">
              <div className="font-medium text-foreground">Tracking UTM</div>
              <div className="mt-1 break-all font-mono text-muted-foreground">{utmTag}</div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
