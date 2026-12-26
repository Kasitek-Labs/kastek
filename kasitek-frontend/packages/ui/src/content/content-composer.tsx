"use client";

import * as React from "react";
import {
  PiArrowLeft,
  PiCalendarBlank,
  PiCheckCircle,
  PiPaperPlaneTilt,
  PiPlus,
  PiSparkle,
  PiUploadSimple,
  PiWarningCircle,
} from "react-icons/pi";
import {
  CHANNEL_PLATFORMS,
  createEmptyPayload,
  getChannelCapabilities,
  getChannelLabel,
  validateContentDraft,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ContentDraft,
  type ContentItem,
  type ContentMediaAttachment,
  type ContentType,
  type MediaAssetSummary,
  type SocialPostVariant,
} from "@kasitek-labs/contracts/content";
import { Badge } from "../badge.js";
import { Button } from "../button.js";
import { Input } from "../input.js";
import { Textarea } from "../textarea.js";
import { useDesignPilotKit } from "../pilot-kit.js";
import { cn } from "../utils.js";
import { ChannelPreview } from "./channel-preview.js";
import {
  ContentButton,
  ContentCheckbox,
  ContentLabel,
  ContentSelect,
} from "./content-controls.js";
import {
  ChannelPlatformIcon,
  ContentTypeIcon,
  formatContentDateInput,
  getContentStatusMeta,
  getContentTypeLabel,
} from "./content-icons.js";
import { ComposerMediaGrid, ContentMediaPicker } from "./content-media-library.js";
import type {
  ContentStudioCapabilities,
  ContentStudioChannelsAdapter,
  ContentStudioContext,
  ContentStudioMediaAdapter,
  ContentStudioSlots,
} from "./content-types.js";

export type ContentComposerProps = {
  draft: ContentDraft;
  editingItem?: ContentItem | null;
  channels: ChannelConnectionSummary[];
  channelsAdapter?: ContentStudioChannelsAdapter;
  mediaAdapter?: ContentStudioMediaAdapter;
  capabilities: ContentStudioCapabilities;
  context: ContentStudioContext;
  slots?: ContentStudioSlots;
  supportedTypes?: readonly ContentType[];
  saving?: boolean;
  onChangeDraft: (updater: (current: ContentDraft) => ContentDraft) => void;
  onSave: (draft: ContentDraft, intent: "save" | "schedule" | "publish") => Promise<void> | void;
  onPublishNow?: (id: string, targetPlatforms?: ChannelPlatform[]) => Promise<void> | void;
  onCancel: () => void;
  className?: string;
};

function moveMediaAttachment(
  media: ContentMediaAttachment[],
  draggedId: string,
  targetId: string,
  side: "before" | "after",
): ContentMediaAttachment[] {
  const fromIndex = media.findIndex((item) => item.assetId === draggedId);
  const toIndex = media.findIndex((item) => item.assetId === targetId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return media;
  const copy = [...media];
  const [moved] = copy.splice(fromIndex, 1);
  if (!moved) return media;
  const adjustedTarget = fromIndex < toIndex ? toIndex - 1 : toIndex;
  const insertAt = side === "after" ? adjustedTarget + 1 : adjustedTarget;
  copy.splice(insertAt, 0, moved);
  return copy.map((item, idx) => ({ ...item, sortOrder: idx, isCover: idx === 0 }));
}

function fromInputDateTime(value: string): string | null {
  if (!value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function ContentComposer({
  draft,
  editingItem = null,
  channels,
  channelsAdapter,
  mediaAdapter,
  capabilities,
  context,
  slots,
  supportedTypes = ["social_post", "ad_creative", "email", "blog_post"],
  saving = false,
  onChangeDraft,
  onSave,
  onPublishNow,
  onCancel,
  className,
}: ContentComposerProps) {
  const kit = useDesignPilotKit();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState("");
  const [activePreviewPlatform, setActivePreviewPlatform] = React.useState<ChannelPlatform | "base">(
    draft.payload.type === "social_post" && draft.payload.channels[0]
      ? draft.payload.channels[0]
      : "base",
  );
  const [tiktokPrivacyOptions, setTiktokPrivacyOptions] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (draft.payload.type !== "social_post") return;
    if (
      activePreviewPlatform !== "base" &&
      !draft.payload.channels.includes(activePreviewPlatform)
    ) {
      setActivePreviewPlatform(draft.payload.channels[0] ?? "base");
    }
  }, [activePreviewPlatform, draft.payload]);

  React.useEffect(() => {
    if (
      draft.payload.type !== "social_post" ||
      !draft.payload.channels.includes("tiktok") ||
      !channelsAdapter?.loadTikTokPrivacyOptions
    ) {
      return;
    }
    const tiktokConn =
      channels.find(
        (c) =>
          c.platform === "tiktok" &&
          c.status === "connected" &&
          (!draft.channelSelections?.tiktok || c.id === draft.channelSelections.tiktok),
      ) ?? null;
    if (!tiktokConn) return;
    let active = true;
    void channelsAdapter
      .loadTikTokPrivacyOptions(tiktokConn.id)
      .then((opts) => {
        if (active) setTiktokPrivacyOptions(opts);
      })
      .catch(() => {
        if (active) setTiktokPrivacyOptions([]);
      });
    return () => {
      active = false;
    };
  }, [channels, channelsAdapter, draft.channelSelections, draft.payload]);

  const validation = React.useMemo(
    () =>
      validateContentDraft({
        type: draft.type,
        title: draft.title,
        payload: draft.payload,
        media: draft.media,
        channelSelections:
          draft.payload.type === "social_post"
            ? draft.payload.channelSelections ?? draft.channelSelections
            : undefined,
      }),
    [draft],
  );

  const selectedChannels =
    draft.payload.type === "social_post" ? draft.payload.channels : [];
  const activeSocialPlatform: ChannelPlatform | undefined =
    draft.payload.type === "social_post"
      ? activePreviewPlatform === "base"
        ? selectedChannels[0]
        : activePreviewPlatform
      : undefined;

  const matchedConnection = React.useMemo(() => {
    if (!activeSocialPlatform) return null;
    const explicitId =
      draft.payload.type === "social_post"
        ? draft.payload.channelSelections?.[activeSocialPlatform] ??
          draft.channelSelections?.[activeSocialPlatform]
        : undefined;
    if (explicitId) {
      return channels.find((c) => c.id === explicitId) ?? null;
    }
    return channels.find((c) => c.platform === activeSocialPlatform && c.status === "connected") ?? null;
  }, [activeSocialPlatform, channels, draft]);

  const statusMeta = editingItem ? getContentStatusMeta(editingItem.status) : null;
  const availableTypes = capabilities.multiFormat === false ? [draft.type] : supportedTypes;
  const isReadOnly =
    editingItem != null && !capabilities.update && editingItem.status !== "draft";

  function handleTypeSwitch(nextType: ContentType) {
    if (nextType === draft.type || editingItem) return;
    onChangeDraft((current) => ({
      ...current,
      type: nextType,
      payload: createEmptyPayload(nextType),
    }));
  }

  function toggleSocialPlatform(platform: ChannelPlatform) {
    onChangeDraft((current) => {
      if (current.payload.type !== "social_post") return current;
      const exists = current.payload.channels.includes(platform);
      const nextChannels = exists
        ? current.payload.channels.filter((p) => p !== platform)
        : [...current.payload.channels, platform];

      const nextSelections = { ...(current.payload.channelSelections ?? current.channelSelections ?? {}) };
      if (!exists && !nextSelections[platform]) {
        const connected = channels.find(
          (c) => c.platform === platform && c.status === "connected",
        );
        if (connected) {
          nextSelections[platform] = connected.id;
        }
      }
      if (exists) {
        delete nextSelections[platform];
      }

      return {
        ...current,
        channelSelections: nextSelections,
        payload: {
          ...current.payload,
          channels: nextChannels,
          channelSelections: nextSelections,
        },
      };
    });
  }

  function updateVariantText(platform: ChannelPlatform, content: string) {
    onChangeDraft((current) => {
      if (current.payload.type !== "social_post") return current;
      const existing = current.payload.variants.find((v) => v.platform === platform);
      const nextVariants: SocialPostVariant[] = existing
        ? current.payload.variants.map((v) =>
            v.platform === platform ? { ...v, content } : v,
          )
        : [
            ...current.payload.variants,
            { platform, content, status: "draft", aiGenerated: false },
          ];
      return {
        ...current,
        payload: {
          ...current.payload,
          variants: nextVariants,
        },
      };
    });
  }

  function attachAsset(asset: MediaAssetSummary) {
    const resolvedUrl = mediaAdapter?.mediaUrl?.(asset.id) || asset.previewUrl || asset.url;
    onChangeDraft((current) => {
      if (current.media.some((item) => item.assetId === asset.id)) return current;
      const nextMedia: ContentMediaAttachment[] = [
        ...current.media,
        {
          assetId: asset.id,
          kind: asset.kind,
          mimeType: asset.mimeType,
          fileName: asset.fileName ?? asset.displayName ?? null,
          url: asset.url ?? resolvedUrl ?? null,
          previewUrl: resolvedUrl ?? null,
          byteSize:
            typeof asset.byteSize === "number"
              ? asset.byteSize
              : asset.byteSize != null
                ? Number(asset.byteSize) || null
                : null,
          width: asset.width ?? null,
          height: asset.height ?? null,
          durationMs: asset.durationMs ?? null,
          sortOrder: current.media.length,
          altText: asset.defaultAltText ?? null,
          isCover: current.media.length === 0,
        },
      ];
      return { ...current, media: nextMedia };
    });
  }

  async function handleDirectUpload(files: File[]) {
    if (!files.length || !mediaAdapter?.upload) return;
    setUploading(true);
    setUploadError("");
    try {
      for (const file of files) {
        const asset = await mediaAdapter.upload(file);
        attachAsset(asset);
      }
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const slotDraftProps = {
    draft,
    context,
    onChangeDraft,
  };

  const slotItemProps = editingItem
    ? {
        item: editingItem,
        context,
      }
    : null;

  const activeVariant =
    draft.payload.type === "social_post" && activePreviewPlatform !== "base"
      ? draft.payload.variants.find((v) => v.platform === activePreviewPlatform)
      : undefined;

  const activeSocialText =
    draft.payload.type === "social_post"
      ? activePreviewPlatform === "base"
        ? draft.payload.caption
        : activeVariant?.content ?? draft.payload.caption
      : "";

  const activeCapabilities =
    activePreviewPlatform !== "base" ? getChannelCapabilities(activePreviewPlatform) : null;

  return (
    <div className={cn("space-y-5", className)}>
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            <PiArrowLeft className="size-4" />
            Back
          </Button>
          <div className="flex items-center gap-2">
            <ContentTypeIcon type={draft.type} className="size-4 text-primary" />
            <span className="text-sm font-semibold text-foreground">
              {editingItem ? "Edit content" : `New ${getContentTypeLabel(draft.type).toLowerCase()}`}
            </span>
          </div>
          {statusMeta ? (
            <Badge variant="outline" className={cn("gap-1 text-xs", statusMeta.className)}>
              {statusMeta.label}
            </Badge>
          ) : null}
          {!editingItem && availableTypes.length > 1 ? (
            <ContentSelect
              ariaLabel="Content format"
              size="sm"
              triggerClassName="h-8 w-40"
              value={draft.type}
              onValueChange={(value) => handleTypeSwitch(value as ContentType)}
              options={availableTypes.map((type) => ({
                value: type,
                label: getContentTypeLabel(type),
              }))}
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {validation.valid ? (
            <span className="inline-flex items-center gap-1 text-xs text-status-success">
              <PiCheckCircle className="size-4" />
              Ready
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-status-attention">
              <PiWarningCircle className="size-4" />
              {validation.issues.filter((i) => i.severity === "error").length} required
            </span>
          )}

          {!isReadOnly ? (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void onSave(draft, "save")}
            >
              {saving ? "Saving..." : editingItem ? "Save changes" : "Save draft"}
            </Button>
          ) : null}

          {!isReadOnly && capabilities.schedule !== false && draft.publishAt ? (
            <Button
              type="button"
              variant="secondary"
              disabled={saving || !validation.valid}
              onClick={() => void onSave(draft, "schedule")}
            >
              <PiCalendarBlank className="size-4" />
              Schedule
            </Button>
          ) : null}

          {capabilities.publish &&
          (onPublishNow || !editingItem) &&
          draft.type === "social_post" &&
          validation.readyToPublish ? (
            <Button
              type="button"
              disabled={saving}
              onClick={() => {
                if (editingItem && onPublishNow) {
                  void onPublishNow(editingItem.id, draft.payload.type === "social_post" ? draft.payload.channels : undefined);
                } else {
                  void onSave(draft, "publish");
                }
              }}
            >
              <PiPaperPlaneTilt className="size-4" />
              Publish now
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: Authoring Form */}
        <div className="space-y-5">
          {/* Core Identity & Campaign Slot */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <ContentLabel className="block space-y-1.5 text-xs font-medium text-foreground">
                <span>Title</span>
                <Input
                  value={draft.title}
                  disabled={isReadOnly}
                  placeholder="Campaign or post title"
                  onChange={(event) =>
                    onChangeDraft((current) => ({ ...current, title: event.target.value }))
                  }
                />
              </ContentLabel>

              {capabilities.schedule !== false ? (
                <ContentLabel className="block space-y-1.5 text-xs font-medium text-foreground">
                  <span>Publish schedule</span>
                  <Input
                    type="datetime-local"
                    disabled={isReadOnly}
                    value={formatContentDateInput(draft.publishAt)}
                    onChange={(event) =>
                      onChangeDraft((current) => ({
                        ...current,
                        publishAt: fromInputDateTime(event.target.value),
                      }))
                    }
                  />
                </ContentLabel>
              ) : (
                <ContentLabel className="block space-y-1.5 text-xs font-medium text-foreground">
                  <span>Due date</span>
                  <Input
                    type="datetime-local"
                    disabled={isReadOnly}
                    value={formatContentDateInput(draft.dueAt)}
                    onChange={(event) =>
                      onChangeDraft((current) => ({
                        ...current,
                        dueAt: fromInputDateTime(event.target.value),
                      }))
                    }
                  />
                </ContentLabel>
              )}
            </div>

            {slots?.campaignField ? slots.campaignField.render(slotDraftProps) : null}
          </section>

          {/* Format-Specific Fields */}
          {draft.payload.type === "social_post" ? (
            <>
              <section className="space-y-3 rounded-xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Channels</h3>
                    <p className="text-xs text-muted-foreground">
                      Select target platforms for this post.
                    </p>
                  </div>
                  {channelsAdapter?.beginConnect ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void channelsAdapter.beginConnect?.("instagram", draft)}
                    >
                      Manage connections
                    </Button>
                  ) : null}
                </div>

                {slots?.channelPicker ? (
                  slots.channelPicker.render(slotDraftProps)
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {CHANNEL_PLATFORMS.map((platform) => {
                        const active = selectedChannels.includes(platform);
                        const matched = channels.filter(
                          (c) => c.platform === platform && c.status === "connected",
                        );
                        const toggleClass = cn(
                          "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                        );
                        return (
                          <ContentButton
                            key={platform}
                            type="button"
                            variant={active ? "secondary" : "ghost"}
                            disabled={isReadOnly}
                            onClick={() => toggleSocialPlatform(platform)}
                            aria-pressed={active}
                            className={cn(toggleClass, "h-auto")}
                            legacyClassName={toggleClass}
                          >
                            <ChannelPlatformIcon platform={platform} className="size-3.5" />
                            <span>{getChannelLabel(platform)}</span>
                            {matched.length > 0 ? (
                              <span className="rounded-full bg-status-success-soft px-1.5 py-0.5 text-[10px] text-status-success">
                                {matched.length > 1
                                  ? `${matched.length} accounts`
                                  : matched[0]?.handle || "Connected"}
                              </span>
                            ) : null}
                          </ContentButton>
                        );
                      })}
                    </div>

                    {selectedChannels.some(
                      (platform) =>
                        channels.filter((c) => c.platform === platform && c.status === "connected")
                          .length > 1,
                    ) ? (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {selectedChannels.map((platform) => {
                          const matchingAccounts = channels.filter(
                            (c) => c.platform === platform && c.status === "connected",
                          );
                          if (matchingAccounts.length <= 1) return null;
                          const selectedAccountId =
                            (draft.payload.type === "social_post"
                              ? draft.payload.channelSelections?.[platform]
                              : undefined) ??
                            draft.channelSelections?.[platform] ??
                            matchingAccounts[0]?.id ??
                            "";
                          return (
                            <ContentLabel
                              key={`acct-${platform}`}
                              className="block space-y-1 text-xs font-medium text-foreground"
                            >
                              <span>{getChannelLabel(platform)} account</span>
                              <ContentSelect
                                ariaLabel={`${getChannelLabel(platform)} account`}
                                disabled={isReadOnly}
                                value={selectedAccountId}
                                onValueChange={(nextId) =>
                                  onChangeDraft((current) => {
                                    if (current.payload.type !== "social_post") return current;
                                    const nextSelections = {
                                      ...(current.payload.channelSelections ??
                                        current.channelSelections ??
                                        {}),
                                      [platform]: nextId,
                                    };
                                    return {
                                      ...current,
                                      channelSelections: nextSelections,
                                      payload: {
                                        ...current.payload,
                                        channelSelections: nextSelections,
                                      },
                                    };
                                  })
                                }
                                options={matchingAccounts.map((account) => ({
                                  value: account.id,
                                  label: account.displayName || account.handle || account.id,
                                }))}
                              />
                            </ContentLabel>
                          );
                        })}
                      </div>
                    ) : null}

                    {!isReadOnly &&
                    channelsAdapter?.beginConnect &&
                    selectedChannels.some(
                      (platform) =>
                        !channels.some(
                          (c) => c.platform === platform && c.status === "connected",
                        ),
                    ) ? (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
                        <span className="text-xs text-muted-foreground">
                          Connect missing accounts:
                        </span>
                        {selectedChannels
                          .filter(
                            (platform) =>
                              !channels.some(
                                (c) => c.platform === platform && c.status === "connected",
                              ),
                          )
                          .map((platform) => (
                            <Button
                              key={`connect-${platform}`}
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void channelsAdapter.beginConnect?.(platform, draft)}
                            >
                              Connect {getChannelLabel(platform)}
                            </Button>
                          ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </section>

              <section className="space-y-3 rounded-xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {kit ? (
                    <kit.SegmentedControl
                      label="Caption preview platform"
                      size="sm"
                      value={activePreviewPlatform}
                      onChange={(value) =>
                        setActivePreviewPlatform(value as ChannelPlatform | "base")
                      }
                      options={[
                        { value: "base", label: "Master caption" },
                        ...selectedChannels.map((platform) => {
                          const customized = Boolean(
                            draft.payload.type === "social_post" &&
                              draft.payload.variants
                                .find((v) => v.platform === platform)
                                ?.content?.trim(),
                          );
                          return {
                            value: platform,
                            label: (
                              <span className="inline-flex items-center gap-1.5">
                                <ChannelPlatformIcon platform={platform} className="size-3" />
                                {getChannelLabel(platform)}
                                {customized ? (
                                  <span className="size-1.5 rounded-full bg-current" />
                                ) : null}
                              </span>
                            ),
                          };
                        }),
                      ]}
                    />
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setActivePreviewPlatform("base")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-medium",
                          activePreviewPlatform === "base"
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Master caption
                      </button>
                      {selectedChannels.map((platform) => {
                        const customized = Boolean(
                          draft.payload.type === "social_post" &&
                            draft.payload.variants
                              .find((v) => v.platform === platform)
                              ?.content?.trim(),
                        );
                        return (
                          <button
                            key={platform}
                            type="button"
                            onClick={() => setActivePreviewPlatform(platform)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium",
                              activePreviewPlatform === platform
                                ? "bg-primary text-primary-foreground"
                                : "bg-muted text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <ChannelPlatformIcon platform={platform} className="size-3" />
                            {getChannelLabel(platform)}
                            {customized ? (
                              <span className="size-1.5 rounded-full bg-current" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {slots?.aiAssist ? (
                    <div className="flex items-center gap-1">
                      {slots.aiAssist.render({
                        draft,
                        platform: activeSocialPlatform,
                        onApplyText: (text, targetPlatform) => {
                          if (targetPlatform) {
                            updateVariantText(targetPlatform, text);
                          } else {
                            onChangeDraft((current) =>
                              current.payload.type === "social_post"
                                ? { ...current, payload: { ...current.payload, caption: text } }
                                : current,
                            );
                          }
                        },
                      })}
                    </div>
                  ) : null}
                </div>

                <Textarea
                  rows={6}
                  disabled={isReadOnly}
                  aria-label={
                    activePreviewPlatform === "base"
                      ? "Post caption"
                      : `${getChannelLabel(activePreviewPlatform)} caption override`
                  }
                  placeholder={
                    activePreviewPlatform === "base"
                      ? "Write the primary copy for your social post..."
                      : `Optional ${getChannelLabel(activePreviewPlatform)} override (leaves master caption if empty)...`
                  }
                  value={
                    activePreviewPlatform === "base"
                      ? draft.payload.caption
                      : activeVariant?.content ?? ""
                  }
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    if (activePreviewPlatform === "base") {
                      onChangeDraft((current) =>
                        current.payload.type === "social_post"
                          ? { ...current, payload: { ...current.payload, caption: nextValue } }
                          : current,
                      );
                    } else {
                      updateVariantText(activePreviewPlatform, nextValue);
                    }
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {activePreviewPlatform === "base"
                      ? "Master caption applies to all selected channels without an override."
                      : `Override applies only to ${getChannelLabel(activePreviewPlatform)}.`}
                  </span>
                  {activeCapabilities ? (
                    <span
                      className={cn(
                        activeSocialText.length > activeCapabilities.maxTextLength &&
                          "font-semibold text-destructive",
                      )}
                    >
                      {activeSocialText.length} /{" "}
                      {activeCapabilities.maxTextLength.toLocaleString()} chars
                    </span>
                  ) : (
                    <span>{draft.payload.caption.length} chars</span>
                  )}
                </div>

                <div className="grid gap-3 pt-2 sm:grid-cols-2">
                  <ContentLabel className="block space-y-1 text-xs font-medium">
                    <span>Link URL (optional)</span>
                    <Input
                      disabled={isReadOnly}
                      placeholder="https://example.com"
                      value={draft.payload.linkUrl ?? ""}
                      onChange={(event) =>
                        onChangeDraft((current) =>
                          current.payload.type === "social_post"
                            ? {
                                ...current,
                                payload: { ...current.payload, linkUrl: event.target.value },
                              }
                            : current,
                        )
                      }
                    />
                  </ContentLabel>
                  <ContentLabel className="block space-y-1 text-xs font-medium">
                    <span>First comment (optional)</span>
                    <Input
                      disabled={isReadOnly}
                      placeholder="Hashtags or follow-up link"
                      value={draft.payload.firstComment ?? ""}
                      onChange={(event) =>
                        onChangeDraft((current) =>
                          current.payload.type === "social_post"
                            ? {
                                ...current,
                                payload: { ...current.payload, firstComment: event.target.value },
                              }
                            : current,
                        )
                      }
                    />
                  </ContentLabel>
                </div>

                {selectedChannels.includes("instagram") ? (
                  <div className="rounded-lg border border-border bg-muted/30 p-3">
                    <ContentLabel className="block space-y-1 text-xs font-medium">
                      <span>Instagram image URL override (optional)</span>
                      <Input
                        disabled={isReadOnly}
                        placeholder="https://... (uses attached cover image by default)"
                        value={draft.payload.platformOptions?.instagramImageUrl ?? ""}
                        onChange={(event) =>
                          onChangeDraft((current) =>
                            current.payload.type === "social_post"
                              ? {
                                  ...current,
                                  payload: {
                                    ...current.payload,
                                    platformOptions: {
                                      ...current.payload.platformOptions,
                                      instagramImageUrl: event.target.value,
                                    },
                                  },
                                }
                              : current,
                          )
                        }
                      />
                    </ContentLabel>
                  </div>
                ) : null}

                {selectedChannels.includes("tiktok") ? (
                  <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-2">
                    <ContentLabel className="block space-y-1 text-xs font-medium">
                      <span>TikTok privacy</span>
                      <ContentSelect
                        ariaLabel="TikTok privacy"
                        disabled={isReadOnly}
                        value={draft.payload.platformOptions?.tiktokPrivacyLevel ?? "PUBLIC_TO_EVERYONE"}
                        onValueChange={(value) =>
                          onChangeDraft((current) =>
                            current.payload.type === "social_post"
                              ? {
                                  ...current,
                                  payload: {
                                    ...current.payload,
                                    platformOptions: {
                                      ...current.payload.platformOptions,
                                      tiktokPrivacyLevel: value as
                                        | "SELF_ONLY"
                                        | "PUBLIC_TO_EVERYONE"
                                        | "MUTUAL_FOLLOW_FRIENDS"
                                        | "FOLLOWER_OF_CREATOR",
                                    },
                                  },
                                }
                              : current,
                          )
                        }
                        options={(tiktokPrivacyOptions.length
                          ? tiktokPrivacyOptions
                          : [
                              "PUBLIC_TO_EVERYONE",
                              "MUTUAL_FOLLOW_FRIENDS",
                              "FOLLOWER_OF_CREATOR",
                              "SELF_ONLY",
                            ]
                        ).map((option) => ({
                          value: option,
                          label: option.replace(/_/g, " ").toLowerCase(),
                        }))}
                      />
                    </ContentLabel>
                    <ContentLabel className="block space-y-1 text-xs font-medium">
                      <span>TikTok media type</span>
                      <ContentSelect
                        ariaLabel="TikTok media type"
                        disabled={isReadOnly}
                        value={draft.payload.platformOptions?.tiktokMediaType ?? "VIDEO"}
                        onValueChange={(value) =>
                          onChangeDraft((current) =>
                            current.payload.type === "social_post"
                              ? {
                                  ...current,
                                  payload: {
                                    ...current.payload,
                                    platformOptions: {
                                      ...current.payload.platformOptions,
                                      tiktokMediaType: value as "VIDEO" | "PHOTO",
                                    },
                                  },
                                }
                              : current,
                          )
                        }
                        options={[
                          { value: "VIDEO", label: "Video" },
                          { value: "PHOTO", label: "Photo" },
                        ]}
                      />
                    </ContentLabel>
                    <ContentLabel className="block space-y-1 text-xs font-medium sm:col-span-2">
                      <span>TikTok media URL override (optional)</span>
                      <Input
                        disabled={isReadOnly}
                        placeholder="https://... (uses attached video/photo by default)"
                        value={draft.payload.platformOptions?.tiktokMediaUrl ?? ""}
                        onChange={(event) =>
                          onChangeDraft((current) =>
                            current.payload.type === "social_post"
                              ? {
                                  ...current,
                                  payload: {
                                    ...current.payload,
                                    platformOptions: {
                                      ...current.payload.platformOptions,
                                      tiktokMediaUrl: event.target.value,
                                    },
                                  },
                                }
                              : current,
                          )
                        }
                      />
                    </ContentLabel>
                    <ContentCheckbox
                      labelClassName="flex items-center gap-2 sm:col-span-2 text-xs text-foreground"
                      disabled={isReadOnly}
                      checked={Boolean(draft.payload.platformOptions?.tiktokConsent)}
                      onChange={(checked) =>
                        onChangeDraft((current) =>
                          current.payload.type === "social_post"
                            ? {
                                ...current,
                                payload: {
                                  ...current.payload,
                                  platformOptions: {
                                    ...current.payload.platformOptions,
                                    tiktokConsent: checked,
                                  },
                                },
                              }
                            : current,
                        )
                      }
                      label="Confirm direct publishing consent to TikTok"
                    />
                  </div>
                ) : null}
              </section>
            </>
          ) : null}

          {draft.payload.type === "ad_creative" ? (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Ad network</span>
                  <ContentSelect
                    ariaLabel="Ad network"
                    value={draft.payload.adPlatform}
                    onValueChange={(value) =>
                      onChangeDraft((current) =>
                        current.payload.type === "ad_creative"
                          ? {
                              ...current,
                              payload: {
                                ...current.payload,
                                adPlatform: value as "meta" | "linkedin" | "tiktok" | "google" | "other",
                              },
                            }
                          : current,
                      )
                    }
                    options={[
                      { value: "meta", label: "Meta Ads" },
                      { value: "linkedin", label: "LinkedIn Ads" },
                      { value: "tiktok", label: "TikTok Ads" },
                      { value: "google", label: "Google Ads" },
                      { value: "other", label: "Other" },
                    ]}
                  />
                </ContentLabel>

                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Creative format</span>
                  <ContentSelect
                    ariaLabel="Creative format"
                    value={draft.payload.format}
                    onValueChange={(value) =>
                      onChangeDraft((current) =>
                        current.payload.type === "ad_creative"
                          ? {
                              ...current,
                              payload: {
                                ...current.payload,
                                format: value as "single_image" | "video" | "carousel",
                              },
                            }
                          : current,
                      )
                    }
                    options={[
                      { value: "single_image", label: "Single image" },
                      { value: "video", label: "Video" },
                      { value: "carousel", label: "Carousel" },
                    ]}
                  />
                </ContentLabel>

                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Call to action</span>
                  <Input
                    value={draft.payload.callToAction ?? ""}
                    placeholder="Learn more"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "ad_creative"
                          ? {
                              ...current,
                              payload: { ...current.payload, callToAction: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>

              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Primary text</span>
                <Textarea
                  rows={4}
                  value={draft.payload.primaryText}
                  placeholder="Main hook shown above the media creative..."
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "ad_creative"
                        ? {
                            ...current,
                            payload: { ...current.payload, primaryText: event.target.value },
                          }
                        : current,
                    )
                  }
                />
              </ContentLabel>

              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Headline</span>
                  <Input
                    value={draft.payload.headline}
                    placeholder="Clear benefit-driven headline"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "ad_creative"
                          ? {
                              ...current,
                              payload: { ...current.payload, headline: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Destination URL</span>
                  <Input
                    value={draft.payload.destinationUrl ?? ""}
                    placeholder="https://example.com/landing"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "ad_creative"
                          ? {
                              ...current,
                              payload: { ...current.payload, destinationUrl: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>

              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Description</span>
                <Input
                  value={draft.payload.description ?? ""}
                  placeholder="Supporting description under headline"
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "ad_creative"
                        ? {
                            ...current,
                            payload: { ...current.payload, description: event.target.value },
                          }
                        : current,
                    )
                  }
                />
              </ContentLabel>
            </section>
          ) : null}

          {draft.payload.type === "email" ? (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Subject line</span>
                  <Input
                    value={draft.payload.subject}
                    placeholder="Subject line"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? { ...current, payload: { ...current.payload, subject: event.target.value } }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Preview text</span>
                  <Input
                    value={draft.payload.previewText ?? ""}
                    placeholder="Inbox snippet"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? {
                              ...current,
                              payload: { ...current.payload, previewText: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>From name</span>
                  <Input
                    value={draft.payload.fromName ?? ""}
                    placeholder="Sender name"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? { ...current, payload: { ...current.payload, fromName: event.target.value } }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Audience segment</span>
                  <Input
                    value={draft.payload.audienceSegment ?? ""}
                    placeholder="Newsletter subscribers"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? {
                              ...current,
                              payload: { ...current.payload, audienceSegment: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Body (Markdown)</span>
                <Textarea
                  rows={8}
                  value={draft.payload.bodyMarkdown}
                  placeholder="Write your email body..."
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "email"
                        ? {
                            ...current,
                            payload: { ...current.payload, bodyMarkdown: event.target.value },
                          }
                        : current,
                    )
                  }
                />
              </ContentLabel>
              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>CTA button label</span>
                  <Input
                    value={draft.payload.ctaLabel ?? ""}
                    placeholder="Read the guide"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? { ...current, payload: { ...current.payload, ctaLabel: event.target.value } }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>CTA URL</span>
                  <Input
                    value={draft.payload.ctaUrl ?? ""}
                    placeholder="https://example.com"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "email"
                          ? { ...current, payload: { ...current.payload, ctaUrl: event.target.value } }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>
            </section>
          ) : null}

          {draft.payload.type === "blog_post" ? (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Headline</span>
                  <Input
                    value={draft.payload.headline}
                    placeholder="Article headline"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "blog_post"
                          ? {
                              ...current,
                              payload: { ...current.payload, headline: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Slug</span>
                  <Input
                    value={draft.payload.slug ?? ""}
                    placeholder="spring-launch-notes"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "blog_post"
                          ? { ...current, payload: { ...current.payload, slug: event.target.value } }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Excerpt</span>
                <Textarea
                  rows={2}
                  value={draft.payload.excerpt ?? ""}
                  placeholder="Short summary for cards and social shares..."
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "blog_post"
                        ? { ...current, payload: { ...current.payload, excerpt: event.target.value } }
                        : current,
                    )
                  }
                />
              </ContentLabel>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Article body (Markdown)</span>
                <Textarea
                  rows={10}
                  value={draft.payload.bodyMarkdown}
                  placeholder="Write the full article in Markdown..."
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "blog_post"
                        ? {
                            ...current,
                            payload: { ...current.payload, bodyMarkdown: event.target.value },
                          }
                        : current,
                    )
                  }
                />
              </ContentLabel>
              <div className="grid gap-3 sm:grid-cols-2">
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>SEO title</span>
                  <Input
                    value={draft.payload.seoTitle ?? ""}
                    placeholder="Meta title"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "blog_post"
                          ? {
                              ...current,
                              payload: { ...current.payload, seoTitle: event.target.value },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
                <ContentLabel className="block space-y-1 text-xs font-medium">
                  <span>Tags</span>
                  <Input
                    value={(draft.payload.tags ?? []).join(", ")}
                    placeholder="product, launch"
                    onChange={(event) =>
                      onChangeDraft((current) =>
                        current.payload.type === "blog_post"
                          ? {
                              ...current,
                              payload: {
                                ...current.payload,
                                tags: event.target.value
                                  .split(",")
                                  .map((t) => t.trim())
                                  .filter(Boolean),
                              },
                            }
                          : current,
                      )
                    }
                  />
                </ContentLabel>
              </div>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>SEO description</span>
                <Textarea
                  rows={2}
                  value={draft.payload.seoDescription ?? ""}
                  placeholder="Search engine description"
                  onChange={(event) =>
                    onChangeDraft((current) =>
                      current.payload.type === "blog_post"
                        ? {
                            ...current,
                            payload: { ...current.payload, seoDescription: event.target.value },
                          }
                        : current,
                    )
                  }
                />
              </ContentLabel>
            </section>
          ) : null}

          {/* Media Section */}
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Media</h3>
                <p className="text-xs text-muted-foreground">
                  Drag attachments to set display order.
                </p>
              </div>
              {!isReadOnly && mediaAdapter ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setMediaPickerOpen(true)}
                  >
                    <PiPlus className="size-4" />
                    Choose from library
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <PiUploadSimple className="size-4" />
                    {uploading ? "Uploading..." : "Upload"}
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(event) =>
                      void handleDirectUpload(Array.from(event.target.files ?? []))
                    }
                  />
                </div>
              ) : null}
            </div>

            {uploadError ? (
              <p role="alert" className="text-xs text-destructive">
                {uploadError}
              </p>
            ) : null}

            {draft.media.length > 0 ? (
              <ComposerMediaGrid
                media={draft.media}
                resolveMediaUrl={(assetId, item) =>
                  mediaAdapter?.mediaUrl?.(assetId) || item?.previewUrl || item?.url || null
                }
                readOnly={isReadOnly}
                onMove={(draggedId, targetId, side) =>
                  onChangeDraft((current) => ({
                    ...current,
                    media: moveMediaAttachment(current.media, draggedId, targetId, side),
                  }))
                }
                onRemove={(assetId) =>
                  onChangeDraft((current) => ({
                    ...current,
                    media: current.media
                      .filter((item) => item.assetId !== assetId)
                      .map((item, idx) => ({ ...item, sortOrder: idx, isCover: idx === 0 })),
                  }))
                }
              />
            ) : (
              <div className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                No media attached.
              </div>
            )}
          </section>

          {slots?.composerExtras ? slots.composerExtras.render(slotDraftProps) : null}

          {validation.issues.length > 0 ? (
            <section
              aria-label="Validation checks"
              className="space-y-1.5 rounded-xl border border-border bg-card p-4"
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <PiSparkle className="size-3.5 text-primary" />
                Preflight checks
              </p>
              <ul className="space-y-1 text-xs">
                {validation.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${issue.platform ?? "global"}-${idx}`}
                    className={cn(
                      "flex items-center gap-1.5",
                      issue.severity === "error"
                        ? "text-destructive"
                        : "text-status-attention",
                    )}
                  >
                    <PiWarningCircle className="size-3.5 shrink-0" />
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {slotItemProps ? (
            <>
              {slots?.approvalBar ? slots.approvalBar.render(slotItemProps) : null}
              {slots?.publishPanel ? slots.publishPanel.render(slotItemProps) : null}
              {slots?.commentThread ? slots.commentThread.render(slotItemProps) : null}
              {slots?.versionHistory ? slots.versionHistory.render(slotItemProps) : null}
            </>
          ) : null}
        </div>

        {/* Right: Live Channel Preview */}
        <aside className="space-y-3 xl:sticky xl:top-6 xl:self-start">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Live preview</h3>
              {draft.payload.type === "social_post" && selectedChannels.length > 0 ? (
                kit ? (
                  <kit.SegmentedControl
                    label="Preview channel"
                    size="sm"
                    value={activeSocialPlatform ?? "base"}
                    onChange={(value) =>
                      setActivePreviewPlatform(value as ChannelPlatform | "base")
                    }
                    options={selectedChannels.map((platform) => ({
                      value: platform,
                      label: (
                        <span className="sr-only">{getChannelLabel(platform)}</span>
                      ),
                      ariaLabel: `Preview ${getChannelLabel(platform)}`,
                      icon: <ChannelPlatformIcon platform={platform} className="size-3" />,
                    }))}
                  />
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {selectedChannels.map((platform) => (
                      <button
                        key={platform}
                        type="button"
                        onClick={() => setActivePreviewPlatform(platform)}
                        aria-label={`Preview ${getChannelLabel(platform)}`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px]",
                          activeSocialPlatform === platform
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <ChannelPlatformIcon platform={platform} className="size-3" />
                      </button>
                    ))}
                  </div>
                )
              ) : null}
            </div>

            <ChannelPreview
              payload={draft.payload}
              media={draft.media}
              platform={activeSocialPlatform}
              connection={matchedConnection}
              resolveMediaUrl={(assetId, item) =>
                mediaAdapter?.mediaUrl?.(assetId) || item?.previewUrl || item?.url || null
              }
            />
          </div>
        </aside>
      </div>

      {mediaAdapter ? (
        <ContentMediaPicker
          open={mediaPickerOpen}
          onOpenChange={setMediaPickerOpen}
          mediaAdapter={mediaAdapter}
          selectedIds={draft.media.map((m) => m.assetId)}
          onSelect={attachAsset}
        />
      ) : null}
    </div>
  );
}
