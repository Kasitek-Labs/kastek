"use client";

import * as React from "react";
import {
  PiCalendarBlank,
  PiFileText,
  PiImages,
  PiListBullets,
  PiMagnifyingGlass,
  PiPlus,
} from "react-icons/pi";
import {
  CHANNEL_PLATFORMS,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  createEmptyPayload,
  getChannelLabel,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ContentDraft,
  type ContentItem,
  type ContentStatus,
  type ContentType,
  type MediaAssetSummary,
} from "@kasitek-labs/contracts/content";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../alert-dialog.js";
import { Button } from "../button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { cn } from "../utils.js";
import { ContentCalendar } from "./content-calendar.js";
import { ContentComposer } from "./content-composer.js";
import { ContentFeedList } from "./content-feed-list.js";
import { getContentStatusMeta, getContentTypeLabel } from "./content-icons.js";
import { ContentMediaLibrary } from "./content-media-library.js";
import { ContentTemplateLibrary } from "./content-template-library.js";
import type {
  ContentStudioAdapter,
  ContentStudioContext,
  ContentStudioFilters,
  ContentStudioSection,
  DomainStudioQuery,
  DomainStudioView,
} from "./content-types.js";

export type ContentStudioProps = {
  adapter: ContentStudioAdapter;
  initialSection?: ContentStudioSection;
  initialView?: DomainStudioView;
  initialQuery?: DomainStudioQuery<ContentStudioFilters>;
  headingLevel?: "h1" | "h2";
  initialEditId?: string | null;
  initialNewDraft?: Partial<ContentDraft> | null;
  initialTemplateId?: string | null;
  initialCreateTemplateDraft?: {
    name?: string;
    category?: string | null;
    content?: string;
    channels?: ChannelPlatform[];
  } | null;
  onDraftOpened?: () => void;
  onError?: (error: unknown) => void;
  className?: string;
};

function draftFromItem(item: ContentItem): ContentDraft {
  return {
    type: item.type,
    title: item.title,
    channels: item.channels ?? [],
    campaignId: item.campaignId ?? null,
    contentGroupId: item.contentGroupId ?? null,
    status: item.status,
    publishAt: item.publishAt ?? null,
    dueAt: item.dueAt ?? null,
    timezone: item.timezone ?? null,
    prompt: item.prompt ?? null,
    payload: item.payload,
    media: item.media,
    channelSelections:
      item.payload.type === "social_post" ? item.payload.channelSelections : undefined,
    metadata: item.metadata ?? null,
  };
}

function emptyDraft(
  type: ContentType,
  timezone?: string,
  publishAt?: string | null,
): ContentDraft {
  return {
    type,
    title: "",
    status: "draft",
    channels: [],
    publishAt: publishAt ?? null,
    dueAt: null,
    timezone: timezone ?? null,
    payload: createEmptyPayload(type),
    media: [],
  };
}

export function ContentStudio({
  adapter,
  initialSection,
  initialView,
  initialQuery,
  headingLevel = "h2",
  initialEditId = null,
  initialNewDraft = null,
  initialTemplateId = null,
  initialCreateTemplateDraft = null,
  onDraftOpened,
  onError,
  className,
}: ContentStudioProps) {
  const defaultSections = React.useMemo<ContentStudioSection[]>(() => {
    if (adapter.config.sections?.length) return [...adapter.config.sections];
    const base: ContentStudioSection[] = ["content", "calendar"];
    if (adapter.capabilities.mediaLibrary && adapter.media) base.push("media");
    if (adapter.capabilities.templates && adapter.templates) base.push("templates");
    return base;
  }, [adapter]);

  const [section, setSection] = React.useState<ContentStudioSection>(
    initialSection ?? adapter.config.defaultSection ?? defaultSections[0] ?? "content",
  );
  const [view, setView] = React.useState<DomainStudioView>(
    initialView ?? adapter.config.defaultView ?? adapter.config.views[0] ?? "list",
  );
  const [feedDisplayMode, setFeedDisplayMode] = React.useState<"table" | "cards">("table");
  const [query, setQuery] = React.useState<DomainStudioQuery<ContentStudioFilters>>(
    initialQuery ?? { search: "", filters: { type: "all", status: "all", platform: "all" } },
  );

  const [items, setItems] = React.useState<ContentItem[]>([]);
  const [channels, setChannels] = React.useState<ChannelConnectionSummary[]>([]);
  const [selectedItem, setSelectedItem] = React.useState<ContentItem | null>(null);
  const [editingItem, setEditingItem] = React.useState<ContentItem | null>(null);
  const [editingDraft, setEditingDraft] = React.useState<ContentDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<ContentItem | null>(null);
  const [deleteFromPlatforms, setDeleteFromPlatforms] = React.useState(false);
  const [repurposeTarget, setRepurposeTarget] = React.useState<ContentItem | null>(null);
  const [repurposeType, setRepurposeType] = React.useState<ContentType>("social_post");
  const [repurposePlatform, setRepurposePlatform] = React.useState<ChannelPlatform | "same">("same");
  const [repurposePending, setRepurposePending] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");
  const openedDeepLinkRef = React.useRef<string | null>(null);

  const supportedTypes = React.useMemo<readonly ContentType[]>(
    () =>
      adapter.capabilities.supportedTypes?.length
        ? adapter.capabilities.supportedTypes
        : CONTENT_TYPES,
    [adapter.capabilities.supportedTypes],
  );

  const reportError = React.useCallback(
    (reason: unknown, fallback = "Something went wrong.") => {
      setErrorMessage(reason instanceof Error ? reason.message : fallback);
      onError?.(reason);
    },
    [onError],
  );

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [page, channelList] = await Promise.all([
        adapter.list(query),
        adapter.channels ? adapter.channels.list() : Promise.resolve([]),
      ]);
      setItems(page.items);
      setChannels(channelList);
      setSelectedItem((current) =>
        current ? page.items.find((item) => item.id === current.id) ?? null : null,
      );
    } catch (reason) {
      reportError(reason, "Failed to load content.");
    } finally {
      setLoading(false);
    }
  }, [adapter, query, reportError]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  React.useEffect(() => {
    if (loading) return;
    if (initialEditId) {
      const token = `edit:${initialEditId}`;
      if (openedDeepLinkRef.current === token) return;
      const found = items.find((item) => item.id === initialEditId);
      if (found) {
        openedDeepLinkRef.current = token;
        setEditingItem(found);
        setEditingDraft(draftFromItem(found));
        onDraftOpened?.();
        return;
      }
      if (adapter.get) {
        openedDeepLinkRef.current = token;
        void adapter
          .get(initialEditId)
          .then((fetched) => {
            setEditingItem(fetched);
            setEditingDraft(draftFromItem(fetched));
            onDraftOpened?.();
          })
          .catch((reason) => reportError(reason, "Could not load content item."));
      }
      return;
    }

    if (initialNewDraft) {
      const token = `new:${JSON.stringify(initialNewDraft)}`;
      if (openedDeepLinkRef.current === token) return;
      openedDeepLinkRef.current = token;
      const initialType =
        initialNewDraft.type ?? supportedTypes[0] ?? "social_post";
      const base = emptyDraft(
        initialType,
        adapter.config.timezone,
        initialNewDraft.publishAt ?? null,
      );
      setEditingItem(null);
      setEditingDraft({
        ...base,
        ...initialNewDraft,
        type: initialType,
        payload: initialNewDraft.payload ?? base.payload,
        media: initialNewDraft.media ?? base.media,
      });
      onDraftOpened?.();
    }
  }, [
    adapter,
    initialEditId,
    initialNewDraft,
    items,
    loading,
    onDraftOpened,
    reportError,
    supportedTypes,
  ]);

  const context: ContentStudioContext = React.useMemo(
    () => ({
      section,
      view,
      query,
      selected: selectedItem,
      draft: editingDraft,
      capabilities: adapter.capabilities,
      channels,
    }),
    [adapter.capabilities, channels, editingDraft, query, section, selectedItem, view],
  );

  function openNewComposer(options?: { type?: ContentType; publishAt?: string | null; asset?: MediaAssetSummary }) {
    const initialType = options?.type ?? supportedTypes[0] ?? "social_post";
    const base = emptyDraft(initialType, adapter.config.timezone, options?.publishAt);
    if (options?.asset) {
      const asset = options.asset;
      const url = adapter.media?.mediaUrl?.(asset.id) || asset.previewUrl || asset.url || null;
      base.media = [
        {
          assetId: asset.id,
          kind: asset.kind,
          mimeType: asset.mimeType,
          fileName: asset.fileName ?? asset.displayName ?? null,
          url,
          previewUrl: url,
          byteSize:
            typeof asset.byteSize === "number"
              ? asset.byteSize
              : asset.byteSize != null
                ? Number(asset.byteSize) || null
                : null,
          width: asset.width ?? null,
          height: asset.height ?? null,
          durationMs: asset.durationMs ?? null,
          sortOrder: 0,
          altText: asset.defaultAltText ?? null,
          isCover: true,
        },
      ];
    }
    setEditingItem(null);
    setEditingDraft(base);
  }

  function openEditComposer(item: ContentItem) {
    setEditingItem(item);
    setEditingDraft(draftFromItem(item));
  }

  async function handleSaveDraft(
    draft: ContentDraft,
    intent: "save" | "schedule" | "publish",
  ) {
    setSaving(true);
    setErrorMessage("");
    try {
      const normalizedDraft: ContentDraft = {
        ...draft,
        status:
          intent === "schedule" && draft.publishAt
            ? "scheduled"
            : draft.status ?? "draft",
      };

      const saved = editingItem
        ? adapter.update
          ? await adapter.update(editingItem.id, normalizedDraft)
          : editingItem
        : adapter.create
          ? await adapter.create(normalizedDraft)
          : null;

      if (saved) {
        setEditingItem(saved);
      }

      if (saved && intent === "publish" && adapter.publishNow) {
        await adapter.publishNow(
          saved.id,
          normalizedDraft.payload.type === "social_post"
            ? normalizedDraft.payload.channels
            : undefined,
        );
      }

      setEditingItem(null);
      setEditingDraft(null);
      if (saved) setSelectedItem(saved);
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to save content.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || !adapter.remove) return;
    const id = deleteTarget.id;
    const removeFromPlatforms = deleteFromPlatforms;
    setDeleteTarget(null);
    setDeleteFromPlatforms(false);
    try {
      await adapter.remove(id, removeFromPlatforms ? { deleteFromPlatforms: true } : undefined);
      if (selectedItem?.id === id) setSelectedItem(null);
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to delete content.");
    }
  }

  async function handleReschedule(id: string, nextIso: string) {
    try {
      if (adapter.reschedule) {
        await adapter.reschedule(id, nextIso);
      } else if (adapter.move) {
        await adapter.move({ id, from: "", to: nextIso });
      }
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to reschedule content.");
    }
  }

  async function handleDuplicate(item: ContentItem) {
    if (!adapter.duplicate) return;
    try {
      const copy = await adapter.duplicate(item.id);
      setSelectedItem(copy);
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to duplicate content.");
    }
  }

  function openRepurpose(item: ContentItem) {
    if (!adapter.repurpose) return;
    const supported = adapter.capabilities.supportedTypes ?? CONTENT_TYPES;
    setRepurposeTarget(item);
    setRepurposeType(supported.includes("social_post") ? "social_post" : supported[0] ?? item.type);
    setRepurposePlatform(item.channels[0] ?? "same");
  }

  async function handleRepurpose() {
    if (!repurposeTarget || !adapter.repurpose) return;
    setRepurposePending(true);
    try {
      const created = await adapter.repurpose(repurposeTarget.id, [
        {
          type: repurposeType,
          platform:
            repurposeType === "social_post" && repurposePlatform !== "same"
              ? repurposePlatform
              : undefined,
        },
      ]);
      setSelectedItem(created[0] ?? null);
      setRepurposeTarget(null);
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to repurpose content.");
    } finally {
      setRepurposePending(false);
    }
  }

  async function handlePublishItem(item: ContentItem) {
    if (!adapter.publishNow) return;
    try {
      const updated = await adapter.publishNow(
        item.id,
        item.payload.type === "social_post" ? item.payload.channels : undefined,
      );
      setSelectedItem(updated);
      await refresh();
    } catch (reason) {
      reportError(reason, "Failed to publish content.");
    }
  }

  if (editingDraft) {
    return (
      <ContentComposer
        draft={editingDraft}
        editingItem={editingItem}
        channels={channels}
        channelsAdapter={adapter.channels}
        mediaAdapter={adapter.media}
        capabilities={adapter.capabilities}
        context={context}
        slots={adapter.slots}
        supportedTypes={supportedTypes}
        saving={saving}
        onChangeDraft={(updater) =>
          setEditingDraft((current) => (current ? updater(current) : current))
        }
        onSave={handleSaveDraft}
        onPublishNow={
          adapter.publishNow
            ? async (id, platforms) => {
                const updated = await adapter.publishNow!(id, platforms);
                setEditingItem(updated);
                setEditingDraft(draftFromItem(updated));
                await refresh();
              }
            : undefined
        }
        onCancel={() => {
          setEditingItem(null);
          setEditingDraft(null);
        }}
        className={className}
      />
    );
  }

  const sectionLabel = (key: ContentStudioSection) => {
    switch (key) {
      case "content":
        return { label: "Content", icon: PiListBullets };
      case "calendar":
        return { label: "Calendar", icon: PiCalendarBlank };
      case "media":
        return { label: "Media", icon: PiImages };
      case "templates":
        return { label: "Templates", icon: PiFileText };
    }
  };

  const HeadingTag = headingLevel === "h1" ? "h1" : "h2";

  return (
    <div className={cn("space-y-5", className)}>
      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <HeadingTag className="text-xl font-semibold tracking-tight text-foreground">
            {adapter.config.title}
          </HeadingTag>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {adapter.slots?.headerActions
            ? adapter.slots.headerActions.render({ section, query })
            : null}
          {adapter.capabilities.create ? (
            <Button type="button" onClick={() => openNewComposer()}>
              <PiPlus className="size-4" />
              {adapter.config.labels?.create ?? "New content"}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        {adapter.renderSectionNav ? (
          adapter.renderSectionNav(section)
        ) : (
          <nav aria-label="Content studio sections" className="flex flex-wrap gap-1.5">
            {defaultSections.map((key) => {
              const meta = sectionLabel(key);
              const Icon = meta.icon;
              const active = section === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setSection(key);
                    if (key === "calendar") setView("calendar");
                    if (key === "content" && view === "calendar") setView("list");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  {meta.label}
                </button>
              );
            })}
          </nav>
        )}

        {adapter.slots?.toolbar ? adapter.slots.toolbar.render(context) : null}
      </div>

      {/* Filters (Content & Calendar sections) */}
      {(section === "content" || section === "calendar") ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <PiMagnifyingGlass className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="Search content"
              placeholder={adapter.config.labels?.searchPlaceholder ?? "Search content..."}
              className="pl-9"
              value={query.search ?? ""}
              onChange={(event) =>
                setQuery((current) => ({ ...current, search: event.target.value }))
              }
            />
          </div>

          {supportedTypes.length > 1 ? (
            <Select
              value={(query.filters?.type as string) || "all"}
              onValueChange={(value) =>
                setQuery((current) => ({
                  ...current,
                  filters: {
                    ...current.filters,
                    type: value as ContentType | "all",
                  },
                }))
              }
            >
              <SelectTrigger aria-label="Filter content format" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All formats</SelectItem>
                {supportedTypes.map((type) => (
                  <SelectItem key={type} value={type}>
                    {getContentTypeLabel(type)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Select
            value={(query.filters?.status as string) || "all"}
            onValueChange={(value) =>
              setQuery((current) => ({
                ...current,
                filters: {
                  ...current.filters,
                  status: value as ContentStatus | "all",
                },
              }))
            }
          >
            <SelectTrigger aria-label="Filter status" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {CONTENT_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {getContentStatusMeta(status).label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={(query.filters?.platform as string) || "all"}
            onValueChange={(value) =>
              setQuery((current) => ({
                ...current,
                filters: {
                  ...current.filters,
                  platform: value as ChannelPlatform | "all",
                },
              }))
            }
          >
            <SelectTrigger aria-label="Filter platform" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All platforms</SelectItem>
              {CHANNEL_PLATFORMS.map((platform) => (
                <SelectItem key={platform} value={platform}>
                  {getChannelLabel(platform)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-status-danger-soft px-4 py-3 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      {/* Section Workspace */}
      {section === "content" ? (
        items.length === 0 && !loading && adapter.slots?.empty ? (
          adapter.slots.empty.render(context)
        ) : (
          <ContentFeedList
            items={items}
            channels={channels}
            selectedItem={selectedItem}
            context={context}
            slots={adapter.slots}
            loading={loading}
            displayMode={feedDisplayMode}
            onDisplayModeChange={setFeedDisplayMode}
            onSelectItem={setSelectedItem}
            onEditItem={openEditComposer}
            onDuplicateItem={adapter.duplicate ? (item) => void handleDuplicate(item) : undefined}
            onDeleteItem={adapter.remove ? (item) => setDeleteTarget(item) : undefined}
            onPublishItem={adapter.publishNow ? (item) => void handlePublishItem(item) : undefined}
            onRepurposeItem={adapter.repurpose ? openRepurpose : undefined}
            resolveMediaUrl={adapter.media?.mediaUrl}
          />
        )
      ) : null}

      {section === "calendar" ? (
        <ContentCalendar
          items={items}
          loading={loading}
          weekStartsMonday={adapter.config.weekStartsMonday ?? true}
          canCreate={adapter.capabilities.create}
          canReschedule={
            adapter.capabilities.reschedule ?? Boolean(adapter.reschedule || adapter.move)
          }
          onSelectItem={(item) => openEditComposer(item)}
          onCreateForDate={(date) => {
            const target = new Date(date);
            target.setHours(9, 0, 0, 0);
            openNewComposer({ publishAt: target.toISOString() });
          }}
          onReschedule={handleReschedule}
        />
      ) : null}

      {section === "media" && adapter.media ? (
        <ContentMediaLibrary
          mediaAdapter={adapter.media}
          onUseAsset={
            adapter.capabilities.create
              ? (asset) => openNewComposer({ asset })
              : undefined
          }
        />
      ) : null}

      {section === "templates" && adapter.templates ? (
        <ContentTemplateLibrary
          templatesAdapter={adapter.templates}
          initialTemplateId={initialTemplateId}
          initialCreateDraft={initialCreateTemplateDraft}
          onInstantiated={(item) => {
            void refresh();
            openEditComposer(item);
          }}
        />
      ) : null}

      <Dialog
        open={Boolean(repurposeTarget)}
        onOpenChange={(open) => {
          if (!open) setRepurposeTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Repurpose content</DialogTitle>
            <DialogDescription>
              Create a linked draft from "{repurposeTarget?.title || "Untitled content"}".
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <label className="block space-y-2 text-sm">
              <span className="font-medium">Format</span>
              <Select
                value={repurposeType}
                onValueChange={(value) => setRepurposeType(value as ContentType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(adapter.capabilities.supportedTypes ?? CONTENT_TYPES).map((type) => (
                    <SelectItem key={type} value={type}>
                      {getContentTypeLabel(type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {repurposeType === "social_post" ? (
              <label className="block space-y-2 text-sm">
                <span className="font-medium">Channel</span>
                <Select
                  value={repurposePlatform}
                  onValueChange={(value) => setRepurposePlatform(value as ChannelPlatform | "same")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="same">Keep current channel</SelectItem>
                    {CHANNEL_PLATFORMS.map((platform) => (
                      <SelectItem key={platform} value={platform}>
                        {getChannelLabel(platform)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRepurposeTarget(null)}>
              Cancel
            </Button>
            <Button type="button" loading={repurposePending} onClick={() => void handleRepurpose()}>
              Create draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation modal (never window.confirm) */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteFromPlatforms(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete content?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes "{deleteTarget?.title || "Untitled content"}" from the content studio.
            </AlertDialogDescription>
            {deleteTarget?.publishJobs?.some(
              (job) => job.status === "published" && Boolean(job.externalPostId),
            ) ? (
              <label className="mt-2 flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={deleteFromPlatforms}
                  onChange={(event) => setDeleteFromPlatforms(event.target.checked)}
                />
                Also delete from connected social platforms (where supported)
              </label>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmDelete()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
