import type { FastifyInstance } from "fastify";
import type { TenantContext } from "../context.js";
import {
  extractTenantClientUserSession,
  requireClientScopedConversation,
} from "../middleware.js";
import { missing } from "../error.js";
import { count, id } from "./read-helpers.js";
import { SQL } from "./client-portal-sql.js";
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
           JOIN workspace_campaigns c ON c.id=d.campaign_id
           WHERE d.workspace_id=$1 AND d.status='published'
           ORDER BY d.updated_at DESC`,
          [s.workspace_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        campaignName: row.campaign_name,
        title: row.title,
        type: row.type,
        channel: row.channel,
        content: row.content ?? {},
        externalUrl: row.external_url,
        updatedAt: row.updated_at,
      })),
    };
  });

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
