import { SerdeFloat } from "@kasitek-labs/server-support/json";
import { bad, providerJson } from "./http.js";
import type { InsightReading, Metadata, ProviderOptions } from "./types.js";

export const NORMALIZED_INSIGHT_METRICS = [
  "impressions",
  "reach",
  "likes",
  "comments",
  "shares",
  "clicks",
  "video_views",
] as const;

function emptyReadings(availability: string): Map<string, InsightReading> {
  return new Map(
    NORMALIZED_INSIGHT_METRICS.map((metric) => [
      metric,
      { value: null, availability, providerMetricKey: null },
    ]),
  );
}

export function numericValue(value: unknown): bigint | null {
  if (
    typeof value === "bigint" ||
    (typeof value === "number" && Number.isSafeInteger(value))
  ) {
    const parsed = BigInt(value);
    return parsed >= -(1n << 63n) && parsed < 1n << 63n ? parsed : null;
  }
  if (
    value &&
    typeof value === "object" &&
    !(value instanceof SerdeFloat) &&
    !Array.isArray(value)
  ) {
    let total = 0n;
    for (const item of Object.values(value)) {
      const current = numericValue(item);
      if (current === null) return null;
      total += current;
      total =
        total < -(1n << 63n)
          ? -(1n << 63n)
          : total >= 1n << 63n
            ? (1n << 63n) - 1n
            : total;
    }
    return total;
  }
  return null;
}

function reading(value: bigint | null, key: string): InsightReading {
  return {
    value,
    availability: value === null ? "not_reported" : "available",
    providerMetricKey: key,
  };
}

function graphMetricValue(payload: Record<string, any>, key: string): bigint | null {
  for (const item of Array.isArray(payload.data) ? payload.data : []) {
    if ((item.name ?? item.metric) !== key) continue;
    const values = Array.isArray(item.values) ? item.values : [];
    const last = values.at(-1);
    const value = last === undefined ? null : numericValue(last?.value ?? last);
    if (value !== null) return value;
    const direct = numericValue(item.value);
    if (direct !== null) return direct;
  }
  return null;
}

export async function fetchProviderMetrics(
  platform: string,
  externalPostId: string,
  token: string | null,
  metadata: Metadata,
  options: ProviderOptions = {},
): Promise<Map<string, InsightReading>> {
  const normalized = platform.toUpperCase();
  const readings = emptyReadings("not_reported");
  const put = (metric: string, value: unknown, key: string) =>
    readings.set(metric, reading(numericValue(value), key));
  const bearer = () => {
    if (token === null) {
      bad(
        `${normalized === "LINKEDIN" ? "LinkedIn" : normalized === "TIKTOK" ? "TikTok" : normalized} connection is missing an access token`,
      );
    }
    return { Authorization: `Bearer ${token}` };
  };

  if (normalized === "BLUESKY") {
    const result = await providerJson(
      `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${new URLSearchParams({ uris: externalPostId })}`,
      {},
      "Bluesky post insights request failed",
      options,
    );
    const post = Array.isArray(result.posts) ? result.posts[0] : undefined;
    if (!post) bad("Bluesky post was not found");
    for (const [metric, key] of [
      ["likes", "likeCount"],
      ["comments", "replyCount"],
      ["shares", "repostCount"],
    ]) {
      put(metric!, post[key!], key!);
    }
    return readings;
  }

  if (normalized === "X") {
    const result = await providerJson(
      `https://api.x.com/2/tweets/${externalPostId}?tweet.fields=public_metrics`,
      { headers: bearer() },
      "X post insights request failed",
      options,
    );
    if (result.data?.public_metrics) {
      for (const [metric, key] of [
        ["impressions", "impression_count"],
        ["likes", "like_count"],
        ["comments", "reply_count"],
        ["shares", "retweet_count"],
      ]) {
        put(metric!, result.data.public_metrics[key!], key!);
      }
    }
    return readings;
  }

  if (normalized === "LINKEDIN") {
    const auth = bearer();
    if (
      typeof metadata?.scope === "string" &&
      !metadata.scope.split(/\s+/).includes("r_member_postAnalytics")
    ) {
      return emptyReadings("not_authorized");
    }
    const result = await providerJson(
      `https://api.linkedin.com/rest/memberCreatorPostAnalytics?${new URLSearchParams({
        q: "entity",
        entity: externalPostId,
        aggregation: "TOTAL",
      })}`,
      {
        headers: {
          ...auth,
          "Linkedin-Version": "202606",
          "X-Restli-Protocol-Version": "2.0.0",
        },
      },
      "LinkedIn post insights request failed",
      options,
    );
    for (const [metric, key] of [
      ["impressions", "IMPRESSION"],
      ["reach", "MEMBERS_REACHED"],
      ["likes", "REACTION"],
      ["comments", "COMMENT"],
      ["shares", "RESHARE"],
      ["clicks", "LINK_CLICKS"],
      ["video_views", "VIDEO_VIEW"],
    ]) {
      let value: bigint | null = null;
      for (const item of Array.isArray(result.elements) ? result.elements : []) {
        if ((item.metricType ?? item.metric) === key) {
          const candidate = item.metricValue ?? item.value;
          if (typeof candidate === "number" || typeof candidate === "bigint") {
            value = numericValue(candidate);
          }
          if (value !== null) break;
        }
      }
      readings.set(metric!, reading(value, key!));
    }
    return readings;
  }

  if (["FACEBOOK", "INSTAGRAM", "THREADS"].includes(normalized)) {
    bearer();
    const mapping: Record<string, string[]> =
      normalized === "FACEBOOK"
        ? {
            impressions: ["post_impressions"],
            reach: ["post_reach"],
            likes: ["post_reactions_by_type_total"],
            comments: ["post_comments"],
            shares: ["post_shares"],
            clicks: ["post_clicks"],
            video_views: ["post_video_views"],
          }
        : normalized === "INSTAGRAM"
          ? {
              impressions: ["impressions"],
              reach: ["reach"],
              likes: ["likes"],
              comments: ["comments"],
              shares: ["shares"],
              clicks: ["saved"],
              video_views: ["video_views"],
            }
          : {
              impressions: ["views"],
              reach: ["views"],
              likes: ["likes"],
              comments: ["replies"],
              shares: ["reposts"],
              clicks: ["quotes"],
              video_views: ["views"],
            };
    const metrics =
      normalized === "FACEBOOK"
        ? "post_impressions,post_reach,post_reactions_by_type_total,post_comments,post_shares,post_clicks,post_video_views"
        : normalized === "INSTAGRAM"
          ? "impressions,reach,likes,comments,shares,saved,video_views"
          : "views,likes,replies,reposts,quotes";
    const graph =
      normalized === "INSTAGRAM"
        ? "https://graph.instagram.com/v23.0"
        : normalized === "THREADS"
          ? "https://graph.threads.com/v1.0"
          : "https://graph.facebook.com/v23.0";
    const result = await providerJson(
      `${graph}/${externalPostId}/insights?${new URLSearchParams({
        metric: metrics,
        access_token: token!,
      })}`,
      {},
      "Meta post insights request failed",
      options,
    );
    for (const [metric, [key]] of Object.entries(mapping)) {
      readings.set(metric, reading(graphMetricValue(result, key!), key!));
    }
    return readings;
  }

  if (normalized === "TIKTOK") {
    const result = await providerJson(
      "https://open.tiktokapis.com/v2/video/query/",
      {
        method: "POST",
        headers: { ...bearer(), "Content-Type": "application/json" },
        body: JSON.stringify({
          filters: { video_ids: [externalPostId] },
          fields: ["id", "view_count", "like_count", "comment_count", "share_count"],
        }),
      },
      "TikTok post insights request failed",
      options,
    );
    const video = Array.isArray(result.data?.videos) ? result.data.videos[0] : undefined;
    if (!video) bad("TikTok post was not found");
    for (const [metric, key] of [
      ["impressions", "view_count"],
      ["reach", "view_count"],
      ["likes", "like_count"],
      ["comments", "comment_count"],
      ["shares", "share_count"],
    ]) {
      put(metric!, video[key!], key!);
    }
    return readings;
  }

  return emptyReadings("unsupported");
}
