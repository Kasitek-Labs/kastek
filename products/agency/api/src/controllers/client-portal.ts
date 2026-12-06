import type { FastifyInstance } from "fastify";
import type { TenantContext } from "../context.js";
import {
  extractTenantClientUserSession,
  requireClientScopedConversation,
} from "../middleware.js";
import { missing } from "../error.js";
import { count, id } from "./read-helpers.js";
import { SQL } from "./client-portal-sql.js";
import { createId } from "@paralleldrive/cuid2";
import { agencyObjectStore, DEFAULT_S3_MEDIA_MAX_BYTES } from "../object-store.js";
import { bad } from "../error.js";

export function registerClientPortalRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  app.get("/api/client/overview", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    const r = (
      await context.pool.query(SQL.get_overview[0], [
        s.workspace_id,
        s.tenant_client_id,
      ])
    ).rows[0];
    return {
      overview: {
        workspaceId: s.workspace_id,
        workspaceSlug: s.workspace_slug,
        tenantClientId: s.tenant_client_id,
        tenantClientName: s.tenant_client_name,
        totalUsers: count(r.total_users),
        totalConversations: count(r.total_conversations),
        openConversations: count(r.unread_or_open_conversations),
        totalMessages: count(r.total_messages),
      },
    };
  });
  app.get("/api/client/work", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    return {
      work: (
        await context.pool.query(
          `SELECT d.id,c.name AS campaign_name,d.title,d.type,d.channel,d.content,d.external_url,d.updated_at
           FROM workspace_deliverables d
           LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
           WHERE d.workspace_id=$1 AND d.status='published'
           ORDER BY d.updated_at DESC`,
          [s.workspace_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        campaignName: row.campaign_name ?? null,
        title: row.title,
        type: row.type,
        channel: row.channel,
        content: row.content ?? {},
        externalUrl: row.external_url,
        updatedAt: row.updated_at,
      })),
    };
  });

  app.get("/api/client/content", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    const deliverables = (
      await context.pool.query(
        `SELECT d.*, c.name AS campaign_name
         FROM workspace_deliverables d
         LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
         WHERE d.workspace_id=$1
           AND d.status IN ('client_review','changes_requested','approved','scheduled','processing','published','failed')
         ORDER BY COALESCE(d.publish_at, d.due_at, d.updated_at) DESC`,
        [s.workspace_id],
      )
    ).rows;
    const ids = deliverables.map((row) => String(row.id));
    const assetRows = ids.length
      ? (
          await context.pool.query(
            `SELECT DISTINCT ON (link.deliverable_id, a.id)
                    link.deliverable_id, link.position, link.alt_text,
                    a.id, a.kind, a.filename, a.display_name, a.content_type, a.byte_size, a.default_alt_text
             FROM (
               SELECT deliverable_id, asset_id, position, alt_text FROM workspace_deliverable_assets WHERE deliverable_id = ANY($1::text[])
               UNION ALL
               SELECT deliverable_id, id AS asset_id, 0 AS position, default_alt_text AS alt_text FROM workspace_assets WHERE deliverable_id = ANY($1::text[])
             ) link
             JOIN workspace_assets a ON a.id = link.asset_id
             WHERE a.workspace_id=$2 AND a.archived_at IS NULL
             ORDER BY link.deliverable_id, a.id, link.position ASC`,
            [ids, s.workspace_id],
          )
        ).rows
      : [];
    const byDeliverable = new Map<string, Array<Record<string, unknown>>>();
    for (const asset of assetRows) {
      const key = String(asset.deliverable_id);
      const list = byDeliverable.get(key) ?? [];
      list.push({
        id: asset.id,
        kind: asset.kind,
        filename: asset.filename,
        displayName: asset.display_name ?? null,
        contentType: asset.content_type,
        byteSize: Number(asset.byte_size),
        position: Number(asset.position ?? 0),
        altText: asset.alt_text ?? asset.default_alt_text ?? null,
        url: `/api/tenant/api/client/assets/${asset.id}/content`,
      });
      byDeliverable.set(key, list);
    }
    return {
      items: deliverables.map((row) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        campaignId: row.campaign_id ?? null,
        campaignName: row.campaign_name ?? null,
        title: row.title,
        type: row.type,
        channel: row.channel ?? null,
        channelFormat: row.channel_format ?? null,
        contentGroupId: row.content_group_id ?? null,
        status: row.status,
        dueAt: row.due_at ?? null,
        publishAt: row.publish_at ?? null,
        publishedAt: row.published_at ?? null,
        timezone: row.timezone ?? "UTC",
        content: row.content ?? {},
        metadata: row.metadata ?? {},
        externalUrl: row.external_url ?? null,
        assets: (byDeliverable.get(String(row.id)) ?? []).sort(
          (a, b) => Number(a.position ?? 0) - Number(b.position ?? 0),
        ),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/client/deliverables/:id",
    async (request) => {
      const s = await extractTenantClientUserSession(request, context);
      const row = (
        await context.pool.query(
          `SELECT d.*, c.name AS campaign_name
           FROM workspace_deliverables d
           LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
           WHERE d.workspace_id=$1 AND d.id=$2
             AND d.status IN ('client_review','changes_requested','approved','scheduled','processing','published','failed')
           LIMIT 1`,
          [s.workspace_id, request.params.id],
        )
      ).rows[0];
      if (!row) throw missing("deliverable not found");
      const assets = (
        await context.pool.query(
          `SELECT DISTINCT ON (a.id)
                  link.position, link.alt_text,
                  a.id, a.kind, a.filename, a.display_name, a.content_type, a.byte_size, a.default_alt_text
           FROM (
             SELECT deliverable_id, asset_id, position, alt_text FROM workspace_deliverable_assets WHERE deliverable_id=$1
             UNION ALL
             SELECT deliverable_id, id AS asset_id, 0 AS position, default_alt_text AS alt_text FROM workspace_assets WHERE deliverable_id=$1
           ) link
           JOIN workspace_assets a ON a.id = link.asset_id
           WHERE a.workspace_id=$2 AND a.archived_at IS NULL
           ORDER BY a.id, link.position ASC`,
          [request.params.id, s.workspace_id],
        )
      ).rows.map((asset) => ({
        id: asset.id,
        kind: asset.kind,
        filename: asset.filename,
        displayName: asset.display_name ?? null,
        contentType: asset.content_type,
        byteSize: Number(asset.byte_size),
        position: Number(asset.position ?? 0),
        altText: asset.alt_text ?? asset.default_alt_text ?? null,
        url: `/api/tenant/api/client/assets/${asset.id}/content`,
      }));
      const comments = (
        await context.pool.query(
          `SELECT c.*,tu.name AS tenant_name,tu.email AS tenant_email,cu.name AS client_name,cu.email AS client_email
           FROM workspace_deliverable_comments c
           LEFT JOIN tenant_users tu ON c.author_type='tenant_user' AND tu.id=c.author_id
           LEFT JOIN tenant_client_users cu ON c.author_type='client_user' AND cu.id=c.author_id
           WHERE c.deliverable_id=$1 ORDER BY c.created_at ASC`,
          [request.params.id],
        )
      ).rows.map((comment) => ({
        id: comment.id,
        body: comment.body,
        author: {
          type: comment.author_type,
          id: comment.author_id,
          name: comment.author_type === "tenant_user" ? comment.tenant_name ?? null : comment.client_name ?? null,
          email: comment.author_type === "tenant_user" ? comment.tenant_email ?? null : comment.client_email ?? null,
        },
        resolvedAt: comment.resolved_at ?? null,
        createdAt: comment.created_at,
      }));
      const approvals = (
        await context.pool.query(
          `SELECT id,actor_type,actor_id,decision,note,created_at
           FROM workspace_approval_events WHERE deliverable_id=$1 ORDER BY created_at DESC`,
          [request.params.id],
        )
      ).rows;
      return {
        deliverable: {
          id: row.id,
          workspaceId: row.workspace_id,
          campaignId: row.campaign_id ?? null,
          campaignName: row.campaign_name ?? null,
          title: row.title,
          type: row.type,
          channel: row.channel ?? null,
          channelFormat: row.channel_format ?? null,
          contentGroupId: row.content_group_id ?? null,
          status: row.status,
          dueAt: row.due_at ?? null,
          publishAt: row.publish_at ?? null,
          publishedAt: row.published_at ?? null,
          timezone: row.timezone ?? "UTC",
          content: row.content ?? {},
          metadata: row.metadata ?? {},
          externalUrl: row.external_url ?? null,
          assets,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
        comments,
        approvals,
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/client/deliverables/:id/decision",
    async (request) => {
      const s = await extractTenantClientUserSession(request, context);
      const body = (request.body ?? {}) as { decision?: unknown; note?: unknown };
      const decision = typeof body.decision === "string" ? body.decision.trim() : "";
      if (decision !== "approved" && decision !== "changes_requested") {
        throw bad("decision must be approved or changes_requested");
      }
      const note =
        typeof body.note === "string" && body.note.trim()
          ? body.note.trim().slice(0, 2000)
          : null;
      if (decision === "changes_requested" && !note) {
        throw bad("Explain what needs to change");
      }
      const current = (
        await context.pool.query(
          `SELECT * FROM workspace_deliverables WHERE workspace_id=$1 AND id=$2 LIMIT 1`,
          [s.workspace_id, request.params.id],
        )
      ).rows[0];
      if (!current) throw missing("deliverable not found");
      if (current.status !== "client_review") {
        throw bad("deliverable is not awaiting approval");
      }
      const nextStatus = decision === "approved" ? "approved" : "changes_requested";
      const updated = (
        await context.pool.query(
          `UPDATE workspace_deliverables SET status=$1, updated_at=NOW()
           WHERE workspace_id=$2 AND id=$3 RETURNING *`,
          [nextStatus, s.workspace_id, request.params.id],
        )
      ).rows[0]!;
      await context.pool.query(
        `INSERT INTO workspace_approval_events(id,deliverable_id,actor_type,actor_id,decision,note,created_at)
         VALUES($1,$2,'client_user',$3,$4,$5,NOW())`,
        [createId(), request.params.id, s.tenant_client_user_id, decision, note],
      );
      await context.pool.query(
        `INSERT INTO audit_logs(id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at)
         VALUES($1,$2,'client_user',$3,$4,'deliverable',$5,$6,NOW())`,
        [
          createId(),
          s.workspace_id,
          s.tenant_client_user_id,
          decision === "approved" ? "deliverable.approved" : "deliverable.changes_requested",
          request.params.id,
          JSON.stringify({ note }),
        ],
      );
      return {
        deliverable: {
          id: updated.id,
          status: updated.status,
          updatedAt: updated.updated_at,
        },
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/client/deliverables/:id/comments",
    async (request, reply) => {
      const s = await extractTenantClientUserSession(request, context);
      const body = (request.body ?? {}) as { body?: unknown };
      const text = typeof body.body === "string" ? body.body.trim() : "";
      if (!text) throw bad("body is required");
      if (text.length > 4000) throw bad("body is too long");
      const current = (
        await context.pool.query(
          `SELECT id FROM workspace_deliverables
           WHERE workspace_id=$1 AND id=$2
             AND status IN ('client_review','changes_requested','approved','scheduled','processing','published','failed')
           LIMIT 1`,
          [s.workspace_id, request.params.id],
        )
      ).rows[0];
      if (!current) throw missing("deliverable not found");
      const commentId = createId();
      const row = (
        await context.pool.query(
          `INSERT INTO workspace_deliverable_comments(id,deliverable_id,author_type,author_id,body,created_at,updated_at)
           VALUES($1,$2,'client_user',$3,$4,NOW(),NOW()) RETURNING *`,
          [commentId, request.params.id, s.tenant_client_user_id, text],
        )
      ).rows[0]!;
      return reply.code(201).send({
        comment: {
          id: row.id,
          body: row.body,
          author: {
            type: "client_user",
            id: s.tenant_client_user_id,
            name: s.name ?? null,
            email: s.email,
          },
          resolvedAt: row.resolved_at ?? null,
          createdAt: row.created_at,
        },
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/client/assets/:id/content",
    async (request, reply) => {
      const q = request.query as { workspace?: string };
      if (!request.headers["x-kasitek-tenant-slug"] && typeof q.workspace === "string" && q.workspace.trim()) {
        request.headers["x-kasitek-tenant-slug"] = q.workspace.trim();
      }
      const s = await extractTenantClientUserSession(request, context);
      const row = (
        await context.pool.query(
          `SELECT filename,content_type,bytes,storage_key FROM workspace_assets WHERE id=$1 AND workspace_id=$2 LIMIT 1`,
          [request.params.id, s.workspace_id],
        )
      ).rows[0];
      if (!row) throw missing("asset not found");
      let assetBytes = row.bytes as Buffer | null;
      if (!assetBytes && row.storage_key) {
        const store = agencyObjectStore(context, DEFAULT_S3_MEDIA_MAX_BYTES);
        if (!store) throw missing("asset not found");
        assetBytes = await store.get(String(row.storage_key));
      }
      if (!assetBytes) throw missing("asset not found");
      const filename = String(row.filename).replace(/["\r\n]/g, "_");
      return reply
        .type(String(row.content_type || "application/octet-stream"))
        .header("Content-Disposition", `inline; filename="${filename}"`)
        .send(assetBytes);
    },
  );

  app.get("/api/client/reports", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    return {
      campaigns: (
        await context.pool.query(
          `SELECT c.id,c.name,c.objective,c.status,
                  (SELECT COUNT(*) FROM workspace_campaign_metrics m WHERE m.campaign_id=c.id) AS metric_count,
                  (SELECT m.period_end FROM workspace_campaign_metrics m WHERE m.campaign_id=c.id ORDER BY m.period_end DESC LIMIT 1) AS latest_period,
                  (SELECT m.metrics FROM workspace_campaign_metrics m WHERE m.campaign_id=c.id ORDER BY m.period_end DESC LIMIT 1) AS latest_metrics
           FROM workspace_campaigns c
           WHERE c.workspace_id=$1 AND c.status<>'archived'
           ORDER BY c.updated_at DESC`,
          [s.workspace_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        name: row.name,
        objective: row.objective ?? "",
        status: row.status,
        metricCount: Number(row.metric_count ?? 0),
        latestPeriod: row.latest_period,
        latestMetrics: row.latest_metrics ?? {},
      })),
    };
  });

  app.get("/api/client/conversations", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    return {
      conversations: (
        await context.pool.query(SQL.list_conversations[0], [
          s.workspace_id,
          s.tenant_client_id,
        ])
      ).rows,
    };
  });
  app.get("/api/client/conversations/:id", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    const conversation = id(request);
    await requireClientScopedConversation(
      context.pool,
      s.workspace_id,
      s.tenant_client_id,
      conversation,
    );
    const row = (
      await context.pool.query(SQL.get_conversation[0], [
        s.workspace_id,
        s.tenant_client_id,
        conversation,
      ])
    ).rows[0];
    if (!row) throw missing("conversation not found");
    return { conversation: row };
  });
  app.get("/api/client/conversations/:id/messages", async (request) => {
    const s = await extractTenantClientUserSession(request, context);
    const conversation = id(request);
    await requireClientScopedConversation(
      context.pool,
      s.workspace_id,
      s.tenant_client_id,
      conversation,
    );
    return {
      conversationId: conversation,
      messages: (
        await context.pool.query(SQL.list_messages[0], [
          s.workspace_id,
          conversation,
        ])
      ).rows,
    };
  });
}
