"use client";

import * as React from "react";
import {
  PiDotsSixVertical,
  PiImage,
  PiPlay,
  PiUploadSimple,
  PiX,
} from "react-icons/pi";
import type {
  ContentMediaAttachment,
  MediaAssetSummary,
} from "@kasitek-labs/contracts/content";
import { Button } from "../button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Textarea } from "../textarea.js";
import { useDesignPilotKit } from "../pilot-kit.js";
import { cn } from "../utils.js";
import {
  ContentButton,
  ContentCheckbox,
  ContentLabel,
  ContentSearchField,
  ContentSelect,
} from "./content-controls.js";
import type { ContentStudioMediaAdapter } from "./content-types.js";

export type ComposerMediaGridProps = {
  media: ContentMediaAttachment[];
  resolveMediaUrl?: (assetId: string, item?: ContentMediaAttachment) => string | null;
  onMove: (assetId: string, targetId: string, side: "before" | "after") => void;
  onRemove: (assetId: string) => void;
  readOnly?: boolean;
};

export function ComposerMediaGrid({
  media,
  resolveMediaUrl,
  onMove,
  onRemove,
  readOnly = false,
}: ComposerMediaGridProps) {
  const kit = useDesignPilotKit();
  return (
    <ol aria-label="Media attachments" className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {media.map((item, index) => {
        const src = resolveMediaUrl?.(item.assetId, item) || item.previewUrl || item.url || null;
        const label = item.altText || item.fileName || (item.kind === "video" ? "Video" : "Image");
        return (
          <li
            key={item.assetId}
            draggable={!readOnly && media.length > 1}
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", item.assetId);
            }}
            onDragOver={(event) => {
              if (!readOnly && media.length > 1) event.preventDefault();
            }}
            onDrop={(event) => {
              if (readOnly) return;
              event.preventDefault();
              const draggedId = event.dataTransfer.getData("text/plain");
              if (draggedId && draggedId !== item.assetId) {
                onMove(draggedId, item.assetId, "before");
              }
            }}
            className="relative min-w-0"
          >
            <div className="relative aspect-[2/1] overflow-hidden rounded-lg border border-border bg-muted">
              {src ? (
                item.kind === "video" ? (
                  <video
                    src={src}
                    aria-label={label}
                    className="h-full w-full object-cover"
                    muted
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <img
                    src={src}
                    alt={label}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                )
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                  {label}
                </div>
              )}
              <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 text-[10px] font-medium">
                <span className="rounded bg-black/75 px-1.5 py-0.5 text-white">{index + 1}</span>
                {index === 0 && media.length > 1 ? (
                  <span className="rounded bg-primary px-1.5 py-0.5 text-primary-foreground">
                    Cover
                  </span>
                ) : null}
              </div>
              {!readOnly ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${label}`}
                  onClick={() => onRemove(item.assetId)}
                  className="absolute right-1 top-1 size-7 bg-black/70 text-white hover:bg-black hover:text-white"
                >
                  <PiX className="size-3.5" />
                </Button>
              ) : null}
              {!readOnly && media.length > 1 ? (
                <div className="absolute bottom-1 left-1 flex gap-1">
                  <ContentButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={index === 0}
                    aria-label={`Move ${label} earlier`}
                    onClick={() => onMove(item.assetId, media[index - 1]!.assetId, "before")}
                    className={cn(
                      "h-auto gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-white disabled:opacity-40",
                      kit && "bg-black/70 hover:bg-black/80",
                    )}
                    legacyClassName="inline-flex items-center gap-0.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white disabled:opacity-40"
                  >
                    <PiDotsSixVertical className="size-3" />
                    Earlier
                  </ContentButton>
                </div>
              ) : null}
              {item.kind === "video" ? (
                <span className="pointer-events-none absolute bottom-1 right-1 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] text-white">
                  <PiPlay className="size-3" />
                  Video
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export type ContentMediaPickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaAdapter: ContentStudioMediaAdapter;
  selectedIds?: string[];
  onSelect: (asset: MediaAssetSummary) => void;
  validateSelection?: (asset: MediaAssetSummary) => string | null;
};

export function ContentMediaPicker({
  open,
  onOpenChange,
  mediaAdapter,
  selectedIds = [],
  onSelect,
  validateSelection,
}: ContentMediaPickerProps) {
  const kit = useDesignPilotKit();
  const [items, setItems] = React.useState<MediaAssetSummary[]>([]);
  const [search, setSearch] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    void mediaAdapter
      .list({ search: search || undefined, kind: kind || undefined, archived: false })
      .then((page) => {
        if (active) setItems(page.items);
      })
      .catch((reason) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Failed to load media library.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, search, kind, mediaAdapter]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose media</DialogTitle>
          <DialogDescription>Select an asset from your library.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <ContentSearchField
            ariaLabel="Search media"
            placeholder="Search media"
            wrapperClassName="relative min-w-44 flex-1"
            value={search}
            onChange={setSearch}
          />
          <ContentSelect
            ariaLabel="Filter media type"
            triggerClassName="w-36"
            value={kind || "all"}
            onValueChange={(value) => setKind(value === "all" ? "" : value)}
            options={[
              { value: "all", label: "All files" },
              { value: "image", label: "Images" },
              { value: "video", label: "Videos" },
            ]}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((asset) => {
            const src = mediaAdapter.mediaUrl?.(asset.id) || asset.previewUrl || asset.url;
            const selected = selectedIds.includes(asset.id);
            const validationError = validateSelection?.(asset);
            return (
              <ContentButton
                key={asset.id}
                type="button"
                variant="ghost"
                onClick={() => {
                  if (validationError) {
                    setError(validationError);
                    return;
                  }
                  onSelect(asset);
                  onOpenChange(false);
                }}
                className={cn(
                  "h-auto w-full flex-col items-stretch justify-start whitespace-normal rounded-lg border p-2 text-left font-normal transition-colors hover:border-primary",
                  selected ? "border-primary bg-primary/5" : "border-border",
                  kit && "bg-transparent",
                )}
                legacyClassName={cn(
                  "rounded-lg border p-2 text-left transition-colors hover:border-primary",
                  selected ? "border-primary bg-primary/5" : "border-border",
                )}
              >
                <div className="aspect-square overflow-hidden rounded-md bg-muted">
                  {src ? (
                    asset.kind === "video" ? (
                      <video src={src} className="h-full w-full object-cover" muted preload="metadata" />
                    ) : (
                      <img
                        src={src}
                        alt={asset.defaultAltText || asset.displayName || asset.fileName || "Asset"}
                        className="h-full w-full object-cover"
                      />
                    )
                  ) : (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                      <PiImage className="size-6" />
                    </div>
                  )}
                </div>
                <p className="mt-2 truncate text-xs font-medium text-foreground">
                  {asset.displayName || asset.fileName || "Untitled"}
                </p>
              </ContentButton>
            );
          })}
        </div>
        {!loading && items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No media found.</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export type ContentMediaLibraryProps = {
  mediaAdapter: ContentStudioMediaAdapter;
  onUseAsset?: (asset: MediaAssetSummary) => void;
  className?: string;
};

export function ContentMediaLibrary({
  mediaAdapter,
  onUseAsset,
  className,
}: ContentMediaLibraryProps) {
  const kit = useDesignPilotKit();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [assets, setAssets] = React.useState<MediaAssetSummary[]>([]);
  const [selected, setSelected] = React.useState<MediaAssetSummary | null>(null);
  const [search, setSearch] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [archived, setArchived] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [name, setName] = React.useState("");
  const [altText, setAltText] = React.useState("");
  const [tags, setTags] = React.useState("");

  const load = React.useCallback(
    async (cursor?: string | null) => {
      setLoading(true);
      setError("");
      try {
        const result = await mediaAdapter.list({
          search: search || undefined,
          kind: kind || undefined,
          archived,
          cursor,
        });
        setAssets((current) => (cursor ? [...current, ...result.items] : result.items));
        setNextCursor(result.nextCursor ?? null);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Failed to load media.");
      } finally {
        setLoading(false);
      }
    },
    [archived, kind, mediaAdapter, search],
  );

  React.useEffect(() => {
    const timer = setTimeout(() => void load(null), 180);
    return () => clearTimeout(timer);
  }, [load]);

  function selectAsset(asset: MediaAssetSummary) {
    setSelected(asset);
    setName(asset.displayName || asset.fileName || "");
    setAltText(asset.defaultAltText || "");
    setTags(asset.tags.join(", "));
  }

  async function handleUpload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        await mediaAdapter.upload(file);
      }
      await load(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function saveMetadata(toggleArchive = false) {
    if (!selected || !mediaAdapter.update) return;
    setBusy(true);
    setError("");
    try {
      const updated = await mediaAdapter.update(selected.id, {
        ...(toggleArchive
          ? { archived: !selected.archivedAt }
          : {
              displayName: name,
              defaultAltText: altText,
              tags: tags
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean),
            }),
      });
      selectAsset(updated);
      await load(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]", className)}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <ContentSearchField
            ariaLabel="Search media library"
            placeholder="Search media..."
            wrapperClassName="relative min-w-48 flex-1"
            value={search}
            onChange={setSearch}
          />
          <ContentSelect
            ariaLabel="Media type"
            triggerClassName="w-32"
            value={kind || "all"}
            onValueChange={(value) => setKind(value === "all" ? "" : value)}
            options={[
              { value: "all", label: "All files" },
              { value: "image", label: "Images" },
              { value: "video", label: "Videos" },
            ]}
          />
          <ContentCheckbox
            label="Archived"
            labelClassName="flex items-center gap-1.5 text-sm text-muted-foreground"
            checked={archived}
            onChange={setArchived}
          />
          <Button type="button" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            <PiUploadSimple className="size-4" />
            {busy ? "Uploading..." : "Upload"}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*"
            className="hidden"
            onChange={(event) => void handleUpload(Array.from(event.target.files ?? []))}
          />
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {assets.map((asset) => {
            const src = mediaAdapter.mediaUrl?.(asset.id) || asset.previewUrl || asset.url;
            return (
              <ContentButton
                key={asset.id}
                type="button"
                variant="ghost"
                onClick={() => selectAsset(asset)}
                className={cn(
                  "h-auto w-full flex-col items-stretch justify-start whitespace-normal rounded-xl border p-2 text-left font-normal transition-colors hover:border-primary/60",
                  selected?.id === asset.id ? "border-primary bg-primary/5" : "border-border bg-card",
                  kit && "bg-transparent",
                )}
                legacyClassName={cn(
                  "rounded-xl border p-2 text-left transition-colors hover:border-primary/60",
                  selected?.id === asset.id ? "border-primary bg-primary/5" : "border-border bg-card",
                )}
              >
                <div className="aspect-square overflow-hidden rounded-lg bg-muted">
                  {src ? (
                    asset.kind === "video" ? (
                      <video src={src} className="h-full w-full object-cover" muted preload="metadata" />
                    ) : (
                      <img
                        src={src}
                        alt={asset.defaultAltText || asset.displayName || asset.fileName || "Media"}
                        className="h-full w-full object-cover"
                      />
                    )
                  ) : (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                      <PiImage className="size-7" />
                    </div>
                  )}
                </div>
                <p className="mt-2 truncate text-sm font-medium text-foreground">
                  {asset.displayName || asset.fileName || "Untitled media"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {asset.kind === "video" ? "Video" : "Image"}
                  {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}
                </p>
              </ContentButton>
            );
          })}
        </div>

        {!loading && assets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            No media assets yet.
          </div>
        ) : null}

        {nextCursor ? (
          <Button type="button" variant="outline" onClick={() => void load(nextCursor)}>
            Load more
          </Button>
        ) : null}
      </div>

      {selected ? (
        <aside className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Asset details</h3>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close asset details"
              onClick={() => setSelected(null)}
            >
              <PiX className="size-4" />
            </Button>
          </div>
          {(() => {
            const src =
              mediaAdapter.mediaUrl?.(selected.id) || selected.previewUrl || selected.url;
            return src ? (
              <div className="aspect-square overflow-hidden rounded-lg bg-muted">
                {selected.kind === "video" ? (
                  <video src={src} controls className="h-full w-full object-cover" />
                ) : (
                  <img
                    src={src}
                    alt={selected.defaultAltText || selected.fileName || "Selected media"}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
            ) : null;
          })()}
          <p className="text-xs text-muted-foreground">
            {selected.mimeType} · {(Number(selected.byteSize) / 1024 / 1024).toFixed(1)} MB
          </p>
          {mediaAdapter.update ? (
            <>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Name</span>
                <Input value={name} onChange={(event) => setName(event.target.value)} />
              </ContentLabel>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Alt text</span>
                <Textarea value={altText} onChange={(event) => setAltText(event.target.value)} />
              </ContentLabel>
              <ContentLabel className="block space-y-1 text-xs font-medium">
                <span>Tags</span>
                <Input
                  value={tags}
                  onChange={(event) => setTags(event.target.value)}
                  placeholder="tag-1, tag-2"
                />
              </ContentLabel>
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() => void saveMetadata(false)}
              >
                Save changes
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={() => void saveMetadata(true)}
              >
                {selected.archivedAt ? "Restore media" : "Archive media"}
              </Button>
            </>
          ) : null}
          {onUseAsset ? (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={Boolean(selected.archivedAt)}
              onClick={() => onUseAsset(selected)}
            >
              Use in draft
            </Button>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
