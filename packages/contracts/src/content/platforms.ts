import { z } from "zod";

export const CHANNEL_PLATFORMS = [
  "facebook",
  "instagram",
  "threads",
  "tiktok",
  "bluesky",
  "linkedin",
  "x",
] as const;

export const ChannelPlatformSchema = z.enum(CHANNEL_PLATFORMS);
export type ChannelPlatform = z.infer<typeof ChannelPlatformSchema>;

/**
 * Per-platform connection selection. Kept as an explicit optional object so the
 * contract works in both Zod 3 and Zod 4 browsers and servers.
 */
export const ChannelSelectionsSchema = z.object({
  facebook: z.string().min(1).max(256).optional(),
  instagram: z.string().min(1).max(256).optional(),
  threads: z.string().min(1).max(256).optional(),
  tiktok: z.string().min(1).max(256).optional(),
  bluesky: z.string().min(1).max(256).optional(),
  linkedin: z.string().min(1).max(256).optional(),
  x: z.string().min(1).max(256).optional(),
});

export const CHANNEL_APP_PROVIDERS = [
  "meta",
  "instagram",
  "threads",
  "tiktok",
  "bluesky",
  "linkedin",
  "x",
] as const;

export const ChannelAppProviderSchema = z.enum(CHANNEL_APP_PROVIDERS);
export type ChannelAppProvider = z.infer<typeof ChannelAppProviderSchema>;

export type LegacyUpperChannelPlatform = Uppercase<ChannelPlatform>;

export type ChannelMediaConstraints = {
  images: {
    supported: boolean;
    maxCount: number;
    maxBytes: number;
    recommendedAspectRatios: readonly string[];
  };
  videos: {
    supported: boolean;
    maxCount: number;
    maxBytes: number;
    maxDurationSeconds: number | null;
    recommendedAspectRatios: readonly string[];
  };
};

export type ChannelCapabilities = {
  platform: ChannelPlatform;
  appProvider: ChannelAppProvider;
  label: string;
  description: string;
  maxTextLength: number;
  maxHashtags: number | null;
  requiresMedia: boolean;
  canPublish: boolean;
  supportsManualPublish: boolean;
  supportsMediaUpload: boolean;
  supportsComments: boolean;
  supportsDMs: boolean;
  supportsAnalytics: boolean;
  supportsInbox: boolean;
  supportsVariants: boolean;
  supportsPublishedEdit: boolean;
  media: ChannelMediaConstraints;
};

const IMAGE_20MB = 20 * 1024 * 1024;
const IMAGE_10MB = 10 * 1024 * 1024;
const IMAGE_8MB = 8 * 1024 * 1024;
const IMAGE_5MB = 5 * 1024 * 1024;
const VIDEO_512MB = 512 * 1024 * 1024;

export const CHANNEL_CAPABILITIES: Record<ChannelPlatform, ChannelCapabilities> = {
  facebook: {
    platform: "facebook",
    appProvider: "meta",
    label: "Facebook",
    description: "Community updates, offers, and local reach.",
    maxTextLength: 63206,
    maxHashtags: null,
    requiresMedia: false,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: true,
    supportsDMs: true,
    supportsAnalytics: true,
    supportsInbox: true,
    supportsVariants: true,
    supportsPublishedEdit: true,
    media: {
      images: {
        supported: true,
        maxCount: 1,
        maxBytes: IMAGE_10MB,
        recommendedAspectRatios: ["1:1", "4:5", "16:9"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["16:9", "1:1"],
      },
    },
  },
  instagram: {
    platform: "instagram",
    appProvider: "meta",
    label: "Instagram",
    description: "Visual storytelling, carousels, and brand highlights.",
    maxTextLength: 2200,
    maxHashtags: 30,
    requiresMedia: true,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: true,
    supportsDMs: true,
    supportsAnalytics: true,
    supportsInbox: true,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 20,
        maxBytes: IMAGE_8MB,
        recommendedAspectRatios: ["1:1", "4:5", "1.91:1"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["9:16", "4:5"],
      },
    },
  },
  threads: {
    platform: "threads",
    appProvider: "threads",
    label: "Threads",
    description: "Conversation-led updates, perspective posts, and brand voice.",
    maxTextLength: 500,
    maxHashtags: 5,
    requiresMedia: false,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: false,
    supportsDMs: false,
    supportsAnalytics: true,
    supportsInbox: false,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 1,
        maxBytes: IMAGE_8MB,
        recommendedAspectRatios: ["1:1", "4:5", "16:9"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["9:16", "4:5"],
      },
    },
  },
  tiktok: {
    platform: "tiktok",
    appProvider: "tiktok",
    label: "TikTok",
    description: "Short-form video concepts, hooks, and trend-aware storytelling.",
    maxTextLength: 2200,
    maxHashtags: null,
    requiresMedia: true,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: false,
    supportsDMs: false,
    supportsAnalytics: true,
    supportsInbox: false,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 1,
        maxBytes: IMAGE_20MB,
        recommendedAspectRatios: ["9:16", "4:5"],
      },
      videos: {
        supported: true,
        maxCount: 1,
        maxBytes: VIDEO_512MB,
        maxDurationSeconds: 600,
        recommendedAspectRatios: ["9:16"],
      },
    },
  },
  bluesky: {
    platform: "bluesky",
    appProvider: "bluesky",
    label: "Bluesky",
    description: "Conversational updates and community-led brand discussion.",
    maxTextLength: 300,
    maxHashtags: null,
    requiresMedia: false,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: false,
    supportsDMs: false,
    supportsAnalytics: true,
    supportsInbox: false,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 4,
        maxBytes: IMAGE_5MB,
        recommendedAspectRatios: ["16:9", "1:1"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["16:9"],
      },
    },
  },
  linkedin: {
    platform: "linkedin",
    appProvider: "linkedin",
    label: "LinkedIn",
    description: "Professional updates, company announcements, and authority content.",
    maxTextLength: 3000,
    maxHashtags: null,
    requiresMedia: false,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: false,
    supportsDMs: false,
    supportsAnalytics: true,
    supportsInbox: false,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 1,
        maxBytes: IMAGE_10MB,
        recommendedAspectRatios: ["1.91:1", "1:1", "4:5"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["16:9", "1:1"],
      },
    },
  },
  x: {
    platform: "x",
    appProvider: "x",
    label: "X",
    description: "Fast-moving commentary, launches, and live updates.",
    maxTextLength: 280,
    maxHashtags: null,
    requiresMedia: false,
    canPublish: true,
    supportsManualPublish: true,
    supportsMediaUpload: true,
    supportsComments: true,
    supportsDMs: false,
    supportsAnalytics: true,
    supportsInbox: false,
    supportsVariants: true,
    supportsPublishedEdit: false,
    media: {
      images: {
        supported: true,
        maxCount: 4,
        maxBytes: IMAGE_5MB,
        recommendedAspectRatios: ["16:9", "1:1"],
      },
      videos: {
        supported: false,
        maxCount: 0,
        maxBytes: 0,
        maxDurationSeconds: null,
        recommendedAspectRatios: ["16:9"],
      },
    },
  },
};

const PLATFORM_ALIASES: Record<string, ChannelPlatform> = {
  facebook: "facebook",
  fb: "facebook",
  instagram: "instagram",
  ig: "instagram",
  threads: "threads",
  tiktok: "tiktok",
  bluesky: "bluesky",
  bsky: "bluesky",
  linkedin: "linkedin",
  linkedin_member: "linkedin",
  linkedin_org: "linkedin",
  x: "x",
  twitter: "x",
};

export function normalizeChannelPlatform(value: string | null | undefined): ChannelPlatform | null {
  if (!value || typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replaceAll(/[\s-]+/g, "_");
  return PLATFORM_ALIASES[key] ?? null;
}

export function toLegacyUpperPlatform(platform: ChannelPlatform): LegacyUpperChannelPlatform {
  return platform.toUpperCase() as LegacyUpperChannelPlatform;
}

export function getChannelCapabilities(platform: ChannelPlatform): ChannelCapabilities {
  return CHANNEL_CAPABILITIES[platform];
}

export function getChannelLabel(platform: ChannelPlatform): string {
  return CHANNEL_CAPABILITIES[platform].label;
}

export function getChannelDescription(platform: ChannelPlatform): string {
  return CHANNEL_CAPABILITIES[platform].description;
}

export function getChannelAppProvider(platform: ChannelPlatform): ChannelAppProvider {
  return CHANNEL_CAPABILITIES[platform].appProvider;
}
