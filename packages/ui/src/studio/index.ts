import type { ReactNode } from "react";

export type DomainStudioView = "calendar" | "list" | "board";

export type DomainStudioQuery<TFilters extends Record<string, unknown> = Record<string, unknown>> = {
  from?: string;
  to?: string;
  search?: string;
  cursor?: string | null;
  limit?: number;
  filters?: TFilters;
};

export type DomainStudioPage<TItem> = {
  items: TItem[];
  nextCursor?: string | null;
  total?: number;
};

export type DomainStudioCapabilities = {
  create: boolean;
  update: boolean;
  remove: boolean;
  move: boolean;
  approve: boolean;
  publish: boolean;
};

export type DomainStudioConfig = {
  title: string;
  views: readonly DomainStudioView[];
  defaultView?: DomainStudioView;
  labels?: {
    create?: string;
    empty?: string;
    searchPlaceholder?: string;
  };
};

export type DomainStudioContext<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  view: DomainStudioView;
  query: DomainStudioQuery<TFilters>;
  selected?: TItem | null;
  draft?: TDraft | null;
  capabilities: DomainStudioCapabilities;
};

export type DomainStudioSlot<TProps> = {
  id: string;
  order?: number;
  render: (props: TProps) => ReactNode;
};

export type DomainStudioItemSlotProps<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  item: TItem;
  context: DomainStudioContext<TItem, TDraft, TFilters>;
};

export type DomainStudioDraftSlotProps<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  draft: TDraft;
  context: DomainStudioContext<TItem, TDraft, TFilters>;
};

export type DomainStudioSlots<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  toolbar?: DomainStudioSlot<DomainStudioContext<TItem, TDraft, TFilters>>;
  empty?: DomainStudioSlot<DomainStudioContext<TItem, TDraft, TFilters>>;
  itemActions?: DomainStudioSlot<DomainStudioItemSlotProps<TItem, TDraft, TFilters>>;
  detailAside?: DomainStudioSlot<DomainStudioItemSlotProps<TItem, TDraft, TFilters>>;
  composerExtras?: DomainStudioSlot<DomainStudioDraftSlotProps<TItem, TDraft, TFilters>>;
  approvalBar?: DomainStudioSlot<DomainStudioItemSlotProps<TItem, TDraft, TFilters>>;
  commentThread?: DomainStudioSlot<DomainStudioItemSlotProps<TItem, TDraft, TFilters>>;
  versionHistory?: DomainStudioSlot<DomainStudioItemSlotProps<TItem, TDraft, TFilters>>;
  campaignField?: DomainStudioSlot<DomainStudioDraftSlotProps<TItem, TDraft, TFilters>>;
  channelPicker?: DomainStudioSlot<DomainStudioDraftSlotProps<TItem, TDraft, TFilters>>;
};

/**
 * Product-owned adapter behind a domain studio.
 *
 * The shared studio owns layout and interaction conventions. The product owns
 * persistence, authorization, workflow transitions and optional workflow slots.
 * This mirrors `AssistantAdapter` in `src/assistant`.
 */
export type DomainStudioAdapter<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  config: DomainStudioConfig;
  list: (query: DomainStudioQuery<TFilters>) => Promise<DomainStudioPage<TItem>>;
  get?: (id: string) => Promise<TItem>;
  create?: (draft: TDraft) => Promise<TItem>;
  update?: (id: string, draft: TDraft) => Promise<TItem>;
  remove?: (id: string) => Promise<void>;
  move?: (input: { id: string; from: string; to: string; position?: number }) => Promise<void>;
  capabilities: DomainStudioCapabilities;
  slots?: DomainStudioSlots<TItem, TDraft, TFilters>;
};

export type DomainStudioProps<
  TItem,
  TDraft,
  TFilters extends Record<string, unknown> = Record<string, unknown>,
> = {
  adapter: DomainStudioAdapter<TItem, TDraft, TFilters>;
  className?: string;
  initialView?: DomainStudioView;
  initialQuery?: DomainStudioQuery<TFilters>;
  onError?: (error: unknown) => void;
};
