import * as React from "react";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";

import { Facebook, Instagram, LinkedinBrand } from "@/shared/icons";
import {
  FACEBOOK_FORMATS,
  INSTAGRAM_FORMATS,
  LINKEDIN_FORMATS,
  TARGET_CROPS,
  currentReviewStage,
  defaultTargetCrop,
  switchTargetFormat,
  type CreativeTarget,
  type TargetOverrideKey,
} from "./editorial";
import type {
  CampaignPhaseKey,
  MarketingCampaign,
  MarketingDeliverable as Item,
  SharedMediaAsset,
  SocialAccount,
} from "./marketing-types";
import { dayLabel } from "./editorial";
import { CaptionAssistantPanel } from "./caption-assistant-panel";
import type { CaptionAssistMedia, CaptionAssistRequest } from "./caption-assistant";
import { captionLimitFor } from "./caption-assistant";
import {
  socialAccountLabel as accountLabel,
  socialAccountFor as accountFor,
  socialCanEdit as canEditRole,
  socialCanReview as canReviewRole,
  socialRoleLabel,
  formatSocialSchedule as formatSchedule,
  makeSocialTarget as makeTarget,
  socialMediaUsage as mediaUsage,
  socialMediaPoster as prototypeMediaPoster,
  socialMediaUrl as prototypeMediaUrl,
  resolveSocialTarget as resolvePrototypeTarget,
  resolvedSocialTargets as resolvedTargets,
  socialReviewNeedsRefresh as reviewNeedsRefresh,
  socialReviewStateLabel as reviewStateLabel,
  socialContentBlockers as contentBlockers,
  socialScheduleBlockers as allScheduleBlockers,
} from "./social-studio";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { CampaignLinkDialog, CampaignLinkSelect } from "./campaign-linking";
import type { LabState } from "./lab-state";
import { PreviewPanel } from "./social-preview";
import "./social.css";

const EMPTY_SELECT_VALUE = "__empty__";

type Props = {
  itemId?: string;
  newContext?: { date?: string; seriesId?: string; campaignId?: string };
  variant?: Item;
  templateId?: string;
  initialPhaseKey?: CampaignPhaseKey;
  campaign?: MarketingCampaign | null;
  brandName?: string;
  onClose: () => void;
  onOpenPublish: () => void;
  onDraftCreated?: (id: string) => void;
};

function formatUploadError(error: unknown) {
  return error instanceof Error ? error.message : "Upload failed.";
}

function svgPoster(label: string) {
  const safe = label.replace(/[<>&"]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#1f2428"/><rect x="24" y="24" width="592" height="312" rx="18" fill="#2f383c"/><circle cx="320" cy="150" r="46" fill="#d7b37a" fill-opacity="0.9"/><path d="M304 128 L350 150 L304 172 Z" fill="#1f2428"/><text x="320" y="286" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#f5efe2">${safe}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function videoMetadata(file: File) {
  return new Promise<{ duration?: string; dimensions: string }>((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const finish = () => {
      window.clearTimeout(timeout);
      video.onloadedmetadata = video.onerror = null;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        resolve({ dimensions: "Video metadata unavailable" });
        return;
      }
      const seconds = Math.ceil(video.duration);
      const duration = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      resolve({ duration, dimensions: video.videoWidth + "×" + video.videoHeight + " · " + duration });
    };
    const timeout = window.setTimeout(finish, 5000);
    video.preload = "metadata";
    video.onloadedmetadata = video.onerror = finish;
    video.src = url;
  });
}

function readFileDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file."));
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  });
}

function accountInitials(
  account?: { initials?: string; displayName?: string; handle?: string },
  fallbackHandle?: string,
) {
  const existing = account?.initials?.trim();
  if (existing) return existing;
  const source = (account?.displayName || account?.handle || fallbackHandle || "Account").replace(
    /^@/,
    "",
  );
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "AC";
  return ((parts[0]?.[0] ?? "A") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase();
}

function platformLabel(provider: SocialAccount["provider"], account?: SocialAccount) {
  if (account?.providerLabel) return account.providerLabel;
  if (provider === "linkedin") return "LinkedIn";
  if (provider === "facebook") return "Facebook Page";
  return "Instagram";
}

function PlatformIcon({
  provider,
  size = 14,
}: {
  provider: SocialAccount["provider"];
  size?: number;
}) {
  if (provider === "instagram") return <Instagram size={size} />;
  if (provider === "facebook") return <Facebook size={size} />;
  return <LinkedinBrand size={size} />;
}

function AccountAvatar({
  account,
  fallbackHandle,
  provider,
  small = false,
}: {
  account?: SocialAccount;
  fallbackHandle?: string;
  provider?: SocialAccount["provider"];
  small?: boolean;
}) {
  const avatarUrl = (account as (SocialAccount & { avatarUrl?: string }) | undefined)?.avatarUrl;
  const initials = accountInitials(
    account ?? {
      initials: "",
      displayName: fallbackHandle,
      handle: fallbackHandle ?? provider ?? "Account",
    },
    fallbackHandle,
  );
  return (
    <span className={"cs-avatar" + (small ? " cs-avatar-sm" : "")} aria-hidden="true">
      {avatarUrl ? <img src={avatarUrl} alt="" /> : initials}
    </span>
  );
}

export function SocialComposer({
  itemId,
  newContext,
  variant,
  templateId,
  initialPhaseKey,
  campaign: campaignProp,
  brandName: _brandName,
  onClose,
  onOpenPublish,
  onDraftCreated,
}: Props) {
  const store = useMarketingStore();
  const state = store.state;
  const [newItem] = React.useState(() => {
    if (itemId) return undefined;
    const draft = store.createDraft(newContext);
    if (!draft) return draft;
    if (variant) {
      draft.title = variant.title + " · Social";
      draft.body = variant.body;
      draft.headline = variant.headline;
      draft.destinationUrl = variant.destinationUrl;
      draft.editorial = {
        ...draft.editorial,
        mediaIds: [...(variant.editorial?.mediaIds ?? [])],
        placement: variant.editorial?.placement ?? "Feed",
        ideaId: variant.editorial?.ideaId ?? variant.id,
      };
    }
    const template = templateId ? store.library.templates.find((entry) => entry.id === templateId) : undefined;
    if (template) {
      draft.title = draft.title || template.name;
      draft.body = template.body;
      draft.headline = template.headline;
      if (template.mediaIds?.length)
        draft.editorial = { ...draft.editorial, mediaIds: [...template.mediaIds] };
    }
    if (campaignProp) {
      draft.campaignId = campaignProp.id;
      draft.phaseKey = initialPhaseKey ?? campaignProp.phases[0]?.key;
    } else if (initialPhaseKey) {
      draft.phaseKey = initialPhaseKey;
    }
    return draft;
  });
  const item = itemId
    ? state.deliverables.find((entry) => entry.id === itemId)
    : state.deliverables.find((entry) => entry.id === newItem?.id) ?? newItem;
  const itemRef = React.useRef(item);
  itemRef.current = item;
  const [previewAccountId, setPreviewAccountId] = React.useState<string | undefined>(
    () => item?.editorial?.targets?.[0]?.accountId,
  );
  const [mobilePane, setMobilePane] = React.useState<"edit" | "preview">("edit");
  const [mediaSearch, setMediaSearch] = React.useState("");
  const [mediaPickerOpen, setMediaPickerOpen] = React.useState(false);
  const browseMediaRef = React.useRef<HTMLButtonElement | null>(null);
  const mainUploadInputRef = React.useRef<HTMLInputElement | null>(null);
  const mediaDialogUploadRef = React.useRef<HTMLInputElement | null>(null);
  const [linkOpen, setLinkOpen] = React.useState(false);
  const [openTargets, setOpenTargets] = React.useState<Record<string, boolean>>({});
  const [mediaTab, setMediaTab] = React.useState<"all" | "photo" | "video" | "brand" | "archived">(
    "all",
  );
  const [archiveCandidate, setArchiveCandidate] = React.useState<string | null>(null);
  const [upload, setUpload] = React.useState<{
    name: string;
    progress: number;
    status: "uploading" | "failed" | "done";
  } | null>(null);
  const uploadTimer = React.useRef<number | null>(null);
  const uploadFile = React.useRef<File | null>(null);
  const [notice, setNotice] = React.useState<{ tone: "error" | "success" | "info"; text: string } | null>(
    null,
  );
  const [campaignDialogOpen, setCampaignDialogOpen] = React.useState(false);
  const [reviewNote, setReviewNote] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [mediaOverrideTarget, setMediaOverrideTarget] = React.useState<string | null>(null);
  const [captionAssistant, setCaptionAssistant] = React.useState<{
    mode: "base" | "tailor";
    targetAccountId?: string;
  } | null>(null);
  const [tailoredFromCaption, setTailoredFromCaption] = React.useState<string | null>(null);

  React.useEffect(
    () => () => {
      if (uploadTimer.current !== null) window.clearInterval(uploadTimer.current);
    },
    [],
  );

  if (!item) {
    return (
      <section className="cs-composer">
        <div className="cs-alert cs-alert-error" role="alert">
          Content not found. It may have been removed or reset.
        </div>
        <Button type="button" variant="outline" className="cs-btn h-auto whitespace-normal" onClick={onClose}>
          Back to Content
        </Button>
      </section>
    );
  }

  const readOnly = !canEditRole(state.actor) ||
    !["draft", "needs_review", "changes_requested", "approved"].includes(item.status);
  const targets = item.editorial?.targets ?? [];
  const resolved = resolvedTargets(state, item);
  const reviewRole = canReviewRole(state, item);
  const stale = reviewNeedsRefresh(state, item);
  const blockers = contentBlockers(state, item);
  const scheduleIssues = allScheduleBlockers(state, item);
  const canRequestReview =
    !readOnly && blockers.length === 0 && item.status !== "scheduled" && item.status !== "published" &&
    item.status !== "live" && item.status !== "preloaded" &&
    !(item.status === "needs_review" && !stale) && !(item.status === "approved" && !stale);
  const canSchedule =
    state.actor === "owner" && item.status === "approved" && !stale && scheduleIssues.length === 0;
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  const series = state.series.find((entry) => entry.id === item.seriesId);
  const sharedMediaIds = item.editorial?.mediaIds ?? [];
  const singleResolved = resolved.length === 1 ? resolved[0] : null;
  const singleTarget = singleResolved?.target;
  const hasSchedule =
    Boolean(item.scheduledDate) ||
    targets.some((target) => target.overrides.time !== undefined) ||
    (Boolean(item.scheduledTime) && item.scheduledTime !== "09:00");
  const mainMediaIds = singleResolved ? singleResolved.mediaIds : sharedMediaIds;
  const mainLink = singleResolved ? singleResolved.link : (item.destinationUrl ?? "");
  const captionValue = singleResolved ? singleResolved.caption : item.body;
  const showWarnings = item.status !== "draft" || hasSchedule;
  const showScheduleSummary = hasSchedule || item.status !== "draft";
  const selectedPreview =
    resolved.find((entry) => entry.target.accountId === previewAccountId) ?? resolved[0];

  function update(mutator: (draft: Item) => void) {
    if (readOnly) return;
    const next = structuredClone(item!);
    next.editorial = { ...(next.editorial ?? {}) };
    mutator(next);
    const result = store.saveItem(next);
    if (result.ok && !itemId && !store.isLiveMode) onDraftCreated?.(next.id);
  }

  function updateTarget(accountId: string, mutator: (target: CreativeTarget, draft: Item) => void) {
    update((draft) => {
      const target = draft.editorial?.targets?.find((entry) => entry.accountId === accountId);
      if (target) mutator(target, draft);
    });
  }

  function toggleAccount(accountId: string) {
    if (readOnly) return;
    const exists = targets.some((target) => target.accountId === accountId);
    if (exists) {
      update((draft) => {
        draft.editorial!.targets = (draft.editorial?.targets ?? []).filter(
          (target) => target.accountId !== accountId,
        );
      });
      if (previewAccountId === accountId) {
        const next = targets.find((target) => target.accountId !== accountId);
        setPreviewAccountId(next?.accountId);
      }
      return;
    }
    const account = accountFor(state, accountId);
    if (!account) return;
    update((draft) => {
      draft.editorial!.targets = [...(draft.editorial?.targets ?? []), makeTarget(account)];
    });
    setPreviewAccountId(accountId);
  }

  function setOverride(accountId: string, key: TargetOverrideKey, value: string | string[]) {
    updateTarget(accountId, (target) => {
      (target.overrides as Record<string, unknown>)[key] = value;
    });
  }

  function resetOverride(accountId: string, key: TargetOverrideKey) {
    updateTarget(accountId, (target) => {
      delete target.overrides[key];
    });
  }

  function updateMainMediaList(mutator: (list: string[]) => string[]) {
    if (readOnly) return;
    if (singleTarget && singleTarget.overrides.mediaIds !== undefined) {
      const list = [...(singleTarget.overrides.mediaIds ?? [])];
      setOverride(singleTarget.accountId, "mediaIds", mutator(list));
      return;
    }
    update((draft) => {
      draft.editorial!.mediaIds = mutator([...(draft.editorial?.mediaIds ?? [])]);
    });
  }

  function toggleMainMedia(mediaId: string) {
    if (readOnly) return;
    if (state.library.archived.includes(mediaId)) return;
    updateMainMediaList((list) =>
      list.includes(mediaId) ? list.filter((id) => id !== mediaId) : [...list, mediaId],
    );
  }

  function moveMainMedia(index: number, direction: -1 | 1) {
    if (readOnly) return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= mainMediaIds.length) return;
    updateMainMediaList((list) => {
      if (index < 0 || index >= list.length) return list;
      const [entry] = list.splice(index, 1);
      list.splice(nextIndex, 0, entry);
      return list;
    });
  }

  function makeMainCover(mediaId: string) {
    if (readOnly) return;
    updateMainMediaList((list) => [mediaId, ...list.filter((id) => id !== mediaId)]);
  }

  function resetMainMedia() {
    if (!singleTarget) return;
    resetOverride(singleTarget.accountId, "mediaIds");
    setMediaOverrideTarget(null);
  }

  function appendMediaToItem(mediaId: string) {
    const latest = itemRef.current;
    if (!latest || readOnly) return;
    const next = structuredClone(latest);
    next.editorial = { ...(next.editorial ?? {}) };
    const nextTargets = next.editorial.targets ?? [];
    if (nextTargets.length === 1 && nextTargets[0].overrides.mediaIds !== undefined) {
      nextTargets[0].overrides.mediaIds = [...(nextTargets[0].overrides.mediaIds ?? []), mediaId];
    } else {
      next.editorial.mediaIds = [...(next.editorial.mediaIds ?? []), mediaId];
    }
    const result = store.saveItem(next);
    if (result.ok && !itemId && !store.isLiveMode) onDraftCreated?.(next.id);
  }

  function updateCaption(value: string) {
    if (readOnly) return;
    if (singleTarget && singleTarget.overrides.caption !== undefined) {
      setOverride(singleTarget.accountId, "caption", value);
      return;
    }
    update((draft) => {
      draft.body = value;
    });
  }

  function resetMainCaption() {
    if (!singleTarget) return;
    resetOverride(singleTarget.accountId, "caption");
  }

  function captionAssistRequestFor(
    mode: "base" | "tailor",
    targetAccountId?: string,
  ): CaptionAssistRequest {
    const mediaForIds = (mediaIds: string[]): CaptionAssistMedia[] =>
      mediaIds
        .map((id) => {
          const asset = state.media.find((entry) => entry.id === id);
          if (!asset) return null;
          const meta = state.mediaMeta[asset.id];
          return {
            assetId: asset.id,
            name: asset.name,
            kind: asset.kind,
            altText: meta?.alt,
            duration: meta?.duration,
          };
        })
        .filter((entry) => entry !== null);
    const targetEntry = targetAccountId
      ? resolved.find((entry) => entry.target.accountId === targetAccountId)
      : undefined;
    const mediaIds = targetEntry ? targetEntry.mediaIds : mainMediaIds;
    return {
      mode,
      baseCaption: captionValue,
      media: mediaForIds(mediaIds),
      link: targetEntry?.link ?? mainLink,
      accounts: resolved.map((entry) => ({
        accountId: entry.target.accountId,
        handle: entry.account?.handle ?? entry.target.boundHandle,
        platform: entry.target.provider,
        format: entry.format,
        captionLimit: captionLimitFor(entry.target.provider, entry.format),
        hasCustomCaption: entry.target.overrides.caption !== undefined,
        media: mediaForIds(entry.mediaIds),
        link: entry.link || undefined,
      })),
      campaign: campaign
        ? {
            name: campaign.name,
            offer: campaign.brief.offerSummary,
            goal: campaign.brief.goal,
            audience: campaign.brief.intendedAudience,
          }
        : undefined,
      targetAccountId,
    };
  }

  function openCaptionAssistant(mode: "base" | "tailor", targetAccountId?: string) {
    setCaptionAssistant({ mode, targetAccountId });
    window.requestAnimationFrame(() => {
      document
        .getElementById("cs-caption-assist")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function applyCaptionAssistantBase(caption: string) {
    const previous = captionValue;
    updateCaption(caption);
    toast.success("Caption applied", {
      action: {
        label: "Undo",
        onClick: () => updateCaption(previous),
      },
    });
    setCaptionAssistant(null);
  }

  function applyCaptionAssistantTailored(items: Array<{ accountId: string; caption: string }>) {
    const previous = items.map((item) => ({
      accountId: item.accountId,
      caption: resolved.find((entry) => entry.target.accountId === item.accountId)?.target
        .overrides.caption,
    }));
    update((draft) => {
      for (const item of items) {
        const target = draft.editorial?.targets?.find(
          (entry) => entry.accountId === item.accountId,
        );
        if (target) target.overrides.caption = item.caption;
      }
    });
    setTailoredFromCaption(captionValue);
    toast.success("Tailored captions applied", {
      action: {
        label: "Undo",
        onClick: () =>
          update((draft) => {
            for (const item of previous) {
              const target = draft.editorial?.targets?.find(
                (entry) => entry.accountId === item.accountId,
              );
              if (!target) continue;
              if (item.caption === undefined) delete target.overrides.caption;
              else target.overrides.caption = item.caption;
            }
          }),
      },
    });
    setCaptionAssistant(null);
  }

  function updateMainLink(value: string) {
    if (readOnly) return;
    if (singleTarget && singleTarget.overrides.link !== undefined) {
      setOverride(singleTarget.accountId, "link", value);
      return;
    }
    update((draft) => {
      draft.destinationUrl = value;
    });
  }

  function clearMainLink() {
    if (readOnly) return;
    if (singleTarget && singleTarget.overrides.link !== undefined) {
      setOverride(singleTarget.accountId, "link", "");
    } else {
      update((draft) => {
        draft.destinationUrl = "";
      });
    }
    setLinkOpen(false);
  }

  function resetMainLink() {
    if (!singleTarget) return;
    resetOverride(singleTarget.accountId, "link");
    if (!itemRef.current?.destinationUrl) setLinkOpen(false);
  }

  function updateMainTime(value: string) {
    if (readOnly) return;
    if (singleTarget && singleTarget.overrides.time !== undefined) {
      setOverride(singleTarget.accountId, "time", value);
      return;
    }
    update((draft) => {
      draft.scheduledTime = value;
    });
  }

  function resetMainTime() {
    if (!singleTarget) return;
    resetOverride(singleTarget.accountId, "time");
  }

  function clearSchedule() {
    if (readOnly) return;
    update((draft) => {
      draft.scheduledDate = "";
      draft.scheduledDayLabel = "Unscheduled";
      draft.scheduledTime = "";
      for (const target of draft.editorial?.targets ?? []) {
        delete target.overrides.time;
      }
    });
  }

  function applyTemplate(template: LabState["library"]["templates"][number]) {
    if (readOnly) return;
    update((draft) => {
      draft.body = template.body;
      if (template.headline !== undefined) draft.headline = template.headline;
      const draftTargets = draft.editorial?.targets ?? [];
      if (draftTargets.length === 1) delete draftTargets[0].overrides.caption;
      if (template.mediaIds?.length) {
        draft.editorial!.mediaIds = [...template.mediaIds];
        if (draftTargets.length === 1) delete draftTargets[0].overrides.mediaIds;
      }
    });
    setNotice({ tone: "success", text: `Applied template · ${template.name}` });
  }

  async function uploadLiveFile(file: File) {
    setUpload({ name: file.name, progress: 35, status: "uploading" });
    const result = await store.uploadLiveMedia!(file);
    if (!result.ok || !result.asset) {
      setUpload({ name: file.name, progress: 55, status: "failed" });
      setNotice({ tone: "error", text: result.error ?? "Upload failed." });
      return;
    }
    appendMediaToItem(result.asset.id);
    setUpload({ name: file.name, progress: 100, status: "done" });
  }

  function beginUpload(file: File, isRetry = false) {
    uploadFile.current = file;
    if (uploadTimer.current !== null) window.clearInterval(uploadTimer.current);
    if (store.isLiveMode && store.uploadLiveMedia) {
      void uploadLiveFile(file);
      return;
    }
    setUpload({ name: file.name, progress: 8, status: "uploading" });
    const shouldFail = !isRetry && file.name.toLowerCase().includes("fail");
    let progress = 8;
    uploadTimer.current = window.setInterval(() => {
      progress += 22;
      if (shouldFail && progress >= 55) {
        if (uploadTimer.current !== null) window.clearInterval(uploadTimer.current);
        uploadTimer.current = null;
        setUpload({ name: file.name, progress: 55, status: "failed" });
        return;
      }
      if (progress < 100) {
        setUpload({ name: file.name, progress, status: "uploading" });
        return;
      }
      if (uploadTimer.current !== null) window.clearInterval(uploadTimer.current);
      uploadTimer.current = null;
      void finishUpload(file);
    }, 110);
  }

  async function finishUpload(file: File) {
    try {
      const isVideo = file.type.startsWith("video/");
      const metadata = isVideo ? await videoMetadata(file) : undefined;
      let storedData: string | undefined;
      let poster: string | undefined;
      if (isVideo) {
        poster = svgPoster(file.name);
      } else if (file.size <= 600_000) {
        storedData = await readFileDataUrl(file);
      } else {
        poster = svgPoster(file.name);
      }
      const id = "upload_" + crypto.randomUUID().slice(0, 8);
      const asset: SharedMediaAsset = {
        id,
        name: file.name,
        kind: isVideo ? "Video" : "Image",
        dimensions: metadata?.dimensions ?? "Uploaded image",
        tone: "stone",
        usedIn: [],
        updatedAt: "Just now",
      };
      store.addMedia(
        asset,
        {
          url: poster,
          poster,
          alt: file.name.replace(/\.[a-z0-9]+$/i, ""),
          tag: isVideo ? "video" : "photo",
          duration: metadata?.duration,
        },
        storedData,
      );
      appendMediaToItem(id);
      setUpload({ name: file.name, progress: 100, status: "done" });
    } catch (error) {
      setUpload({ name: file.name, progress: 55, status: "failed" });
      setNotice({ tone: "error", text: formatUploadError(error) });
    }
  }

  async function saveDraft() {
    if (readOnly) return;
    if (store.isLiveMode && store.savePostDraftLive) {
      const current = itemRef.current ?? item!;
      store.saveItem(current);
      const result = await store.savePostDraftLive(current);
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not save draft." });
        return;
      }
      const savedId = result.id ?? current.id;
      if (!itemId || savedId !== itemId) onDraftCreated?.(savedId);
      setNotice({ tone: "success", text: "Draft saved" });
      toast.success("Draft saved");
      return;
    }
    const result = store.saveItem(item!, {
      label: "Saved draft · " + (item!.title || "Untitled draft"),
      log: true,
    });
    if (!result.ok) {
      setNotice({ tone: "error", text: result.error ?? "Could not save draft." });
      return;
    }
    if (!itemId) onDraftCreated?.(item!.id);
    setNotice({ tone: "success", text: "Draft saved" });
    toast.success("Draft saved");
  }

  async function applyCampaignLink(next: string | null, phaseKey?: Item["phaseKey"]) {
    if (readOnly) return;
    const saved = state.deliverables.some((entry) => entry.id === item!.id);
    if (saved) {
      const result = await awaitChange(
        next
          ? store.linkItemToCampaign(item!.id, next, phaseKey)
          : store.unlinkItemFromCampaign(item!.id),
      );
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not update campaign link." });
        return;
      }
      setNotice({
        tone: "success",
        text: next ? "Linked to campaign" : "Unlinked from campaign",
      });
      return;
    }
    update((draft) => {
      draft.campaignId = next;
      const selected = state.campaigns.find((entry) => entry.id === next);
      draft.phaseKey = next ? (phaseKey ?? selected?.phases[0]?.key) : undefined;
    });
    setNotice({
      tone: "success",
      text: next ? "Linked to campaign" : "Unlinked from campaign",
    });
  }

  async function copyCampaign(target: string) {
    if (!item || readOnly) return;
    const result = await awaitChange(store.copyItemToCampaign(item.id, target));
    if (!result.ok) {
      setNotice({ tone: "error", text: result.error ?? "Could not copy content." });
      return;
    }
    const name = state.campaigns.find((entry) => entry.id === target)?.name ?? "campaign";
    setNotice({ tone: "success", text: "Copied to " + name + " as a new draft" });
    toast.success("Copied to " + name + " as a new draft");
  }

  async function submitForReview() {
    if (busy) return;
    if (blockers.length) {
      setNotice({ tone: "error", text: blockers.join(" · ") });
      return;
    }
    setBusy("review");
    try {
      store.saveItem(item!);
      const result = await awaitChange(store.requestReview(item!.id));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not submit for review." });
        return;
      }
      setNotice({ tone: "success", text: "Submitted for review" });
      toast.success("Submitted for review");
    } finally {
      setBusy(null);
    }
  }

  async function approveContent() {
    if (busy) return;
    setBusy("approve");
    try {
      const result = await awaitChange(store.approve(item!.id));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not approve content." });
        return;
      }
      setNotice({ tone: "success", text: "Approved" });
      toast.success("Approved");
    } finally {
      setBusy(null);
    }
  }

  async function requestContentChanges() {
    if (busy) return;
    setBusy("changes");
    try {
      const result = await awaitChange(store.requestChanges(item!.id, reviewNote));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not request changes." });
        return;
      }
      setNotice({ tone: "success", text: "Changes requested" });
      toast.success("Changes requested");
      setReviewNote("");
    } finally {
      setBusy(null);
    }
  }

  async function scheduleContent() {
    if (busy) return;
    setBusy("schedule");
    try {
      const result = await awaitChange(store.schedule(item!.id));
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error ?? "Could not schedule content." });
        return;
      }
      setNotice({ tone: "success", text: "Scheduled" });
      toast.success("Scheduled");
    } finally {
      setBusy(null);
    }
  }

  const mediaItems = state.media
    .filter((asset) => {
      const meta = state.mediaMeta[asset.id];
      const archived = state.library.archived.includes(asset.id);
      if (mediaTab === "archived") return archived;
      if (archived) return false;
      if (mediaTab === "photo") return meta?.tag !== "video" && meta?.tag !== "brand";
      if (mediaTab === "video") return meta?.tag === "video" || asset.kind === "Video";
      if (mediaTab === "brand") return meta?.tag === "brand";
      return true;
    })
    .filter((asset) => {
      if (!mediaSearch.trim()) return true;
      const query = mediaSearch.toLowerCase();
      const meta = state.mediaMeta[asset.id];
      return (
        asset.name.toLowerCase().includes(query) ||
        (meta?.alt ?? "").toLowerCase().includes(query) ||
        asset.kind.toLowerCase().includes(query)
      );
    });

  const selectedAssets = mainMediaIds
    .map((id) => state.media.find((asset) => asset.id === id))
    .filter((asset): asset is SharedMediaAsset => Boolean(asset));

  const timeLabel = formatSchedule(state, item);
  const timezone = state.workspaceMeta?.timezone ?? store.workspaceTimeZone;

  const singleHandle = singleResolved
    ? singleResolved.account?.handle ?? singleResolved.target.boundHandle
    : "";
  const providerFormatsFor = (provider: CreativeTarget["provider"]) =>
    provider === "linkedin"
      ? LINKEDIN_FORMATS
      : provider === "instagram"
        ? INSTAGRAM_FORMATS
        : FACEBOOK_FORMATS;
  const showLinkField = linkOpen || Boolean(mainLink);
  const uploadRow = upload ? (
    <div className="cs-upload-row" role="status">
      <div className="cs-upload-name">{upload.name}</div>
      <div className="cs-upload-bar" aria-hidden="true">
        <span style={{ width: `${upload.progress}%` }} />
      </div>
      <div className="cs-upload-status">
        {upload.status === "uploading" ? `Uploading… ${upload.progress}%` : null}
        {upload.status === "failed" ? (
          <>
            Upload failed
            <Button
              type="button"
              variant="link"
              className="cs-link-btn h-auto whitespace-normal"
              onClick={() => {
                const file = uploadFile.current;
                if (file) beginUpload(file, true);
              }}
            >
              Retry
            </Button>
          </>
        ) : null}
        {upload.status === "done" ? "Uploaded" : null}
      </div>
    </div>
  ) : null;

  return (
    <section className="cs-composer" aria-label="Content composer">
      <header className="cs-composer-top">
        <Button
          type="button"
          variant="ghost"
          className="cs-btn cs-btn-ghost h-auto whitespace-normal"
          onClick={onClose}
        >
          ← Back
        </Button>
        <div className="cs-composer-title">
          {readOnly ? (
            <h2>{item.title || (itemId ? "Untitled draft" : "New post")}</h2>
          ) : (
            <Input
              id="cs-internal-title"
              type="text"
              className="cs-title-input"
              aria-label="Internal title"
              placeholder={itemId ? "Untitled draft" : "New post"}
              value={item.title}
              onChange={(event) =>
                update((draft) => {
                  draft.title = event.target.value;
                })
              }
            />
          )}
          <span className="cs-muted">
            {socialRoleLabel(state, state.actor)} · {item.status.replace(/_/g, " ")}
          </span>
        </div>
        <div className="cs-save-state" aria-live="polite">
          {store.saveStatus === "saving" ? <span>Saving…</span> : null}
          {store.saveStatus === "saved" ? <span>Saved</span> : null}
          {store.saveStatus === "failed" ? (
            <span className="cs-save-failed">
              Save failed · {store.saveError}
              <Button
                type="button"
                variant="link"
                className="cs-link-btn h-auto whitespace-normal"
                onClick={store.retrySave}
              >
                Retry
              </Button>
            </span>
          ) : null}
          {store.saveStatus === "conflict" ? (
            <span className="cs-save-failed">
              Conflict · not saved
              <Button
                type="button"
                variant="link"
                className="cs-link-btn h-auto whitespace-normal"
                onClick={store.overwriteConflict}
              >
                Save anyway
              </Button>
              <Button
                type="button"
                variant="link"
                className="cs-link-btn h-auto whitespace-normal"
                onClick={store.reloadLatest}
              >
                Reload latest
              </Button>
            </span>
          ) : null}
        </div>
        <div className="cs-mobile-switch" role="tablist" aria-label="Composer view">
          <Button
            type="button"
            role="tab"
            variant="ghost"
            aria-selected={mobilePane === "edit"}
            className={"h-auto min-h-0 whitespace-normal" + (mobilePane === "edit" ? " is-active" : "")}
            onClick={() => setMobilePane("edit")}
          >
            Edit
          </Button>
          <Button
            type="button"
            role="tab"
            variant="ghost"
            aria-selected={mobilePane === "preview"}
            className={"h-auto min-h-0 whitespace-normal" + (mobilePane === "preview" ? " is-active" : "")}
            onClick={() => setMobilePane("preview")}
          >
            Preview
          </Button>
        </div>
      </header>

      {readOnly ? (
        <div className="cs-banner" role="status">
          {canEditRole(state.actor)
            ? "Read-only · this content is already " + item.status.replace(/_/g, " ") + "."
            : "Review-only access. You can preview and review submitted content."}
        </div>
      ) : null}

      {notice ? (
        <div
          className={
            "cs-alert " +
            (notice.tone === "error"
              ? "cs-alert-error"
              : notice.tone === "success"
                ? "cs-alert-success"
                : "cs-alert-info")
          }
          role={notice.tone === "error" ? "alert" : "status"}
        >
          {notice.text}
          <Button
            type="button"
            variant="link"
            className="cs-link-btn h-auto whitespace-normal"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

      {campaign || series || item.scheduledDate ? (
        <div className="cs-context-row">
          {campaign ? (
            <span className="cs-context-chip">
              Campaign · {campaign.name}
              {!readOnly ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-0 whitespace-normal"
                  aria-label="Remove campaign context"
                  onClick={() => setCampaignDialogOpen(true)}
                >
                  ×
                </Button>
              ) : null}
            </span>
          ) : null}
          {series ? (
            <span className="cs-context-chip">
              Series · {series.name}
              {!readOnly ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-0 whitespace-normal"
                  aria-label="Remove series context"
                  onClick={() =>
                    update((draft) => {
                      draft.seriesId = undefined;
                    })
                  }
                >
                  ×
                </Button>
              ) : null}
            </span>
          ) : null}
          {item.scheduledDate ? (
            <span className="cs-context-chip">
              Date · {dayLabel(item.scheduledDate)} {item.scheduledTime}
              {!readOnly ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto min-h-0 whitespace-normal"
                  aria-label="Remove date context"
                  onClick={clearSchedule}
                >
                  ×
                </Button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="cs-composer-grid">
        <div className={"cs-composer-editor" + (mobilePane === "preview" ? " cs-hide-mobile" : "")}>
          <section className="cs-panel" aria-label="Accounts">
            <div className="cs-panel-head">
              <h3>Publish to</h3>
            </div>
            <div className="cs-account-grid">
              {state.socialAccounts.map((account) => {
                const selected = targets.some((target) => target.accountId === account.id);
                const target = targets.find((entry) => entry.accountId === account.id);
                const resolvedTarget = target ? resolvePrototypeTarget(state, item, target) : null;
                return (
                  <div
                    key={account.id}
                    className={
                      "cs-account-card" +
                      (selected ? " is-selected" : "") +
                      (account.status !== "connected" ? " is-attention" : "")
                    }
                  >
                    <label className="cs-account-check">
                      <Checkbox
                        checked={selected}
                        disabled={readOnly}
                        aria-label={`${account.providerLabel} ${account.handle}`}
                        onCheckedChange={() => toggleAccount(account.id)}
                        className="size-4 shrink-0"
                      />
                      <AccountAvatar account={account} small />
                      <span className="cs-account-copy">
                        <span className="cs-account-name">{account.handle}</span>
                        <span className="cs-account-platform">
                          <PlatformIcon provider={account.provider} size={12} />
                          <span>{platformLabel(account.provider, account)}</span>
                        </span>
                      </span>
                    </label>
                    {account.status !== "connected" ||
                    (selected && resolvedTarget?.identityChanged) ? (
                      <div className="cs-account-tags">
                        {account.status !== "connected" ? (
                          <span className="cs-pill cs-pill-warning">
                            {account.status === "expired" ? "Expired" : "Disconnected"}
                          </span>
                        ) : null}
                        {selected && resolvedTarget?.identityChanged ? (
                          <span className="cs-pill cs-pill-warning">Identity changed</span>
                        ) : null}
                      </div>
                    ) : null}
                    {selected && resolvedTarget ? (
                      <div className="cs-account-actions">
                        {account.status === "expired" || account.status === "disconnected" ? (
                          <Button
                            type="button"
                            variant="link"
                            className="cs-link-btn h-auto whitespace-normal"
                            onClick={() => store.reconnectAccount(account.id)}
                          >
                            Reconnect {account.handle}
                          </Button>
                        ) : null}
                        {resolvedTarget.identityChanged ? (
                          <Button
                            type="button"
                            variant="link"
                            className="cs-link-btn h-auto whitespace-normal"
                            onClick={() => {
                              const result = store.confirmAccountIdentity(item.id, account.id);
                              if (!result.ok)
                                setNotice({ tone: "error", text: result.error ?? "Could not confirm account." });
                            }}
                          >
                            Confirm changed external account
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {!state.socialAccounts.length ? (
                <p className="cs-muted">No accounts connected in this workspace yet.</p>
              ) : null}
            </div>
          </section>

          <section className="cs-panel" aria-label="Media">
            <div className="cs-panel-head">
              <h3>Media</h3>
              {singleTarget && singleTarget.overrides.mediaIds !== undefined && !readOnly ? (
                <Button
                  type="button"
                  variant="link"
                  className="cs-link-btn h-auto whitespace-normal"
                  onClick={resetMainMedia}
                >
                  Reset media
                </Button>
              ) : null}
            </div>
            <div className="cs-quick-media" aria-label="Selected media">
              {selectedAssets.length ? (
                selectedAssets.map((asset, index) => {
                  const meta = state.mediaMeta[asset.id];
                  const isVideo = meta?.tag === "video" || asset.kind === "Video";
                  return (
                    <span key={asset.id} className="cs-quick-thumb" title={asset.name}>
                      {prototypeMediaPoster(state, asset.id) ? (
                        <img
                          src={
                            isVideo
                              ? prototypeMediaPoster(state, asset.id)
                              : prototypeMediaUrl(state, asset.id)
                          }
                          alt={meta?.alt || asset.name}
                        />
                      ) : null}
                      {index === 0 ? <span className="cs-quick-cover">Cover</span> : null}
                      {isVideo ? <span className="cs-media-video">▶</span> : null}
                    </span>
                  );
                })
              ) : (
                <span className="cs-muted">No media selected</span>
              )}
            </div>
            <div className="cs-media-actions">
              {mediaPickerOpen ? null : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="cs-btn cs-btn-sm h-auto whitespace-normal"
                    disabled={readOnly}
                    onClick={() => mainUploadInputRef.current?.click()}
                  >
                    Upload media
                  </Button>
                  <input
                    ref={mainUploadInputRef}
                    type="file"
                    accept="image/*,video/*"
                    aria-label="Upload media"
                    disabled={readOnly}
                    className="sr-only"
                    tabIndex={-1}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) beginUpload(file);
                    }}
                  />
                </>
              )}
              <Button
                ref={browseMediaRef}
                type="button"
                variant="outline"
                size="sm"
                className="cs-btn cs-btn-sm h-auto whitespace-normal"
                onClick={() => setMediaPickerOpen(true)}
              >
                Browse media
              </Button>
            </div>
            {mediaPickerOpen ? null : uploadRow}
          </section>

          <section className="cs-panel" aria-label="Caption and link">
            <div className="cs-field">
              <div className="cs-field-head">
                <Label htmlFor="cs-shared-caption">Caption</Label>
                <div className="cs-caption-actions">
                  {!readOnly ? (
                    <>
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn cs-ai-trigger h-auto whitespace-normal"
                        aria-expanded={captionAssistant?.mode === "base"}
                        onClick={() => openCaptionAssistant("base")}
                      >
                        ✦ AI assist
                      </Button>
                      {resolved.length > 1 ? (
                        <Button
                          type="button"
                          variant="link"
                          className="cs-link-btn h-auto whitespace-normal"
                          aria-expanded={captionAssistant?.mode === "tailor"}
                          onClick={() => openCaptionAssistant("tailor")}
                        >
                          ✦{" "}
                          {tailoredFromCaption && captionValue !== tailoredFromCaption
                            ? "Re-tailor per platform"
                            : "Tailor per platform"}
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {singleTarget && singleTarget.overrides.caption !== undefined && !readOnly ? (
                    <Button
                      type="button"
                      variant="link"
                      className="cs-link-btn h-auto whitespace-normal"
                      onClick={resetMainCaption}
                    >
                      Reset caption
                    </Button>
                  ) : null}
                </div>
              </div>
              <Textarea
                id="cs-shared-caption"
                className="cs-textarea"
                rows={4}
                value={captionValue}
                disabled={readOnly}
                placeholder="Write a caption"
                onChange={(event) => updateCaption(event.target.value)}
              />
              {captionAssistant ? (
                <div id="cs-caption-assist">
                  <CaptionAssistantPanel
                    mode={captionAssistant.mode}
                    request={captionAssistRequestFor(
                      captionAssistant.mode,
                      captionAssistant.targetAccountId,
                    )}
                    remote={store.isLiveMode}
                    onClose={() => setCaptionAssistant(null)}
                    onApplyBase={applyCaptionAssistantBase}
                    onApplyTailored={applyCaptionAssistantTailored}
                  />
                </div>
              ) : null}
            </div>

            {showLinkField ? (
              <div className="cs-field">
                <div className="cs-field-head">
                  <Label htmlFor="cs-shared-link">Link</Label>
                  <div className="cs-row">
                    {singleTarget && singleTarget.overrides.link !== undefined && !readOnly ? (
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn h-auto whitespace-normal"
                        onClick={resetMainLink}
                      >
                        Reset link
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="link"
                      className="cs-link-btn h-auto whitespace-normal"
                      disabled={readOnly}
                      onClick={clearMainLink}
                    >
                      Remove link
                    </Button>
                  </div>
                </div>
                <Input
                  id="cs-shared-link"
                  className="cs-input"
                  value={mainLink}
                  disabled={readOnly}
                  placeholder="https://"
                  onChange={(event) => updateMainLink(event.target.value)}
                />
              </div>
            ) : (
              <Button
                type="button"
                variant="link"
                className="cs-link-btn cs-add-link h-auto whitespace-normal"
                disabled={readOnly}
                onClick={() => setLinkOpen(true)}
              >
                Add link
              </Button>
            )}
          </section>

          {singleResolved && singleTarget ? (
            <section
              className="cs-panel cs-single-target cs-target-card"
              data-account={singleHandle}
              aria-label="Format and crop"
            >
              <div className="cs-single-grid">
                <div className="cs-field">
                  <div className="cs-field-head">
                    <Label htmlFor="cs-format">Format</Label>
                    {singleTarget.overrides.format !== undefined && !readOnly ? (
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn h-auto whitespace-normal"
                        onClick={() =>
                          updateTarget(singleTarget.accountId, (draft) =>
                            switchTargetFormat(draft, undefined, item.editorial?.placement),
                          )
                        }
                      >
                        Reset format
                      </Button>
                    ) : null}
                  </div>
                  <Select
                    value={singleResolved.format}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      updateTarget(singleTarget.accountId, (draft) =>
                        switchTargetFormat(draft, value, item.editorial?.placement),
                      )
                    }
                  >
                    <SelectTrigger
                      id="cs-format"
                      className="cs-select"
                      aria-label={`Format for ${singleHandle}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {providerFormatsFor(singleTarget.provider).map((format) => (
                        <SelectItem key={format} value={format}>
                          {format}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="cs-field">
                  <div className="cs-field-head">
                    <Label htmlFor="cs-crop">Crop</Label>
                    {singleTarget.overrides.crop !== undefined && !readOnly ? (
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn h-auto whitespace-normal"
                        onClick={() => resetOverride(singleTarget.accountId, "crop")}
                      >
                        Reset crop
                      </Button>
                    ) : null}
                  </div>
                  <Select
                    value={singleResolved.crop}
                    disabled={readOnly}
                    onValueChange={(value) => setOverride(singleTarget.accountId, "crop", value)}
                  >
                    <SelectTrigger
                      id="cs-crop"
                      className="cs-select"
                      aria-label={`Crop for ${singleHandle}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TARGET_CROPS.map((crop) => (
                        <SelectItem key={crop} value={crop}>
                          {crop}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {(showWarnings ||
                singleResolved.identityChanged ||
                (singleResolved.account !== undefined &&
                  singleResolved.account.status !== "connected")) &&
              singleResolved.blockers.length ? (
                <div className="cs-alert cs-alert-warning" role="alert">
                  <ul>
                    {singleResolved.blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : null}

          {resolved.length > 1 ? (
            <section className="cs-panel cs-customise-panel" aria-label="Customise">
              {resolved.map((entry) => {
                const account = entry.account;
                const target = entry.target;
                const handle = account?.handle ?? target.boundHandle;
                const providerFormats = providerFormatsFor(target.provider);
                const isOpen = Boolean(openTargets[target.accountId]);
                const mediaList = target.overrides.mediaIds ?? entry.mediaIds ?? sharedMediaIds;
                const mediaOpen =
                  target.overrides.mediaIds !== undefined ||
                  mediaOverrideTarget === target.accountId;
                return (
                  <details
                    key={target.accountId}
                    className="cs-target-card cs-customise"
                    data-account={handle}
                    onToggle={(event) => {
                      const open = event.currentTarget.open;
                      setOpenTargets((previous) =>
                        Boolean(previous[target.accountId]) === open
                          ? previous
                          : { ...previous, [target.accountId]: open },
                      );
                    }}
                  >
                    <summary className="cs-customise-summary">
                      <AccountAvatar
                        account={account}
                        fallbackHandle={target.boundHandle}
                        provider={target.provider}
                        small
                      />
                      <span className="cs-account-copy">
                        <span className="cs-account-name">{handle}</span>
                        <span className="cs-account-platform">
                          <PlatformIcon provider={target.provider} size={12} />
                          <span>{platformLabel(target.provider, account)}</span>
                        </span>
                      </span>
                      <span className="cs-customise-label">Customise</span>
                    </summary>
                    {isOpen ? (
                      <div className="cs-customise-body">
                        <div className="cs-target-head">
                          <div className="cs-row">
                            {!readOnly ? (
                              <Button
                                type="button"
                                variant="link"
                                className="cs-link-btn h-auto whitespace-normal"
                                aria-label={`Remove ${handle} from this content`}
                                onClick={() => toggleAccount(target.accountId)}
                              >
                                Remove account
                              </Button>
                            ) : null}
                          </div>
                        </div>

                        {(showWarnings ||
                          entry.identityChanged ||
                          (account !== undefined && account.status !== "connected")) &&
                        entry.blockers.length ? (
                          <div className="cs-alert cs-alert-warning" role="alert">
                            <ul>
                              {entry.blockers.map((blocker) => (
                                <li key={blocker}>{blocker}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        <div className="cs-override-grid">
                          <div className="cs-field">
                            <div className="cs-field-head">
                              <Label htmlFor={`cs-format-${target.accountId}`}>Format</Label>
                              {target.overrides.format !== undefined && !readOnly ? (
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  onClick={() =>
                                    updateTarget(target.accountId, (draft) =>
                                      switchTargetFormat(
                                        draft,
                                        undefined,
                                        item.editorial?.placement,
                                      ),
                                    )
                                  }
                                >
                                  Reset format
                                </Button>
                              ) : null}
                            </div>
                            <Select
                              value={entry.format}
                              disabled={readOnly}
                              onValueChange={(value) =>
                                updateTarget(target.accountId, (draft) =>
                                  switchTargetFormat(
                                    draft,
                                    value,
                                    item.editorial?.placement,
                                  ),
                                )
                              }
                            >
                              <SelectTrigger
                                id={`cs-format-${target.accountId}`}
                                className="cs-select"
                                aria-label={`Format for ${handle}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {providerFormats.map((format) => (
                                  <SelectItem key={format} value={format}>
                                    {format}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="cs-field">
                            <div className="cs-field-head">
                              <Label htmlFor={`cs-crop-${target.accountId}`}>Crop</Label>
                              {target.overrides.crop !== undefined && !readOnly ? (
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  onClick={() => resetOverride(target.accountId, "crop")}
                                >
                                  Reset crop
                                </Button>
                              ) : null}
                            </div>
                            <Select
                              value={entry.crop}
                              disabled={readOnly}
                              onValueChange={(value) =>
                                setOverride(target.accountId, "crop", value)
                              }
                            >
                              <SelectTrigger
                                id={`cs-crop-${target.accountId}`}
                                className="cs-select"
                                aria-label={`Crop for ${handle}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {TARGET_CROPS.map((crop) => (
                                  <SelectItem key={crop} value={crop}>
                                    {crop}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="cs-field cs-field-wide">
                            <div className="cs-field-head">
                              <Label htmlFor={`cs-caption-${target.accountId}`}>Caption</Label>
                              <div className="cs-row">
                                {!readOnly ? (
                                  <Button
                                    type="button"
                                    variant="link"
                                    className="cs-link-btn h-auto whitespace-normal"
                                    onClick={() =>
                                      openCaptionAssistant("tailor", target.accountId)
                                    }
                                  >
                                    ✦ Tailor for {platformLabel(target.provider, account)}
                                  </Button>
                                ) : null}
                                {target.overrides.caption !== undefined && !readOnly ? (
                                  <Button
                                    type="button"
                                    variant="link"
                                    className="cs-link-btn h-auto whitespace-normal"
                                    onClick={() => resetOverride(target.accountId, "caption")}
                                  >
                                    Reset caption
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                            <Textarea
                              id={`cs-caption-${target.accountId}`}
                              className="cs-textarea"
                              rows={3}
                              aria-label={`Caption for ${handle}`}
                              value={entry.caption}
                              disabled={readOnly}
                              placeholder="Caption"
                              onChange={(event) =>
                                setOverride(target.accountId, "caption", event.target.value)
                              }
                            />
                          </div>

                          <div className="cs-field">
                            <div className="cs-field-head">
                              <Label htmlFor={`cs-link-${target.accountId}`}>Link</Label>
                              {target.overrides.link !== undefined && !readOnly ? (
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  onClick={() => resetOverride(target.accountId, "link")}
                                >
                                  Reset link
                                </Button>
                              ) : null}
                            </div>
                            <Input
                              id={`cs-link-${target.accountId}`}
                              className="cs-input"
                              aria-label={`Link for ${handle}`}
                              value={entry.link}
                              disabled={readOnly}
                              placeholder="https://"
                              onChange={(event) =>
                                setOverride(target.accountId, "link", event.target.value)
                              }
                            />
                          </div>

                          <div className="cs-field">
                            <div className="cs-field-head">
                              <Label htmlFor={`cs-time-${target.accountId}`}>Time</Label>
                              {target.overrides.time !== undefined && !readOnly ? (
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  onClick={() => resetOverride(target.accountId, "time")}
                                >
                                  Reset time
                                </Button>
                              ) : null}
                            </div>
                            <Input
                              id={`cs-time-${target.accountId}`}
                              type="time"
                              className="cs-input"
                              aria-label={`Time for ${handle}`}
                              value={entry.time}
                              disabled={readOnly}
                              onChange={(event) =>
                                setOverride(target.accountId, "time", event.target.value)
                              }
                            />
                          </div>

                          <div className="cs-field cs-field-wide">
                            <div className="cs-field-head">
                              <Label>Media</Label>
                              {target.overrides.mediaIds !== undefined && !readOnly ? (
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  onClick={() => {
                                    resetOverride(target.accountId, "mediaIds");
                                    setMediaOverrideTarget(null);
                                  }}
                                >
                                  Reset media
                                </Button>
                              ) : null}
                            </div>
                            {target.overrides.mediaIds === undefined ? (
                              <div className="cs-field-row">
                                <Button
                                  type="button"
                                  variant="link"
                                  className="cs-link-btn h-auto whitespace-normal"
                                  disabled={readOnly}
                                  aria-label={`Change media for ${handle}`}
                                  onClick={() => {
                                    setOverride(target.accountId, "mediaIds", [...sharedMediaIds]);
                                    setMediaOverrideTarget(target.accountId);
                                  }}
                                >
                                  Change media
                                </Button>
                              </div>
                            ) : null}
                            {mediaOpen ? (
                              <div className="cs-override-media-grid">
                                {state.media
                                  .filter((asset) => !state.library.archived.includes(asset.id))
                                  .map((asset) => {
                                    const active = mediaList.includes(asset.id);
                                    return (
                                      <Button
                                        key={asset.id}
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className={
                                          "cs-mini-media h-auto whitespace-normal" +
                                          (active ? " is-selected" : "")
                                        }
                                        disabled={readOnly}
                                        aria-pressed={active}
                                        aria-label={`${active ? "Remove" : "Add"} ${asset.name} for ${handle}`}
                                        onClick={() =>
                                          setOverride(
                                            target.accountId,
                                            "mediaIds",
                                            active
                                              ? mediaList.filter((id) => id !== asset.id)
                                              : [...mediaList, asset.id],
                                          )
                                        }
                                      >
                                        {prototypeMediaPoster(state, asset.id) ? (
                                          <img src={prototypeMediaUrl(state, asset.id)} alt="" />
                                        ) : null}
                                        <span>{asset.name}</span>
                                      </Button>
                                    );
                                  })}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </details>
                );
              })}
            </section>
          ) : null}

          <section className="cs-panel cs-schedule-fields" aria-label="Schedule">
            <div className="cs-panel-head">
              <h3>Schedule</h3>
              <div className="cs-schedule-head-actions">
                {hasSchedule && !readOnly ? (
                  <Button
                    type="button"
                    variant="link"
                    className="cs-link-btn h-auto whitespace-normal"
                    onClick={clearSchedule}
                  >
                    Remove schedule
                  </Button>
                ) : null}
                <span className="cs-muted">{timezone}</span>
              </div>
            </div>
            <div className="cs-schedule-row">
              <div className="cs-field">
                <Label htmlFor="cs-date">Target date</Label>
                <Input
                  id="cs-date"
                  type="date"
                  className="cs-input"
                  value={item.scheduledDate}
                  disabled={readOnly}
                  onChange={(event) =>
                    update((draft) => {
                      draft.scheduledDate = event.target.value;
                      draft.scheduledDayLabel = dayLabel(event.target.value);
                    })
                  }
                />
              </div>
              <div className="cs-field">
                <div className="cs-field-head">
                  <Label htmlFor="cs-time">Time · {timezone}</Label>
                  {singleTarget && singleTarget.overrides.time !== undefined && !readOnly ? (
                    <Button
                      type="button"
                      variant="link"
                      className="cs-link-btn h-auto whitespace-normal"
                      onClick={resetMainTime}
                    >
                      Reset time
                    </Button>
                  ) : null}
                </div>
                <Input
                  id="cs-time"
                  type="time"
                  className="cs-input"
                  value={singleResolved ? singleResolved.time : item.scheduledTime}
                  disabled={readOnly}
                  onChange={(event) => updateMainTime(event.target.value)}
                />
              </div>
            </div>
          </section>

          <details className="cs-panel cs-more cs-campaign-series">
            <summary>
              <span>Campaign &amp; series</span>
              <span className="cs-more-summary">
                {[campaign?.name, series?.name].filter(Boolean).join(" · ") || "None"}
              </span>
            </summary>
            <div className="cs-more-body">
              <div className="cs-field">
                <CampaignLinkSelect
                  id="cs-campaign"
                  label="Campaign"
                  campaignId={item.campaignId}
                  item={item}
                  disabled={readOnly}
                  className="contents"
                  onApply={applyCampaignLink}
                  onCopy={copyCampaign}
                />
              </div>
              {state.series.length > 0 || item.seriesId ? (
                <div className="cs-field">
                  <Label htmlFor="cs-series">Series</Label>
                  <Select
                    value={item.seriesId ?? EMPTY_SELECT_VALUE}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      update((draft) => {
                        draft.seriesId = value === EMPTY_SELECT_VALUE ? undefined : value;
                      })
                    }
                  >
                    <SelectTrigger id="cs-series" className="cs-select" aria-label="Series">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>None</SelectItem>
                      {state.series.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          </details>

          {showScheduleSummary ? (
            <section className="cs-panel cs-schedule-summary" aria-label="Schedule summary">
              <div className="cs-panel-head">
                <h3>Before scheduling</h3>
                <span className="cs-muted">
                  {reviewStateLabel(state, item)} · {timezone}
                </span>
              </div>
              {resolved.length ? (
                <div className="cs-summary-list">
                  {resolved.map((entry) => {
                    const time = formatSchedule(state, item, entry.target);
                    const entryBlocked = showWarnings && entry.blockers.length > 0;
                    return (
                      <div
                        key={entry.target.accountId}
                        className="cs-summary-row"
                        data-account={entry.account?.handle ?? entry.target.boundHandle}
                      >
                        <div className="min-w-0">
                          <div className="cs-account-name">
                            {accountLabel(entry.account, entry.target.boundHandle)}
                          </div>
                          <div className="cs-account-meta">
                            {entry.format} · {entry.crop} · {time.label} ({time.timezone})
                          </div>
                          {entryBlocked ? (
                            <div className="cs-summary-blocker">
                              Blocked · {entry.blockers.join(" · ")}
                            </div>
                          ) : showWarnings ? (
                            <div className="cs-summary-ok">Eligible</div>
                          ) : null}
                        </div>
                        <span
                          className={
                            "cs-pill " +
                            (entryBlocked
                              ? "cs-pill-warning"
                              : showWarnings
                                ? "cs-pill-success"
                                : "cs-pill-muted")
                          }
                        >
                          {entryBlocked ? "Blocked" : showWarnings ? "Ready" : "Draft"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="cs-muted">No accounts selected.</p>
              )}
              {showWarnings && scheduleIssues.length ? (
                <div className="cs-alert cs-alert-warning" role="alert">
                  <strong>Scheduling blocked</strong>
                  <ul>
                    {scheduleIssues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </div>
              ) : !scheduleIssues.length ? (
                <p className="cs-hint">
                  Ready to schedule · local time {timeLabel.label} ({timeLabel.timezone})
                </p>
              ) : null}
            </section>
          ) : null}

          <div className="cs-actions">
            <Button
              type="button"
              variant="outline"
              className="cs-btn h-auto whitespace-normal"
              disabled={readOnly}
              onClick={saveDraft}
            >
              Save draft
            </Button>
            {item.status === "needs_review" && reviewRole ? (
              <>
                <Button
                  type="button"
                  variant="default"
                  className="cs-btn cs-btn-primary h-auto whitespace-normal"
                  disabled={busy !== null}
                  onClick={approveContent}
                >
                  Approve
                </Button>
                <div className="cs-review-note">
                  <Textarea
                    className="cs-textarea"
                    rows={2}
                    aria-label="Reason for changes"
                    placeholder="Reason for changes"
                    value={reviewNote}
                    onChange={(event) => setReviewNote(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="cs-btn h-auto whitespace-normal"
                    disabled={busy !== null}
                    onClick={requestContentChanges}
                  >
                    Request changes
                  </Button>
                </div>
              </>
            ) : (
              <Button
                type="button"
                variant="default"
                className="cs-btn cs-btn-primary h-auto whitespace-normal"
                disabled={!canRequestReview || busy !== null}
                title={blockers.length ? blockers.join(" · ") : undefined}
                onClick={submitForReview}
              >
                {item.status === "needs_review"
                  ? stale
                    ? "Resubmit for review"
                    : "Awaiting review"
                  : item.status === "changes_requested"
                    ? "Resubmit for review"
                    : item.status === "approved" && stale
                      ? "Resubmit for review"
                      : "Request review"}
              </Button>
            )}
            <Button
              type="button"
              variant="default"
              className="cs-btn cs-btn-primary h-auto whitespace-normal"
              disabled={!canSchedule || busy !== null}
              title={scheduleIssues.length ? scheduleIssues.join(" · ") : undefined}
              onClick={scheduleContent}
            >
              {item.status === "scheduled"
                ? "Scheduled"
                : item.status === "published" || item.status === "live"
                  ? "Published"
                  : "Schedule"}
            </Button>
            {item.status === "scheduled" ? (
              <Button
                type="button"
                variant="link"
                className="cs-link-btn h-auto whitespace-normal"
                onClick={onOpenPublish}
              >
                View in Publish
              </Button>
            ) : null}
          </div>
          {showWarnings && blockers.length ? (
            <div className="cs-alert cs-alert-warning" role="alert">
              <strong>Request review needs</strong>
              <ul>
                {blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {item.status === "needs_review" && !reviewRole ? (
            <p className="cs-hint">
              {currentReviewStage(state.library.policy, item) === "client"
                ? `Awaiting review by ${state.workspaceMeta?.reviewerName ?? "Reviewer"}. Switch role to reviewer to approve or request changes.`
                : "Awaiting internal review by an owner or internal reviewer."}
            </p>
          ) : null}
          {item.status === "approved" && state.actor !== "owner" ? (
            <p className="cs-hint">Approved. Only the owner can schedule the queued targets.</p>
          ) : null}
          {stale && item.status === "approved" ? (
            <div className="cs-alert cs-alert-warning" role="alert">
              Approval expired · content changed since approval. Resubmit for review before
              scheduling.
            </div>
          ) : null}
        </div>

        <aside
          className={
            "cs-composer-preview" + (mobilePane === "edit" ? " cs-hide-mobile" : "")
          }
          aria-label="Preview"
        >
          <PreviewPanel
            state={state}
            item={item}
            selectedAccountId={selectedPreview?.target.accountId}
            onSelectAccount={setPreviewAccountId}
          />
        </aside>
      </div>

      <Dialog
        open={mediaPickerOpen}
        onOpenChange={(open) => {
          setMediaPickerOpen(open);
          if (!open) setArchiveCandidate(null);
        }}
      >
        <DialogContent
          className="cs-media-dialog max-h-[85dvh] overflow-y-auto sm:max-w-3xl"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            browseMediaRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Media library</DialogTitle>
            <DialogDescription>Choose media for this post.</DialogDescription>
          </DialogHeader>
          <div className="cs-media-library" id="cs-media-browser">
            <div className="cs-media-toolbar">
              <Input
                className="cs-input"
                value={mediaSearch}
                onChange={(event) => setMediaSearch(event.target.value)}
                placeholder="Search media"
                aria-label="Search media"
              />
              <Button
                type="button"
                variant="ghost"
                className="cs-btn cs-btn-ghost h-auto whitespace-normal"
                disabled={readOnly}
                onClick={() => mediaDialogUploadRef.current?.click()}
              >
                Upload media
              </Button>
              <input
                ref={mediaDialogUploadRef}
                type="file"
                accept="image/*,video/*"
                aria-label="Upload media"
                disabled={readOnly}
                className="sr-only"
                tabIndex={-1}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) beginUpload(file);
                }}
              />
            </div>
            <div className="cs-media-tabs" role="tablist" aria-label="Media type">
              {(["all", "photo", "video", "brand", "archived"] as const).map((tab) => (
                <Button
                  key={tab}
                  type="button"
                  role="tab"
                  variant="ghost"
                  aria-selected={mediaTab === tab}
                  className={
                    "h-auto min-h-0 whitespace-normal" + (mediaTab === tab ? " is-active" : "")
                  }
                  onClick={() => setMediaTab(tab)}
                >
                  {tab === "all"
                    ? "All"
                    : tab === "photo"
                      ? "Photos"
                      : tab === "video"
                        ? "Videos"
                        : tab === "brand"
                          ? "Brand"
                          : "Archived"}
                </Button>
              ))}
            </div>

            {uploadRow}

            {selectedAssets.length ? (
              <div className="cs-selected-media">
                <div className="cs-subhead">Selected order</div>
                {selectedAssets.map((asset, index) => {
                  const meta = state.mediaMeta[asset.id];
                  return (
                    <div key={asset.id} className="cs-selected-row">
                      <div className="cs-thumb">
                        {prototypeMediaPoster(state, asset.id) ? (
                          <img
                            src={
                              meta?.tag === "video"
                                ? prototypeMediaPoster(state, asset.id)
                                : prototypeMediaUrl(state, asset.id)
                            }
                            alt=""
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="cs-selected-name">
                          {asset.name}
                          {index === 0 ? <span className="cs-pill cs-pill-info">Cover</span> : null}
                          {meta?.tag === "video" ? (
                            <span className="cs-pill cs-pill-muted">Video</span>
                          ) : null}
                        </div>
                        <Input
                          className="cs-input cs-input-sm"
                          value={meta?.alt ?? ""}
                          disabled={readOnly}
                          placeholder="Alt text"
                          aria-label={`Alt text for ${asset.name}`}
                          onChange={(event) =>
                            store.updateMediaMeta(asset.id, { alt: event.target.value })
                          }
                        />
                      </div>
                      <div className="cs-selected-actions">
                        <Button
                          type="button"
                          variant="link"
                          className="cs-link-btn h-auto whitespace-normal"
                          disabled={readOnly || index === 0}
                          onClick={() => moveMainMedia(index, -1)}
                        >
                          Move up
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          className="cs-link-btn h-auto whitespace-normal"
                          disabled={readOnly || index === selectedAssets.length - 1}
                          onClick={() => moveMainMedia(index, 1)}
                        >
                          Move down
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          className="cs-link-btn h-auto whitespace-normal"
                          disabled={readOnly || index === 0}
                          onClick={() => makeMainCover(asset.id)}
                        >
                          Make cover
                        </Button>
                        <Button
                          type="button"
                          variant="link"
                          className="cs-link-btn h-auto whitespace-normal"
                          disabled={readOnly}
                          onClick={() => toggleMainMedia(asset.id)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="cs-media-grid" aria-label="Media library">
              {mediaItems.map((asset) => {
                const meta = state.mediaMeta[asset.id];
                const archived = state.library.archived.includes(asset.id);
                const selectedIndex = mainMediaIds.indexOf(asset.id);
                const isVideo = meta?.tag === "video" || asset.kind === "Video";
                const usage = mediaUsage(state, asset.id);
                return (
                  <div
                    key={asset.id}
                    className={
                      "cs-media-card" +
                      (selectedIndex >= 0 ? " is-selected" : "") +
                      (archived ? " is-archived" : "")
                    }
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      className="cs-media-select h-auto min-h-0 items-stretch justify-normal whitespace-normal"
                      disabled={readOnly || archived}
                      aria-label={`${selectedIndex >= 0 ? "Remove" : "Select"} ${asset.name}`}
                      aria-pressed={selectedIndex >= 0}
                      onClick={() => toggleMainMedia(asset.id)}
                    >
                      <span className="cs-media-thumb">
                        {prototypeMediaPoster(state, asset.id) ? (
                          <img
                            src={
                              isVideo
                                ? prototypeMediaPoster(state, asset.id)
                                : prototypeMediaUrl(state, asset.id)
                            }
                            alt={meta?.alt || asset.name}
                          />
                        ) : (
                          <span className="cs-media-placeholder">{asset.kind}</span>
                        )}
                        {selectedIndex >= 0 ? (
                          <span className="cs-media-order">{selectedIndex + 1}</span>
                        ) : null}
                        {isVideo ? (
                          <span className="cs-media-video">
                            ▶ {meta?.duration ?? "Video"}
                          </span>
                        ) : null}
                        {meta?.tag === "brand" ? (
                          <span className="cs-media-brand">Brand</span>
                        ) : null}
                      </span>
                      <span className="cs-media-name">{asset.name}</span>
                      <span className="cs-media-meta">
                        {asset.dimensions} · {archived ? "Archived" : asset.kind}
                      </span>
                    </Button>
                    {!archived ? (
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn cs-media-archive h-auto whitespace-normal"
                        disabled={readOnly}
                        onClick={() => setArchiveCandidate(asset.id)}
                      >
                        Archive
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="link"
                        className="cs-link-btn cs-media-archive h-auto whitespace-normal"
                        disabled={readOnly}
                        onClick={() => store.archiveMedia(asset.id, false)}
                      >
                        Restore
                      </Button>
                    )}
                    {archiveCandidate === asset.id ? (
                      <div className="cs-archive-confirm" role="dialog" aria-label="Archive media">
                        <p>
                          Used in {usage.total} item{usage.total === 1 ? "" : "s"} ({usage.drafts}{" "}
                          draft{usage.drafts === 1 ? "" : "s"}, {usage.scheduled} scheduled,{" "}
                          {usage.published} published). Existing content keeps this asset; it is
                          removed from new selections.
                        </p>
                        <div className="cs-row">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="cs-btn cs-btn-danger cs-btn-sm h-auto whitespace-normal"
                            onClick={() => {
                              store.archiveMedia(asset.id, true);
                              setArchiveCandidate(null);
                            }}
                          >
                            Archive
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="cs-btn cs-btn-ghost cs-btn-sm h-auto whitespace-normal"
                            onClick={() => setArchiveCandidate(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {!mediaItems.length ? (
                <p className="cs-muted">
                  {mediaSearch
                    ? "No media matches this search."
                    : mediaTab === "archived"
                      ? "No archived media."
                      : "No media in this view."}
                </p>
              ) : null}
            </div>
            {state.library.templates.length ? (
              <div className="cs-templates">
                <div className="cs-subhead">Templates</div>
                <div className="cs-template-row">
                  {state.library.templates.map((template) => (
                    <Button
                      key={template.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="cs-template-btn h-auto whitespace-normal"
                      disabled={readOnly}
                      onClick={() => applyTemplate(template)}
                    >
                      {template.name}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="cs-btn h-auto whitespace-normal"
              onClick={() => setMediaPickerOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CampaignLinkDialog
        open={campaignDialogOpen}
        item={item}
        currentCampaignId={item.campaignId}
        targetCampaignId={null}
        onClose={() => setCampaignDialogOpen(false)}
        onConfirm={(next, phase) => {
          applyCampaignLink(next, phase);
          setCampaignDialogOpen(false);
        }}
      />
    </section>
  );
}
