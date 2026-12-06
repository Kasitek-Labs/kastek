import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  getChannelAppProvider,
  getChannelCapabilities,
  type ChannelPlatform,
  type ChannelPreflightRequest,
  type ChannelProductScope,
  type ChannelPublishBatchRequest,
  type ChannelPublishBatchResponse,
  type ChannelPublishJobActionRequest,
  type ChannelPublishJobResult,
  type ChannelPublishMediaInput,
  type ChannelPublishTargetRequest,
  type ChannelPublishedDeleteRequest,
  type ChannelPublishedUpdateRequest,
  type PublishPreflightSummary,
  type PublishPreflightTarget,
} from "@kasitek-labs/contracts/content";
import {
  createBlueskyPost,
  deleteBlueskyPost,
  deletePostFromProvider,
  facebookPublishedMutationTarget,
  publishPostToFacebook,
  publishPostToInstagram,
  publishPostToLinkedin,
  publishPostToThreads,
  publishPostToTiktok,
  publishPostToX,
  resolveFacebookPostForUpdate,
  updateFacebookPostMessage,
  type BlueskyTransport,
  type HttpFetch,
  type PublishImage,
} from "@kasitek-labs/channel-providers";
import type { ChannelsConfig } from "./config.js";
import {
  ensureFreshConnection,
  getConnectionRow,
  type ConnectionRow,
} from "./connections.js";
import { transaction } from "./db.js";
import { dispatchWebhookEvent, recordWebhookEvent } from "./webhooks.js";
import { bad, conflict, iso, jsonObject, missing, safeErrorMessage } from "./util.js";

export interface PublishJobRow {
  id: string;
  batch_id: string | null;
  scope_product: "agency" | "growth";
  scope_tenant_id: string;
  connection_id: string;
  platform: ChannelPlatform;
  idempotency_key: string;
  status: "pending" | "queued" | "processing" | "published" | "failed" | "canceled";
  text: string;
  media: ChannelPublishMediaInput[];
  options: Record<string, unknown>;
  scheduled_for: Date | null;
  published_at: Date | null;
  external_source_id: string;
  external_source_type: "deliverable" | "social_post" | "content_item";
  external_post_id: string | null;
  external_url: string | null;
  callback_url: string | null;
  error_code: string | null;
  error_message: string | null;
  attempts: number;
  next_attempt_at: Date;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

export interface PublishDeps {
  fetch?: HttpFetch;
  blueskyTransport?: BlueskyTransport;
  sleep?: (ms: number) => Promise<void>;
}

function toJobResult(row: PublishJobRow): ChannelPublishJobResult {
  return {
    jobId: row.id,
    batchId: row.batch_id,
    platform: row.platform,
    connectionId: row.connection_id,
    status: row.status,
    scheduledFor: iso(row.scheduled_for),
    externalPostId: row.external_post_id,
    externalUrl: row.external_url,
    publishedAt: iso(row.published_at),
    errorCode: row.error_code,
    errorMessage: row.error_message,
    metadata: jsonObject(row.metadata),
  };
}

function validateTargetPayload(
  platform: ChannelPlatform,
  text: string,
  media: ChannelPublishMediaInput[],
): { reasonCode: string; message: string } | null {
  const caps = getChannelCapabilities(platform);
  if (Array.from(text).length > caps.maxTextLength) {
    return {
      reasonCode: "text_length_exceeded",
      message: `${caps.label} accepts at most ${caps.maxTextLength} characters`,
    };
  }
  if (caps.requiresMedia && media.length === 0) {
    return {
      reasonCode: "media_required",
      message: `${caps.label} requires media before publishing`,
    };
  }
  const images = media.filter((m) => m.kind === "image");
  const videos = media.filter((m) => m.kind === "video");
  if (!caps.media.videos.supported && videos.length > 0) {
    return {
      reasonCode: "media_type_unsupported",
      message: `${caps.label} accepts image attachments only`,
    };
  }
  if (images.length > caps.media.images.maxCount) {
    return {
      reasonCode: "media_count_exceeded",
      message: `${caps.label} accepts at most ${caps.media.images.maxCount} images`,
    };
  }
  if (videos.length > caps.media.videos.maxCount) {
    return {
      reasonCode: "media_count_exceeded",
      message: `${caps.label} accepts at most ${caps.media.videos.maxCount} videos`,
    };
  }
  if (!text.trim() && media.length === 0) {
    return {
      reasonCode: "empty_content",
      message: "Post content or media is required",
    };
  }
  return null;
}

export async function runPreflight(
  pool: Pool,
  input: ChannelPreflightRequest,
): Promise<PublishPreflightSummary> {
  const connections = (
    await pool.query<ConnectionRow>(
      `SELECT * FROM channels.connections
        WHERE scope_product = $1 AND scope_tenant_id = $2`,
      [input.scope.product, input.scope.tenantId],
    )
  ).rows;

  const targets: PublishPreflightTarget[] = [];
  let hasBlocker = false;
  let mediaCount = 0;

  for (const target of input.targets) {
    mediaCount = Math.max(mediaCount, target.media.length);
    const conn = target.connectionId
      ? connections.find((c) => c.id === target.connectionId)
      : connections.find((c) => c.platform === target.platform && c.status === "connected") ??
        connections.find((c) => c.platform === target.platform);

    if (!conn) {
      hasBlocker = true;
      targets.push({
        platform: target.platform,
        accountName: target.platform,
        handle: null,
        state: "MISSING_ACCESS",
        status: "BLOCKED",
        reasonCode: "connection_missing",
        message: `Connect a ${getChannelCapabilities(target.platform).label} account before publishing`,
      });
      continue;
    }

    if (conn.status === "needs_reauth") {
      hasBlocker = true;
      targets.push({
        platform: target.platform,
        accountName: conn.display_name,
        handle: conn.handle,
        state: "RECONNECT_REQUIRED",
        status: "BLOCKED",
        reasonCode: "needs_reauth",
        message: `Reconnect ${conn.display_name} to refresh authorization`,
      });
      continue;
    }

    if (conn.status !== "connected") {
      hasBlocker = true;
      targets.push({
        platform: target.platform,
        accountName: conn.display_name,
        handle: conn.handle,
        state: "UNHEALTHY",
        status: "BLOCKED",
        reasonCode: "connection_disconnected",
        message: `${conn.display_name} is disconnected`,
      });
      continue;
    }

    const validation = validateTargetPayload(target.platform, target.text, target.media);
    if (validation) {
      hasBlocker = true;
      targets.push({
        platform: target.platform,
        accountName: conn.display_name,
        handle: conn.handle,
        state: validation.reasonCode.includes("media") ? "INVALID_MEDIA" : "INVALID_CONTENT",
        status: "BLOCKED",
        reasonCode: validation.reasonCode,
        message: validation.message,
      });
      continue;
    }

    targets.push({
      platform: target.platform,
      accountName: conn.display_name,
      handle: conn.handle,
      state: "READY",
      status: "READY",
      reasonCode: null,
      message: null,
    });
  }

  const snapshotHash = createHash("sha256")
    .update(
      JSON.stringify({
        externalSourceId: input.externalSourceId,
        targets: targets.map((t) => ({
          platform: t.platform,
          state: t.state,
          reasonCode: t.reasonCode ?? null,
        })),
      }),
    )
    .digest("hex")
    .slice(0, 32);

  return {
    itemId: input.externalSourceId,
    status: hasBlocker ? "BLOCKED" : "READY",
    snapshotHash,
    mediaCount,
    targets,
  };
}

async function fetchMediaBytes(
  media: ChannelPublishMediaInput[],
  http: HttpFetch,
): Promise<PublishImage[]> {
  const images: PublishImage[] = [];
  for (const item of media) {
    if (item.kind !== "image") continue;
    const response = await http(item.url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      bad(`Failed to fetch media attachment (${response.status})`, "media_fetch_failed");
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    images.push({
      bytes,
      mime_type: item.mimeType,
      alt_text: item.altText ?? "",
    });
  }
  return images;
}

function buildExternalUrl(platform: ChannelPlatform, externalPostId: string | null): string | null {
  if (!externalPostId) return null;
  if (platform === "x") return `https://x.com/i/web/status/${externalPostId}`;
  if (platform === "facebook") return `https://www.facebook.com/${externalPostId}`;
  if (platform === "linkedin") return `https://www.linkedin.com/feed/update/${externalPostId}`;
  if (platform === "bluesky" && externalPostId.startsWith("at://")) {
    const parts = externalPostId.slice("at://".length).split("/");
    if (parts.length >= 3) {
      return `https://bsky.app/profile/${parts[0]}/post/${parts[2]}`;
    }
  }
  return null;
}

async function notifyPublishCallback(
  pool: Pool,
  config: ChannelsConfig,
  job: PublishJobRow,
  http: HttpFetch,
): Promise<void> {
  if (!job.callback_url) return;
  const event = await recordWebhookEvent(pool, {
    provider: getChannelAppProvider(job.platform),
    eventType: `publish.${job.status}`,
    scopeProduct: job.scope_product,
    scopeTenantId: job.scope_tenant_id,
    connectionId: job.connection_id,
    callbackUrl: job.callback_url,
    payload: {
      jobId: job.id,
      batchId: job.batch_id,
      externalSourceId: job.external_source_id,
      externalSourceType: job.external_source_type,
      platform: job.platform,
      connectionId: job.connection_id,
      status: job.status,
      externalPostId: job.external_post_id,
      externalUrl: job.external_url,
      publishedAt: iso(job.published_at),
      errorCode: job.error_code,
      errorMessage: job.error_message,
    },
  });
  await dispatchWebhookEvent(pool, config, event, http);
}

export async function executePublishJob(
  pool: Pool,
  config: ChannelsConfig,
  jobId: string,
  deps: PublishDeps = {},
): Promise<ChannelPublishJobResult> {
  const claimed = await pool.query<PublishJobRow>(
    `UPDATE channels.publish_jobs
        SET status = 'processing',
            attempts = attempts + 1,
            updated_at = now()
      WHERE id = $1
        AND status IN ('pending', 'queued')
      RETURNING *`,
    [jobId],
  );
  const job = claimed.rows[0];
  if (!job) {
    const existing = (
      await pool.query<PublishJobRow>(`SELECT * FROM channels.publish_jobs WHERE id = $1`, [jobId])
    ).rows[0];
    if (!existing) missing("Publish job not found");
    return toJobResult(existing);
  }

  const http = deps.fetch ?? fetch;
  const providerOpts = { fetch: http, sleep: deps.sleep };

  try {
    const conn = await ensureFreshConnection(pool, config, job.connection_id, deps);
    const meta = jsonObject(conn.row.metadata);
    const options = jsonObject(job.options);
    const media = Array.isArray(job.media) ? job.media : [];
    const validation = validateTargetPayload(job.platform, job.text, media);
    if (validation) bad(validation.message, validation.reasonCode);

    let externalPostId: string | null = null;
    if (job.platform === "facebook") {
      const firstImg = media.find((m) => m.kind === "image")?.url ?? null;
      const [id] = await publishPostToFacebook(
        conn.accessToken ?? "",
        conn.row.external_account_id,
        job.text,
        firstImg,
        providerOpts,
      );
      externalPostId = id;
    } else if (job.platform === "instagram") {
      const urls = media.filter((m) => m.kind === "image").map((m) => m.url);
      const igOverride =
        typeof options.instagramImageUrl === "string" && options.instagramImageUrl.trim()
          ? [options.instagramImageUrl.trim()]
          : [];
      const [id] = await publishPostToInstagram(
        conn.accessToken ?? "",
        conn.row.external_account_id,
        meta,
        igOverride.length ? igOverride : urls,
        job.text,
        providerOpts,
      );
      externalPostId = id;
    } else if (job.platform === "threads") {
      const firstImg = media.find((m) => m.kind === "image")?.url ?? null;
      if (!conn.row.external_account_id) bad("Threads connection is missing an account identifier");
      const [id] = await publishPostToThreads(
        conn.accessToken ?? "",
        conn.row.external_account_id,
        job.text,
        firstImg,
        providerOpts,
      );
      externalPostId = id;
    } else if (job.platform === "x") {
      const images = await fetchMediaBytes(media, http);
      const [id] = await publishPostToX(conn.accessToken ?? "", job.text, images, providerOpts);
      externalPostId = id;
    } else if (job.platform === "linkedin") {
      const images = await fetchMediaBytes(media.slice(0, 1), http);
      const [id] = await publishPostToLinkedin(
        conn.accessToken ?? "",
        conn.row.external_account_id,
        meta,
        job.text,
        images[0] ?? null,
        providerOpts,
      );
      externalPostId = id;
    } else if (job.platform === "tiktok") {
      const firstMedia = media[0];
      const mergedMeta = {
        ...meta,
        tiktokConsent:
          typeof options.tiktokConsent === "boolean"
            ? options.tiktokConsent
            : meta.tiktokConsent === true || Boolean(job.batch_id),
        tiktokMediaUrl:
          typeof options.tiktokMediaUrl === "string" && options.tiktokMediaUrl.trim()
            ? options.tiktokMediaUrl.trim()
            : firstMedia?.url,
        tiktokMediaType:
          typeof options.tiktokMediaType === "string"
            ? options.tiktokMediaType
            : firstMedia?.kind === "image"
              ? "PHOTO"
              : "VIDEO",
        tiktokPrivacyLevel:
          typeof options.tiktokPrivacyLevel === "string"
            ? options.tiktokPrivacyLevel
            : "SELF_ONLY",
      };
      const [id] = await publishPostToTiktok(conn.accessToken ?? "", mergedMeta, job.text, providerOpts);
      externalPostId = id;
    } else if (job.platform === "bluesky") {
      if (!conn.accessToken || !conn.dpopPrivateKey || typeof meta.pdsUrl !== "string" || !conn.row.external_account_id) {
        bad("Bluesky connection is incomplete; reconnect required", "needs_reauth");
      }
      const images = await fetchMediaBytes(media, http);
      const [uri, nextNonce] = await createBlueskyPost(
        meta.pdsUrl as string,
        conn.row.external_account_id,
        job.text,
        images.map((img) => ({
          bytes: img.bytes,
          mimeType: img.mime_type,
          altText: img.alt_text,
        })),
        conn.accessToken,
        conn.dpopPrivateKey,
        typeof meta.dpopNonce === "string" ? meta.dpopNonce : null,
        deps.blueskyTransport,
      );
      externalPostId = uri;
      if (nextNonce !== undefined) {
        await pool.query(
          `UPDATE channels.connections
              SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
            WHERE id = $1`,
          [conn.row.id, JSON.stringify({ dpopNonce: nextNonce })],
        );
      }
    }

    const externalUrl = buildExternalUrl(job.platform, externalPostId);
    const updated = (
      await pool.query<PublishJobRow>(
        `UPDATE channels.publish_jobs
            SET status = 'published',
                published_at = now(),
                external_post_id = $2,
                external_url = $3,
                error_code = NULL,
                error_message = NULL,
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [job.id, externalPostId, externalUrl],
      )
    ).rows[0]!;
    await refreshBatchStatus(pool, updated.batch_id);
    await notifyPublishCallback(pool, config, updated, http);
    return toJobResult(updated);
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "publish_failed";
    const message = safeErrorMessage(error, "Publishing failed");
    const updated = (
      await pool.query<PublishJobRow>(
        `UPDATE channels.publish_jobs
            SET status = 'failed',
                error_code = $2,
                error_message = $3,
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [job.id, code, message],
      )
    ).rows[0]!;
    await refreshBatchStatus(pool, updated.batch_id);
    await notifyPublishCallback(pool, config, updated, http);
    return toJobResult(updated);
  }
}

async function refreshBatchStatus(pool: Pool, batchId: string | null): Promise<string | null> {
  if (!batchId) return null;
  const counts = (
    await pool.query<{
      total: string;
      published: string;
      failed: string;
      processing: string;
      canceled: string;
    }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE status = 'published')::text AS published,
              count(*) FILTER (WHERE status = 'failed')::text AS failed,
              count(*) FILTER (WHERE status IN ('pending', 'queued', 'processing'))::text AS processing,
              count(*) FILTER (WHERE status = 'canceled')::text AS canceled
         FROM channels.publish_jobs
        WHERE batch_id = $1`,
      [batchId],
    )
  ).rows[0];
  if (!counts) return null;
  const total = Number(counts.total);
  const published = Number(counts.published);
  const failed = Number(counts.failed);
  const processing = Number(counts.processing);
  const canceled = Number(counts.canceled);

  const status =
    total === 0
      ? "FAILED"
      : published === total
        ? "SUCCEEDED"
        : processing > 0
          ? "PROCESSING"
          : published > 0 && failed + canceled > 0
            ? "PARTIAL"
            : failed + canceled === total
              ? "FAILED"
              : "PARTIAL";

  await pool.query(
    `UPDATE channels.publish_batches
        SET status = $2, updated_at = now()
      WHERE id = $1`,
    [batchId, status],
  );
  return status;
}

export async function enqueuePublishTarget(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelPublishTargetRequest,
  executeImmediate = true,
  deps: PublishDeps = {},
): Promise<ChannelPublishJobResult> {
  await getConnectionRow(pool, input.scope, input.connectionId);
  const existing = (
    await pool.query<PublishJobRow>(
      `SELECT * FROM channels.publish_jobs
        WHERE scope_product = $1 AND scope_tenant_id = $2 AND idempotency_key = $3
        LIMIT 1`,
      [input.scope.product, input.scope.tenantId, input.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    return toJobResult(existing);
  }

  const scheduledDate = input.scheduledFor ? new Date(input.scheduledFor) : null;
  const isFutureSchedule = scheduledDate !== null && scheduledDate.getTime() > Date.now() + 5_000;
  const id = `pjob_${randomUUID().replaceAll("-", "")}`;

  const created = (
    await pool.query<PublishJobRow>(
      `INSERT INTO channels.publish_jobs (
         id, batch_id, scope_product, scope_tenant_id, connection_id, platform,
         idempotency_key, status, text, media, options, scheduled_for,
         external_source_id, external_source_type, callback_url, next_attempt_at
       ) VALUES (
         $1, NULL, $2, $3, $4, $5, $6, 'queued', $7, $8::jsonb, $9::jsonb, $10,
         $11, $12, $13, COALESCE($10, now())
       ) RETURNING *`,
      [
        id,
        input.scope.product,
        input.scope.tenantId,
        input.connectionId,
        input.platform,
        input.idempotencyKey,
        input.text,
        JSON.stringify(input.media ?? []),
        JSON.stringify(input.options ?? {}),
        scheduledDate,
        input.externalSourceId,
        input.externalSourceType,
        input.callbackUrl ?? null,
      ],
    )
  ).rows[0]!;

  if (executeImmediate && !isFutureSchedule) {
    return executePublishJob(pool, config, created.id, deps);
  }
  return toJobResult(created);
}

export async function enqueuePublishBatch(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelPublishBatchRequest,
  deps: PublishDeps = {},
): Promise<ChannelPublishBatchResponse> {
  const batchId = input.batchId ?? `pbat_${randomUUID().replaceAll("-", "")}`;
  const jobs = await transaction(pool, async (tx) => {
    await tx.query(
      `INSERT INTO channels.publish_batches (
         id, scope_product, scope_tenant_id, external_source_id, external_source_type, status
       ) VALUES ($1, $2, $3, $4, $5, 'QUEUED')
       ON CONFLICT (id) DO NOTHING`,
      [
        batchId,
        input.scope.product,
        input.scope.tenantId,
        input.externalSourceId,
        input.externalSourceType,
      ],
    );

    const createdJobs: PublishJobRow[] = [];
    for (const target of input.targets) {
      const conn = (
        await tx.query<ConnectionRow>(
          `SELECT * FROM channels.connections
            WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3`,
          [target.connectionId, input.scope.product, input.scope.tenantId],
        )
      ).rows[0];
      if (!conn) missing(`Channel connection not found: ${target.connectionId}`);

      const existing = (
        await tx.query<PublishJobRow>(
          `SELECT * FROM channels.publish_jobs
            WHERE scope_product = $1 AND scope_tenant_id = $2 AND idempotency_key = $3
            LIMIT 1`,
          [input.scope.product, input.scope.tenantId, target.idempotencyKey],
        )
      ).rows[0];
      if (existing) {
        createdJobs.push(existing);
        continue;
      }

      const scheduledFor = target.scheduledFor ?? input.scheduledFor ?? null;
      const scheduledDate = scheduledFor ? new Date(scheduledFor) : null;
      const row = (
        await tx.query<PublishJobRow>(
          `INSERT INTO channels.publish_jobs (
             id, batch_id, scope_product, scope_tenant_id, connection_id, platform,
             idempotency_key, status, text, media, options, scheduled_for,
             external_source_id, external_source_type, callback_url, next_attempt_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, 'queued', $8, $9::jsonb, $10::jsonb, $11,
             $12, $13, $14, COALESCE($11, now())
           ) RETURNING *`,
          [
            `pjob_${randomUUID().replaceAll("-", "")}`,
            batchId,
            input.scope.product,
            input.scope.tenantId,
            target.connectionId,
            target.platform,
            target.idempotencyKey,
            target.text,
            JSON.stringify(target.media ?? []),
            JSON.stringify(target.options ?? {}),
            scheduledDate,
            target.externalSourceId,
            target.externalSourceType,
            target.callbackUrl ?? null,
          ],
        )
      ).rows[0]!;
      createdJobs.push(row);
    }
    return createdJobs;
  });

  const results: ChannelPublishJobResult[] = [];
  const shouldExecute = input.executeImmediate !== false;
  for (const job of jobs) {
    const isFuture = job.scheduled_for !== null && job.scheduled_for.getTime() > Date.now() + 5_000;
    if (shouldExecute && !isFuture && (job.status === "queued" || job.status === "pending")) {
      results.push(await executePublishJob(pool, config, job.id, deps));
    } else {
      results.push(toJobResult(job));
    }
  }

  const batchStatus = (await refreshBatchStatus(pool, batchId)) ?? "QUEUED";
  return {
    batchId,
    status: batchStatus,
    jobs: results,
  };
}

export async function getPublishJob(
  pool: Pool,
  scope: ChannelProductScope,
  jobId: string,
): Promise<ChannelPublishJobResult> {
  const row = (
    await pool.query<PublishJobRow>(
      `SELECT * FROM channels.publish_jobs
        WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3
        LIMIT 1`,
      [jobId, scope.product, scope.tenantId],
    )
  ).rows[0];
  if (!row) missing("Publish job not found");
  return toJobResult(row);
}

export async function actOnPublishJob(
  pool: Pool,
  config: ChannelsConfig,
  jobId: string,
  input: ChannelPublishJobActionRequest,
  deps: PublishDeps = {},
): Promise<ChannelPublishJobResult> {
  const row = (
    await pool.query<PublishJobRow>(
      `SELECT * FROM channels.publish_jobs
        WHERE id = $1 AND scope_product = $2 AND scope_tenant_id = $3
        LIMIT 1`,
      [jobId, input.scope.product, input.scope.tenantId],
    )
  ).rows[0];
  if (!row) missing("Publish job not found");

  if (input.action === "cancel") {
    if (!["pending", "queued", "failed"].includes(row.status)) {
      conflict(`Cannot cancel publish job in ${row.status} state`);
    }
    const updated = (
      await pool.query<PublishJobRow>(
        `UPDATE channels.publish_jobs
            SET status = 'canceled', updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [row.id],
      )
    ).rows[0]!;
    await refreshBatchStatus(pool, updated.batch_id);
    return toJobResult(updated);
  }

  if (input.action === "retry") {
    if (row.status !== "failed") {
      conflict("Only failed publish jobs can be retried");
    }
    await pool.query(
      `UPDATE channels.publish_jobs
          SET status = 'queued',
              error_code = NULL,
              error_message = NULL,
              scheduled_for = now(),
              next_attempt_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [row.id],
    );
    return executePublishJob(pool, config, row.id, deps);
  }

  // run_now
  if (!["pending", "queued"].includes(row.status)) {
    conflict(`Cannot run publish job in ${row.status} state`);
  }
  await pool.query(
    `UPDATE channels.publish_jobs
        SET scheduled_for = now(),
            next_attempt_at = now(),
            updated_at = now()
      WHERE id = $1`,
    [row.id],
  );
  return executePublishJob(pool, config, row.id, deps);
}

export async function updatePublishedPost(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelPublishedUpdateRequest,
  deps: PublishDeps = {},
): Promise<{ updated: boolean; externalPostId: string }> {
  if (input.platform !== "facebook") {
    bad("Live editing published posts is supported for Facebook Page posts only");
  }
  await getConnectionRow(pool, input.scope, input.connectionId);
  const conn = await ensureFreshConnection(pool, config, input.connectionId, deps);
  if (!conn.accessToken || !conn.row.external_account_id) {
    bad("Facebook Page connection is missing credentials");
  }
  const targetId = facebookPublishedMutationTarget(input.externalPostId, input.metadata);
  const resolvedId = await resolveFacebookPostForUpdate(
    conn.accessToken,
    conn.row.external_account_id,
    targetId,
    Boolean(input.removePhoto),
    { fetch: deps.fetch ?? fetch },
  );
  await updateFacebookPostMessage(
    conn.accessToken,
    resolvedId,
    input.text,
    { fetch: deps.fetch ?? fetch },
    Boolean(input.removePhoto),
  );
  return { updated: true, externalPostId: resolvedId };
}

export async function deletePublishedPost(
  pool: Pool,
  config: ChannelsConfig,
  input: ChannelPublishedDeleteRequest,
  deps: PublishDeps = {},
): Promise<{ deleted: boolean; externalPostId: string }> {
  await getConnectionRow(pool, input.scope, input.connectionId);
  const conn = await ensureFreshConnection(pool, config, input.connectionId, deps);
  const meta = {
    ...jsonObject(conn.row.metadata),
    ...jsonObject(input.metadata),
  };

  if (input.platform === "bluesky") {
    if (!conn.accessToken || !conn.dpopPrivateKey || typeof meta.pdsUrl !== "string" || !conn.row.external_account_id) {
      bad("Bluesky connection is incomplete; reconnect required");
    }
    await deleteBlueskyPost(
      meta.pdsUrl,
      conn.row.external_account_id,
      input.externalPostId,
      conn.accessToken,
      conn.dpopPrivateKey,
      typeof meta.dpopNonce === "string" ? meta.dpopNonce : null,
      deps.blueskyTransport,
    );
    return { deleted: true, externalPostId: input.externalPostId };
  }

  const targetId =
    input.platform === "facebook"
      ? facebookPublishedMutationTarget(input.externalPostId, input.metadata)
      : input.externalPostId;
  await deletePostFromProvider(
    input.platform,
    conn.accessToken ?? "",
    conn.row.external_account_id,
    meta,
    targetId,
    { fetch: deps.fetch ?? fetch },
  );
  return { deleted: true, externalPostId: targetId };
}

export async function processDuePublishJobs(
  pool: Pool,
  config: ChannelsConfig,
  limit: number,
  deps: PublishDeps = {},
): Promise<number> {
  const rows = await pool.query<{ id: string }>(
    `SELECT id FROM channels.publish_jobs
      WHERE status IN ('pending', 'queued')
        AND (scheduled_for IS NULL OR scheduled_for <= now())
        AND next_attempt_at <= now()
      ORDER BY COALESCE(scheduled_for, next_attempt_at) ASC
      LIMIT $1`,
    [Math.max(1, Math.min(200, limit))],
  );
  let count = 0;
  for (const row of rows.rows) {
    await executePublishJob(pool, config, row.id, deps);
    count++;
  }
  return count;
}
