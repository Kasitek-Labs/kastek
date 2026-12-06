import type { ReactNode } from "react";
import type {
  ChannelConnectionSummary,
  ChannelPlatform,
  ContentDraft,
  ContentItem,
  ContentStatus,
  ContentTemplateSummary,
  ContentType,
  MediaAssetSummary,
  PublishJobSummary,
} from "@kasitek-labs/contracts/content";
import type {
  DomainStudioAdapter,
  DomainStudioCapabilities,
  DomainStudioConfig,
  DomainStudioContext,
  DomainStudioDraftSlotProps,
  DomainStudioItemSlotProps,
  DomainStudioPage,
  DomainStudioQuery,
  DomainStudioSlot,
  DomainStudioSlots,
  DomainStudioView,
} from "../studio/index.js";

export type {
  ChannelConnectionSummary,
  ChannelPlatform,
  ContentDraft,
  ContentItem,
  ContentStatus,
  ContentTemplateSummary,
  ContentType,
  MediaAssetSummary,
  PublishJobSummary,
};

export type ContentStudioSection = "content" | "calendar" | "media" | "templates";

export type ContentStudioFilters = {
  type?: ContentType | "all";
  status?: ContentStatus | "all";
  platform?: ChannelPlatform | "all";
  campaignId?: string;
  workspaceId?: string;
};

export type ContentStudioCapabilities = DomainStudioCapabilities & {
  mediaLibrary?: boolean;
  templates?: boolean;
  repurpose?: boolean;
  schedule?: boolean;
  reschedule?: boolean;
  duplicate?: boolean;
  multiFormat?: boolean;
  supportedTypes?: readonly ContentType[];
};

export type ContentStudioContext = Omit<
  DomainStudioContext<ContentItem, ContentDraft, ContentStudioFilters>,
  "capabilities"
> & {
  capabilities: ContentStudioCapabilities;
  section: ContentStudioSection;
  channels: ChannelConnectionSummary[];
};

export type ContentStudioItemSlotProps = DomainStudioItemSlotProps<
  ContentItem,
  ContentDraft,
  ContentStudioFilters
>;

export type ContentStudioDraftSlotProps = DomainStudioDraftSlotProps<
  ContentItem,
  ContentDraft,
  ContentStudioFilters
> & {
  onChangeDraft: (updater: (current: ContentDraft) => ContentDraft) => void;
};

export type ContentStudioSlots = Omit<
  DomainStudioSlots<ContentItem, ContentDraft, ContentStudioFilters>,
  "campaignField" | "channelPicker"
> & {
  campaignField?: DomainStudioSlot<ContentStudioDraftSlotProps>;
  channelPicker?: DomainStudioSlot<ContentStudioDraftSlotProps>;
  publishPanel?: DomainStudioSlot<ContentStudioItemSlotProps>;
  aiAssist?: DomainStudioSlot<{
    draft: ContentDraft;
    platform?: ChannelPlatform;
    onApplyText: (text: string, platform?: ChannelPlatform) => void;
  }>;
  headerActions?: DomainStudioSlot<{
    section: ContentStudioSection;
    query: DomainStudioQuery<ContentStudioFilters>;
  }>;
};

export type ContentStudioMediaAdapter = {
  list: (query?: {
    search?: string;
    kind?: string;
    archived?: boolean;
    tags?: string[];
    cursor?: string | null;
  }) => Promise<{ items: MediaAssetSummary[]; nextCursor?: string | null }>;
  upload: (file: File) => Promise<MediaAssetSummary>;
  update?: (
    id: string,
    patch: {
      displayName?: string;
      defaultAltText?: string;
      tags?: string[];
      archived?: boolean;
    },
  ) => Promise<MediaAssetSummary>;
  mediaUrl?: (assetId: string) => string;
};

export type ContentStudioRemoveOptions = {
  deleteFromPlatforms?: boolean;
};

export type ContentStudioTemplateInput = {
  name: string;
  description?: string | null;
  category?: string | null;
  contentType: ContentType;
  content: string;
  channels: ChannelPlatform[];
  variants: ContentTemplateSummary["variants"];
  fields: ContentTemplateSummary["fields"];
  media: ContentTemplateSummary["media"];
  sourcePostId?: string | null;
};

export type ContentStudioTemplatesAdapter = {
  list: (query?: {
    search?: string;
    category?: string;
    archived?: boolean;
    cursor?: string | null;
  }) => Promise<{ items: ContentTemplateSummary[]; nextCursor?: string | null }>;
  get?: (id: string) => Promise<ContentTemplateSummary>;
  create?: (input: ContentStudioTemplateInput) => Promise<ContentTemplateSummary>;
  update?: (
    id: string,
    input: Partial<ContentStudioTemplateInput>,
  ) => Promise<ContentTemplateSummary>;
  render?: (
    templateId: string,
    values: Record<string, string>,
  ) => Promise<{
    content: string;
    channels: ChannelPlatform[];
    variants: ContentTemplateSummary["variants"];
    media: ContentTemplateSummary["media"];
    ready: boolean;
    errors: string[];
  }>;
  instantiate: (
    templateId: string,
    values: Record<string, string>,
  ) => Promise<ContentItem>;
  archive?: (id: string, archived: boolean) => Promise<ContentTemplateSummary>;
};

export type ContentStudioChannelsAdapter = {
  list: () => Promise<ChannelConnectionSummary[]>;
  beginConnect?: (platform: ChannelPlatform, draft?: ContentDraft) => Promise<void> | void;
  loadTikTokPrivacyOptions?: (connectionId: string) => Promise<string[]>;
};

export type ContentStudioAdapter = Omit<
  DomainStudioAdapter<ContentItem, ContentDraft, ContentStudioFilters>,
  "capabilities" | "slots" | "remove"
> & {
  config: DomainStudioConfig & {
    sections?: readonly ContentStudioSection[];
    defaultSection?: ContentStudioSection;
    weekStartsMonday?: boolean;
    timezone?: string;
  };
  capabilities: ContentStudioCapabilities;
  slots?: ContentStudioSlots;
  channels?: ContentStudioChannelsAdapter;
  media?: ContentStudioMediaAdapter;
  templates?: ContentStudioTemplatesAdapter;
  get?: (id: string) => Promise<ContentItem>;
  remove?: (id: string, options?: ContentStudioRemoveOptions) => Promise<void>;
  duplicate?: (id: string) => Promise<ContentItem>;
  reschedule?: (id: string, publishAt: string | null) => Promise<ContentItem>;
  publishNow?: (id: string, targetPlatforms?: ChannelPlatform[]) => Promise<ContentItem>;
  repurpose?: (
    sourceId: string,
    targets: Array<{ type: ContentType; platform?: ChannelPlatform }>,
  ) => Promise<ContentItem[]>;
  renderSectionNav?: (active: ContentStudioSection) => ReactNode;
};

export type { DomainStudioPage, DomainStudioQuery, DomainStudioView };
