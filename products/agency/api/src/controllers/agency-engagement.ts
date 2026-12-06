import type { FastifyInstance } from "fastify";
import { createId } from "@paralleldrive/cuid2";
import type { TenantContext } from "../context.js";
import { bad, forbidden, missing } from "../error.js";
import {
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
} from "../agency-session.js";
import { ownedBusiness } from "./agency-console.js";

type Row = Record<string, unknown>;

function number(value: unknown) {
  return Number(value ?? 0);
}

function campaignView(row: Row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    objective: row.objective ?? "",
    brief: row.brief ?? "",
    status: row.status,
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    budgetMinor: row.budget_minor == null ? null : String(row.budget_minor),
    currency: row.currency ?? "USD",
    channels: Array.isArray(row.channels) ? row.channels : [],
    kpi: row.kpi ?? {},
    deliverableCount: number(row.deliverable_count),
    pendingApprovalCount: number(row.pending_approval_count),
    completedCount: number(row.completed_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function approvalView(row: Row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    clientId: row.client_id,
    clientName: row.client_name,
    clientSlug: row.client_slug,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    title: row.title,
    type: row.type,
    channel: row.channel ?? null,
    status: row.status,
    dueAt: row.due_at ?? null,
    updatedAt: row.updated_at,
  };
}

function activityView(row: Row) {
  return {
    id: row.id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    workspaceId: row.workspace_id,
    clientName: row.client_name ?? null,
    createdAt: row.created_at,
  };
}

async function audit(
  context: TenantContext,
  agencyId: string,
  actor: string,
  action: string,
  workspaceId: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) {
  await context.pool.query(
    `INSERT INTO audit_logs(id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at)
     VALUES($1,$2,'agency_identity',$3,$4,$5,$6,$7,NOW())`,
    [createId(), workspaceId, actor, action, entityType, entityId, JSON.stringify(metadata)],
  );
}

export function registerAgencyEngagementRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  app.get("/api/agency/overview", async (request) => {
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ["owner", "admin", "member"]);
    const totals = (
      await context.pool.query(
        `SELECT
           (SELECT COUNT(*) FROM agency_businesses b JOIN workspaces w ON w.id=b.workspace_id
             WHERE b.agency_id=$1 AND w.status='active') AS clients,
           (SELECT COUNT(*) FROM workspace_campaigns c JOIN agency_businesses b ON b.workspace_id=c.workspace_id
             WHERE b.agency_id=$1 AND c.status='active') AS active_campaigns,
           (SELECT COUNT(*) FROM workspace_deliverables d JOIN agency_businesses b ON b.workspace_id=d.workspace_id
             WHERE b.agency_id=$1 AND d.status='client_review') AS pending_approvals,
           (SELECT COUNT(*) FROM workspace_campaigns c JOIN agency_businesses b ON b.workspace_id=c.workspace_id
             WHERE b.agency_id=$1 AND c.status<>'archived') AS total_campaigns,
           (SELECT COUNT(*) FROM workspace_deliverables d JOIN agency_businesses b ON b.workspace_id=d.workspace_id
             WHERE b.agency_id=$1 AND d.status<>'archived') AS total_deliverables,
           (SELECT COUNT(*) FROM workspace_deliverables d JOIN agency_businesses b ON b.workspace_id=d.workspace_id
             WHERE b.agency_id=$1 AND d.status IN ('approved','scheduled','published')) AS completed,
           (SELECT COUNT(*) FROM workspace_deliverables d JOIN agency_businesses b ON b.workspace_id=d.workspace_id
             WHERE b.agency_id=$1 AND d.status IN ('draft','internal_review','changes_requested')
               AND d.due_at IS NOT NULL AND d.due_at >= NOW() AND d.due_at < NOW() + INTERVAL '7 days') AS due_soon`,
        [session.agency_id],
      )
    ).rows[0]!;

    const clients = (
      await context.pool.query(
        `SELECT w.id,w.slug,w.display_name,w.status,
                (SELECT COUNT(*) FROM workspace_campaigns c WHERE c.workspace_id=w.id AND c.status='active') AS active_campaigns,
                (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.workspace_id=w.id AND d.status='client_review') AS pending_approvals,
                (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.workspace_id=w.id AND d.status IN ('draft','internal_review','changes_requested')
                  AND d.due_at IS NOT NULL AND d.due_at >= NOW() AND d.due_at < NOW() + INTERVAL '7 days') AS due_soon,
                (SELECT MAX(x.updated_at) FROM (
                   SELECT updated_at FROM workspace_campaigns WHERE workspace_id=w.id
                   UNION ALL
                   SELECT updated_at FROM workspace_deliverables WHERE workspace_id=w.id
                 ) x) AS last_activity_at
         FROM agency_businesses b
         JOIN workspaces w ON w.id=b.workspace_id
         WHERE b.agency_id=$1 AND w.status='active'
         ORDER BY last_activity_at DESC NULLS LAST, w.display_name ASC`,
        [session.agency_id],
      )
    ).rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      displayName: row.display_name,
      status: row.status,
      activeCampaigns: number(row.active_campaigns),
      pendingApprovals: number(row.pending_approvals),
      dueSoon: number(row.due_soon),
      lastActivityAt: row.last_activity_at ?? null,
    }));

    const recentActivity = (
      await context.pool.query(
        `SELECT a.id,a.action,a.entity_type,a.entity_id,a.workspace_id,w.display_name AS client_name,a.created_at
         FROM audit_logs a
         JOIN agency_businesses b ON b.workspace_id=a.workspace_id
         JOIN workspaces w ON w.id=a.workspace_id
         WHERE b.agency_id=$1
         ORDER BY a.created_at DESC
         LIMIT 8`,
        [session.agency_id],
      )
    ).rows.map(activityView);

    return {
      overview: {
        clients: number(totals.clients),
        activeCampaigns: number(totals.active_campaigns),
        pendingApprovals: number(totals.pending_approvals),
        completed: number(totals.completed),
        dueSoon: number(totals.due_soon),
        totalCampaigns: number(totals.total_campaigns),
        totalDeliverables: number(totals.total_deliverables),
      },
      clients,
      recentActivity,
    };
  });

  app.get("/api/agency/content", async (request) => {
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ["owner", "admin", "member"]);
    const query = request.query as { from?: string; to?: string; limit?: string };
    const from = query.from ? new Date(query.from) : new Date();
    const to = query.to
      ? new Date(query.to)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw bad("from and to must be valid dates with from before to");
    }
    const limit = Math.min(Math.max(Number(query.limit ?? 100), 1), 200);
    const rows = (
      await context.pool.query(
        `SELECT d.id,d.workspace_id,w.id AS client_id,w.display_name AS client_name,w.slug AS client_slug,
                d.campaign_id,c.name AS campaign_name,d.title,d.type,d.channel,d.channel_format,
                d.status,d.publish_at,d.published_at,d.due_at,d.updated_at
           FROM workspace_deliverables d
           JOIN agency_businesses b ON b.workspace_id=d.workspace_id
           JOIN workspaces w ON w.id=d.workspace_id
           LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
          WHERE b.agency_id=$1 AND w.status='active' AND d.status<>'archived'
            AND (
              (d.publish_at IS NOT NULL AND d.publish_at >= $2 AND d.publish_at <= $3)
              OR d.status='client_review'
            )
          ORDER BY COALESCE(d.publish_at,d.due_at,d.updated_at) ASC
          LIMIT $4`,
        [session.agency_id, from.toISOString(), to.toISOString(), limit],
      )
    ).rows;
    const items = rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      clientId: row.client_id,
      clientName: row.client_name,
      clientSlug: row.client_slug,
      campaignId: row.campaign_id ?? null,
      campaignName: row.campaign_name ?? null,
      title: row.title,
      type: row.type,
      channel: row.channel ?? null,
      channelFormat: row.channel_format ?? null,
      status: row.status,
      publishAt: row.publish_at ?? null,
      publishedAt: row.published_at ?? null,
      dueAt: row.due_at ?? null,
      updatedAt: row.updated_at,
    }));
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      items,
      approvals: items.filter((item) => item.status === "client_review"),
      scheduled: items.filter((item) => item.publishAt && item.status !== "client_review"),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/agency/businesses/:id/summary",
    async (request) => {
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ["owner", "admin", "member"]);
      const business = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      if (!business) throw missing("business not found");
      const summary = (
        await context.pool.query(
          `SELECT
             (SELECT COUNT(*) FROM workspace_campaigns WHERE workspace_id=$1 AND status='active') AS active_campaigns,
             (SELECT COUNT(*) FROM workspace_campaigns WHERE workspace_id=$1 AND status='completed') AS completed_campaigns,
             (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status='client_review') AS pending_approvals,
             (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status='changes_requested') AS changes_requested,
             (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status IN ('draft','internal_review','changes_requested')
               AND due_at IS NOT NULL AND due_at >= NOW() AND due_at < NOW() + INTERVAL '7 days') AS due_soon,
             (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status IN ('approved','scheduled','published')) AS completed`,
          [business.id],
        )
      ).rows[0]!;
      const brief = (
        await context.pool.query(
          "SELECT * FROM workspace_briefs WHERE workspace_id=$1 LIMIT 1",
          [business.id],
        )
      ).rows[0];
      const campaigns = (
        await context.pool.query(
          `SELECT c.*,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status<>'archived') AS deliverable_count,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status='client_review') AS pending_approval_count,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status IN ('approved','scheduled','published')) AS completed_count
           FROM workspace_campaigns c
           WHERE c.workspace_id=$1 AND c.status<>'archived'
           ORDER BY c.updated_at DESC LIMIT 5`,
          [business.id],
        )
      ).rows.map(campaignView);
      const approvals = (
        await context.pool.query(
          `SELECT d.id,d.workspace_id,w.id AS client_id,w.display_name AS client_name,w.slug AS client_slug,
                  d.campaign_id,c.name AS campaign_name,d.title,d.type,d.channel,d.status,d.due_at,d.updated_at
           FROM workspace_deliverables d
           LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
           JOIN workspaces w ON w.id=d.workspace_id
           WHERE d.workspace_id=$1 AND d.status='client_review'
           ORDER BY d.due_at NULLS LAST, d.updated_at DESC LIMIT 8`,
          [business.id],
        )
      ).rows.map(approvalView);
      const activity = (
        await context.pool.query(
          `SELECT a.id,a.action,a.entity_type,a.entity_id,a.workspace_id,w.display_name AS client_name,a.created_at
           FROM audit_logs a JOIN workspaces w ON w.id=a.workspace_id
           WHERE a.workspace_id=$1 ORDER BY a.created_at DESC LIMIT 8`,
          [business.id],
        )
      ).rows.map(activityView);
      return {
        client: {
          id: business.id,
          slug: business.slug,
          displayName: business.display_name,
          status: business.status,
          primaryContact: business.primary_contact_id
            ? {
                id: business.primary_contact_id,
                name: business.primary_contact_name ?? null,
                email: business.primary_contact_email ?? null,
              }
            : null,
          invite: business.invite_id
            ? {
                state: business.invite_accepted_at
                  ? "accepted"
                  : business.invite_revoked_at
                    ? "revoked"
                    : business.invite_expires_at &&
                        new Date(business.invite_expires_at as string) < new Date()
                      ? "expired"
                      : "pending",
                expiresAt: business.invite_expires_at ?? null,
              }
            : null,
        },
        brief: {
          businessSummary: brief?.business_summary ?? "",
          audience: brief?.audience ?? "",
          offers: brief?.offers ?? [],
          channels: brief?.channels ?? [],
          goals: brief?.goals ?? [],
          brandVoice: brief?.brand_voice ?? "",
          website: brief?.website ?? null,
          updatedAt: brief?.updated_at ?? null,
          complete: Boolean(
            brief?.business_summary &&
              brief?.audience &&
              Array.isArray(brief?.offers) &&
              brief.offers.length > 0,
          ),
        },
        summary: {
          activeCampaigns: number(summary.active_campaigns),
          completedCampaigns: number(summary.completed_campaigns),
          pendingApprovals: number(summary.pending_approvals),
          changesRequested: number(summary.changes_requested),
          dueSoon: number(summary.due_soon),
          completed: number(summary.completed),
        },
        campaigns,
        approvals,
        activity,
      };
    },
  );

  app.get("/api/agency/approvals", async (request) => {
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ["owner", "admin", "member"]);
    return {
      approvals: (
        await context.pool.query(
          `SELECT d.id,d.workspace_id,w.id AS client_id,w.display_name AS client_name,w.slug AS client_slug,
                  d.campaign_id,c.name AS campaign_name,d.title,d.type,d.channel,d.status,d.due_at,d.updated_at
           FROM workspace_deliverables d
           LEFT JOIN workspace_campaigns c ON c.id=d.campaign_id
           JOIN workspaces w ON w.id=d.workspace_id
           JOIN agency_businesses b ON b.workspace_id=w.id AND b.agency_id=$1
           WHERE d.status='client_review' AND w.status='active'
           ORDER BY d.due_at NULLS LAST, d.updated_at DESC`,
          [session.agency_id],
        )
      ).rows.map(approvalView),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/agency/businesses/:id/assignments",
    async (request) => {
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ["owner", "admin", "member"]);
      const business = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      if (!business) throw missing("business not found");
      return {
        assignments: (
          await context.pool.query(
            `SELECT a.identity_id,a.role,a.created_at,i.display_name,i.email
             FROM agency_business_assignments a
             JOIN agency_identities i ON i.id=a.identity_id
             WHERE a.agency_id=$1 AND a.workspace_id=$2
             ORDER BY a.created_at ASC`,
            [session.agency_id, business.id],
          )
        ).rows.map((row) => ({
          identityId: row.identity_id,
          role: row.role,
          displayName: row.display_name ?? null,
          email: row.email,
          createdAt: row.created_at,
        })),
        members: (
          await context.pool.query(
            `SELECT id,display_name,email,role,status FROM agency_identities
             WHERE agency_id=$1 AND status='active' ORDER BY display_name NULLS LAST,email ASC`,
            [session.agency_id],
          )
        ).rows.map((row) => ({
          id: row.id,
          displayName: row.display_name ?? null,
          email: row.email,
          role: row.role,
        })),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/agency/businesses/:id/assignments",
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ["owner", "admin"]);
      const business = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      if (!business) throw missing("business not found");
      const body = (request.body ?? {}) as Record<string, unknown>;
      const identityId =
        typeof body.identityId === "string" ? body.identityId.trim() : "";
      const role =
        typeof body.role === "string" ? body.role.trim() : "producer";
      if (!identityId) throw bad("identityId is required");
      if (!["lead", "strategist", "producer"].includes(role))
        throw bad("role must be lead, strategist, or producer");
      const identity = (
        await context.pool.query(
          "SELECT id FROM agency_identities WHERE id=$1 AND agency_id=$2 AND status='active' LIMIT 1",
          [identityId, session.agency_id],
        )
      ).rows[0];
      if (!identity) throw bad("member not found in this agency");
      await context.pool.query(
        `INSERT INTO agency_business_assignments(agency_id,workspace_id,identity_id,role,created_at)
         VALUES($1,$2,$3,$4,NOW())
         ON CONFLICT(agency_id,workspace_id,identity_id) DO UPDATE SET role=EXCLUDED.role`,
        [session.agency_id, business.id, identityId, role],
      );
      await audit(
        context,
        session.agency_id,
        session.identity_id,
        "business.assignment_saved",
        String(business.id),
        "workspace",
        String(business.id),
        { identityId, role },
      );
      return { assigned: true };
    },
  );

  app.delete<{ Params: { id: string; identityId: string } }>(
    "/api/agency/businesses/:id/assignments/:identityId",
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ["owner", "admin"]);
      const business = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      if (!business) throw missing("business not found");
      await context.pool.query(
        "DELETE FROM agency_business_assignments WHERE agency_id=$1 AND workspace_id=$2 AND identity_id=$3",
        [session.agency_id, business.id, request.params.identityId],
      );
      await audit(
        context,
        session.agency_id,
        session.identity_id,
        "business.assignment_removed",
        String(business.id),
        "workspace",
        String(business.id),
        { identityId: request.params.identityId },
      );
      return { removed: true };
    },
  );
}
