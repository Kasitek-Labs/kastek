import type { LabState } from "../lab-state";
import type { CreativeTarget, TargetOverrideKey } from "../editorial";

export type PrototypeProduct = "ripple" | "vessel";
export type PrototypeRole = "owner" | "editor" | "client";
export type PrototypeFixtureId =
  | "ripple-coffee"
  | "ripple-empty"
  | "vessel-harbor"
  | "vessel-atelier";

export type PrototypeAccount = {
  id: string;
  connectionId: string;
  workspaceId: string;
  clientId?: string;
  clientName?: string;
  provider: CreativeTarget["provider"];
  providerLabel: string;
  externalId: string;
  handle: string;
  displayName: string;
  status: "connected" | "expired" | "disconnected";
  statusReason?: string;
  initials: string;
  reconnectable: boolean;
};

export type PrototypeMediaMeta = {
  url?: string;
  poster?: string;
  alt?: string;
  tag?: "photo" | "video" | "brand";
  duration?: string;
};

export type PrototypeItemMeta = {
  updatedAt: number;
  updatedBy: string;
};

export type PrototypeWorkspaceInfo = {
  fixtureId: PrototypeFixtureId;
  product: PrototypeProduct;
  name: string;
  clientName?: string;
  reviewerName: string;
  reviewerEmail: string;
  timezone: string;
  policy: "internal" | "client";
};

export type PrototypeState = LabState & {
  prototype: {
    fixtureId: PrototypeFixtureId;
    workspace: PrototypeWorkspaceInfo;
    accounts: PrototypeAccount[];
    mediaMeta: Record<string, PrototypeMediaMeta>;
    itemMeta: Record<string, PrototypeItemMeta>;
    role: PrototypeRole;
    savedAt: number;
  };
};

export type ResolvedTarget = {
  target: CreativeTarget;
  account?: PrototypeAccount;
  format: string;
  crop: string;
  caption: string;
  mediaIds: string[];
  link: string;
  time: string;
  overrides: TargetOverrideKey[];
  identityChanged: boolean;
  identityChangedLabel?: string;
  blockers: string[];
  approximation: string;
};
