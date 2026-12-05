import type { FastifyInstance, FastifyRequest } from "fastify";
import { createId } from "@paralleldrive/cuid2";
import type { TenantContext } from "../context.js";
import { transaction } from "../db.js";
import { agencyObjectStore } from "../object-store.js";
import { bad, forbidden, missing } from "../error.js";
import * as middleware from "../middleware.js";
import {
  WORKSPACE_READ_ROLES,
  access,
} from "./read-helpers.js";

const WORKSPACE_BRIEF_ROLES = [
  "owner",
  "admin",
  "account_manager",
  "content_manager",
] as const;
const WORKSPACE_EDIT_ROLES = [
  "owner",
  "admin",
  "account_manager",
  "content_manager",
] as const;
const WORKSPACE_REVIEW_ROLES = [
  "owner",
  "admin",
  "account_manager",
] as const;
const CAMPAIGN_STATUSES = [
  "draft",
  "active",
  "paused",
  "completed",
  "archived",
] as const;
const DELIVERABLE_STATUSES = [
  "draft",
  "internal_review",
  "changes_requested",
  "client_review",
  "approved",
  "scheduled",
  "published",
  "archived",
] as const;
const DELIVERABLE_TYPES: readonly string[] = [
  "social_post",
  "ad_creative",
  "email",
  "landing_page",
  "blog_post",
  "report",
  "other",
];
const DELIVERABLE_TRANSITIONS: Record<string, string[]> = {
  draft: ["internal_review", "client_review", "archived"],
  internal_review: ["draft", "client_review", "archived"],
  changes_requested: ["draft", "internal_review", "client_review", "archived"],
  client_review: ["draft", "approved", "changes_requested", "archived"],
  approved: ["draft", "scheduled", "published", "archived"],
  scheduled: ["approved", "published", "archived"],
  published: ["archived"],
  archived: ["draft"],
};

type Row = Record<string, unknown>;

function textValue(
  value: unknown,
  name: string,
  options: { required?: boolean; max?: number } = {},
): string {
  if (value === undefined || value === null) {
    if (options.required) throw bad(`${name} is required`);
    return "";
  }
  if (typeof value !== "string") throw bad(`${name} must be a string`);
  const text = value.trim();
  if (options.required && !text) throw bad(`${name} is required`);
  if ((options.max ?? 10000) < text.length)
    throw bad(`${name} is too long`);
  return text;
}

function optionalText(value: unknown, name: string, max = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw bad(`${name} must be a string`);
  const text = value.trim();
  if (!text) return null;
  if (text.length > max) throw bad(`${name} is too long`);
  return text;
}

function stringArray(value: unknown, name: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string"))
    throw bad(`${name} must be an array of strings`);
  const unique = new Set<string>();
  for (const item of value as string[]) {
    const trimmed = item.trim();
    if (trimmed) unique.add(trimmed.slice(0, 120));
  }
  return [...unique].slice(0, 30);
}

function objectValue(value: unknown, name: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value))
    throw bad(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function dateValue(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw bad(`${name} must be a YYYY-MM-DD date`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) throw bad(`${name} must be a valid date`);
  return value;
}

function timestampValue(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw bad(`${name} must be a timestamp`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw bad(`${name} must be a valid timestamp`);
  return parsed.toISOString();
}

function budgetValue(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0)
    throw bad("budgetMinor must be a non-negative integer");
  return String(parsed);
}

function statusValue(value: unknown, allowed: readonly string[], fallback: string) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string" || !allowed.includes(value))
    throw bad(`status must be one of ${allowed.join(", ")}`);
  return value;
}

function number(value: unknown) {
  return Number(value ?? 0);
}

function briefView(row: Row | undefined) {
  return {
    workspaceId: row?.workspace_id ?? null,
    businessSummary: row?.business_summary ?? "",
    audience: row?.audience ?? "",
    offers: Array.isArray(row?.offers) ? row.offers : [],
    channels: Array.isArray(row?.channels) ? row.channels : [],
    goals: Array.isArray(row?.goals) ? row.goals : [],
    brandVoice: row?.brand_voice ?? "",
    website: row?.website ?? null,
    updatedAt: row?.updated_at ?? null,
    updatedByName: row?.updated_by_name ?? null,
  };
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

function deliverableView(row: Row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name ?? null,
    title: row.title,
    type: row.type,
    channel: row.channel ?? null,
    status: row.status,
    assignee: row.assignee_tenant_user_id
      ? {
          id: row.assignee_tenant_user_id,
          name: row.assignee_name ?? null,
          email: row.assignee_email ?? null,
        }
      : null,
    dueAt: row.due_at ?? null,
    content: row.content ?? {},
    externalUrl: row.external_url ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function commentView(row: Row) {
  return {
    id: row.id,
    body: row.body,
    author: {
      type: row.author_type,
      id: row.author_id,
      name: row.author_name ?? null,
      email: row.author_email ?? null,
    },
    resolvedAt: row.resolved_at ?? null,
    createdAt: row.created_at,
  };
}

async function requireWorkspaceUser(
  request: FastifyRequest,
  context: TenantContext,
  roles: readonly string[],
) {
  const session = await access(request, context, roles);
  if (!session.tenant_user_id) throw forbidden();
  return { workspaceId: session.workspace_id, actor: session.tenant_user_id };
}

async function audit(
  context: TenantContext,
  workspaceId: string,
  actor: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) {
  await context.pool.query(
    `INSERT INTO audit_logs(id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at)
     VALUES($1,$2,'tenant_user',$3,$4,$5,$6,$7,NOW())`,
    [createId(), workspaceId, actor, action, entityType, entityId, JSON.stringify(metadata)],
  );
}

async function notifyWorkspaceClients(
  context: TenantContext,
  workspaceId: string,
  kind: string,
  entityType: string,
  entityId: string,
  title: string,
  body: string,
) {
  const recipients = (
    await context.pool.query<{ id: string }>(
      `SELECT u.id
       FROM tenant_users u
       JOIN tenant_user_roles r ON r.tenant_user_id=u.id
       WHERE u.workspace_id=$1 AND u.agency_identity_id IS NULL AND u.status='active'
         AND r.role IN ('owner','admin','account_manager')
       GROUP BY u.id`,
      [workspaceId],
    )
  ).rows;
  for (const recipient of recipients) {
    await context.pool.query(
      `INSERT INTO notifications(id,workspace_id,recipient_type,recipient_id,kind,entity_type,entity_id,title,body,created_at)
       VALUES($1,$2,'tenant_user',$3,$4,$5,$6,$7,$8,NOW())`,
      [createId(), workspaceId, recipient.id, kind, entityType, entityId, title, body],
    );
  }
}

async function notifyTenantUsers(
  context: TenantContext,
  workspaceId: string,
  ids: string[],
  kind: string,
  entityType: string,
  entityId: string,
  title: string,
  body: string,
) {
  for (const recipient of [...new Set(ids)].filter(Boolean)) {
    await context.pool.query(
      `INSERT INTO notifications(id,workspace_id,recipient_type,recipient_id,kind,entity_type,entity_id,title,body,created_at)
       VALUES($1,$2,'tenant_user',$3,$4,$5,$6,$7,$8,NOW())`,
      [createId(), workspaceId, recipient, kind, entityType, entityId, title, body],
    );
  }
}

async function campaignRow(
  context: TenantContext,
  workspaceId: string,
  campaignId: string,
) {
  return (
    await context.pool.query(
      `SELECT c.*,
              (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status<>'archived') AS deliverable_count,
              (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status='client_review') AS pending_approval_count,
              (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status IN ('approved','scheduled','published')) AS completed_count
       FROM workspace_campaigns c
       WHERE c.workspace_id=$1 AND c.id=$2
       LIMIT 1`,
      [workspaceId, campaignId],
    )
  ).rows[0];
}

async function deliverableRow(
  context: TenantContext,
  workspaceId: string,
  deliverableId: string,
) {
  return (
    await context.pool.query(
      `SELECT d.*,c.name AS campaign_name,u.name AS assignee_name,u.email AS assignee_email
       FROM workspace_deliverables d
       JOIN workspace_campaigns c ON c.id=d.campaign_id
       LEFT JOIN tenant_users u ON u.id=d.assignee_tenant_user_id
       WHERE d.workspace_id=$1 AND d.id=$2
       LIMIT 1`,
      [workspaceId, deliverableId],
    )
  ).rows[0];
}

async function ensureCampaign(
  context: TenantContext,
  workspaceId: string,
  campaignId: string,
) {
  const row = await campaignRow(context, workspaceId, campaignId);
  if (!row) throw missing("campaign not found");
  return row;
}

async function ensureDeliverable(
  context: TenantContext,
  workspaceId: string,
  deliverableId: string,
) {
  const row = await deliverableRow(context, workspaceId, deliverableId);
  if (!row) throw missing("deliverable not found");
  return row;
}

async function ensureAssignee(
  context: TenantContext,
  workspaceId: string,
  assigneeId: string | null,
) {
  if (!assigneeId) return;
  const row = (
    await context.pool.query(
      `SELECT id FROM tenant_users WHERE workspace_id=$1 AND id=$2 AND status='active' LIMIT 1`,
      [workspaceId, assigneeId],
    )
  ).rows[0];
  if (!row) throw bad("assignee must be an active workspace member");
}

async function insertVersion(
  context: TenantContext,
  deliverableId: string,
  content: Record<string, unknown>,
  actor: string,
  note: string | null,
) {
  await context.pool.query(
    `INSERT INTO workspace_deliverable_versions(id,deliverable_id,version,content,note,created_by_tenant_user_id,created_at)
     SELECT $1,$2,COALESCE(MAX(version),0)+1,$3,$4,$5,NOW()
     FROM workspace_deliverable_versions WHERE deliverable_id=$2`,
    [createId(), deliverableId, JSON.stringify(content), note, actor],
  );
}

export function registerWorkspaceEngagementRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  app.get("/api/workspace/brief", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const row = (
      await context.pool.query(
        `SELECT b.*, COALESCE(NULLIF(u.name, ''), u.email) AS updated_by_name
         FROM workspace_briefs b
         LEFT JOIN tenant_users u ON u.id=b.updated_by_tenant_user_id
         WHERE b.workspace_id=$1 LIMIT 1`,
        [session.workspace_id],
      )
    ).rows[0];
    return { brief: briefView(row) };
  });

  app.put("/api/workspace/brief", async (request) => {
    const { workspaceId, actor } = await requireWorkspaceUser(
      request,
      context,
      WORKSPACE_BRIEF_ROLES,
    );
    const body = (request.body ?? {}) as Record<string, unknown>;
    const businessSummary = textValue(body.businessSummary, "businessSummary", {
      max: 4000,
    });
    const audience = textValue(body.audience, "audience", { max: 4000 });
    const brandVoice = textValue(body.brandVoice, "brandVoice", { max: 2000 });
    const website = optionalText(body.website, "website", 500);
    const offers = stringArray(body.offers, "offers");
    const channels = stringArray(body.channels, "channels");
    const goals = stringArray(body.goals, "goals");
    await context.pool.query(
      `INSERT INTO workspace_briefs(
         workspace_id,business_summary,audience,offers,channels,goals,brand_voice,website,updated_by_tenant_user_id,created_at,updated_at
       ) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,NOW(),NOW())
       ON CONFLICT(workspace_id) DO UPDATE SET
         business_summary=EXCLUDED.business_summary,
         audience=EXCLUDED.audience,
         offers=EXCLUDED.offers,
         channels=EXCLUDED.channels,
         goals=EXCLUDED.goals,
         brand_voice=EXCLUDED.brand_voice,
         website=EXCLUDED.website,
         updated_by_tenant_user_id=EXCLUDED.updated_by_tenant_user_id,
         updated_at=NOW()`,
      [
        workspaceId,
        businessSummary,
        audience,
        JSON.stringify(offers),
        channels,
        goals,
        brandVoice,
        website,
        actor,
      ],
    );
    const row = (
      await context.pool.query(
        `SELECT b.*, COALESCE(NULLIF(u.name, ''), u.email) AS updated_by_name
         FROM workspace_briefs b
         LEFT JOIN tenant_users u ON u.id=b.updated_by_tenant_user_id
         WHERE b.workspace_id=$1 LIMIT 1`,
        [workspaceId],
      )
    ).rows[0]!;
    await audit(context, workspaceId, actor, "brief.saved", "workspace", workspaceId);
    return { brief: briefView(row) };
  });

  app.get("/api/workspace/campaigns", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const query = request.query as { status?: string };
    const values: unknown[] = [session.workspace_id];
    let where = "c.workspace_id=$1 AND c.status<>'archived'";
    if (query.status) {
      const status = statusValue(query.status, CAMPAIGN_STATUSES, "draft");
      values.push(status);
      where += ` AND c.status=$${values.length}`;
    }
    return {
      campaigns: (
        await context.pool.query(
          `SELECT c.*,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status<>'archived') AS deliverable_count,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status='client_review') AS pending_approval_count,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status IN ('approved','scheduled','published')) AS completed_count
           FROM workspace_campaigns c
           WHERE ${where}
           ORDER BY c.updated_at DESC`,
          values,
        )
      ).rows.map(campaignView),
    };
  });

  app.post("/api/workspace/campaigns", async (request, reply) => {
    const { workspaceId, actor } = await requireWorkspaceUser(
      request,
      context,
      WORKSPACE_EDIT_ROLES,
    );
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = textValue(body.name, "name", { required: true, max: 120 });
    const objective = textValue(body.objective, "objective", { max: 4000 });
    const brief = textValue(body.brief, "brief", { max: 8000 });
    const status = statusValue(body.status, CAMPAIGN_STATUSES, "draft") as string;
    const startDate = dateValue(body.startDate, "startDate");
    const endDate = dateValue(body.endDate, "endDate");
    const budgetMinor = budgetValue(body.budgetMinor);
    const currency = (
      typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD"
    ).slice(0, 3) || "USD";
    const channels = stringArray(body.channels, "channels");
    const kpi = objectValue(body.kpi, "kpi");
    const id = createId();
    const row = (
      await context.pool.query(
        `INSERT INTO workspace_campaigns(
           id,workspace_id,name,objective,brief,status,start_date,end_date,budget_minor,currency,channels,kpi,
           created_by_tenant_user_id,updated_by_tenant_user_id,created_at,updated_at
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$13,NOW(),NOW())
         RETURNING *`,
        [
          id,
          workspaceId,
          name,
          objective,
          brief,
          status,
          startDate,
          endDate,
          budgetMinor,
          currency,
          channels,
          JSON.stringify(kpi),
          actor,
        ],
      )
    ).rows[0]!;
    await audit(context, workspaceId, actor, "campaign.created", "campaign", id, {
      name,
    });
    return reply.code(201).send({ campaign: campaignView({ ...row, deliverable_count: 0, pending_approval_count: 0, completed_count: 0 }) });
  });

  app.get<{ Params: { id: string } }>(
    "/api/workspace/campaigns/:id",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const campaign = await campaignRow(
        context,
        session.workspace_id,
        request.params.id,
      );
      if (!campaign) throw missing("campaign not found");
      const deliverables = (
        await context.pool.query(
          `SELECT d.*,c.name AS campaign_name,u.name AS assignee_name,u.email AS assignee_email
           FROM workspace_deliverables d
           JOIN workspace_campaigns c ON c.id=d.campaign_id
           LEFT JOIN tenant_users u ON u.id=d.assignee_tenant_user_id
           WHERE d.workspace_id=$1 AND d.campaign_id=$2 AND d.status<>'archived'
           ORDER BY d.due_at NULLS LAST, d.updated_at DESC`,
          [session.workspace_id, campaign.id],
        )
      ).rows.map(deliverableView);
      return { campaign: campaignView(campaign), deliverables };
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/workspace/campaigns/:id",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const current = await ensureCampaign(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const name =
        body.name === undefined
          ? String(current.name)
          : textValue(body.name, "name", { required: true, max: 120 });
      const objective =
        body.objective === undefined
          ? String(current.objective ?? "")
          : textValue(body.objective, "objective", { max: 4000 });
      const brief =
        body.brief === undefined
          ? String(current.brief ?? "")
          : textValue(body.brief, "brief", { max: 8000 });
      const status =
        body.status === undefined
          ? String(current.status)
          : statusValue(body.status, CAMPAIGN_STATUSES, current.status as string);
      const startDate =
        body.startDate === undefined
          ? current.start_date
          : dateValue(body.startDate, "startDate");
      const endDate =
        body.endDate === undefined
          ? current.end_date
          : dateValue(body.endDate, "endDate");
      const budgetMinor =
        body.budgetMinor === undefined
          ? current.budget_minor == null
            ? null
            : String(current.budget_minor)
          : budgetValue(body.budgetMinor);
      const currency =
        body.currency === undefined
          ? String(current.currency ?? "USD")
          : (typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD").slice(0, 3) || "USD";
      const channels =
        body.channels === undefined
          ? (current.channels as string[])
          : stringArray(body.channels, "channels");
      const kpi =
        body.kpi === undefined ? current.kpi : objectValue(body.kpi, "kpi");
      const row = (
        await context.pool.query(
          `UPDATE workspace_campaigns
           SET name=$1,objective=$2,brief=$3,status=$4,start_date=$5,end_date=$6,budget_minor=$7,currency=$8,channels=$9,kpi=$10::jsonb,updated_by_tenant_user_id=$11,updated_at=NOW()
           WHERE workspace_id=$12 AND id=$13
           RETURNING *`,
          [
            name,
            objective,
            brief,
            status,
            startDate,
            endDate,
            budgetMinor,
            currency,
            channels,
            JSON.stringify(kpi),
            actor,
            workspaceId,
            request.params.id,
          ],
        )
      ).rows[0]!;
      await audit(context, workspaceId, actor, "campaign.updated", "campaign", request.params.id);
      const refreshed = await campaignRow(context, workspaceId, request.params.id);
      return { campaign: campaignView(refreshed ?? row) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/workspace/campaigns/:id",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      await ensureCampaign(context, workspaceId, request.params.id);
      await context.pool.query(
        `UPDATE workspace_campaigns SET status='archived',updated_at=NOW(),updated_by_tenant_user_id=$1 WHERE workspace_id=$2 AND id=$3`,
        [actor, workspaceId, request.params.id],
      );
      await audit(context, workspaceId, actor, "campaign.archived", "campaign", request.params.id);
      return { archived: true };
    },
  );

  app.get("/api/workspace/deliverables", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const query = request.query as {
      campaignId?: string;
      status?: string;
      assigneeId?: string;
    };
    const values: unknown[] = [session.workspace_id];
    let where = "d.workspace_id=$1 AND d.status<>'archived'";
    if (query.campaignId) {
      values.push(query.campaignId);
      where += ` AND d.campaign_id=$${values.length}`;
    }
    if (query.status) {
      const status = statusValue(query.status, DELIVERABLE_STATUSES, "draft");
      values.push(status);
      where += ` AND d.status=$${values.length}`;
    }
    if (query.assigneeId) {
      values.push(query.assigneeId);
      where += ` AND d.assignee_tenant_user_id=$${values.length}`;
    }
    return {
      deliverables: (
        await context.pool.query(
          `SELECT d.*,c.name AS campaign_name,u.name AS assignee_name,u.email AS assignee_email
           FROM workspace_deliverables d
           JOIN workspace_campaigns c ON c.id=d.campaign_id
           LEFT JOIN tenant_users u ON u.id=d.assignee_tenant_user_id
           WHERE ${where}
           ORDER BY d.due_at NULLS LAST, d.updated_at DESC`,
          values,
        )
      ).rows.map(deliverableView),
    };
  });

  app.post("/api/workspace/deliverables", async (request, reply) => {
    const { workspaceId, actor } = await requireWorkspaceUser(
      request,
      context,
      WORKSPACE_EDIT_ROLES,
    );
    const body = (request.body ?? {}) as Record<string, unknown>;
    const campaignId = textValue(body.campaignId, "campaignId", {
      required: true,
      max: 64,
    });
    await ensureCampaign(context, workspaceId, campaignId);
    const title = textValue(body.title, "title", { required: true, max: 160 });
    const type =
      typeof body.type === "string" && DELIVERABLE_TYPES.includes(body.type)
        ? body.type
        : "other";
    const channel = optionalText(body.channel, "channel", 80);
    const assigneeId = optionalText(body.assigneeId, "assigneeId", 64);
    await ensureAssignee(context, workspaceId, assigneeId);
    const dueAt = timestampValue(body.dueAt, "dueAt");
    const content = objectValue(body.content, "content");
    const externalUrl = optionalText(body.externalUrl, "externalUrl", 2000);
    const id = createId();
    const row = (
      await context.pool.query(
        `INSERT INTO workspace_deliverables(
           id,workspace_id,campaign_id,title,type,channel,status,assignee_tenant_user_id,due_at,content,external_url,
           created_by_tenant_user_id,updated_by_tenant_user_id,created_at,updated_at
         ) VALUES($1,$2,$3,$4,$5,$6,'draft',$7,$8,$9::jsonb,$10,$11,$11,NOW(),NOW())
         RETURNING *`,
        [
          id,
          workspaceId,
          campaignId,
          title,
          type,
          channel,
          assigneeId,
          dueAt,
          JSON.stringify(content),
          externalUrl,
          actor,
        ],
      )
    ).rows[0]!;
    await insertVersion(context, id, content, actor, "Created");
    const refreshed = await deliverableRow(context, workspaceId, id);
    await audit(context, workspaceId, actor, "deliverable.created", "deliverable", id, {
      title,
      campaignId,
    });
    return reply.code(201).send({ deliverable: deliverableView(refreshed ?? row) });
  });

  app.get<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const row = await ensureDeliverable(
        context,
        session.workspace_id,
        request.params.id,
      );
      const versions = (
        await context.pool.query(
          `SELECT v.*,u.name AS author_name,u.email AS author_email
           FROM workspace_deliverable_versions v
           LEFT JOIN tenant_users u ON u.id=v.created_by_tenant_user_id
           WHERE v.deliverable_id=$1
           ORDER BY v.version DESC`,
          [request.params.id],
        )
      ).rows.map((version) => ({
        id: version.id,
        version: Number(version.version),
        content: version.content ?? {},
        note: version.note ?? null,
        author: {
          id: version.created_by_tenant_user_id,
          name: version.author_name ?? null,
          email: version.author_email ?? null,
        },
        createdAt: version.created_at,
      }));
      const comments = (
        await context.pool.query(
          `SELECT c.*,tu.name AS tenant_name,tu.email AS tenant_email,cu.name AS client_name,cu.email AS client_email
           FROM workspace_deliverable_comments c
           LEFT JOIN tenant_users tu ON c.author_type='tenant_user' AND tu.id=c.author_id
           LEFT JOIN tenant_client_users cu ON c.author_type='client_user' AND cu.id=c.author_id
           WHERE c.deliverable_id=$1
           ORDER BY c.created_at ASC`,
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
        deliverable: deliverableView(row),
        versions,
        comments,
        approvals,
      };
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const current = await ensureDeliverable(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const title =
        body.title === undefined
          ? String(current.title)
          : textValue(body.title, "title", { required: true, max: 160 });
      const type =
        body.type === undefined
          ? current.type
          : typeof body.type === "string" && DELIVERABLE_TYPES.includes(body.type)
            ? body.type
            : (() => { throw bad(`type must be one of ${DELIVERABLE_TYPES.join(", ")}`); })();
      const channel =
        body.channel === undefined
          ? current.channel
          : optionalText(body.channel, "channel", 80);
      const assigneeId =
        body.assigneeId === undefined
          ? current.assignee_tenant_user_id
          : optionalText(body.assigneeId, "assigneeId", 64);
      await ensureAssignee(context, workspaceId, assigneeId as string | null);
      const dueAt =
        body.dueAt === undefined
          ? current.due_at
          : timestampValue(body.dueAt, "dueAt");
      const content =
        body.content === undefined ? current.content : objectValue(body.content, "content");
      const externalUrl =
        body.externalUrl === undefined
          ? current.external_url
          : optionalText(body.externalUrl, "externalUrl", 2000);
      const requestedStatus =
        body.status === undefined
          ? current.status
          : statusValue(body.status, DELIVERABLE_STATUSES, current.status as string);
      if (requestedStatus !== current.status) {
        const allowed = DELIVERABLE_TRANSITIONS[String(current.status)] ?? [];
        if (!allowed.includes(String(requestedStatus)))
          throw bad(`cannot move a deliverable from ${current.status} to ${requestedStatus}`);
      }
      const contentChanged =
        JSON.stringify(content ?? {}) !== JSON.stringify(current.content ?? {});
      const row = (
        await context.pool.query(
          `UPDATE workspace_deliverables
           SET title=$1,type=$2,channel=$3,status=$4,assignee_tenant_user_id=$5,due_at=$6,content=$7::jsonb,external_url=$8,updated_by_tenant_user_id=$9,updated_at=NOW()
           WHERE workspace_id=$10 AND id=$11
           RETURNING *`,
          [
            title,
            type,
            channel,
            requestedStatus,
            assigneeId,
            dueAt,
            JSON.stringify(content ?? {}),
            externalUrl,
            actor,
            workspaceId,
            request.params.id,
          ],
        )
      ).rows[0]!;
      if (contentChanged)
        await insertVersion(context, request.params.id, content as Record<string, unknown>, actor, "Updated");
      await audit(context, workspaceId, actor, "deliverable.updated", "deliverable", request.params.id, {
        status: requestedStatus,
      });
      const refreshed = await deliverableRow(context, workspaceId, request.params.id);
      return { deliverable: deliverableView(refreshed ?? row) };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/submit",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const current = await ensureDeliverable(context, workspaceId, request.params.id);
      if (!["draft", "internal_review", "changes_requested"].includes(String(current.status)))
        throw bad("deliverable is not ready to submit");
      const body = (request.body ?? {}) as Record<string, unknown>;
      const note = optionalText(body.note, "note", 2000);
      const row = (
        await context.pool.query(
          `UPDATE workspace_deliverables SET status='client_review',updated_by_tenant_user_id=$1,updated_at=NOW()
           WHERE workspace_id=$2 AND id=$3 RETURNING *`,
          [actor, workspaceId, request.params.id],
        )
      ).rows[0]!;
      await context.pool.query(
        `INSERT INTO workspace_approval_events(id,deliverable_id,actor_type,actor_id,decision,note,created_at)
         VALUES($1,$2,'tenant_user',$3,'submitted',$4,NOW())`,
        [createId(), request.params.id, actor, note],
      );
      await notifyWorkspaceClients(
        context,
        workspaceId,
        "approval_requested",
        "deliverable",
        request.params.id,
        "Approval requested",
        `${current.title} is ready for review.`,
      );
      await audit(context, workspaceId, actor, "deliverable.submitted", "deliverable", request.params.id);
      const refreshed = await deliverableRow(context, workspaceId, request.params.id);
      return { deliverable: deliverableView(refreshed ?? row) };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/approve",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_REVIEW_ROLES,
      );
      const current = await ensureDeliverable(context, workspaceId, request.params.id);
      if (current.status !== "client_review") throw bad("deliverable is not awaiting approval");
      const body = (request.body ?? {}) as Record<string, unknown>;
      const note = optionalText(body.note, "note", 2000);
      const row = (
        await context.pool.query(
          `UPDATE workspace_deliverables SET status='approved',updated_by_tenant_user_id=$1,updated_at=NOW()
           WHERE workspace_id=$2 AND id=$3 RETURNING *`,
          [actor, workspaceId, request.params.id],
        )
      ).rows[0]!;
      await context.pool.query(
        `INSERT INTO workspace_approval_events(id,deliverable_id,actor_type,actor_id,decision,note,created_at)
         VALUES($1,$2,'tenant_user',$3,'approved',$4,NOW())`,
        [createId(), request.params.id, actor, note],
      );
      await notifyTenantUsers(
        context,
        workspaceId,
        [current.created_by_tenant_user_id, current.assignee_tenant_user_id]
          .map((value) => (typeof value === "string" ? value : ""))
          .filter(Boolean),
        "approval_approved",
        "deliverable",
        request.params.id,
        "Deliverable approved",
        `${current.title} was approved.`,
      );
      await audit(context, workspaceId, actor, "deliverable.approved", "deliverable", request.params.id);
      const refreshed = await deliverableRow(context, workspaceId, request.params.id);
      return { deliverable: deliverableView(refreshed ?? row) };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/request-changes",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_REVIEW_ROLES,
      );
      const current = await ensureDeliverable(context, workspaceId, request.params.id);
      if (current.status !== "client_review") throw bad("deliverable is not awaiting approval");
      const body = (request.body ?? {}) as Record<string, unknown>;
      const note = optionalText(body.note, "note", 2000);
      if (!note) throw bad("Explain what needs to change");
      const row = (
        await context.pool.query(
          `UPDATE workspace_deliverables SET status='changes_requested',updated_by_tenant_user_id=$1,updated_at=NOW()
           WHERE workspace_id=$2 AND id=$3 RETURNING *`,
          [actor, workspaceId, request.params.id],
        )
      ).rows[0]!;
      await context.pool.query(
        `INSERT INTO workspace_approval_events(id,deliverable_id,actor_type,actor_id,decision,note,created_at)
         VALUES($1,$2,'tenant_user',$3,'changes_requested',$4,NOW())`,
        [createId(), request.params.id, actor, note],
      );
      await notifyTenantUsers(
        context,
        workspaceId,
        [current.created_by_tenant_user_id, current.assignee_tenant_user_id]
          .map((value) => (typeof value === "string" ? value : ""))
          .filter(Boolean),
        "changes_requested",
        "deliverable",
        request.params.id,
        "Changes requested",
        `${current.title}: ${note}`,
      );
      await audit(context, workspaceId, actor, "deliverable.changes_requested", "deliverable", request.params.id, { note });
      const refreshed = await deliverableRow(context, workspaceId, request.params.id);
      return { deliverable: deliverableView(refreshed ?? row) };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/comments",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      await ensureDeliverable(context, session.workspace_id, request.params.id);
      return {
        comments: (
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
        })),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/comments",
    async (request, reply) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      await ensureDeliverable(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const text = textValue(body.body, "body", { required: true, max: 4000 });
      const id = createId();
      const row = (
        await context.pool.query(
          `INSERT INTO workspace_deliverable_comments(id,deliverable_id,author_type,author_id,body,created_at,updated_at)
           VALUES($1,$2,'tenant_user',$3,$4,NOW(),NOW()) RETURNING *`,
          [id, request.params.id, actor, text],
        )
      ).rows[0]!;
      await audit(context, workspaceId, actor, "deliverable.comment_created", "deliverable", request.params.id);
      return reply.code(201).send({ comment: commentView(row) });
    },
  );

  app.post<{ Params: { id: string; commentId: string } }>(
    "/api/workspace/deliverables/:id/comments/:commentId/resolve",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      await ensureDeliverable(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const resolved = body.resolved !== false;
      const row = (
        await context.pool.query(
          `UPDATE workspace_deliverable_comments
           SET resolved_at=${resolved ? "NOW()" : "NULL"},updated_at=NOW()
           WHERE id=$1 AND deliverable_id=$2
           RETURNING *`,
          [request.params.commentId, request.params.id],
        )
      ).rows[0];
      if (!row) throw missing("comment not found");
      await audit(context, workspaceId, actor, "deliverable.comment_resolved", "deliverable", request.params.id, {
        commentId: request.params.commentId,
        resolved,
      });
      return { comment: commentView(row) };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/deliverables/:id/versions",
    async (request, reply) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      await ensureDeliverable(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const content = objectValue(body.content, "content");
      const note = optionalText(body.note, "note", 2000);
      await insertVersion(context, request.params.id, content, actor, note);
      const version = (
        await context.pool.query(
          `SELECT * FROM workspace_deliverable_versions WHERE deliverable_id=$1 ORDER BY version DESC LIMIT 1`,
          [request.params.id],
        )
      ).rows[0]!;
      return reply.code(201).send({
        version: {
          id: version.id,
          version: Number(version.version),
          content: version.content ?? {},
          note: version.note ?? null,
          createdAt: version.created_at,
        },
      });
    },
  );

  app.get("/api/workspace/engagement/summary", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const row = (
      await context.pool.query(
        `SELECT
           (SELECT COUNT(*) FROM workspace_campaigns WHERE workspace_id=$1 AND status='active') AS active_campaigns,
           (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status='client_review') AS pending_approvals,
           (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status='changes_requested') AS changes_requested,
           (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status IN ('draft','internal_review') AND due_at IS NOT NULL AND due_at < NOW() + INTERVAL '7 days' AND due_at >= NOW()) AS due_soon,
           (SELECT COUNT(*) FROM workspace_deliverables WHERE workspace_id=$1 AND status IN ('approved','scheduled','published')) AS completed`,
        [session.workspace_id],
      )
    ).rows[0];
    return {
      summary: {
        activeCampaigns: number(row.active_campaigns),
        pendingApprovals: number(row.pending_approvals),
        changesRequested: number(row.changes_requested),
        dueSoon: number(row.due_soon),
        completed: number(row.completed),
      },
    };
  });

  app.get("/api/workspace/notifications", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    if (!session.tenant_user_id) throw forbidden();
    return {
      notifications: (
        await context.pool.query(
          `SELECT id,kind,entity_type,entity_id,title,body,read_at,created_at
           FROM notifications
           WHERE workspace_id=$1 AND recipient_type='tenant_user' AND recipient_id=$2
           ORDER BY created_at DESC LIMIT 50`,
          [session.workspace_id, session.tenant_user_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        entityType: row.entity_type,
        entityId: row.entity_id,
        title: row.title,
        body: row.body,
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    };
  });

  app.post<{ Params: { id: string } }>(
    "/api/workspace/notifications/:id/read",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      if (!session.tenant_user_id) throw forbidden();
      await context.pool.query(
        `UPDATE notifications SET read_at=NOW()
         WHERE id=$1 AND workspace_id=$2 AND recipient_type='tenant_user' AND recipient_id=$3`,
        [request.params.id, session.workspace_id, session.tenant_user_id],
      );
      return { read: true };
    },
  );

  app.get("/api/workspace/assets", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    const query = request.query as { campaignId?: string; deliverableId?: string };
    const values: unknown[] = [session.workspace_id];
    let where = "workspace_id=$1";
    if (query.campaignId) {
      values.push(query.campaignId);
      where += ` AND campaign_id=$${values.length}`;
    }
    if (query.deliverableId) {
      values.push(query.deliverableId);
      where += ` AND deliverable_id=$${values.length}`;
    }
    return {
      assets: (
        await context.pool.query(
          `SELECT id,workspace_id,campaign_id,deliverable_id,kind,filename,content_type,byte_size,created_at
           FROM workspace_assets WHERE ${where} ORDER BY created_at DESC`,
          values,
        )
      ).rows.map((row) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        campaignId: row.campaign_id,
        deliverableId: row.deliverable_id,
        kind: row.kind,
        filename: row.filename,
        contentType: row.content_type,
        byteSize: Number(row.byte_size),
        createdAt: row.created_at,
        url: `/api/tenant/api/workspace/assets/${row.id}/content`,
      })),
    };
  });

  app.post("/api/workspace/assets", async (request, reply) => {
    const { workspaceId, actor } = await requireWorkspaceUser(
      request,
      context,
      WORKSPACE_EDIT_ROLES,
    );
    const query = request.query as { campaignId?: string; deliverableId?: string };
    if (query.campaignId) await ensureCampaign(context, workspaceId, query.campaignId);
    if (query.deliverableId) await ensureDeliverable(context, workspaceId, query.deliverableId);
    if (!request.isMultipart()) throw bad("Choose a file to upload.");
    const upload = await request.file();
    if (!upload) throw bad("Choose a file to upload.");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of upload.file) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > 2 * 1024 * 1024) throw bad("File must be 2 MB or smaller.");
      chunks.push(buffer);
    }
    if (upload.file.truncated) throw bad("File must be 2 MB or smaller.");
    const bytes = Buffer.concat(chunks);
    if (!bytes.length) throw bad("Choose a file to upload.");
    const contentType = upload.mimetype || "application/octet-stream";
    const kind = contentType.startsWith("image/")
      ? "image"
      : contentType.startsWith("video/")
        ? "video"
        : contentType === "application/pdf" || contentType.startsWith("text/")
          ? "document"
          : "other";
    const id = createId();
    const store = agencyObjectStore(context);
    let storageKey: string | null = null;
    let storedBytes: Buffer | null = bytes;
    if (store) {
      const extension = (String(upload.filename || "").match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? "").toLowerCase();
      storageKey = `agency/workspace/${workspaceId}/${id}${extension}`;
      await store.put(storageKey, bytes, contentType);
      storedBytes = null;
    }
    const row = (
      await context.pool.query(
        `INSERT INTO workspace_assets(
           id,workspace_id,campaign_id,deliverable_id,kind,filename,content_type,byte_size,storage_key,bytes,uploaded_by_tenant_user_id,created_at
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW()) RETURNING *`,
        [
          id,
          workspaceId,
          query.campaignId ?? null,
          query.deliverableId ?? null,
          kind,
          String(upload.filename || "file").slice(0, 200),
          contentType,
          bytes.length,
          storageKey,
          storedBytes,
          actor,
        ],
      )
    ).rows[0]!;
    await audit(context, workspaceId, actor, "asset.uploaded", "asset", id, {
      filename: row.filename,
      campaignId: row.campaign_id,
      deliverableId: row.deliverable_id,
    });
    return reply.code(201).send({
      asset: {
        id: row.id,
        workspaceId: row.workspace_id,
        campaignId: row.campaign_id,
        deliverableId: row.deliverable_id,
        kind: row.kind,
        filename: row.filename,
        contentType: row.content_type,
        byteSize: Number(row.byte_size),
        createdAt: row.created_at,
        url: `/api/tenant/api/workspace/assets/${row.id}/content`,
      },
    });
  });

  app.get<{ Params: { id: string } }>(
    "/api/workspace/assets/:id/content",
    async (request, reply) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const row = (
        await context.pool.query(
          `SELECT filename,content_type,bytes,storage_key FROM workspace_assets WHERE id=$1 AND workspace_id=$2 LIMIT 1`,
          [request.params.id, session.workspace_id],
        )
      ).rows[0];
      if (!row) throw missing("asset not found");
      let assetBytes = row.bytes as Buffer | null;
      if (!assetBytes && row.storage_key) {
        const store = agencyObjectStore(context);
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

  app.delete<{ Params: { id: string } }>(
    "/api/workspace/assets/:id",
    async (request) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      const asset = (
        await context.pool.query(
          "SELECT storage_key FROM workspace_assets WHERE id=$1 AND workspace_id=$2 LIMIT 1",
          [request.params.id, workspaceId],
        )
      ).rows[0];
      await context.pool.query(
        "DELETE FROM workspace_assets WHERE id=$1 AND workspace_id=$2",
        [request.params.id, workspaceId],
      );
      if (asset?.storage_key) {
        const store = agencyObjectStore(context);
        if (store) await store.delete(String(asset.storage_key)).catch(() => {});
      }
      await audit(context, workspaceId, actor, "asset.removed", "asset", request.params.id);
      return { removed: true };
    },
  );

  app.get("/api/workspace/reports", async (request) => {
    const session = await access(request, context, WORKSPACE_READ_ROLES);
    return {
      campaigns: (
        await context.pool.query(
          `SELECT c.*,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status<>'archived') AS deliverable_count,
                  (SELECT COUNT(*) FROM workspace_deliverables d WHERE d.campaign_id=c.id AND d.status IN ('approved','scheduled','published')) AS completed_count,
                  (SELECT COUNT(*) FROM workspace_campaign_metrics m WHERE m.campaign_id=c.id) AS metric_count
           FROM workspace_campaigns c
           WHERE c.workspace_id=$1 AND c.status<>'archived'
           ORDER BY c.updated_at DESC`,
          [session.workspace_id],
        )
      ).rows.map((row) => ({ ...campaignView(row), metricCount: number(row.metric_count) })),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/workspace/reports/:id",
    async (request) => {
      const session = await access(request, context, WORKSPACE_READ_ROLES);
      const campaign = await ensureCampaign(context, session.workspace_id, request.params.id);
      return {
        campaign: campaignView(campaign),
        metrics: (
          await context.pool.query(
            `SELECT id,period_start,period_end,source,metrics,created_at,updated_at
             FROM workspace_campaign_metrics WHERE campaign_id=$1 ORDER BY period_end DESC`,
            [request.params.id],
          )
        ).rows.map((row) => ({
          id: row.id,
          periodStart: row.period_start,
          periodEnd: row.period_end,
          source: row.source,
          metrics: row.metrics ?? {},
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/workspace/reports/:id/metrics",
    async (request, reply) => {
      const { workspaceId, actor } = await requireWorkspaceUser(
        request,
        context,
        WORKSPACE_EDIT_ROLES,
      );
      await ensureCampaign(context, workspaceId, request.params.id);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const periodStart = dateValue(body.periodStart, "periodStart");
      const periodEnd = dateValue(body.periodEnd, "periodEnd");
      if (!periodStart || !periodEnd) throw bad("periodStart and periodEnd are required");
      const metrics = objectValue(body.metrics, "metrics");
      const id = createId();
      const row = (
        await context.pool.query(
          `INSERT INTO workspace_campaign_metrics(id,campaign_id,period_start,period_end,source,metrics,created_at,updated_at)
           VALUES($1,$2,$3,$4,'manual',$5::jsonb,NOW(),NOW()) RETURNING *`,
          [id, request.params.id, periodStart, periodEnd, JSON.stringify(metrics)],
        )
      ).rows[0]!;
      await audit(context, workspaceId, actor, "campaign.metrics_recorded", "campaign", request.params.id);
      return reply.code(201).send({
        metric: {
          id: row.id,
          periodStart: row.period_start,
          periodEnd: row.period_end,
          source: row.source,
          metrics: row.metrics ?? {},
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      });
    },
  );
}
