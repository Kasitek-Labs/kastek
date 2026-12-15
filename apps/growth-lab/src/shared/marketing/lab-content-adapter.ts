import type {
  ChannelConnectionSummary,
  ChannelPlatform,
  ContentDraft,
  ContentItem,
  ContentPayload,
  ContentStatus,
  ContentTemplateSummary,
  ContentType,
  MediaAssetSummary,
} from "@kasitek-labs/contracts/content";
import type { ContentStudioAdapter } from "@kasitek-labs/ui/content";

import { dateKeyOf, timeOf } from "@/shared/calendar/calendar-utils";

import { useMarketingStore } from "./marketing-store";
import type {
  ChannelFormat,
  DeliverableStatus,
  MarketingDeliverable,
  PublicationDestination,
} from "./marketing-types";
import type { GrowthTemplate } from "@/products/growth/data/growth-data";

/**
 * Lab adapter for the shared Content Studio (Plan 02 whole-frontend
 * extraction). The Lab renders the exact @kasitek-labs/ui/content studio
 * that production uses; only this adapter differs — it reads/writes the
 * Lab marketing store (browser simulation) instead of the product APIs.
 * Lab-only concepts (editorial series, review queue, commitments,
 * publish simulation) stay in Lab views around the studio.
 */

const PLATFORMS: ChannelPlatform[] = [
  "facebook",
  "instagram",
  "threads",
  "tiktok",
  "bluesky",
  "linkedin",
  "x",
];

function platformOf(value: string | undefined | null): ChannelPlatform | undefined {
  if (!value) return undefined;
  const v = value.toLowerCase();
  if (v.includes("instagram")) return "instagram";
  if (v.includes("facebook")) return "facebook";
  if (v.includes("linkedin")) return "linkedin";
  if (v.includes("tiktok")) return "tiktok";
  if (v.includes("threads")) return "threads";
  if (v.includes("bluesky")) return "bluesky";
  if (v === "x" || v.includes("twitter")) return "x";
  return undefined;
}

function typeOf(format: ChannelFormat): ContentType {
  switch (format) {
    case "ad":
      return "ad_creative";
    case "email":
      return "email";
    case "blog":
    case "landing_page":
      return "blog_post";
    default:
      return "social_post";
  }
}

function formatOf(type: ContentType): ChannelFormat {
  switch (type) {
    case "ad_creative":
      return "ad";
    case "email":
      return "email";
    case "blog_post":
      return "blog";
    default:
      return "social";
  }
}

function statusOf(status: DeliverableStatus, agencyScope: boolean): ContentStatus {
  switch (status) {
    case "needs_review":
      return agencyScope ? "client_review" : "internal_review";
    case "changes_requested":
      return "changes_requested";
    case "approved":
    case "preloaded":
      return "approved";
    case "scheduled":
      return "scheduled";
    case "live":
    case "published":
      return "published";
    default:
      return "draft";
  }
}

function labStatusOf(status: ContentStatus): DeliverableStatus {
  switch (status) {
    case "internal_review":
    case "client_review":
    case "failed":
      return "needs_review";
    case "changes_requested":
      return "changes_requested";
    case "approved":
      return "approved";
    case "scheduled":
    case "processing":
      return "scheduled";
    case "published":
      return "published";
    default:
      return "draft";
  }
}

function publishAtOf(d: MarketingDeliverable): string | null {
  if (!d.scheduledDate) return null;
  return `${d.scheduledDate}T${d.scheduledTime || "09:00"}:00+02:00`;
}

export function useLabContentAdapter(): ContentStudioAdapter {
  const store = useMarketingStore();
  const state = store.state;
  const agencyScope = store.scopeKey.includes("agency:");

  function toItem(d: MarketingDeliverable): ContentItem {
    const type = typeOf(d.format);
    const channels = (d.destinations ?? [])
      .map((dest) => platformOf(dest.provider) ?? platformOf(dest.label))
      .filter((p): p is ChannelPlatform => Boolean(p));
    const publishAt = publishAtOf(d);
    const payload: ContentPayload =
      type === "social_post"
        ? {
            type: "social_post" as const,
            caption: d.body,
            channels,
            variants: channels.map((platform) => ({ platform, content: d.body, status: "draft" as const, aiGenerated: false })),
          }
        : type === "ad_creative"
          ? {
              type: "ad_creative" as const,
              format: "single_image" as const,
              adPlatform: "meta" as const,
              primaryText: d.body,
              headline: d.headline ?? d.title,
              callToAction: d.ctaLabel ?? null,
              destinationUrl: d.destinationUrl ?? null,
              utmParams: d.utmTag ? { campaign: d.utmTag } : undefined,
            }
          : type === "email"
            ? {
                type: "email" as const,
                subject: d.headline ?? d.title,
                fromName: d.editorial?.sender ?? null,
                replyTo: d.editorial?.replyTo ?? null,
                bodyMarkdown: d.body,
                ctaLabel: d.ctaLabel ?? null,
                ctaUrl: d.destinationUrl ?? null,
                audienceSegment: d.recipientSegment ?? null,
              }
            : {
                type: "blog_post" as const,
                headline: d.headline ?? d.title,
                slug: d.editorial?.slug ?? null,
                bodyMarkdown: d.body,
              };
    const mediaById = new Map(state.media.map((a) => [a.id, a] as const));
    const media = (d.editorial?.mediaIds ?? [])
      .map((id, sortOrder) => {
        const asset = mediaById.get(id);
        return {
          assetId: id,
          kind: (asset?.kind === "Video" ? "video" : "image") as "image" | "video",
          mimeType: asset?.kind === "Video" ? "video/mp4" : "image/jpeg",
          fileName: asset?.name,
          sortOrder,
        };
      });
    const campaign = d.campaignId ? state.campaigns.find((c) => c.id === d.campaignId) : undefined;
    return {
      id: d.id,
      title: d.title,
      type,
      status: statusOf(d.status, agencyScope),
      channel: d.channelLabel,
      channels,
      campaignId: d.campaignId ?? undefined,
      campaignName: campaign?.name,
      publishAt: publishAt ?? undefined,
      revision: d.version,
      payload,
      media,
      publishJobs: channels.map((platform) => ({
        id: `${d.id}:${platform}`,
        platform,
        status:
          d.status === "published" || d.status === "live"
            ? ("published" as const)
            : d.status === "scheduled"
              ? ("queued" as const)
              : ("pending" as const),
        scheduledFor: publishAt ?? undefined,
      })),
      metadata: { labFormat: d.format, labStatus: d.status, seriesId: d.seriesId ?? null },
      createdAt: publishAt ?? new Date(state.now).toISOString(),
      updatedAt: publishAt ?? new Date(state.now).toISOString(),
    };
  }

  function destinationsFor(draft: ContentDraft, existing?: MarketingDeliverable): PublicationDestination[] {
    const channels = draft.channels ?? (draft.payload.type === "social_post" ? draft.payload.channels : []);
    if (!channels.length) return existing?.destinations ?? [];
    return channels.map((platform) => {
      const prior = existing?.destinations?.find(
        (dest) => (platformOf(dest.provider) ?? platformOf(dest.label)) === platform,
      );
      if (prior) return prior;
      const conn = state.connections.find((c) => platformOf(c.provider) === platform);
      return {
        id: `dest_${platform}`,
        provider: platform,
        label: platform,
        account: conn?.selectedAccount ?? "",
        accountId: conn?.id ?? "",
        health: conn?.status === "connected" ? "connected" : conn ? "attention" : "disconnected",
      } as PublicationDestination;
    });
  }

  function toPatch(draft: ContentDraft, existing?: MarketingDeliverable): Partial<MarketingDeliverable> {
    const payload: ContentPayload = draft.payload;
    const patch: Partial<MarketingDeliverable> & Record<string, unknown> = {
      title: draft.title,
      format: formatOf(draft.type),
      channelLabel:
        draft.channels?.join(", ") ||
        (payload.type === "social_post" ? payload.channels.join(", ") : "") ||
        existing?.channelLabel ||
        draft.type,
      status: labStatusOf(draft.status),
      destinations: destinationsFor(draft, existing),
      campaignId: draft.campaignId ?? existing?.campaignId ?? null,
    };
    if (payload.type === "social_post") {
      patch.body = payload.caption;
      patch.destinationUrl = payload.linkUrl ?? existing?.destinationUrl;
    } else if (payload.type === "ad_creative") {
      patch.body = payload.primaryText;
      patch.headline = payload.headline;
      patch.ctaLabel = payload.callToAction ?? undefined;
      patch.destinationUrl = payload.destinationUrl ?? undefined;
      if (payload.utmParams?.campaign) patch.utmTag = payload.utmParams.campaign;
    } else if (payload.type === "email") {
      patch.body = payload.bodyMarkdown;
      patch.headline = payload.subject;
      patch.editorial = {
        ...(existing?.editorial ?? {}),
        sender: payload.fromName ?? existing?.editorial?.sender ?? "Fieldwork Coffee",
        replyTo: payload.replyTo ?? existing?.editorial?.replyTo ?? "hello@fieldwork.coffee",
      };
      patch.ctaLabel = payload.ctaLabel ?? undefined;
      patch.destinationUrl = payload.ctaUrl ?? undefined;
      patch.recipientSegment = payload.audienceSegment ?? undefined;
    } else {
      patch.body = payload.bodyMarkdown;
      patch.headline = payload.headline;
    }
    const when = draft.publishAt ?? draft.dueAt ?? null;
    if (when) {
      patch.scheduledDate = dateKeyOf(when);
      patch.scheduledTime = timeOf(when);
      patch.scheduledDayLabel = dateKeyOf(when);
      // Lab model: schedule is orthogonal to workflow status (draft stays draft).
    }
    if (draft.media?.length) {
      patch.editorial = {
        ...(existing?.editorial ?? {}),
        mediaIds: draft.media.map((m) => m.assetId),
      };
    }
    return patch as Partial<MarketingDeliverable>;
  }

  function mediaSummary(asset: (typeof state.media)[number]): MediaAssetSummary {
    const created = Number.isNaN(Date.parse(asset.updatedAt))
      ? new Date(state.now).toISOString()
      : new Date(asset.updatedAt).toISOString();
    return {
      id: asset.id,
      kind: asset.kind === "Video" ? "video" : "image",
      mimeType: asset.kind === "Video" ? "video/mp4" : "image/jpeg",
      fileName: asset.name,
      displayName: asset.name,
      byteSize: 0,
      tags: [],
      processingStatus: "ready",
      scanStatus: "clean",
      revision: 1,
      createdAt: created,
      updatedAt: created,
    };
  }

  function templateSummary(t: GrowthTemplate): ContentTemplateSummary {
    const created = Number.isNaN(Date.parse(t.updatedAt))
      ? new Date(state.now).toISOString()
      : new Date(t.updatedAt).toISOString();
    return {
      id: t.id,
      name: t.name,
      description: null,
      category: `${t.category} · ${t.language}`,
      contentType: "social_post",
      content: t.body,
      channels: [],
      variants: [],
      fields: [],
      media: [],
      revision: 1,
      createdAt: created,
      updatedAt: created,
    };
  }

  const adapter: ContentStudioAdapter = {
    config: {
      title: "Content",
      views: ["list", "calendar", "board"],
      defaultView: "list",
      sections: ["content", "media", "templates"],
      defaultSection: "content",
      weekStartsMonday: true,
      timezone: "Africa/Johannesburg",
      labels: { create: "Create content", searchPlaceholder: "Search content…" },
    },
    capabilities: {
      create: true,
      update: true,
      remove: true,
      move: true,
      approve: true,
      publish: true,
      mediaLibrary: true,
      templates: true,
      schedule: true,
      reschedule: true,
      duplicate: true,
      repurpose: true,
      multiFormat: true,
      supportedTypes: ["social_post", "ad_creative", "email", "blog_post"],
    },
    list: async (query) => {
      let items = state.deliverables.map(toItem);
      const f = query.filters ?? {};
      const search = (query.search ?? "").toLowerCase();
      if (search) items = items.filter((i) => `${i.title} ${JSON.stringify(i.payload)}`.toLowerCase().includes(search));
      if (f.type && f.type !== "all") items = items.filter((i) => i.type === f.type);
      if (f.status && f.status !== "all") items = items.filter((i) => i.status === f.status);
      if (f.platform && f.platform !== "all") items = items.filter((i) => i.channels.includes(f.platform as ChannelPlatform));
      if (f.campaignId) items = items.filter((i) => i.campaignId === f.campaignId);
      if (query.from) items = items.filter((i) => (i.publishAt ?? "") >= query.from!);
      if (query.to) items = items.filter((i) => (i.publishAt ?? "") <= query.to!);
      const offset = query.cursor ? Number(query.cursor) || 0 : 0;
      const limit = query.limit ?? 50;
      const page = items.slice(offset, offset + limit);
      return {
        items: page,
        nextCursor: offset + limit < items.length ? String(offset + limit) : null,
      };
    },
    get: async (id) => {
      const found = state.deliverables.find((d) => d.id === id);
      if (!found) throw new Error("Content not found");
      return toItem(found);
    },
    create: async (draft) => {
      const created = store.createDeliverable({
        campaignId: draft.campaignId ?? null,
        title: draft.title || "Untitled",
        format: formatOf(draft.type),
        channelLabel: draft.channels?.join(", ") || draft.type,
        body: "",
        ...toPatch(draft),
      });
      if (!created) throw new Error("Could not create content");
      return toItem(created);
    },
    update: async (id, draft) => {
      const existing = state.deliverables.find((d) => d.id === id);
      store.updateDeliverable(id, toPatch(draft, existing));
      const updated = store.state.deliverables.find((d) => d.id === id) ?? existing;
      if (!updated) throw new Error("Content not found");
      return toItem(updated);
    },
    remove: async (id) => {
      store.mutate("Deleted content", (d) => {
        d.deliverables = d.deliverables.filter((item) => item.id !== id);
      });
    },
    duplicate: async (id) => {
      const source = state.deliverables.find((d) => d.id === id);
      if (!source) throw new Error("Content not found");
      const created = store.createDeliverable({
        campaignId: source.campaignId,
        title: `${source.title} copy`,
        format: source.format,
        channelLabel: source.channelLabel,
        body: source.body,
        headline: source.headline,
        ctaLabel: source.ctaLabel,
        destinationUrl: source.destinationUrl,
        recipientSegment: source.recipientSegment,
        destinations: source.destinations,
        editorial: source.editorial,
        scheduledDate: source.scheduledDate,
        scheduledTime: source.scheduledTime,
        scheduledDayLabel: source.scheduledDayLabel,
      });
      if (!created) throw new Error("Could not duplicate content");
      return toItem(created);
    },
    reschedule: async (id, publishAt) => {
      const existing = state.deliverables.find((d) => d.id === id);
      if (!existing) throw new Error("Content not found");
      store.updateDeliverable(id, {
        scheduledDate: publishAt ? dateKeyOf(publishAt) : "",
        scheduledTime: publishAt ? timeOf(publishAt) : "",
        scheduledDayLabel: publishAt ? dateKeyOf(publishAt) : "Unscheduled",
        status: existing.status,
      });
      const updated = store.state.deliverables.find((d) => d.id === id) ?? existing;
      return toItem(updated);
    },
    publishNow: async (id) => {
      const existing = state.deliverables.find((d) => d.id === id);
      if (!existing) throw new Error("Content not found");
      const blocked = (existing.destinations ?? []).some((dest) => dest.health !== "connected");
      store.updateDeliverable(id, { status: blocked ? "needs_review" : "published" });
      const updated = store.state.deliverables.find((d) => d.id === id) ?? existing;
      return toItem(updated);
    },
    repurpose: async (sourceId, targets) => {
      const source = state.deliverables.find((d) => d.id === sourceId);
      if (!source) throw new Error("Content not found");
      const created: ContentItem[] = [];
      for (const target of targets) {
        const item = store.createDeliverable({
          campaignId: source.campaignId,
          title: `${source.title} (copy)`,
          format: formatOf(target.type),
          channelLabel: target.platform ?? formatOf(target.type),
          body: source.body,
          headline: source.headline,
          ctaLabel: source.ctaLabel,
          destinationUrl: source.destinationUrl,
          editorial: source.editorial,
          destinations: target.platform
            ? [{
                id: `dest_${target.platform}`,
                provider: target.platform,
                label: target.platform,
                account: "",
                accountId: "",
                health: "connected",
              } as PublicationDestination]
            : source.destinations,
        });
        if (item) created.push(toItem(item));
      }
      return created;
    },
    channels: {
      list: async () =>
        state.connections
          .filter((c) => c.kind === "Social")
          .map((c) => ({
            conn: c,
            platform: platformOf(c.provider) ?? platformOf(c.name),
          }))
          .filter((x): x is { conn: (typeof state.connections)[number]; platform: ChannelPlatform } => Boolean(x.platform))
          .map(({ conn, platform }) => ({
            id: conn.id,
            platform,
            status:
              conn.status === "connected"
                ? ("connected" as const)
                : conn.status === "expired"
                  ? ("needs_reauth" as const)
                  : ("disconnected" as const),
            displayName: conn.name,
            handle: conn.selectedAccount,
            lastSyncedAt: new Date(state.now).toISOString(),
          })),
    },
    media: {
      list: async (query) => {
        let assets = state.media.map(mediaSummary);
        const search = (query?.search ?? "").toLowerCase();
        if (search) assets = assets.filter((a) => (a.displayName ?? "").toLowerCase().includes(search));
        return { items: assets, nextCursor: null };
      },
      upload: async (file) => {
        const asset = {
          id: crypto.randomUUID(),
          name: file.name,
          kind: file.type.startsWith("video") ? ("Video" as const) : ("Image" as const),
          dimensions: "",
          tone: "stone" as const,
          usedIn: [],
          updatedAt: new Date(state.now).toISOString(),
        };
        store.mutate("Uploaded media", (d) => {
          d.media.unshift(asset);
        });
        return mediaSummary(asset);
      },
      update: async (id, patch) => {
        store.mutate("Updated media", (d) => {
          const asset = d.media.find((a) => a.id === id);
          if (!asset) return;
          if (patch.displayName) asset.name = patch.displayName;
          if (patch.defaultAltText !== undefined) asset.dimensions = asset.dimensions;
        });
        const updated = store.state.media.find((a) => a.id === id);
        if (!updated) throw new Error("Media not found");
        return mediaSummary(updated);
      },
    },
    templates: {
      list: async () => ({ items: state.templates.map(templateSummary), nextCursor: null }),
      create: async (input) => {
        const template: GrowthTemplate = {
          id: crypto.randomUUID(),
          name: input.name ?? "Untitled template",
          category: "MARKETING",
          language: "en",
          status: "APPROVED",
          body: input.content ?? "",
          updatedAt: new Date(state.now).toISOString(),
          usageCount: 0,
        };
        store.mutate("Created template", (d) => {
          d.templates.unshift(template);
        });
        return templateSummary(template);
      },
      instantiate: async (templateId, values) => {
        const found = state.templates.find((t) => t.id === templateId);
        if (!found) throw new Error("Template not found");
        const body = Object.entries(values).reduce(
          (acc, [k, v]) => acc.replaceAll(`{{${k}}}`, v),
          found.body,
        );
        const created = store.createDeliverable({
          campaignId: null,
          title: found.name,
          format: "social",
          channelLabel: "Social",
          body,
        });
        if (!created) throw new Error("Could not instantiate template");
        return toItem(created);
      },
      update: async (id, input) => {
        store.mutate("Updated template", (d) => {
          const found = d.templates.find((t) => t.id === id);
          if (!found) return;
          if (input.name) found.name = input.name;
          if (input.content !== undefined) found.body = input.content;
          found.updatedAt = new Date(d.now).toISOString();
        });
        const updated = store.state.templates.find((t) => t.id === id);
        if (!updated) throw new Error("Template not found");
        return templateSummary(updated);
      },
    },
  };

  return adapter;
}
