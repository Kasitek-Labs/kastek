"use client";

import * as React from "react";
import {
  PiCaretDown,
  PiCopy,
  PiDotsThree,
  PiFileText,
  PiGridFour,
  PiImage,
  PiListBullets,
  PiPaperPlaneTilt,
  PiTrash,
  PiX,
} from "react-icons/pi";
import {
  getChannelLabel,
  type ChannelConnectionSummary,
  type ContentItem,
} from "@kasitek-labs/contracts/content";
import { Badge } from "../badge.js";
import { Button } from "../button.js";
import { Card } from "../card.js";
import { Checkbox } from "../checkbox.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../dropdown-menu.js";
import { Skeleton } from "../skeleton.js";
import { cn } from "../utils.js";
import { ChannelPreview } from "./channel-preview.js";
import {
  ChannelPlatformIcon,
  ContentTypeIcon,
  formatContentDateTime,
  getContentStatusMeta,
  getContentTypeLabel,
  summarizeContentExcerpt,
} from "./content-icons.js";
import type { ContentStudioContext, ContentStudioSlots } from "./content-types.js";

export type ContentFeedListProps = {
  items: ContentItem[];
  channels: ChannelConnectionSummary[];
  selectedItem: ContentItem | null;
  context: ContentStudioContext;
  slots?: ContentStudioSlots;
  loading?: boolean;
  displayMode?: "table" | "cards";
  onDisplayModeChange?: (mode: "table" | "cards") => void;
  onSelectItem: (item: ContentItem | null) => void;
  onEditItem?: (item: ContentItem) => void;
  onDuplicateItem?: (item: ContentItem) => void;
  onDeleteItem?: (item: ContentItem) => void;
  onPublishItem?: (item: ContentItem) => void;
  onRepurposeItem?: (item: ContentItem) => void;
  resolveMediaUrl?: (assetId: string) => string | null;
  className?: string;
};

export function ContentFeedList({
  items,
  channels,
  selectedItem,
  context,
  slots,
  loading = false,
  displayMode = "table",
  onDisplayModeChange,
  onSelectItem,
  onEditItem,
  onDuplicateItem,
  onDeleteItem,
  onPublishItem,
  onRepurposeItem,
  resolveMediaUrl,
  className,
}: ContentFeedListProps) {
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [ascending, setAscending] = React.useState(false);
  const [previewPlatformIndex, setPreviewPlatformIndex] = React.useState(0);

  React.useEffect(() => {
    setPreviewPlatformIndex(0);
  }, [selectedItem?.id]);

  const sortedItems = React.useMemo(() => {
    return [...items].sort((left, right) => {
      const a = Date.parse(left.publishAt || left.dueAt || left.publishedAt || left.updatedAt);
      const b = Date.parse(right.publishAt || right.dueAt || right.publishedAt || right.updatedAt);
      return (a - b) * (ascending ? 1 : -1);
    });
  }, [ascending, items]);

  const allChecked =
    sortedItems.length > 0 && sortedItems.every((item) => selectedIds.has(item.id));

  function toggleRow(id: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const selectedPlatforms = selectedItem
    ? selectedItem.channels?.length
      ? selectedItem.channels
      : selectedItem.payload.type === "social_post"
        ? selectedItem.payload.channels ?? []
        : []
    : [];
  const previewPlatform = selectedPlatforms[previewPlatformIndex] ?? selectedPlatforms[0];
  const matchedConnection =
    previewPlatform
      ? channels.find((channel) => channel.platform === previewPlatform && channel.status === "connected") ?? null
      : null;

  return (
    <div
      className={cn(
        "grid gap-6",
        selectedItem ? "xl:grid-cols-[minmax(0,1fr)_380px]" : "grid-cols-1",
        className,
      )}
    >
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              {sortedItems.length} {sortedItems.length === 1 ? "item" : "items"}
            </span>
            {selectedIds.size > 0 ? (
              <span className="font-medium text-foreground">
                · {selectedIds.size} selected
              </span>
            ) : null}
          </div>
          {onDisplayModeChange ? (
            <div role="group" aria-label="List display mode" className="inline-flex rounded-md border border-border p-0.5">
              <Button
                type="button"
                variant={displayMode === "table" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Table view"
                aria-pressed={displayMode === "table"}
                onClick={() => onDisplayModeChange("table")}
              >
                <PiListBullets className="size-4" />
              </Button>
              <Button
                type="button"
                variant={displayMode === "cards" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Card feed view"
                aria-pressed={displayMode === "cards"}
                onClick={() => onDisplayModeChange("cards")}
              >
                <PiGridFour className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-16 w-full" />
            ))}
          </div>
        ) : sortedItems.length === 0 ? (
          slots?.empty ? (
            <>{slots.empty.render(context)}</>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-14 text-center">
              <PiFileText className="size-8 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium text-foreground">
                {context.capabilities.create ? "No content yet" : "No content available"}
              </p>
            </div>
          )
        ) : displayMode === "cards" ? (
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {sortedItems.map((item) => {
              const statusMeta = getContentStatusMeta(item.status);
              const StatusIcon = statusMeta.icon;
              const isSelected = selectedItem?.id === item.id;
              const firstMedia = item.media[0];
              const thumbSrc =
                firstMedia &&
                (resolveMediaUrl?.(firstMedia.assetId) || firstMedia.previewUrl || firstMedia.url);
              return (
                <Card
                  key={item.id}
                  data-selected={isSelected ? "true" : undefined}
                  className={cn(
                    "flex flex-col overflow-hidden transition-colors",
                    isSelected ? "border-primary ring-1 ring-primary" : "hover:border-foreground/25",
                  )}
                >
                  {thumbSrc && firstMedia?.kind === "image" ? (
                    <div className="h-36 overflow-hidden border-b border-border bg-muted">
                      <img
                        src={thumbSrc}
                        alt={firstMedia.altText || item.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectItem(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <ContentTypeIcon type={item.type} className="size-3.5" />
                          <span>{getContentTypeLabel(item.type)}</span>
                        </div>
                        <h3 className="mt-1 line-clamp-1 text-sm font-semibold text-foreground hover:underline">
                          {item.title || "Untitled content"}
                        </h3>
                      </button>
                      <Badge className={cn("shrink-0 text-[10px]", statusMeta.className)}>
                        <StatusIcon className="mr-1 size-3" />
                        {statusMeta.label}
                      </Badge>
                    </div>
                    <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                      {summarizeContentExcerpt(item)}
                    </p>
                    <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        {(item.channels?.length
                          ? item.channels
                          : item.payload.type === "social_post"
                            ? item.payload.channels ?? []
                            : []
                        ).map((platform) => (
                          <ChannelPlatformIcon key={platform} platform={platform} className="size-3.5" />
                        ))}
                        {item.campaignName ? (
                          <span className="max-w-28 truncate">{item.campaignName}</span>
                        ) : null}
                      </div>
                      <span>{formatContentDateTime(item.publishAt || item.dueAt || item.createdAt)}</span>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <Checkbox
                      aria-label="Select all content items"
                      checked={allChecked ? true : selectedIds.size > 0 ? "indeterminate" : false}
                      onCheckedChange={(checked) => {
                        const enable = checked === true;
                        setSelectedIds(
                          enable ? new Set(sortedItems.map((item) => item.id)) : new Set(),
                        );
                      }}
                    />
                  </th>
                  <th className="px-3 py-3 font-semibold">Content</th>
                  <th className="px-3 py-3 font-semibold">Format</th>
                  <th className="px-3 py-3 font-semibold">Channels</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => setAscending((value) => !value)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      Schedule / Date
                      <PiCaretDown
                        className={cn("size-3 transition-transform", ascending ? "rotate-180" : "")}
                      />
                    </button>
                  </th>
                  <th className="w-14 px-3 py-3 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sortedItems.map((item) => {
                  const statusMeta = getContentStatusMeta(item.status);
                  const StatusIcon = statusMeta.icon;
                  const isSelected = selectedItem?.id === item.id;
                  const dateValue = item.publishAt || item.dueAt || item.publishedAt || item.createdAt;
                  return (
                    <tr
                      key={item.id}
                      data-selected={isSelected ? "true" : undefined}
                      className={cn(
                        "transition-colors hover:bg-muted/30",
                        isSelected ? "bg-primary/5" : "",
                      )}
                    >
                      <td className="px-3 py-3">
                        <Checkbox
                          aria-label={`Select ${item.title || "content"}`}
                          checked={selectedIds.has(item.id)}
                          onCheckedChange={(checked) => toggleRow(item.id, checked === true)}
                        />
                      </td>
                      <td className="max-w-[320px] px-3 py-3">
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="flex min-w-0 items-center gap-3 text-left"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                            {item.media[0] ? (
                              <PiImage className="size-4" />
                            ) : (
                              <ContentTypeIcon type={item.type} className="size-4" />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-foreground">
                              {item.title || "Untitled content"}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {summarizeContentExcerpt(item)}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <ContentTypeIcon type={item.type} className="size-3.5" />
                          {getContentTypeLabel(item.type)}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {(() => {
                          const platforms = item.channels?.length
                            ? item.channels
                            : item.payload.type === "social_post"
                              ? item.payload.channels ?? []
                              : [];
                          return platforms.length ? (
                            <div className="flex items-center gap-1.5">
                              {platforms.map((platform) => (
                                <span key={platform} title={getChannelLabel(platform)}>
                                  <ChannelPlatformIcon platform={platform} className="size-4" />
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {item.channel || "—"}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge className={statusMeta.className}>
                          <StatusIcon className="mr-1 size-3" />
                          {statusMeta.label}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                        {formatContentDateTime(dateValue)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${item.title || "content"}`}
                            >
                              <PiDotsThree className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => onSelectItem(item)}>
                              Preview
                            </DropdownMenuItem>
                            {context.capabilities.update && onEditItem ? (
                              <DropdownMenuItem onSelect={() => onEditItem(item)}>
                                Edit
                              </DropdownMenuItem>
                            ) : null}
                            {context.capabilities.duplicate && onDuplicateItem ? (
                              <DropdownMenuItem onSelect={() => onDuplicateItem(item)}>
                                <PiCopy className="mr-2 size-3.5" />
                                Duplicate
                              </DropdownMenuItem>
                            ) : null}
                            {context.capabilities.repurpose && onRepurposeItem ? (
                              <DropdownMenuItem onSelect={() => onRepurposeItem(item)}>
                                Repurpose
                              </DropdownMenuItem>
                            ) : null}
                            {context.capabilities.publish && onPublishItem ? (
                              <DropdownMenuItem onSelect={() => onPublishItem(item)}>
                                <PiPaperPlaneTilt className="mr-2 size-3.5" />
                                Publish now
                              </DropdownMenuItem>
                            ) : null}
                            {context.capabilities.remove && onDeleteItem ? (
                              <DropdownMenuItem
                                className="text-destructive"
                                onSelect={() => onDeleteItem(item)}
                              >
                                <PiTrash className="mr-2 size-3.5" />
                                Delete
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedItem ? (
        <aside
          aria-label="Content preview"
          className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">
                {getContentTypeLabel(selectedItem.type)}
                {selectedItem.campaignName ? ` · ${selectedItem.campaignName}` : ""}
              </p>
              <h3 className="truncate text-base font-semibold text-foreground">
                {selectedItem.title || "Untitled content"}
              </h3>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close preview"
              onClick={() => onSelectItem(null)}
            >
              <PiX className="size-4" />
            </Button>
          </div>

          {selectedItem.type === "social_post" && selectedPlatforms.length > 1 ? (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Preview platform">
              {selectedPlatforms.map((platform, index) => (
                <Button
                  key={platform}
                  type="button"
                  size="sm"
                  variant={previewPlatform === platform ? "secondary" : "ghost"}
                  onClick={() => setPreviewPlatformIndex(index)}
                >
                  <ChannelPlatformIcon platform={platform} className="size-3.5" />
                  {getChannelLabel(platform)}
                </Button>
              ))}
            </div>
          ) : null}

          <ChannelPreview
            payload={selectedItem.payload}
            media={selectedItem.media}
            platform={previewPlatform}
            connection={matchedConnection}
            authorName={selectedItem.workspaceName || undefined}
            resolveMediaUrl={resolveMediaUrl}
          />

          <div className="flex flex-wrap gap-2">
            {context.capabilities.update && onEditItem ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => onEditItem(selectedItem)}
              >
                Edit
              </Button>
            ) : null}
            {context.capabilities.duplicate && onDuplicateItem ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onDuplicateItem(selectedItem)}
              >
                Duplicate
              </Button>
            ) : null}
            {context.capabilities.repurpose && onRepurposeItem ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onRepurposeItem(selectedItem)}
              >
                Repurpose
              </Button>
            ) : null}
          </div>

          {slots?.itemActions ? (
            <div>{slots.itemActions.render({ item: selectedItem, context })}</div>
          ) : null}
          {slots?.approvalBar ? (
            <div>{slots.approvalBar.render({ item: selectedItem, context })}</div>
          ) : null}
          {slots?.publishPanel ? (
            <div>{slots.publishPanel.render({ item: selectedItem, context })}</div>
          ) : null}
          {slots?.commentThread ? (
            <div>{slots.commentThread.render({ item: selectedItem, context })}</div>
          ) : null}
          {slots?.versionHistory ? (
            <div>{slots.versionHistory.render({ item: selectedItem, context })}</div>
          ) : null}
          {slots?.detailAside ? (
            <div>{slots.detailAside.render({ item: selectedItem, context })}</div>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
