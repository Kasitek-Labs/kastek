import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { createId } from "@paralleldrive/cuid2";
import { ApiError } from "../../error.js";
import { transaction } from "../../db.js";
import { dispatchFakeProvider } from "./provider.js";

export type Role = "OWNER" | "ADMIN" | "MEMBER";
export type Queryable = Pool | PoolClient;
type Row = Record<string, unknown>;

const bad = (message: string): ApiError => new ApiError(400, "bad_request", message);
const forbidden = (message = "Insufficient permissions"): ApiError =>
  new ApiError(403, "forbidden", message);
const missing = (message = "Not found"): ApiError =>
  new ApiError(404, "not_found", message);
const conflict = (message: string): ApiError => new ApiError(409, "conflict", message);

export function canEditRole(role: string): boolean {
  return ["OWNER", "ADMIN", "MEMBER"].includes(role);
}
export function canApproveRole(role: string): boolean {
  return ["OWNER", "ADMIN"].includes(role);
}
export function canManageRole(role: string): boolean {
  return ["OWNER", "ADMIN"].includes(role);
}
export function requireEdit(role: string): void {
  if (!canEditRole(role)) throw forbidden("Editing access required");
}
export function requireApprove(role: string): void {
  if (!canApproveRole(role)) throw forbidden("Review permission required");
}
export function requireManage(role: string): void {
  if (!canManageRole(role)) throw forbidden("Owner or admin permission required");
}

export function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}
function toDate(value: unknown, field: string): Date {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed);
  }
  throw bad(`${field} is invalid`);
}
function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`).join(",")}}`;
}
export function hashValue(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

function mapCampaign(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    name: row.name,
    subtitle: row.subtitle ?? "",
    mode: row.mode,
    status: row.status,
    duration: row.duration ?? null,
    setupComplete: Boolean(row.setupComplete),
    setupStep: row.setupStep ?? null,
    nextActionLabel: row.nextActionLabel ?? "Plan campaign",
    startMonth: row.startMonth ?? "",
    dateRange: row.dateRange ?? "Undated",
    nextReviewAt: iso(row.nextReviewAt),
    reviewCadence: row.reviewCadence ?? null,
    carryOverPolicy: row.carryOverPolicy ?? "reset",
    closedAt: iso(row.closedAt),
    closureNote: row.closureNote ?? null,
    emergencyPaused: Boolean(row.emergencyPaused),
    channels: Array.isArray(row.channels) ? row.channels : [],
    brief: row.brief ?? {},
    plan: row.plan ?? null,
    phases: Array.isArray(row.phases) ? row.phases : [],
    settings: row.settings ?? null,
    revision: Number(row.revision),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
function mapTransition(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    campaignId: row.campaignId,
    action: row.action,
    actorId: row.actorId,
    reason: row.reason ?? null,
    revisionBefore: Number(row.revisionBefore),
    revisionAfter: Number(row.revisionAfter),
    impact: row.impact ?? null,
    idempotencyKey: row.idempotencyKey ?? null,
    createdAt: iso(row.createdAt),
  };
}
function mapLink(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    campaignId: row.campaignId,
    postId: row.postId,
    phaseKey: row.phaseKey ?? null,
    linkedBy: row.linkedBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
function mapReview(row: Row, decisions: Row[] = []): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    postId: row.postId,
    campaignId: row.campaignId ?? null,
    creativeVersion: Number(row.creativeVersion),
    snapshotHash: row.snapshotHash,
    destinations: row.destinations ?? [],
    policy: row.policy,
    status: row.status,
    submittedBy: row.submittedBy,
    submittedAt: iso(row.submittedAt),
    decidedBy: row.decidedBy ?? null,
    decidedAt: iso(row.decidedAt),
    decisionReason: row.decisionReason ?? null,
    staleAt: iso(row.staleAt),
    staleReason: row.staleReason ?? null,
    revision: Number(row.revision),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    decisions: decisions.map((decision) => ({
      id: decision.id,
      decision: decision.decision,
      actorId: decision.actorId,
      reason: decision.reason ?? null,
      metadata: decision.metadata ?? null,
      createdAt: iso(decision.createdAt),
    })),
  };
}
function mapContact(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    dedupeKey: row.dedupeKey,
    email: row.email ?? null,
    phone: row.phone ?? null,
    fullName: row.fullName ?? null,
    lists: Array.isArray(row.lists) ? row.lists : [],
    consentStatus: row.consentStatus,
    excluded: Boolean(row.excluded),
    metadata: row.metadata ?? null,
    revision: Number(row.revision),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
function mapSnapshot(row: Row, members: Row[] = []): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    channel: row.channel,
    mode: row.mode,
    criteria: row.criteria ?? null,
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    revision: Number(row.revision),
    members: members.map((member) => ({
      id: member.id,
      contactId: member.contactId,
      eligible: Boolean(member.eligible),
      reasons: Array.isArray(member.reasons) ? member.reasons : [],
      channels: member.channels ?? null,
      snapshotData: member.snapshotData ?? null,
    })),
  };
}
function mapOccurrence(row: Row, jobs: Row[] = []): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    postId: row.postId,
    campaignId: row.campaignId ?? null,
    reviewId: row.reviewId ?? null,
    creativeVersion: Number(row.creativeVersion),
    scheduledFor: iso(row.scheduledFor),
    timezone: row.timezone,
    status: row.status,
    operationKey: row.operationKey,
    targets: row.targets ?? [],
    createdBy: row.createdBy,
    revision: Number(row.revision),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    jobs: jobs.map(mapJob),
  };
}
function mapJob(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    occurrenceId: row.occurrenceId,
    postId: row.postId,
    campaignId: row.campaignId ?? null,
    targetAccountId: row.targetAccountId ?? null,
    platform: row.platform,
    status: row.status,
    operationKey: row.operationKey,
    attemptCount: Number(row.attemptCount),
    scheduledFor: iso(row.scheduledFor),
    externalPostId: row.externalPostId ?? null,
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    receipt: row.receipt ?? null,
    metadata: row.metadata ?? null,
    createdBy: row.createdBy,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}
function mapOutcome(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    orgId: row.orgId,
    clientId: row.clientId ?? null,
    dedupeKey: row.dedupeKey,
    type: row.type,
    status: row.status,
    externalId: row.externalId ?? null,
    campaignId: row.campaignId ?? null,
    postId: row.postId ?? null,
    occurrenceId: row.occurrenceId ?? null,
    jobId: row.jobId ?? null,
    amountMinor: Number(row.amountMinor ?? 0),
    currency: row.currency,
    occurredAt: iso(row.occurredAt),
    metadata: row.metadata ?? null,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

// ── Operation receipts / idempotency ────────────────────────────────────────

async function readReceipt(
  db: Queryable,
  orgId: string,
  operation: string,
  key: string | null | undefined,
  requestHash: string,
): Promise<Record<string, unknown> | undefined> {
  if (!key) return undefined;
  const existing = (
    await db.query(
      'SELECT "requestHash",response FROM "MarketingOperationReceipt" WHERE "orgId"=$1 AND operation=$2 AND "idempotencyKey"=$3',
      [orgId, operation, key],
    )
  ).rows[0];
  if (!existing) return undefined;
  if (existing.requestHash !== requestHash)
    throw conflict("Idempotency key was reused for a different request");
  return existing.response as Record<string, unknown>;
}
async function writeReceipt(
  db: Queryable,
  orgId: string,
  operation: string,
  key: string | null | undefined,
  actorId: string,
  requestHash: string,
  response: Record<string, unknown>,
): Promise<void> {
  if (!key) return;
  await db.query(
    `INSERT INTO "MarketingOperationReceipt"(id,"orgId",operation,"idempotencyKey","actorId","requestHash",response,"createdAt")
     VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,NOW()) ON CONFLICT ("orgId",operation,"idempotencyKey") DO NOTHING`,
    [createId(), orgId, operation, key, actorId, requestHash, JSON.stringify(response)],
  );
}

// ── Campaigns ───────────────────────────────────────────────────────────────

export async function listCampaigns(pool: Pool, orgId: string, filters: { clientId?: string; status?: string } = {}) {
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingCampaign" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "clientId"=$2) AND ($3::text IS NULL OR status=$3)
       ORDER BY "createdAt" DESC`,
      [orgId, filters.clientId ?? null, filters.status ?? null],
    )
  ).rows;
  return rows.map(mapCampaign);
}

async function loadCampaignRow(db: Queryable, orgId: string, id: string, lock = false): Promise<Row | undefined> {
  const row = (
    await db.query(
      `SELECT * FROM "MarketingCampaign" WHERE id=$1 AND "orgId"=$2${lock ? " FOR UPDATE" : ""}`,
      [id, orgId],
    )
  ).rows[0];
  return row;
}
export async function getCampaign(pool: Pool, orgId: string, id: string) {
  const row = await loadCampaignRow(pool, orgId, id);
  if (!row) throw missing("Campaign not found");
  const links = (
    await pool.query(
      'SELECT * FROM "MarketingCampaignContentLink" WHERE "orgId"=$1 AND "campaignId"=$2 ORDER BY "createdAt" ASC',
      [orgId, id],
    )
  ).rows;
  const transitions = (
    await pool.query(
      'SELECT * FROM "MarketingCampaignTransition" WHERE "orgId"=$1 AND "campaignId"=$2 ORDER BY "createdAt" ASC',
      [orgId, id],
    )
  ).rows;
  return {
    campaign: mapCampaign(row),
    links: links.map(mapLink),
    transitions: transitions.map(mapTransition),
  };
}

function assertRevision(expected: number | undefined, actual: number, message = "Campaign changed. Reload and review again.") {
  if (expected != null && expected !== actual) throw conflict(message);
}
export function parseRevisionHeader(value: unknown): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const raw = value.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) throw bad("If-Match revision is invalid");
  return Math.floor(parsed);
}

export async function createCampaign(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  input: Record<string, unknown>,
  idempotencyKey?: string | null,
) {
  requireEdit(role);
  const name = str(input.name);
  if (!name) throw bad("Campaign name is required");
  const requestHash = hashValue({ name, input });
  return transaction(pool, async (tx) => {
    const existing = await readReceipt(tx, orgId, "campaign.create", idempotencyKey, requestHash);
    if (existing) return existing;
    const id = str(input.id) ?? createId();
    const now = new Date();
    const row = (
      await tx.query(
        `INSERT INTO "MarketingCampaign"(
          id,"orgId","clientId",name,subtitle,mode,status,duration,"setupComplete","setupStep","nextActionLabel","startMonth","dateRange",
          "nextReviewAt","reviewCadence","carryOverPolicy","emergencyPaused",channels,brief,plan,phases,settings,revision,"createdBy","updatedBy","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::text[],$19::jsonb,$20::jsonb,$21::jsonb,$22::jsonb,1,$23,$23,NOW(),NOW())
         RETURNING *`,
        [
          id,
          orgId,
          str(input.clientId) ?? null,
          name,
          str(input.subtitle) ?? "",
          str(input.mode) ?? "quick_send",
          str(input.status) ?? "planning",
          str(input.duration) ?? null,
          input.setupComplete === true,
          str(input.setupStep) ?? null,
          str(input.nextActionLabel) ?? "Plan campaign",
          str(input.startMonth) ?? "",
          str(input.dateRange) ?? "Undated",
          input.nextReviewAt ? toDate(input.nextReviewAt, "nextReviewAt") : null,
          str(input.reviewCadence) ?? null,
          str(input.carryOverPolicy) ?? "reset",
          input.emergencyPaused === true,
          Array.isArray(input.channels) ? input.channels.map(String) : [],
          JSON.stringify(input.brief ?? {}),
          input.plan == null ? null : JSON.stringify(input.plan),
          JSON.stringify(Array.isArray(input.phases) ? input.phases : []),
          input.settings == null ? null : JSON.stringify(input.settings),
          actorId,
        ],
      )
    ).rows[0]!;
    const response = { campaign: mapCampaign(row) };
    await writeReceipt(tx, orgId, "campaign.create", idempotencyKey, actorId, requestHash, response);
    return response;
  });
}

export async function updateCampaign(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  patch: Record<string, unknown>,
  expectedRevision?: number,
  idempotencyKey?: string | null,
) {
  requireEdit(role);
  const requestHash = hashValue({ id, patch, expectedRevision });
  return transaction(pool, async (tx) => {
    const existing = await readReceipt(tx, orgId, "campaign.update", idempotencyKey, requestHash);
    if (existing) return existing;
    const row = await loadCampaignRow(tx, orgId, id, true);
    if (!row) throw missing("Campaign not found");
    assertRevision(expectedRevision, Number(row.revision));
    const next = { ...row };
    const fields: Array<[string, unknown, string]> = [
      ["name", str(patch.name) ?? row.name, "text"],
      ["subtitle", patch.subtitle === undefined ? row.subtitle : String(patch.subtitle ?? ""), "text"],
      ["mode", str(patch.mode) ?? row.mode, "text"],
      ["status", str(patch.status) ?? row.status, "text"],
      ["duration", patch.duration === undefined ? row.duration : str(patch.duration) ?? null, "text"],
      ["setupComplete", patch.setupComplete === undefined ? row.setupComplete : patch.setupComplete === true, "bool"],
      ["setupStep", patch.setupStep === undefined ? row.setupStep : str(patch.setupStep) ?? null, "text"],
      ["nextActionLabel", patch.nextActionLabel === undefined ? row.nextActionLabel : String(patch.nextActionLabel ?? "Plan campaign"), "text"],
      ["startMonth", patch.startMonth === undefined ? row.startMonth : String(patch.startMonth ?? ""), "text"],
      ["dateRange", patch.dateRange === undefined ? row.dateRange : String(patch.dateRange ?? "Undated"), "text"],
      ["nextReviewAt", patch.nextReviewAt === undefined ? row.nextReviewAt : patch.nextReviewAt == null ? null : toDate(patch.nextReviewAt, "nextReviewAt"), "date"],
      ["reviewCadence", patch.reviewCadence === undefined ? row.reviewCadence : str(patch.reviewCadence) ?? null, "text"],
      ["carryOverPolicy", patch.carryOverPolicy === undefined ? row.carryOverPolicy : str(patch.carryOverPolicy) ?? "reset", "text"],
      ["emergencyPaused", patch.emergencyPaused === undefined ? row.emergencyPaused : patch.emergencyPaused === true, "bool"],
      ["channels", patch.channels === undefined ? row.channels : asArray(patch.channels).map(String), "array"],
      ["brief", patch.brief === undefined ? row.brief : { ...asObject(row.brief), ...asObject(patch.brief) }, "json"],
      ["plan", patch.plan === undefined ? row.plan : patch.plan, "json"],
      ["phases", patch.phases === undefined ? row.phases : asArray(patch.phases), "json"],
      ["settings", patch.settings === undefined ? row.settings : patch.settings, "json"],
    ];
    for (const [key, value] of fields) (next as Row)[key] = value;
    // A client change is blocked while linked content belongs to another client.
    if (patch.clientId !== undefined && patch.clientId !== row.clientId) {
      const mismatch = (
        await tx.query(
          `SELECT l.id FROM "MarketingCampaignContentLink" l
           JOIN "SocialPost" p ON p.id=l."postId"
           WHERE l."campaignId"=$1 AND COALESCE(p.metadata->>'clientId','') <> COALESCE($2,'') LIMIT 1`,
          [id, str(patch.clientId) ?? ""],
        )
      ).rows[0];
      if (mismatch) throw conflict("Cannot move campaign while linked content belongs to another client");
      next.clientId = str(patch.clientId) ?? null;
    }
    const updated = (
      await tx.query(
        `UPDATE "MarketingCampaign" SET
          name=$2,subtitle=$3,mode=$4,status=$5,duration=$6,"setupComplete"=$7,"setupStep"=$8,"nextActionLabel"=$9,
          "startMonth"=$10,"dateRange"=$11,"nextReviewAt"=$12,"reviewCadence"=$13,"carryOverPolicy"=$14,
          "emergencyPaused"=$15,channels=$16::text[],brief=$17::jsonb,plan=$18::jsonb,phases=$19::jsonb,settings=$20::jsonb,
          "clientId"=$21,revision=revision+1,"updatedBy"=$22,"updatedAt"=NOW()
         WHERE id=$1 AND "orgId"=$23 RETURNING *`,
        [
          id,
          next.name,
          next.subtitle,
          next.mode,
          next.status,
          next.duration,
          next.setupComplete,
          next.setupStep,
          next.nextActionLabel,
          next.startMonth,
          next.dateRange,
          next.nextReviewAt,
          next.reviewCadence,
          next.carryOverPolicy,
          next.emergencyPaused,
          next.channels,
          JSON.stringify(next.brief ?? {}),
          next.plan == null ? null : JSON.stringify(next.plan),
          JSON.stringify(next.phases ?? []),
          next.settings == null ? null : JSON.stringify(next.settings),
          next.clientId ?? null,
          actorId,
          orgId,
        ],
      )
    ).rows[0]!;
    const response = { campaign: mapCampaign(updated) };
    await writeReceipt(tx, orgId, "campaign.update", idempotencyKey, actorId, requestHash, response);
    return response;
  });
}

export async function deleteCampaign(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  expectedRevision?: number,
) {
  requireManage(role);
  return transaction(pool, async (tx) => {
    const row = await loadCampaignRow(tx, orgId, id, true);
    if (!row) throw missing("Campaign not found");
    assertRevision(expectedRevision, Number(row.revision));
    if (!["planning", "draft"].includes(String(row.status)))
      throw conflict("Only planning campaigns can be deleted; close active campaigns to preserve history");
    const linked = (await tx.query('SELECT 1 FROM "MarketingCampaignContentLink" WHERE "campaignId"=$1 LIMIT 1', [id])).rowCount;
    if (linked) throw conflict("Unlink campaign content before deleting the campaign");
    const active = (await tx.query('SELECT 1 FROM "MarketingOccurrence" WHERE "campaignId"=$1 LIMIT 1', [id])).rowCount;
    if (active) throw conflict("Campaign has scheduled occurrences and must be retained");
    await tx.query('DELETE FROM "MarketingCampaign" WHERE id=$1 AND "orgId"=$2', [id, orgId]);
    return { success: true, id, actorId };
  });
}

// ── Lifecycle transitions ───────────────────────────────────────────────────

export async function lifecycleCampaign(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  input: Record<string, unknown>,
  idempotencyKey?: string | null,
) {
  requireManage(role);
  const action = str(input.action);
  if (!action || !["pause", "resume", "close"].includes(action))
    throw bad("Lifecycle action must be pause, resume or close");
  const expectedRevision = input.expectedRevision == null ? undefined : Number(input.expectedRevision);
  const requestHash = hashValue({ id, action, input });
  return transaction(pool, async (tx) => {
    const existing = await readReceipt(tx, orgId, `campaign.${action}`, idempotencyKey, requestHash);
    if (existing) return existing;
    if (idempotencyKey) {
      const prior = (
        await tx.query(
          'SELECT * FROM "MarketingCampaignTransition" WHERE "campaignId"=$1 AND "idempotencyKey"=$2',
          [id, idempotencyKey],
        )
      ).rows[0];
      if (prior) {
        const campaign = await loadCampaignRow(tx, orgId, id);
        return { campaign: campaign ? mapCampaign(campaign) : null, transition: mapTransition(prior), replayed: true };
      }
    }
    const row = await loadCampaignRow(tx, orgId, id, true);
    if (!row) throw missing("Campaign not found");
    assertRevision(expectedRevision, Number(row.revision), "Campaign changed. Review again.");
    const occurrenceCounts = (
      await tx.query(
        `SELECT status, COUNT(*)::int AS count FROM "MarketingOccurrence" WHERE "orgId"=$1 AND "campaignId"=$2 GROUP BY status`,
        [orgId, id],
      )
    ).rows.reduce((acc: Record<string, number>, entry: Row) => {
      acc[String(entry.status)] = Number(entry.count);
      return acc;
    }, {});
    const jobCounts = (
      await tx.query(
        `SELECT status, COUNT(*)::int AS count FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "campaignId"=$2 GROUP BY status`,
        [orgId, id],
      )
    ).rows.reduce((acc: Record<string, number>, entry: Row) => {
      acc[String(entry.status)] = Number(entry.count);
      return acc;
    }, {});
    const impact = {
      occurrences: occurrenceCounts,
      jobs: jobCounts,
      pending: (jobCounts.QUEUED ?? 0) + (jobCounts.PENDING ?? 0),
      held: jobCounts.HELD ?? 0,
      accepted: (jobCounts.PUBLISHED ?? 0) + (jobCounts.ACCEPTED ?? 0),
      completed: jobCounts.PUBLISHED ?? 0,
      skipped: 0,
      rescheduled: 0,
    };
    let status = String(row.status);
    let emergencyPaused = Boolean(row.emergencyPaused);
    let closedAt: Date | null = row.closedAt ? toDate(row.closedAt, "closedAt") : null;
    let closureNote: string | null = (row.closureNote as string | null) ?? null;
    let skipped = 0;
    let rescheduled = 0;
    if (action === "pause") {
      status = "paused";
      emergencyPaused = true;
      await tx.query(
        `UPDATE "MarketingOccurrence" SET status='HELD',revision=revision+1,"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "campaignId"=$2 AND status IN ('SCHEDULED','QUEUED')`,
        [orgId, id],
      );
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='CAMPAIGN_PAUSED',"errorMessage"='Campaign paused',"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "campaignId"=$2 AND status IN ('PENDING','QUEUED')`,
        [orgId, id],
      );
    } else if (action === "resume") {
      status = row.mode === "ongoing" ? "ongoing" : "scheduled";
      emergencyPaused = false;
      const skipMissed = input.skipMissed !== false;
      const reschedules = asObject(input.reschedules);
      const heldJobs = (
        await tx.query(
          `SELECT * FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "campaignId"=$2 AND status='HELD' FOR UPDATE`,
          [orgId, id],
        )
      ).rows;
      for (const job of heldJobs) {
        const target = reschedules[String(job.id)];
        if (target != null) {
          const when = toDate(target, "reschedules");
          if (when.getTime() <= Date.now()) throw bad("Choose a future reschedule time");
          await tx.query(
            `UPDATE "MarketingDeliveryJob" SET status='QUEUED',"scheduledFor"=$2,"errorCode"=NULL,"errorMessage"=NULL,"updatedAt"=NOW() WHERE id=$1`,
            [job.id, when],
          );
          rescheduled += 1;
        } else if (skipMissed) {
          await tx.query(
            `UPDATE "MarketingDeliveryJob" SET status='CANCELED',"errorCode"='MISSED_SKIPPED',"errorMessage"='Missed work skipped on resume',"updatedAt"=NOW() WHERE id=$1`,
            [job.id],
          );
          skipped += 1;
        }
      }
      await tx.query(
        `UPDATE "MarketingOccurrence" SET status='SCHEDULED',revision=revision+1,"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "campaignId"=$2 AND status='HELD'
           AND NOT EXISTS (SELECT 1 FROM "MarketingDeliveryJob" j WHERE j."occurrenceId"="MarketingOccurrence".id AND j.status='HELD')`,
        [orgId, id],
      );
      impact.skipped = skipped;
      impact.rescheduled = rescheduled;
    } else {
      status = "completed";
      emergencyPaused = true;
      closedAt = new Date();
      closureNote = str(input.note) ?? str(input.reason) ?? "Operational closure completed";
      await tx.query(
        `UPDATE "MarketingOccurrence" SET status='CANCELED',revision=revision+1,"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "campaignId"=$2 AND status IN ('SCHEDULED','QUEUED','HELD')`,
        [orgId, id],
      );
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='CANCELED',"errorCode"='CAMPAIGN_CLOSED',"errorMessage"='Campaign closed',"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "campaignId"=$2 AND status IN ('PENDING','QUEUED','HELD')`,
        [orgId, id],
      );
    }
    const updated = (
      await tx.query(
        `UPDATE "MarketingCampaign" SET status=$2,"emergencyPaused"=$3,"closedAt"=$4,"closureNote"=$5,
          revision=revision+1,"updatedBy"=$6,"updatedAt"=NOW()
         WHERE id=$1 AND "orgId"=$7 RETURNING *`,
        [id, status, emergencyPaused, closedAt, closureNote, actorId, orgId],
      )
    ).rows[0]!;
    const transition = (
      await tx.query(
        `INSERT INTO "MarketingCampaignTransition"(id,"orgId","campaignId",action,"actorId",reason,"revisionBefore","revisionAfter",impact,"idempotencyKey","createdAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,NOW()) RETURNING *`,
        [
          createId(),
          orgId,
          id,
          action,
          actorId,
          str(input.reason) ?? str(input.note) ?? null,
          Number(row.revision),
          Number(updated.revision),
          JSON.stringify(impact),
          idempotencyKey ?? null,
        ],
      )
    ).rows[0]!;
    const response = { campaign: mapCampaign(updated), transition: mapTransition(transition), impact };
    await writeReceipt(tx, orgId, `campaign.${action}`, idempotencyKey, actorId, requestHash, response);
    return response;
  });
}

// ── Content linking ─────────────────────────────────────────────────────────

async function loadPostForMarketing(db: Queryable, orgId: string, postId: string, lock = false): Promise<Row | undefined> {
  return (
    await db.query(
      `SELECT * FROM "SocialPost" WHERE id=$1 AND "orgId"=$2${lock ? " FOR UPDATE" : ""}`,
      [postId, orgId],
    )
  ).rows[0];
}
function postClientId(post: Row): string | null {
  const meta = asObject(post.metadata);
  return str(meta.clientId) ?? null;
}
async function postHasActiveWork(db: Queryable, orgId: string, postId: string): Promise<boolean> {
  const post = await loadPostForMarketing(db, orgId, postId);
  if (!post) return false;
  if (["SCHEDULED", "PROCESSING", "PUBLISHED", "FAILED"].includes(String(post.status))) return true;
  const active = (
    await db.query(
      `SELECT 1 FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "postId"=$2 AND status IN ('PENDING','QUEUED','PROCESSING','ACCEPTED','HELD','UNKNOWN') LIMIT 1`,
      [orgId, postId],
    )
  ).rowCount;
  return Boolean(active);
}

export async function linkContent(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  campaignId: string,
  input: Record<string, unknown>,
  idempotencyKey?: string | null,
) {
  requireEdit(role);
  const postId = str(input.postId);
  if (!postId) throw bad("postId is required");
  const requestHash = hashValue({ campaignId, postId, phaseKey: input.phaseKey });
  return transaction(pool, async (tx) => {
    const existing = await readReceipt(tx, orgId, "campaign.link", idempotencyKey, requestHash);
    if (existing) return existing;
    const campaign = await loadCampaignRow(tx, orgId, campaignId, true);
    if (!campaign) throw missing("Campaign not found");
    assertRevision(input.expectedRevision == null ? undefined : Number(input.expectedRevision), Number(campaign.revision));
    const post = await loadPostForMarketing(tx, orgId, postId, true);
    if (!post) throw missing("Content not found");
    if (campaign.clientId && postClientId(post) && campaign.clientId !== postClientId(post))
      throw conflict("Content belongs to another client");
    const current = (
      await tx.query('SELECT * FROM "MarketingCampaignContentLink" WHERE "orgId"=$1 AND "postId"=$2', [orgId, postId])
    ).rows[0];
    if (current?.campaignId === campaignId) {
      const response = { link: mapLink(current), campaign: mapCampaign(campaign), idempotent: true };
      await writeReceipt(tx, orgId, "campaign.link", idempotencyKey, actorId, requestHash, response);
      return response;
    }
    if (current) throw conflict("Content is already linked to another campaign. Copy it instead.");
    if (await postHasActiveWork(tx, orgId, postId))
      throw conflict("Content has active delivery or scheduling work; resolve it before linking");
    const link = (
      await tx.query(
        `INSERT INTO "MarketingCampaignContentLink"(id,"orgId","clientId","campaignId","postId","phaseKey","linkedBy","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,NOW(),NOW()) RETURNING *`,
        [createId(), orgId, campaign.clientId ?? postClientId(post), campaignId, postId, str(input.phaseKey) ?? null, actorId],
      )
    ).rows[0]!;
    const meta = { ...asObject(post.metadata), campaignId, phaseKey: str(input.phaseKey) ?? null };
    await tx.query('UPDATE "SocialPost" SET metadata=$2::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$3', [
      postId,
      JSON.stringify(meta),
      orgId,
    ]);
    const updated = (
      await tx.query(
        'UPDATE "MarketingCampaign" SET revision=revision+1,"updatedBy"=$2,"updatedAt"=NOW() WHERE id=$1 RETURNING *',
        [campaignId, actorId],
      )
    ).rows[0]!;
    const response = { link: mapLink(link), campaign: mapCampaign(updated) };
    await writeReceipt(tx, orgId, "campaign.link", idempotencyKey, actorId, requestHash, response);
    return response;
  });
}

export async function unlinkContent(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  campaignId: string,
  postId: string,
  expectedRevision?: number,
) {
  requireEdit(role);
  return transaction(pool, async (tx) => {
    const campaign = await loadCampaignRow(tx, orgId, campaignId, true);
    if (!campaign) throw missing("Campaign not found");
    assertRevision(expectedRevision, Number(campaign.revision));
    const link = (
      await tx.query(
        'SELECT * FROM "MarketingCampaignContentLink" WHERE "orgId"=$1 AND "campaignId"=$2 AND "postId"=$3',
        [orgId, campaignId, postId],
      )
    ).rows[0];
    if (!link) throw missing("Campaign content link not found");
    if (await postHasActiveWork(tx, orgId, postId))
      throw conflict("Content has active delivery or scheduling work; resolve it before unlinking");
    await tx.query('DELETE FROM "MarketingCampaignContentLink" WHERE id=$1', [link.id]);
    const post = await loadPostForMarketing(tx, orgId, postId);
    if (post) {
      const meta = { ...asObject(post.metadata) };
      if (meta.campaignId === campaignId) delete meta.campaignId;
      delete meta.phaseKey;
      await tx.query('UPDATE "SocialPost" SET metadata=$2::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$3', [
        postId,
        JSON.stringify(meta),
        orgId,
      ]);
    }
    const updated = (
      await tx.query(
        'UPDATE "MarketingCampaign" SET revision=revision+1,"updatedBy"=$2,"updatedAt"=NOW() WHERE id=$1 RETURNING *',
        [campaignId, actorId],
      )
    ).rows[0]!;
    return { success: true, postId, campaign: mapCampaign(updated) };
  });
}

export async function copyContentToCampaign(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  campaignId: string,
  input: Record<string, unknown>,
) {
  requireEdit(role);
  const postId = str(input.postId);
  if (!postId) throw bad("postId is required");
  return transaction(pool, async (tx) => {
    const campaign = await loadCampaignRow(tx, orgId, campaignId, true);
    if (!campaign) throw missing("Campaign not found");
    assertRevision(input.expectedRevision == null ? undefined : Number(input.expectedRevision), Number(campaign.revision));
    const source = await loadPostForMarketing(tx, orgId, postId);
    if (!source) throw missing("Content not found");
    if (campaign.clientId && postClientId(source) && campaign.clientId !== postClientId(source))
      throw conflict("Content belongs to another client");
    const newPostId = createId();
    const sourceMeta = asObject(source.metadata);
    const meta: Record<string, unknown> = {
      ...sourceMeta,
      campaignId,
      phaseKey: str(input.phaseKey) ?? sourceMeta.phaseKey ?? null,
      version: 1,
      copiedFrom: postId,
    };
    delete meta.review;
    delete meta.approval;
    const title = source.title ? `${String(source.title)} · Copy` : null;
    const post = (
      await tx.query(
        `INSERT INTO "SocialPost"(id,"userId","orgId","primaryChannelId",title,prompt,content,channels,status,"scheduledFor","publishedAt",metadata,"createdAt","updatedAt","agentReviewRevision")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::"SocialPlatform"[],'DRAFT'::"SocialPostStatus",NULL,NULL,$9::jsonb,NOW(),NOW(),1) RETURNING *`,
        [
          newPostId,
          actorId,
          orgId,
          source.primaryChannelId ?? null,
          title,
          source.prompt ?? null,
          source.content ?? "",
          Array.isArray(source.channels) ? source.channels : [],
          JSON.stringify(meta),
        ],
      )
    ).rows[0]!;
    const variants = (
      await tx.query(
        'SELECT * FROM "SocialPostVariant" WHERE "postId"=$1 ORDER BY "createdAt" ASC',
        [postId],
      )
    ).rows;
    for (const variant of variants) {
      const variantMeta = { ...asObject(variant.metadata) };
      delete variantMeta.approved;
      await tx.query(
        `INSERT INTO "SocialPostVariant"(id,"postId","channelConnectionId",format,platform,content,status,"aiGenerated",metadata,"createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,'DRAFT'::"SocialVariantStatus",$7,$8::jsonb,NOW(),NOW())`,
        [
          createId(),
          newPostId,
          variant.channelConnectionId ?? null,
          variant.format ?? null,
          variant.platform,
          variant.content ?? "",
          variant.aiGenerated === true,
          JSON.stringify(variantMeta),
        ],
      );
    }
    const media = (await tx.query('SELECT * FROM "SocialPostMedia" WHERE "postId"=$1', [postId])).rows;
    for (const item of media) {
      await tx.query(
        `INSERT INTO "SocialPostMedia"(id,"postId","assetId","sortOrder","altText",metadata,"createdAt","updatedAt") VALUES($1,$2,$3,$4,$5,$6::jsonb,NOW(),NOW())`,
        [createId(), newPostId, item.assetId, item.sortOrder ?? 0, item.altText ?? null, JSON.stringify(item.metadata ?? null)],
      );
    }
    const link = (
      await tx.query(
        `INSERT INTO "MarketingCampaignContentLink"(id,"orgId","clientId","campaignId","postId","phaseKey","linkedBy","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,NOW(),NOW()) RETURNING *`,
        [createId(), orgId, campaign.clientId ?? postClientId(source), campaignId, newPostId, str(input.phaseKey) ?? null, actorId],
      )
    ).rows[0]!;
    const updated = (
      await tx.query(
        'UPDATE "MarketingCampaign" SET revision=revision+1,"updatedBy"=$2,"updatedAt"=NOW() WHERE id=$1 RETURNING *',
        [campaignId, actorId],
      )
    ).rows[0]!;
    return { postId: newPostId, link: mapLink(link), campaign: mapCampaign(updated), sourcePostId: postId, post: { id: post.id } };
  });
}

// ── Authoritative reviews ───────────────────────────────────────────────────

interface CreativeSnapshot {
  post: Row;
  variants: Row[];
  media: Row[];
  destinations: Array<Record<string, unknown>>;
  creativeVersion: number;
  snapshotHash: string;
}

async function loadCreativeSnapshot(db: Queryable, orgId: string, postId: string): Promise<CreativeSnapshot> {
  const post = await loadPostForMarketing(db, orgId, postId);
  if (!post) throw missing("Content not found");
  const variants = (
    await db.query('SELECT * FROM "SocialPostVariant" WHERE "postId"=$1 ORDER BY "createdAt" ASC', [postId])
  ).rows;
  const media = (
    await db.query('SELECT * FROM "SocialPostMedia" WHERE "postId"=$1 ORDER BY "sortOrder" ASC', [postId])
  ).rows;
  const destinations: Array<Record<string, unknown>> = [];
  for (const variant of variants) {
    const vMeta = asObject(variant.metadata);
    destinations.push({
      platform: variant.platform,
      accountId: variant.channelConnectionId ?? str(vMeta.accountId) ?? null,
      format: variant.format ?? null,
      boundExternalId: vMeta.boundExternalId ?? null,
      boundHandle: vMeta.boundHandle ?? null,
    });
  }
  if (!destinations.length) {
    for (const platform of asArray(post.channels)) {
      destinations.push({ platform, accountId: null, format: null });
    }
  }
  const meta = asObject(post.metadata);
  const creativeVersion = Number.isFinite(Number(meta.version)) && Number(meta.version) > 0 ? Number(meta.version) : 1;
  const snapshotHash = hashValue({
    content: post.content ?? "",
    title: post.title ?? null,
    channels: post.channels ?? [],
    variants: variants.map((variant) => ({
      id: variant.id,
      platform: variant.platform,
      accountId: variant.channelConnectionId ?? null,
      format: variant.format ?? null,
      content: variant.content ?? "",
      metadata: variant.metadata ?? null,
    })),
    media: media.map((item) => ({
      assetId: item.assetId ?? item.id,
      altText: item.altText ?? null,
      sortOrder: item.sortOrder ?? 0,
    })),
    destinations,
  });
  return { post, variants, media, destinations, creativeVersion, snapshotHash };
}

async function loadReview(db: Queryable, orgId: string, id: string, lock = false): Promise<Row | undefined> {
  return (
    await db.query(
      `SELECT * FROM "MarketingReview" WHERE id=$1 AND "orgId"=$2${lock ? " FOR UPDATE" : ""}`,
      [id, orgId],
    )
  ).rows[0];
}
async function reviewDecisions(db: Queryable, orgId: string, reviewId: string): Promise<Row[]> {
  return (
    await db.query(
      'SELECT * FROM "MarketingReviewDecision" WHERE "orgId"=$1 AND "reviewId"=$2 ORDER BY "createdAt" ASC',
      [orgId, reviewId],
    )
  ).rows;
}
async function markReviewStale(db: Queryable, orgId: string, review: Row, currentHash: string): Promise<Row> {
  if (["APPROVED", "NEEDS_REVIEW"].includes(String(review.status)) && review.snapshotHash !== currentHash) {
    const updated = (
      await db.query(
        `UPDATE "MarketingReview" SET status=CASE WHEN status='APPROVED' THEN 'STALE' ELSE status END,
          "staleAt"=COALESCE("staleAt",NOW()),"staleReason"='Creative changed after submission',"updatedAt"=NOW()
         WHERE id=$1 AND "orgId"=$2 RETURNING *`,
        [review.id, orgId],
      )
    ).rows[0]!;
    return updated;
  }
  return review;
}

/**
 * Eager creative-change invalidation used by social draft edits.
 *
 * Changing a caption, crop, media association or target invalidates open approvals
 * and holds affected pending schedules immediately, while completed receipts and
 * unaffected occurrences remain untouched.
 */
export async function invalidateMarketingForCreativeChange(
  db: Queryable,
  orgId: string,
  postId: string,
): Promise<{ staleReviews: number; heldOccurrences: number; heldJobs: number; snapshotHash: string }> {
  const creative = await loadCreativeSnapshot(db, orgId, postId);
  const marketingTables = (
    await db.query(
      `SELECT to_regclass('"MarketingReview"') IS NOT NULL AND to_regclass('"MarketingOccurrence"') IS NOT NULL AS present`,
    )
  ).rows[0]?.present;
  if (!marketingTables) {
    // Social-only fixtures/deployments without Phase 5 tables keep editable draft behavior.
    return { staleReviews: 0, heldOccurrences: 0, heldJobs: 0, snapshotHash: creative.snapshotHash };
  }
  const staleRows = (
    await db.query(
      `UPDATE "MarketingReview" SET status='STALE',"staleAt"=COALESCE("staleAt",NOW()),
         "staleReason"='Creative changed after submission',"updatedAt"=NOW()
       WHERE "orgId"=$1 AND "postId"=$2 AND status IN ('APPROVED','NEEDS_REVIEW')
         AND "snapshotHash"<>$3 RETURNING id`,
      [orgId, postId, creative.snapshotHash],
    )
  ).rows;
  const occurrences = (
    await db.query(
      `SELECT * FROM "MarketingOccurrence"
       WHERE "orgId"=$1 AND "postId"=$2 AND status IN ('SCHEDULED','PROCESSING') FOR UPDATE`,
      [orgId, postId],
    )
  ).rows;
  let heldOccurrences = 0;
  let heldJobs = 0;
  for (const occurrence of occurrences) {
    const targetsMeta = asObject(occurrence.targets);
    const scheduledHash = str(targetsMeta.snapshotHash);
    if (scheduledHash && scheduledHash === creative.snapshotHash) continue;
    const held = await db.query(
      `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='CREATIVE_CHANGED',
         "errorMessage"='Creative changed after scheduling',"updatedAt"=NOW()
       WHERE "orgId"=$1 AND "occurrenceId"=$2 AND status IN ('PENDING','QUEUED') RETURNING id`,
      [orgId, occurrence.id],
    );
    heldJobs += held.rowCount ?? 0;
    await db.query(
      `UPDATE "MarketingOccurrence" SET status='HELD',revision=revision+1,"updatedAt"=NOW()
       WHERE id=$1 AND "orgId"=$2`,
      [occurrence.id, orgId],
    );
    heldOccurrences += 1;
  }
  if (staleRows.length > 0 || heldOccurrences > 0) {
    const currentMeta = (
      await db.query('SELECT metadata FROM "SocialPost" WHERE id=$1 AND "orgId"=$2', [postId, orgId])
    ).rows[0]?.metadata;
    const meta = asObject(currentMeta);
    const currentStatus = str(meta._marketingReviewStatus)?.toUpperCase();
    if (
      staleRows.length > 0 &&
      currentStatus &&
      ["APPROVED", "NEEDS_REVIEW"].includes(currentStatus)
    ) {
      meta._marketingReviewStatus = "STALE";
    }
    // Held work is no longer scheduled, so reopen the post for review and rescheduling.
    await db.query(
      `UPDATE "SocialPost" SET status='DRAFT',metadata=$2::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$3`,
      [postId, JSON.stringify(meta), orgId],
    );
  }
  return { staleReviews: staleRows.length, heldOccurrences, heldJobs, snapshotHash: creative.snapshotHash };
}

export async function listReviews(
  pool: Pool,
  orgId: string,
  filters: { postId?: string; status?: string; clientId?: string } = {},
) {
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingReview" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "postId"=$2) AND ($3::text IS NULL OR status=$3)
       AND ($4::text IS NULL OR "clientId"=$4) ORDER BY "createdAt" DESC`,
      [orgId, filters.postId ?? null, filters.status ?? null, filters.clientId ?? null],
    )
  ).rows;
  const out = [];
  for (const row of rows) {
    let review = row;
    try {
      const creative = await loadCreativeSnapshot(pool, orgId, String(row.postId));
      review = await markReviewStale(pool, orgId, row, creative.snapshotHash);
    } catch {
      /* Keep historical review if source content no longer exists. */
    }
    out.push(mapReview(review, await reviewDecisions(pool, orgId, String(row.id))));
  }
  return out;
}
export async function getReview(pool: Pool, orgId: string, id: string) {
  let row = await loadReview(pool, orgId, id);
  if (!row) throw missing("Review not found");
  try {
    const creative = await loadCreativeSnapshot(pool, orgId, String(row.postId));
    row = await markReviewStale(pool, orgId, row, creative.snapshotHash);
  } catch {
    /* keep */
  }
  return { review: mapReview(row, await reviewDecisions(pool, orgId, id)) };
}

export async function submitReview(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  postId: string,
  input: Record<string, unknown> = {},
) {
  requireEdit(role);
  return transaction(pool, async (tx) => {
    // Serialize submissions per post so concurrent requests reuse one open review.
    await tx.query('SELECT id FROM "SocialPost" WHERE id=$1 AND "orgId"=$2 FOR UPDATE', [postId, orgId]);
    const creative = await loadCreativeSnapshot(tx, orgId, postId);
    const post = creative.post;
    if (!String(post.content ?? "").trim() && !creative.variants.some((v) => String(v.content ?? "").trim()))
      throw bad("Add content before requesting review");
    if (!creative.destinations.length) throw bad("Select at least one destination before requesting review");
    const campaignId = str(input.campaignId) ?? str(asObject(post.metadata).campaignId) ?? null;
    if (campaignId) {
      const campaign = await loadCampaignRow(tx, orgId, campaignId);
      if (!campaign) throw missing("Campaign not found");
      if (campaign.clientId && postClientId(post) && campaign.clientId !== postClientId(post))
        throw conflict("Content belongs to another client");
    }
    const open = (
      await tx.query(
        `SELECT * FROM "MarketingReview" WHERE "orgId"=$1 AND "postId"=$2 AND "snapshotHash"=$3 AND status IN ('NEEDS_REVIEW','APPROVED') ORDER BY "createdAt" DESC LIMIT 1`,
        [orgId, postId, creative.snapshotHash],
      )
    ).rows[0];
    if (open) {
      return { review: mapReview(open, await reviewDecisions(tx, orgId, String(open.id))), idempotent: true };
    }
    const policy = str(input.policy) ?? str(asObject(post.metadata).reviewPolicy) ?? "solo";
    const review = (
      await tx.query(
        `INSERT INTO "MarketingReview"(id,"orgId","clientId","postId","campaignId","creativeVersion","snapshotHash",destinations,policy,status,"submittedBy","submittedAt",revision,"createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,'NEEDS_REVIEW',$10,NOW(),1,NOW(),NOW()) RETURNING *`,
        [
          createId(),
          orgId,
          str(input.clientId) ?? postClientId(post),
          postId,
          campaignId,
          creative.creativeVersion,
          creative.snapshotHash,
          JSON.stringify(creative.destinations),
          policy,
          actorId,
        ],
      )
    ).rows[0]!;
    await tx.query(
      `INSERT INTO "MarketingReviewDecision"(id,"orgId","reviewId",decision,"actorId",reason,metadata,"createdAt")
       VALUES($1,$2,$3,'SUBMITTED',$4,$5,$6::jsonb,NOW())`,
      [createId(), orgId, review.id, actorId, str(input.note) ?? null, JSON.stringify({ creativeVersion: creative.creativeVersion })],
    );
    const meta = { ...asObject(post.metadata), _marketingReviewStatus: "NEEDS_REVIEW" };
    await tx.query('UPDATE "SocialPost" SET metadata=$2::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$3', [
      postId,
      JSON.stringify(meta),
      orgId,
    ]);
    return { review: mapReview(review, await reviewDecisions(tx, orgId, String(review.id))) };
  });
}

export async function decideReview(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  reviewId: string,
  input: Record<string, unknown>,
) {
  const decision = str(input.decision)?.toLowerCase();
  if (!decision || !["approve", "request_changes", "resubmit"].includes(decision))
    throw bad("Decision must be approve, request_changes or resubmit");
  if (decision === "resubmit") requireEdit(role);
  else requireApprove(role);
  const reason = str(input.reason) ?? null;
  if (decision === "request_changes" && !reason) throw bad("Add a reason for changes");
  return transaction(pool, async (tx) => {
    let review = await loadReview(tx, orgId, reviewId, true);
    if (!review) throw missing("Review not found");
    const expected = input.expectedRevision == null ? undefined : Number(input.expectedRevision);
    assertRevision(expected, Number(review.revision), "Review changed. Reload and review again.");
    const creative = await loadCreativeSnapshot(tx, orgId, String(review.postId));
    if (decision !== "resubmit") {
      if (review.snapshotHash !== creative.snapshotHash) {
        await markReviewStale(tx, orgId, review, creative.snapshotHash);
        throw conflict("Creative changed after submission. Resubmit for review before deciding.");
      }
      if (review.status !== "NEEDS_REVIEW")
        throw conflict(`Review is ${String(review.status).toLowerCase()} and cannot be decided`);
    }
    let status = String(review.status);
    let snapshotHash = String(review.snapshotHash);
    let creativeVersion = Number(review.creativeVersion);
    if (decision === "approve") status = "APPROVED";
    else if (decision === "request_changes") status = "CHANGES_REQUESTED";
    else {
      status = "NEEDS_REVIEW";
      snapshotHash = creative.snapshotHash;
      creativeVersion = creative.creativeVersion;
    }
    const updated = (
      await tx.query(
        `UPDATE "MarketingReview" SET status=$2,"snapshotHash"=$3,"creativeVersion"=$4,
          "decidedBy"=$5,"decidedAt"=NOW(),"decisionReason"=$6,
          "staleAt"=CASE WHEN $2='NEEDS_REVIEW' THEN NULL ELSE "staleAt" END,
          "staleReason"=CASE WHEN $2='NEEDS_REVIEW' THEN NULL ELSE "staleReason" END,
          destinations=$7::jsonb, revision=revision+1,"updatedAt"=NOW()
         WHERE id=$1 AND "orgId"=$8 RETURNING *`,
        [
          reviewId,
          status,
          snapshotHash,
          creativeVersion,
          decision === "resubmit" ? null : actorId,
          reason,
          JSON.stringify(creative.destinations),
          orgId,
        ],
      )
    ).rows[0]!;
    const record = (
      await tx.query(
        `INSERT INTO "MarketingReviewDecision"(id,"orgId","reviewId",decision,"actorId",reason,metadata,"createdAt")
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,NOW()) RETURNING *`,
        [
          createId(),
          orgId,
          reviewId,
          decision === "approve" ? "APPROVED" : decision === "request_changes" ? "CHANGES_REQUESTED" : "RESUBMITTED",
          actorId,
          reason,
          JSON.stringify({ snapshotHash, creativeVersion }),
        ],
      )
    ).rows[0]!;
    const post = await loadPostForMarketing(tx, orgId, String(review.postId));
    if (post) {
      const meta = { ...asObject(post.metadata), _marketingReviewStatus: status };
      await tx.query('UPDATE "SocialPost" SET metadata=$2::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$3', [
        review.postId,
        JSON.stringify(meta),
        orgId,
      ]);
    }
    if (decision === "resubmit") {
      await tx.query(
        `UPDATE "MarketingReview" SET "submittedBy"=$2,"submittedAt"=NOW() WHERE id=$1`,
        [reviewId, actorId],
      );
    }
    const fresh = await loadReview(tx, orgId, reviewId);
    return { review: mapReview(fresh!, [...(await reviewDecisions(tx, orgId, reviewId))]) };
  });
}

// ── Contacts and reviewed audience snapshots ────────────────────────────────

function contactDedupeKey(input: Record<string, unknown>): string {
  const email = str(input.email)?.toLowerCase();
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("Email address is invalid");
    return `email:${email}`;
  }
  const phone = str(input.phone)?.replace(/[\s().-]+/g, "");
  if (phone) {
    if (!/^\+?\d{6,15}$/.test(phone)) throw bad("Phone number is invalid");
    return `phone:${phone}`;
  }
  throw bad("Contact requires an email or phone number");
}
function eligibilityFor(contact: Row, channel: string): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (contact.consentStatus !== "OPTED_IN") reasons.push("OPTED_OUT");
  if (contact.excluded === true) reasons.push("MANUALLY_EXCLUDED");
  const normalized = channel.toLowerCase();
  if (normalized === "email" && !contact.email) reasons.push("MISSING_EMAIL");
  if ((normalized === "whatsapp" || normalized === "sms") && !contact.phone) reasons.push("MISSING_PHONE");
  return { eligible: reasons.length === 0, reasons };
}
export async function listContacts(pool: Pool, orgId: string, filters: { clientId?: string; list?: string } = {}) {
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingContact" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "clientId"=$2) AND ($3::text IS NULL OR $3 = ANY(lists))
       ORDER BY "createdAt" ASC`,
      [orgId, filters.clientId ?? null, filters.list ?? null],
    )
  ).rows;
  return rows.map(mapContact);
}
export async function createContact(pool: Pool, orgId: string, actorId: string, role: string, input: Record<string, unknown>) {
  requireEdit(role);
  const dedupeKey = contactDedupeKey(input);
  return transaction(pool, async (tx) => {
    const existing = (
      await tx.query('SELECT * FROM "MarketingContact" WHERE "orgId"=$1 AND "dedupeKey"=$2', [orgId, dedupeKey])
    ).rows[0];
    if (existing) throw conflict("Contact already exists");
    const row = (
      await tx.query(
        `INSERT INTO "MarketingContact"(id,"orgId","clientId","dedupeKey",email,phone,"fullName",lists,"consentStatus",excluded,metadata,revision,"createdBy","updatedBy","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::text[],$9,$10,$11::jsonb,1,$12,$12,NOW(),NOW()) RETURNING *`,
        [
          createId(),
          orgId,
          str(input.clientId) ?? null,
          dedupeKey,
          str(input.email)?.toLowerCase() ?? null,
          str(input.phone) ?? null,
          str(input.fullName) ?? null,
          asArray(input.lists).map(String),
          str(input.consentStatus) ?? "OPTED_IN",
          input.excluded === true,
          input.metadata == null ? null : JSON.stringify(input.metadata),
          actorId,
        ],
      )
    ).rows[0]!;
    return { contact: mapContact(row) };
  });
}
export async function updateContact(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  patch: Record<string, unknown>,
  expectedRevision?: number,
) {
  requireEdit(role);
  return transaction(pool, async (tx) => {
    const row = (await tx.query('SELECT * FROM "MarketingContact" WHERE id=$1 AND "orgId"=$2 FOR UPDATE', [id, orgId])).rows[0];
    if (!row) throw missing("Contact not found");
    assertRevision(expectedRevision, Number(row.revision), "Contact changed. Reload and review again.");
    const updated = (
      await tx.query(
        `UPDATE "MarketingContact" SET
          email=$2,phone=$3,"fullName"=$4,lists=$5::text[],"consentStatus"=$6,excluded=$7,metadata=$8::jsonb,
          revision=revision+1,"updatedBy"=$9,"updatedAt"=NOW()
         WHERE id=$1 AND "orgId"=$10 RETURNING *`,
        [
          id,
          patch.email === undefined ? row.email : str(patch.email)?.toLowerCase() ?? null,
          patch.phone === undefined ? row.phone : str(patch.phone) ?? null,
          patch.fullName === undefined ? row.fullName : str(patch.fullName) ?? null,
          patch.lists === undefined ? row.lists : asArray(patch.lists).map(String),
          patch.consentStatus === undefined ? row.consentStatus : str(patch.consentStatus) ?? row.consentStatus,
          patch.excluded === undefined ? row.excluded : patch.excluded === true,
          patch.metadata === undefined ? row.metadata : patch.metadata == null ? null : JSON.stringify(patch.metadata),
          actorId,
          orgId,
        ],
      )
    ).rows[0]!;
    return { contact: mapContact(updated) };
  });
}
export async function createAudienceSnapshot(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  input: Record<string, unknown>,
) {
  requireEdit(role);
  const channel = str(input.channel) ?? "social";
  const clientId = str(input.clientId) ?? null;
  const criteria = asObject(input.criteria);
  return transaction(pool, async (tx) => {
    const contacts = (
      await tx.query(
        `SELECT * FROM "MarketingContact" WHERE "orgId"=$1 AND ($2::text IS NULL OR "clientId"=$2) ORDER BY "createdAt" ASC`,
        [orgId, clientId],
      )
    ).rows;
    const lists = asArray(criteria.lists).map(String);
    const contactIds = asArray(criteria.contactIds).map(String);
    const selected = contacts.filter((contact) => {
      if (lists.length && !asArray(contact.lists).some((list) => lists.includes(String(list)))) return false;
      if (contactIds.length && !contactIds.includes(String(contact.id))) return false;
      return true;
    });
    const seen = new Set<string>();
    const unique = selected.filter((contact) => {
      const key = String(contact.dedupeKey ?? contact.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const snapshot = (
      await tx.query(
        `INSERT INTO "MarketingAudienceSnapshot"(id,"orgId","clientId",channel,mode,criteria,"createdBy","createdAt",revision)
         VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,NOW(),1) RETURNING *`,
        [
          createId(),
          orgId,
          clientId,
          channel,
          str(input.mode) ?? "FIXED",
          JSON.stringify(criteria),
          actorId,
        ],
      )
    ).rows[0]!;
    let eligibleCount = 0;
    const reasons: Record<string, number> = {};
    for (const contact of unique) {
      const eligibility = eligibilityFor(contact, channel);
      if (eligibility.eligible) eligibleCount += 1;
      for (const reason of eligibility.reasons) reasons[reason] = (reasons[reason] ?? 0) + 1;
      await tx.query(
        `INSERT INTO "MarketingAudienceSnapshotMember"(id,"orgId","snapshotId","contactId",eligible,reasons,channels,"snapshotData","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6::text[],$7::jsonb,$8::jsonb,NOW(),NOW())`,
        [
          createId(),
          orgId,
          snapshot.id,
          contact.id,
          eligibility.eligible,
          eligibility.reasons,
          JSON.stringify({ [channel]: eligibility.eligible }),
          JSON.stringify({
            email: contact.email,
            phone: contact.phone,
            fullName: contact.fullName,
            consentStatus: contact.consentStatus,
            excluded: contact.excluded,
            lists: contact.lists,
          }),
        ],
      );
    }
    const members = (
      await tx.query('SELECT * FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=$1 ORDER BY "createdAt" ASC', [snapshot.id])
    ).rows;
    return {
      snapshot: mapSnapshot(snapshot, members),
      summary: {
        rawCount: selected.length,
        uniqueCount: unique.length,
        eligibleCount,
        skippedCount: unique.length - eligibleCount,
        reasons,
      },
    };
  });
}
export async function getAudienceSnapshot(pool: Pool, orgId: string, id: string) {
  const snapshot = (
    await pool.query('SELECT * FROM "MarketingAudienceSnapshot" WHERE id=$1 AND "orgId"=$2', [id, orgId])
  ).rows[0];
  if (!snapshot) throw missing("Audience snapshot not found");
  const members = (
    await pool.query('SELECT * FROM "MarketingAudienceSnapshotMember" WHERE "orgId"=$1 AND "snapshotId"=$2 ORDER BY "createdAt" ASC', [orgId, id])
  ).rows;
  const eligible = members.filter((member) => member.eligible === true).length;
  return {
    snapshot: mapSnapshot(snapshot, members),
    summary: {
      rawCount: members.length,
      uniqueCount: members.length,
      eligibleCount: eligible,
      skippedCount: members.length - eligible,
    },
  };
}
export async function recheckAudienceSnapshot(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  input: Record<string, unknown>,
) {
  requireEdit(role);
  const confirmDynamic = input.confirmDynamic === true;
  return transaction(pool, async (tx) => {
    const snapshot = (
      await tx.query('SELECT * FROM "MarketingAudienceSnapshot" WHERE id=$1 AND "orgId"=$2 FOR UPDATE', [id, orgId])
    ).rows[0];
    if (!snapshot) throw missing("Audience snapshot not found");
    const members = (
      await tx.query('SELECT * FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=$1 FOR UPDATE', [id])
    ).rows;
    const memberByContact = new Map(members.map((member) => [String(member.contactId), member]));
    const changed: Array<Record<string, unknown>> = [];
    for (const member of members) {
      const contact = (
        await tx.query('SELECT * FROM "MarketingContact" WHERE id=$1 AND "orgId"=$2', [member.contactId, orgId])
      ).rows[0];
      const eligibility = contact
        ? eligibilityFor(contact, String(snapshot.channel))
        : { eligible: false, reasons: ["CONTACT_REMOVED"] };
      if (eligibility.eligible !== Boolean(member.eligible)) {
        await tx.query(
          `UPDATE "MarketingAudienceSnapshotMember" SET eligible=$2,reasons=$3::text[],"updatedAt"=NOW() WHERE id=$1`,
          [member.id, eligibility.eligible, eligibility.reasons],
        );
        changed.push({ contactId: member.contactId, eligible: eligibility.eligible, reasons: eligibility.reasons });
      }
    }
    const contacts = (
      await tx.query(
        `SELECT * FROM "MarketingContact" WHERE "orgId"=$1 AND ($2::text IS NULL OR "clientId"=$2) ORDER BY "createdAt" ASC`,
        [orgId, snapshot.clientId ?? null],
      )
    ).rows;
    const criteria = asObject(snapshot.criteria);
    const lists = asArray(criteria.lists).map(String);
    const contactIds = asArray(criteria.contactIds).map(String);
    const outside: Array<Record<string, unknown>> = [];
    let added = 0;
    for (const contact of contacts) {
      if (memberByContact.has(String(contact.id))) continue;
      if (lists.length && !asArray(contact.lists).some((list) => lists.includes(String(list)))) continue;
      if (contactIds.length && !contactIds.includes(String(contact.id))) continue;
      const eligibility = eligibilityFor(contact, String(snapshot.channel));
      if (!eligibility.eligible) continue;
      outside.push({ contactId: contact.id, eligible: true });
      if (confirmDynamic) {
        await tx.query(
          `INSERT INTO "MarketingAudienceSnapshotMember"(id,"orgId","snapshotId","contactId",eligible,reasons,channels,"snapshotData","createdAt","updatedAt")
           VALUES($1,$2,$3,$4,true,$5::text[],$6::jsonb,$7::jsonb,NOW(),NOW())`,
          [
            createId(),
            orgId,
            id,
            contact.id,
            [],
            JSON.stringify({ [String(snapshot.channel)]: true }),
            JSON.stringify({
              email: contact.email,
              phone: contact.phone,
              fullName: contact.fullName,
              consentStatus: contact.consentStatus,
              excluded: contact.excluded,
              lists: contact.lists,
            }),
          ],
        );
        added += 1;
      }
    }
    if (confirmDynamic) {
      await tx.query('UPDATE "MarketingAudienceSnapshot" SET revision=revision+1 WHERE id=$1', [id]);
    }
    const fresh = (await tx.query('SELECT * FROM "MarketingAudienceSnapshot" WHERE id=$1', [id])).rows[0]!;
    const freshMembers = (
      await tx.query('SELECT * FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=$1 ORDER BY "createdAt" ASC', [id])
    ).rows;
    return {
      snapshot: mapSnapshot(fresh, freshMembers),
      changed,
      outsideSnapshot: outside,
      added,
      requiresConfirmation: outside.length > 0 && !confirmDynamic,
    };
  });
}

// ── Preflight, schedule and launch ──────────────────────────────────────────

interface TargetSpec {
  platform: string;
  accountId: string | null;
  variantId?: string | null;
  format?: string | null;
  boundExternalId?: string | null;
  boundHandle?: string | null;
  contactId?: string | null;
}
function normalizeTargets(creative: CreativeSnapshot, input: Record<string, unknown>): TargetSpec[] {
  const explicit = asArray(input.targets);
  if (explicit.length) {
    return explicit.map((entry) => {
      const target = asObject(entry);
      return {
        platform: String(target.platform ?? "").toUpperCase(),
        accountId: str(target.accountId) ?? null,
        variantId: str(target.variantId) ?? null,
        format: str(target.format) ?? null,
        boundExternalId: str(target.boundExternalId) ?? null,
        boundHandle: str(target.boundHandle) ?? null,
        contactId: str(target.contactId) ?? null,
      };
    });
  }
  const targets: TargetSpec[] = [];
  for (const variant of creative.variants) {
    const vMeta = asObject(variant.metadata);
    targets.push({
      platform: String(variant.platform).toUpperCase(),
      accountId: str(variant.channelConnectionId) ?? str(vMeta.accountId) ?? null,
      variantId: String(variant.id),
      format: variant.format == null ? null : String(variant.format),
      boundExternalId: str(vMeta.boundExternalId) ?? null,
      boundHandle: str(vMeta.boundHandle) ?? null,
    });
  }
  if (!targets.length) {
    for (const platform of asArray(creative.post.channels)) {
      targets.push({ platform: String(platform).toUpperCase(), accountId: null, format: null });
    }
  }
  return targets;
}
function targetsOperationKey(targets: TargetSpec[]): string {
  return targets
    .map((target) => `${target.platform}:${target.accountId ?? "none"}:${target.format ?? ""}`)
    .sort()
    .join("|");
}

async function buildPreflight(
  db: Queryable,
  orgId: string,
  postId: string,
  input: Record<string, unknown>,
) {
  const creative = await loadCreativeSnapshot(db, orgId, postId);
  const blockers: Array<{ code: string; message: string; field?: string }> = [];
  const targets = normalizeTargets(creative, input);
  if (!targets.length) blockers.push({ code: "TARGET_REQUIRED", message: "Select at least one destination", field: "targets" });
  if (!String(creative.post.content ?? "").trim() && !creative.variants.some((v) => String(v.content ?? "").trim()))
    blockers.push({ code: "CONTENT_REQUIRED", message: "Add content before scheduling", field: "content" });
  if (["PUBLISHED", "PROCESSING"].includes(String(creative.post.status)))
    blockers.push({ code: "ALREADY_PUBLISHED", message: "Published content cannot be rescheduled", field: "status" });

  const validatedTargets: Array<Record<string, unknown>> = [];
  for (const target of targets) {
    if (!target.accountId) {
      blockers.push({
        code: "TARGET_MISSING_ACCOUNT",
        message: `Choose a connected ${target.platform.toLowerCase()} account before scheduling`,
        field: "targets",
      });
      continue;
    }
    const connection = (
      await db.query(
        'SELECT * FROM "SocialChannelConnection" WHERE id=$1 AND "orgId"=$2',
        [target.accountId, orgId],
      )
    ).rows[0];
    if (!connection) {
      blockers.push({
        code: "TARGET_NOT_FOUND",
        message: "Selected account was not found in this workspace",
        field: "targets",
      });
      continue;
    }
    if (String(connection.platform).toUpperCase() !== target.platform) {
      blockers.push({
        code: "TARGET_PLATFORM_MISMATCH",
        message: `Selected account does not match ${target.platform.toLowerCase()}`,
        field: "targets",
      });
      continue;
    }
    if (String(connection.status) !== "CONNECTED") {
      blockers.push({
        code: "CONNECTION_NOT_CONNECTED",
        message: `Reconnect ${String(connection.displayName ?? connection.platform)} before scheduling`,
        field: "targets",
      });
    }
    const changedIdentity =
      (target.boundExternalId && String(connection.externalAccountId ?? "") !== target.boundExternalId) ||
      (target.boundHandle && String(connection.handle ?? "") !== target.boundHandle);
    if (changedIdentity) {
      blockers.push({
        code: "ACCOUNT_IDENTITY_CHANGED",
        message: "External account identity changed; review and confirm the destination again",
        field: "targets",
      });
    }
    validatedTargets.push({ ...target, accountName: connection.displayName ?? null });
  }

  const latestReview = (
    await db.query(
      'SELECT * FROM "MarketingReview" WHERE "orgId"=$1 AND "postId"=$2 ORDER BY "createdAt" DESC LIMIT 1',
      [orgId, postId],
    )
  ).rows[0];
  let reviewId: string | null = null;
  if (!latestReview) {
    blockers.push({ code: "REVIEW_REQUIRED", message: "Request and receive approval before scheduling", field: "review" });
  } else {
    reviewId = String(latestReview.id);
    if (latestReview.snapshotHash !== creative.snapshotHash) {
      await markReviewStale(db, orgId, latestReview, creative.snapshotHash);
      blockers.push({ code: "REVIEW_STALE", message: "Creative changed after approval; resubmit for review", field: "review" });
    } else if (latestReview.status !== "APPROVED") {
      blockers.push({
        code: "REVIEW_NOT_APPROVED",
        message: `Review is ${String(latestReview.status).toLowerCase().replaceAll("_", " ")}`,
        field: "review",
      });
    }
  }

  let scheduledFor: Date | null = null;
  if (input.scheduledFor !== undefined && input.scheduledFor !== null) {
    scheduledFor = toDate(input.scheduledFor, "scheduledFor");
    if (scheduledFor.getTime() <= Date.now())
      blockers.push({ code: "SCHEDULE_IN_PAST", message: "Choose a future date and time", field: "scheduledFor" });
  } else if (input.requireSchedule === true) {
    blockers.push({ code: "SCHEDULE_REQUIRED", message: "Choose a scheduled date and time", field: "scheduledFor" });
  }

  const channelSet = new Set(targets.map((target) => target.platform.toLowerCase()));
  let audienceSnapshotId: string | null = null;
  if (channelSet.has("email") || channelSet.has("whatsapp") || channelSet.has("sms")) {
    const snapshotId = str(input.audienceSnapshotId);
    if (!snapshotId) {
      blockers.push({ code: "AUDIENCE_REQUIRED", message: "Select a reviewed audience snapshot", field: "audience" });
    } else {
      const snapshot = (
        await db.query('SELECT * FROM "MarketingAudienceSnapshot" WHERE id=$1 AND "orgId"=$2', [snapshotId, orgId])
      ).rows[0];
      if (!snapshot) {
        blockers.push({ code: "AUDIENCE_NOT_FOUND", message: "Audience snapshot was not found", field: "audience" });
      } else {
        const eligible = (
          await db.query(
            'SELECT COUNT(*)::int AS count FROM "MarketingAudienceSnapshotMember" WHERE "snapshotId"=$1 AND eligible=true',
            [snapshotId],
          )
        ).rows[0].count as number;
        if (eligible < 1)
          blockers.push({ code: "AUDIENCE_EMPTY", message: "Audience snapshot has no eligible recipients", field: "audience" });
        audienceSnapshotId = snapshotId;
      }
    }
  }

  return {
    ok: blockers.length === 0,
    blockers,
    targets: validatedTargets,
    reviewId,
    snapshotHash: creative.snapshotHash,
    creativeVersion: creative.creativeVersion,
    scheduledFor: scheduledFor ? scheduledFor.toISOString() : null,
    audienceSnapshotId,
    postStatus: String(creative.post.status),
  };
}

export async function preflightPost(pool: Pool, orgId: string, postId: string, input: Record<string, unknown> = {}) {
  return buildPreflight(pool, orgId, postId, input);
}

async function loadOccurrence(db: Queryable, orgId: string, id: string, lock = false): Promise<Row | undefined> {
  return (
    await db.query(
      `SELECT * FROM "MarketingOccurrence" WHERE id=$1 AND "orgId"=$2${lock ? " FOR UPDATE" : ""}`,
      [id, orgId],
    )
  ).rows[0];
}
async function occurrenceJobs(db: Queryable, orgId: string, occurrenceId: string): Promise<Row[]> {
  return (
    await db.query(
      'SELECT * FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "occurrenceId"=$2 ORDER BY "createdAt" ASC',
      [orgId, occurrenceId],
    )
  ).rows;
}
export async function getOccurrence(pool: Pool, orgId: string, id: string) {
  const row = await loadOccurrence(pool, orgId, id);
  if (!row) throw missing("Scheduled occurrence not found");
  return { occurrence: mapOccurrence(row, await occurrenceJobs(pool, orgId, id)) };
}
export async function listOccurrences(
  pool: Pool,
  orgId: string,
  filters: { campaignId?: string; postId?: string; status?: string } = {},
) {
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingOccurrence" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "campaignId"=$2) AND ($3::text IS NULL OR "postId"=$3)
       AND ($4::text IS NULL OR status=$4) ORDER BY "scheduledFor" ASC`,
      [orgId, filters.campaignId ?? null, filters.postId ?? null, filters.status ?? null],
    )
  ).rows;
  const out = [];
  for (const row of rows) out.push(mapOccurrence(row, await occurrenceJobs(pool, orgId, String(row.id))));
  return out;
}
export async function listDeliveryJobs(
  pool: Pool,
  orgId: string,
  filters: { campaignId?: string; postId?: string; status?: string } = {},
) {
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingDeliveryJob" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "campaignId"=$2) AND ($3::text IS NULL OR "postId"=$3)
       AND ($4::text IS NULL OR status=$4) ORDER BY "createdAt" ASC`,
      [orgId, filters.campaignId ?? null, filters.postId ?? null, filters.status ?? null],
    )
  ).rows;
  return rows.map(mapJob);
}

export async function schedulePost(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  postId: string,
  input: Record<string, unknown>,
  idempotencyKey?: string | null,
) {
  requireManage(role);
  const requestHash = hashValue({ postId, input });
  return transaction(pool, async (tx) => {
    const receipt = await readReceipt(tx, orgId, "post.schedule", idempotencyKey, requestHash);
    if (receipt) return { ...receipt, idempotent: true };
    const preflight = await buildPreflight(tx, orgId, postId, { ...input, requireSchedule: true });
    if (!preflight.ok) {
      throw new ApiError(
        422,
        "preflight_failed",
        preflight.blockers.map((blocker) => blocker.message).join(" · "),
      );
    }
    const scheduledFor = toDate(input.scheduledFor, "scheduledFor");
    const timezone = str(input.timezone) ?? "UTC";
    const targets = preflight.targets as unknown as TargetSpec[];
    const targetKey = targetsOperationKey(targets);
    const operationKey =
      str(input.operationKey) ??
      `schedule:${postId}:v${preflight.creativeVersion}:${preflight.snapshotHash}:${scheduledFor.toISOString()}:${targetKey}:${preflight.audienceSnapshotId ?? "social"}`;
    const existing = (
      await tx.query(
        'SELECT * FROM "MarketingOccurrence" WHERE "orgId"=$1 AND "operationKey"=$2',
        [orgId, operationKey],
      )
    ).rows[0];
    if (existing) {
      const response = { occurrence: mapOccurrence(existing, await occurrenceJobs(tx, orgId, String(existing.id))), preflight, idempotent: true };
      await writeReceipt(tx, orgId, "post.schedule", idempotencyKey, actorId, requestHash, response);
      return response;
    }
    const post = await loadPostForMarketing(tx, orgId, postId, true);
    if (!post) throw missing("Content not found");
    const campaignId = str(input.campaignId) ?? str(asObject(post.metadata).campaignId) ?? null;
    if (campaignId) {
      const campaign = await loadCampaignRow(tx, orgId, campaignId);
      if (!campaign) throw missing("Campaign not found");
      if (["paused", "completed"].includes(String(campaign.status)))
        throw conflict("Campaign is paused or closed and cannot schedule new work");
    }
    const clientId = str(input.clientId) ?? postClientId(post);
    const occurrence = (
      await tx.query(
        `INSERT INTO "MarketingOccurrence"(id,"orgId","clientId","postId","campaignId","reviewId","creativeVersion","scheduledFor",timezone,status,"operationKey",targets,"createdBy",revision,"createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'SCHEDULED',$10,$11::jsonb,$12,1,NOW(),NOW())
         ON CONFLICT ("orgId","operationKey") DO NOTHING RETURNING *`,
        [
          createId(),
          orgId,
          clientId,
          postId,
          campaignId,
          preflight.reviewId,
          preflight.creativeVersion,
          scheduledFor,
          timezone,
          operationKey,
          JSON.stringify({ items: targets, snapshotHash: preflight.snapshotHash, reviewId: preflight.reviewId, audienceSnapshotId: preflight.audienceSnapshotId }),
          actorId,
        ],
      )
    ).rows[0];
    if (!occurrence) {
      const raced = (
        await tx.query('SELECT * FROM "MarketingOccurrence" WHERE "orgId"=$1 AND "operationKey"=$2', [orgId, operationKey])
      ).rows[0];
      if (!raced) throw conflict("Schedule changed concurrently. Reload and try again.");
      const response = {
        occurrence: mapOccurrence(raced, await occurrenceJobs(tx, orgId, String(raced.id))),
        preflight,
        idempotent: true,
      };
      await writeReceipt(tx, orgId, "post.schedule", idempotencyKey, actorId, requestHash, response);
      return response;
    }
    for (const target of targets) {
      const platform = target.platform;
      const jobKey = `${operationKey}:job:${platform}:${target.accountId ?? "none"}:${target.format ?? ""}`;
      const simulate = str(input.simulateOutcome) ?? str(asObject(input.simulateOutcomes)[target.accountId ?? ""]) ?? null;
      await tx.query(
        `INSERT INTO "MarketingDeliveryJob"(id,"orgId","occurrenceId","postId","campaignId","targetAccountId",platform,status,"operationKey","attemptCount","scheduledFor",metadata,"createdBy","createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,'QUEUED',$8,0,$9,$10::jsonb,$11,NOW(),NOW())`,
        [
          createId(),
          orgId,
          occurrence.id,
          postId,
          campaignId,
          target.accountId,
          platform,
          jobKey,
          scheduledFor,
          JSON.stringify({
            variantId: target.variantId ?? null,
            format: target.format ?? null,
            snapshotHash: preflight.snapshotHash,
            reviewId: preflight.reviewId,
            audienceSnapshotId: preflight.audienceSnapshotId,
            contactId: target.contactId ?? null,
            simulateOutcome: simulate,
          }),
          actorId,
        ],
      );
    }
    const meta = { ...asObject(post.metadata), _marketingOccurrenceId: occurrence.id };
    await tx.query(
      `UPDATE "SocialPost" SET status='SCHEDULED'::"SocialPostStatus","scheduledFor"=$2,metadata=$3::jsonb,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$4`,
      [postId, scheduledFor, JSON.stringify(meta), orgId],
    );
    const response = { occurrence: mapOccurrence(occurrence, await occurrenceJobs(tx, orgId, String(occurrence.id))), preflight };
    await writeReceipt(tx, orgId, "post.schedule", idempotencyKey, actorId, requestHash, response);
    return response;
  });
}

export async function occurrenceAction(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  action: string,
) {
  requireManage(role);
  if (!["hold", "resume", "cancel"].includes(action)) throw bad("Action must be hold, resume or cancel");
  return transaction(pool, async (tx) => {
    const occurrence = await loadOccurrence(tx, orgId, id, true);
    if (!occurrence) throw missing("Scheduled occurrence not found");
    if (action === "hold") {
      await tx.query(`UPDATE "MarketingOccurrence" SET status='HELD',revision=revision+1,"updatedAt"=NOW() WHERE id=$1`, [id]);
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='MANUAL_HOLD',"errorMessage"='Held for review',"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "occurrenceId"=$2 AND status IN ('PENDING','QUEUED')`,
        [orgId, id],
      );
    } else if (action === "resume") {
      await tx.query(`UPDATE "MarketingOccurrence" SET status='SCHEDULED',revision=revision+1,"updatedAt"=NOW() WHERE id=$1`, [id]);
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='QUEUED',"errorCode"=NULL,"errorMessage"=NULL,"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "occurrenceId"=$2 AND status='HELD' AND "errorCode" IN ('MANUAL_HOLD','CAMPAIGN_PAUSED')`,
        [orgId, id],
      );
    } else {
      await tx.query(`UPDATE "MarketingOccurrence" SET status='CANCELED',revision=revision+1,"updatedAt"=NOW() WHERE id=$1`, [id]);
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='CANCELED',"errorCode"='CANCELED',"errorMessage"='Occurrence canceled',"updatedAt"=NOW()
         WHERE "orgId"=$1 AND "occurrenceId"=$2 AND status IN ('PENDING','QUEUED','HELD')`,
        [orgId, id],
      );
    }
    const fresh = await loadOccurrence(tx, orgId, id);
    return { occurrence: mapOccurrence(fresh!, await occurrenceJobs(tx, orgId, id)), actorId };
  });
}

function receiptMap(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    provider: row.provider,
    operationKey: row.operationKey,
    externalId: row.externalId ?? null,
    status: row.status,
    payload: row.payload ?? null,
    receivedAt: iso(row.receivedAt),
  };
}

export async function dispatchOccurrence(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
) {
  requireManage(role);
  return transaction(pool, async (tx) => {
    const occurrence = await loadOccurrence(tx, orgId, id, true);
    if (!occurrence) throw missing("Scheduled occurrence not found");
    if (["CANCELED"].includes(String(occurrence.status)))
      throw conflict("Canceled occurrences cannot be dispatched");
    if (["HELD"].includes(String(occurrence.status)))
      throw conflict("Occurrence is held; resume it before dispatching");
    const campaign = occurrence.campaignId
      ? await loadCampaignRow(tx, orgId, String(occurrence.campaignId))
      : undefined;
    const jobs = (
      await tx.query(
        `SELECT * FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "occurrenceId"=$2 ORDER BY "createdAt" ASC FOR UPDATE`,
        [orgId, id],
      )
    ).rows;
    const targetsMeta = asObject(occurrence.targets);
    const expectedHash = str(targetsMeta.snapshotHash);
    const providerCalls: Array<Record<string, unknown>> = [];
    for (const job of jobs) {
      if (!["QUEUED", "PENDING"].includes(String(job.status))) continue;
      const jobMeta = asObject(job.metadata);
      if (campaign && ["paused", "completed"].includes(String(campaign.status))) {
        const closed = String(campaign.status) === "completed";
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status=$2,"errorCode"=$3,"errorMessage"=$4,"updatedAt"=NOW() WHERE id=$1`,
          [
            job.id,
            closed ? "CANCELED" : "HELD",
            closed ? "CAMPAIGN_CLOSED" : "CAMPAIGN_PAUSED",
            closed ? "Campaign closed" : "Campaign paused",
          ],
        );
        continue;
      }
      const creative = await loadCreativeSnapshot(tx, orgId, String(job.postId));
      if (expectedHash && expectedHash !== creative.snapshotHash) {
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='CREATIVE_CHANGED',"errorMessage"='Creative changed after scheduling',"updatedAt"=NOW() WHERE id=$1`,
          [job.id],
        );
        continue;
      }
      const latestReview = (
        await tx.query(
          'SELECT * FROM "MarketingReview" WHERE "orgId"=$1 AND "postId"=$2 ORDER BY "createdAt" DESC LIMIT 1',
          [orgId, job.postId],
        )
      ).rows[0];
      if (!latestReview || latestReview.status !== "APPROVED" || latestReview.snapshotHash !== creative.snapshotHash) {
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='APPROVAL_STALE',"errorMessage"='Approval is missing or stale',"updatedAt"=NOW() WHERE id=$1`,
          [job.id],
        );
        continue;
      }
      if (job.targetAccountId) {
        const connection = (
          await tx.query('SELECT * FROM "SocialChannelConnection" WHERE id=$1 AND "orgId"=$2', [job.targetAccountId, orgId])
        ).rows[0];
        if (!connection || String(connection.status) !== "CONNECTED") {
          await tx.query(
            `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"='CHANNEL_REVOKED',"errorMessage"='Channel access revoked or unavailable',"updatedAt"=NOW() WHERE id=$1`,
            [job.id],
          );
          continue;
        }
      }
      const contactId = str(jobMeta.contactId);
      if (contactId) {
        const contact = (
          await tx.query('SELECT * FROM "MarketingContact" WHERE id=$1 AND "orgId"=$2', [contactId, orgId])
        ).rows[0];
        const eligibility = contact ? eligibilityFor(contact, String(job.platform)) : { eligible: false, reasons: ["CONTACT_REMOVED"] };
        if (!eligibility.eligible) {
          await tx.query(
            `UPDATE "MarketingDeliveryJob" SET status='CANCELED',"errorCode"=$2,"errorMessage"=$3,"updatedAt"=NOW() WHERE id=$1`,
            [job.id, eligibility.reasons.join(","), "Recipient is no longer eligible"],
          );
          continue;
        }
      }
      const result = dispatchFakeProvider({
        jobId: String(job.id),
        orgId,
        platform: String(job.platform),
        accountId: job.targetAccountId ? String(job.targetAccountId) : null,
        operationKey: String(job.operationKey),
        content: String(creative.post.content ?? ""),
        metadata: jobMeta,
      });
      providerCalls.push({ jobId: job.id, operationKey: job.operationKey, status: result.status });
      const receipt = (
        await tx.query(
          `INSERT INTO "MarketingProviderReceipt"(id,"orgId","jobId",provider,"operationKey","externalId",status,payload,"receivedAt")
           VALUES($1,$2,$3,'local-fake',$4,$5,$6,$7::jsonb,NOW())
           ON CONFLICT ("orgId",provider,"operationKey") DO UPDATE SET
             "jobId"=EXCLUDED."jobId", status=EXCLUDED.status, "externalId"=EXCLUDED."externalId",
             payload=EXCLUDED.payload, "receivedAt"=EXCLUDED."receivedAt"
           RETURNING *`,
          [
            createId(),
            orgId,
            job.id,
            job.operationKey,
            result.externalId,
            result.status,
            JSON.stringify(result.payload),
          ],
        )
      ).rows[0]!;
      if (result.status === "CONFIRMED") {
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status='PUBLISHED',"externalPostId"=$2,"errorCode"=NULL,"errorMessage"=NULL,
            receipt=$3::jsonb,"attemptCount"="attemptCount"+1,"updatedAt"=NOW() WHERE id=$1`,
          [job.id, result.externalId, JSON.stringify(receiptMap(receipt))],
        );
      } else if (result.status === "FAILED") {
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status='FAILED',"errorCode"=$2,"errorMessage"=$3,
            receipt=$4::jsonb,"attemptCount"="attemptCount"+1,"updatedAt"=NOW() WHERE id=$1`,
          [job.id, result.errorCode, result.errorMessage, JSON.stringify(receiptMap(receipt))],
        );
      } else {
        await tx.query(
          `UPDATE "MarketingDeliveryJob" SET status='HELD',"errorCode"=$2,"errorMessage"=$3,
            receipt=$4::jsonb,"attemptCount"="attemptCount"+1,"updatedAt"=NOW() WHERE id=$1`,
          [
            job.id,
            result.status === "RATE_LIMITED" ? "RATE_LIMITED" : "UNCERTAIN_ACK",
            result.errorMessage,
            JSON.stringify(receiptMap(receipt)),
          ],
        );
      }
    }
    const freshJobs = await occurrenceJobs(tx, orgId, id);
    const active = freshJobs.filter((job) => !["CANCELED"].includes(String(job.status)));
    let status = "COMPLETED";
    if (active.some((job) => ["QUEUED", "PENDING", "PROCESSING"].includes(String(job.status)))) status = "PROCESSING";
    else if (active.some((job) => String(job.status) === "HELD")) status = "HELD";
    else if (active.some((job) => String(job.status) === "FAILED")) status = active.some((job) => String(job.status) === "PUBLISHED") ? "PARTIAL" : "FAILED";
    else if (!active.length || active.every((job) => String(job.status) === "CANCELED")) status = "CANCELED";
    await tx.query(
      'UPDATE "MarketingOccurrence" SET status=$2,revision=revision+1,"updatedAt"=NOW() WHERE id=$1',
      [id, status],
    );
    const postJobs = (
      await tx.query('SELECT status FROM "MarketingDeliveryJob" WHERE "orgId"=$1 AND "postId"=$2', [orgId, occurrence.postId])
    ).rows;
    if (postJobs.length && postJobs.every((job) => String(job.status) === "PUBLISHED")) {
      await tx.query(
        `UPDATE "SocialPost" SET status='PUBLISHED'::"SocialPostStatus","publishedAt"=NOW(),"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$2`,
        [occurrence.postId, orgId],
      );
    }
    const fresh = await loadOccurrence(tx, orgId, id);
    return {
      occurrence: mapOccurrence(fresh!, freshJobs),
      providerCalls,
      actorId,
    };
  });
}

export async function retryDeliveryJob(pool: Pool, orgId: string, actorId: string, role: string, id: string) {
  requireManage(role);
  return transaction(pool, async (tx) => {
    const job = (await tx.query('SELECT * FROM "MarketingDeliveryJob" WHERE id=$1 AND "orgId"=$2 FOR UPDATE', [id, orgId])).rows[0];
    if (!job) throw missing("Delivery job not found");
    if (job.status === "PUBLISHED") throw conflict("Successful targets cannot be retried");
    if (job.status === "HELD" || job.errorCode === "UNCERTAIN_ACK")
      throw conflict("Held or uncertain work must be reconciled before retrying");
    if (job.status !== "FAILED") throw conflict("Only confirmed failures can be retried");
    const updated = (
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status='QUEUED',"errorCode"=NULL,"errorMessage"=NULL,"updatedAt"=NOW() WHERE id=$1 RETURNING *`,
        [id],
      )
    ).rows[0]!;
    await tx.query(
      'UPDATE "MarketingOccurrence" SET status=\'SCHEDULED\',revision=revision+1,"updatedAt"=NOW() WHERE id=$1 AND "orgId"=$2',
      [job.occurrenceId, orgId],
    );
    return { job: mapJob(updated), actorId };
  });
}

export async function reconcileDeliveryJob(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  id: string,
  input: Record<string, unknown>,
) {
  requireManage(role);
  const outcome = str(input.outcome)?.toLowerCase();
  if (!["confirmed", "failed"].includes(outcome ?? "")) throw bad("Outcome must be confirmed or failed");
  return transaction(pool, async (tx) => {
    const job = (await tx.query('SELECT * FROM "MarketingDeliveryJob" WHERE id=$1 AND "orgId"=$2 FOR UPDATE', [id, orgId])).rows[0];
    if (!job) throw missing("Delivery job not found");
    if (job.status === "PUBLISHED") throw conflict("Job is already confirmed");
    if (!["HELD", "UNKNOWN"].includes(String(job.status)) && job.errorCode !== "UNCERTAIN_ACK")
      throw conflict("Only held or uncertain work can be reconciled");
    const externalId = outcome === "confirmed" ? str(input.externalId) ?? `reconciled_${job.id}` : null;
    const receipt = (
      await tx.query(
        `INSERT INTO "MarketingProviderReceipt"(id,"orgId","jobId",provider,"operationKey","externalId",status,payload,"receivedAt")
         VALUES($1,$2,$3,'local-fake',$4,$5,$6,$7::jsonb,NOW())
         ON CONFLICT ("orgId",provider,"operationKey") DO UPDATE SET
           "jobId"=EXCLUDED."jobId", status=EXCLUDED.status, "externalId"=EXCLUDED."externalId",
           payload=EXCLUDED.payload, "receivedAt"=EXCLUDED."receivedAt"
         RETURNING *`,
        [
          createId(),
          orgId,
          job.id,
          job.operationKey,
          externalId,
          outcome === "confirmed" ? "CONFIRMED" : "FAILED",
          JSON.stringify({ reconciled: true, outcome, actorId }),
        ],
      )
    ).rows[0]!;
    const updated = (
      await tx.query(
        `UPDATE "MarketingDeliveryJob" SET status=$2,"externalPostId"=$3,
          "errorCode"=$4,"errorMessage"=$5,receipt=$6::jsonb,"updatedAt"=NOW() WHERE id=$1 RETURNING *`,
        [
          job.id,
          outcome === "confirmed" ? "PUBLISHED" : "FAILED",
          externalId,
          outcome === "confirmed" ? null : "RECONCILED_FAILED",
          outcome === "confirmed" ? null : "Reconciled as failed",
          JSON.stringify(receiptMap(receipt)),
        ],
      )
    ).rows[0]!;
    const jobs = await occurrenceJobs(tx, orgId, String(job.occurrenceId));
    let status = "COMPLETED";
    if (jobs.some((entry) => ["QUEUED", "PENDING", "PROCESSING"].includes(String(entry.status)))) status = "PROCESSING";
    else if (jobs.some((entry) => String(entry.status) === "HELD")) status = "HELD";
    else if (jobs.some((entry) => String(entry.status) === "FAILED")) status = jobs.some((entry) => String(entry.status) === "PUBLISHED") ? "PARTIAL" : "FAILED";
    await tx.query('UPDATE "MarketingOccurrence" SET status=$2,revision=revision+1,"updatedAt"=NOW() WHERE id=$1', [
      job.occurrenceId,
      status,
    ]);
    return { job: mapJob(updated), receipt: receiptMap(receipt), actorId };
  });
}

// ── Outcomes and reconciled insights ────────────────────────────────────────

export async function createOutcome(
  pool: Pool,
  orgId: string,
  actorId: string,
  role: string,
  input: Record<string, unknown>,
) {
  requireEdit(role);
  const dedupeKey = str(input.dedupeKey);
  if (!dedupeKey) throw bad("dedupeKey is required");
  const type = str(input.type)?.toLowerCase();
  if (!type) throw bad("Outcome type is required");
  const amountMinor = Number(input.amountMinor ?? 0);
  if (!Number.isFinite(amountMinor)) throw bad("amountMinor is invalid");
  const occurredAt = input.occurredAt ? toDate(input.occurredAt, "occurredAt") : new Date();
  return transaction(pool, async (tx) => {
    const existing = (
      await tx.query('SELECT * FROM "MarketingOutcome" WHERE "orgId"=$1 AND "dedupeKey"=$2', [orgId, dedupeKey])
    ).rows[0];
    if (existing) return { outcome: mapOutcome(existing), idempotent: true };
    const campaignId = str(input.campaignId) ?? null;
    const postId = str(input.postId) ?? null;
    if (campaignId) {
      const campaign = await loadCampaignRow(tx, orgId, campaignId);
      if (!campaign) throw missing("Campaign not found");
    }
    if (postId) {
      const post = await loadPostForMarketing(tx, orgId, postId);
      if (!post) throw missing("Content not found");
    }
    const row = (
      await tx.query(
        `INSERT INTO "MarketingOutcome"(id,"orgId","clientId","dedupeKey",type,status,"externalId","campaignId","postId","occurrenceId","jobId","amountMinor",currency,"occurredAt",metadata,"createdAt","updatedAt")
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,NOW(),NOW()) RETURNING *`,
        [
          createId(),
          orgId,
          str(input.clientId) ?? null,
          dedupeKey,
          type,
          str(input.status)?.toUpperCase() ?? "CONFIRMED",
          str(input.externalId) ?? null,
          campaignId,
          postId,
          str(input.occurrenceId) ?? null,
          str(input.jobId) ?? null,
          Math.round(amountMinor),
          str(input.currency) ?? "ZAR",
          occurredAt,
          input.metadata == null ? null : JSON.stringify(input.metadata),
        ],
      )
    ).rows[0]!;
    return { outcome: mapOutcome(row), actorId };
  });
}

export async function listOutcomes(
  pool: Pool,
  orgId: string,
  filters: { campaignId?: string; postId?: string; from?: string; to?: string } = {},
) {
  const from = filters.from ? toDate(filters.from, "from") : null;
  const to = filters.to ? toDate(filters.to, "to") : null;
  const rows = (
    await pool.query(
      `SELECT * FROM "MarketingOutcome" WHERE "orgId"=$1
       AND ($2::text IS NULL OR "campaignId"=$2) AND ($3::text IS NULL OR "postId"=$3)
       AND ($4::timestamp IS NULL OR "occurredAt">=$4) AND ($5::timestamp IS NULL OR "occurredAt"<=$5)
       ORDER BY "occurredAt" ASC`,
      [orgId, filters.campaignId ?? null, filters.postId ?? null, from, to],
    )
  ).rows;
  return rows.map(mapOutcome);
}

function zonedDateBoundary(value: string | undefined, timezone: string, endOfDay: boolean): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return toDate(value, endOfDay ? "to" : "from");
  const [year, month, day] = value.split("-").map(Number);
  const targetWall = Date.UTC(
    year!,
    month! - 1,
    day!,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  );
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    throw bad("timezone is invalid");
  }
  const wallParts = (ms: number) => {
    const out: Record<string, number> = {};
    for (const part of formatter.formatToParts(new Date(ms))) {
      if (part.type !== "literal") out[part.type] = Number(part.value);
    }
    return out;
  };
  let guess = targetWall;
  for (let i = 0; i < 3; i += 1) {
    const part = wallParts(guess);
    const asUtc = Date.UTC(
      part.year!,
      part.month! - 1,
      part.day!,
      part.hour!,
      part.minute!,
      part.second!,
      endOfDay ? 999 : 0,
    );
    const diff = targetWall - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export async function marketingInsights(
  pool: Pool,
  orgId: string,
  query: { campaignId?: string; postId?: string; from?: string; to?: string; timezone?: string } = {},
) {
  const timezone = query.timezone ?? "UTC";
  const to = zonedDateBoundary(query.to, timezone, true) ?? new Date();
  const from =
    zonedDateBoundary(query.from, timezone, false) ?? new Date(to.getTime() - 30 * 86400000);
  const jobs = (
    await pool.query(
      `SELECT j.*, o."scheduledFor" AS occurrence_scheduled, o.status AS occurrence_status
       FROM "MarketingDeliveryJob" j JOIN "MarketingOccurrence" o ON o.id=j."occurrenceId"
       WHERE j."orgId"=$1 AND ($2::text IS NULL OR j."campaignId"=$2) AND ($3::text IS NULL OR j."postId"=$3)
         AND (j."scheduledFor" >= $4 OR j."createdAt" >= $4) AND (j."scheduledFor" <= $5 OR j."createdAt" <= $5)`,
      [orgId, query.campaignId ?? null, query.postId ?? null, from, to],
    )
  ).rows;
  const receipts = (
    await pool.query(
      `SELECT r.* FROM "MarketingProviderReceipt" r
       JOIN "MarketingDeliveryJob" j ON j.id=r."jobId"
       WHERE r."orgId"=$1 AND ($2::text IS NULL OR j."campaignId"=$2) AND ($3::text IS NULL OR j."postId"=$3)`,
      [orgId, query.campaignId ?? null, query.postId ?? null],
    )
  ).rows;
  const outcomes = await listOutcomes(pool, orgId, {
    campaignId: query.campaignId,
    postId: query.postId,
    from: from.toISOString(),
    to: to.toISOString(),
  });
  const receiptByJob = new Map<string, Row>();
  for (const receipt of receipts) {
    if (!receiptByJob.has(String(receipt.jobId))) receiptByJob.set(String(receipt.jobId), receipt);
  }
  const postIds = new Set<string>();
  for (const job of jobs) postIds.add(String(job.postId));
  for (const outcome of outcomes) if (outcome.postId) postIds.add(String(outcome.postId));
  if (query.postId) postIds.add(query.postId);

  const perPost: Record<string, Record<string, unknown>> = {};
  for (const postId of postIds) {
    const postJobs = jobs.filter((job) => String(job.postId) === postId);
    const postOutcomes = outcomes.filter((outcome) => outcome.postId === postId);
    const postReceipts = postJobs.map((job) => receiptByJob.get(String(job.id))).filter(Boolean) as Row[];
    const published = postJobs.filter((job) => String(job.status) === "PUBLISHED");
    const confirmedReceipts = postReceipts.filter((receipt) => String(receipt.status) === "CONFIRMED");
    const confirmedOutcomes = postOutcomes.filter(
      (outcome) => outcome.status === "CONFIRMED" && ["order", "booking"].includes(String(outcome.type)),
    );
    const refunds = postOutcomes.filter(
      (outcome) => outcome.status === "CONFIRMED" && String(outcome.type) === "refund",
    );
    const inferred = postOutcomes.filter((outcome) => outcome.status === "INFERRED");
    const grossRevenueMinor = confirmedOutcomes.reduce((sum, outcome) => sum + Number(outcome.amountMinor ?? 0), 0);
    const refundsMinor = refunds.reduce((sum, outcome) => sum + Math.abs(Number(outcome.amountMinor ?? 0)), 0);
    const inferredRevenueMinor = inferred.reduce((sum, outcome) => sum + Math.abs(Number(outcome.amountMinor ?? 0)), 0);
    const held = postJobs.filter((job) => String(job.status) === "HELD");
    const unknown = postJobs.filter((job) => String(job.errorCode) === "UNCERTAIN_ACK" || String(job.status) === "UNKNOWN");
    const hasObservations = postJobs.length > 0 || postOutcomes.length > 0;
    const availability = hasObservations ? "available" : "unavailable";
    const stale = held.length > 0 || unknown.length > 0 || published.some((job) => !receiptByJob.has(String(job.id)));
    const lastObserved = [...postReceipts.map((receipt) => iso(receipt.receivedAt) ?? ""), ...postOutcomes.map((outcome) => String(outcome.occurredAt ?? ""))]
      .filter(Boolean)
      .sort()
      .pop() ?? null;
    perPost[postId] = {
      postId,
      availability,
      stale,
      accepted: hasObservations ? postJobs.filter((job) => ["PUBLISHED", "ACCEPTED", "PROCESSING"].includes(String(job.status))).length : null,
      confirmedDelivery: hasObservations ? confirmedReceipts.length : null,
      published: hasObservations ? published.length : null,
      failed: hasObservations ? postJobs.filter((job) => String(job.status) === "FAILED").length : null,
      held: hasObservations ? held.length : null,
      unknown: hasObservations ? unknown.length : null,
      queued: hasObservations ? postJobs.filter((job) => ["PENDING", "QUEUED"].includes(String(job.status))).length : null,
      grossRevenueMinor: hasObservations ? grossRevenueMinor : null,
      refundsMinor: hasObservations ? refundsMinor : null,
      netRevenueMinor: hasObservations ? grossRevenueMinor - refundsMinor : null,
      inferredRevenueMinor: hasObservations ? inferredRevenueMinor : null,
      confirmedOrders: hasObservations ? confirmedOutcomes.length : null,
      lastObservedAt: lastObserved,
      note: hasObservations ? undefined : "No confirmed delivery or outcome records for this period.",
    };
  }
  const totals = Object.values(perPost).reduce<{
    postsWithData: number;
    accepted: number;
    confirmedDelivery: number;
    failed: number;
    held: number;
    unknown: number;
    netRevenueMinor: number;
    inferredRevenueMinor: number;
  }>(
    (acc, entry) => {
      if (entry.availability === "available") {
        acc.postsWithData += 1;
        acc.accepted += Number(entry.accepted ?? 0);
        acc.confirmedDelivery += Number(entry.confirmedDelivery ?? 0);
        acc.failed += Number(entry.failed ?? 0);
        acc.held += Number(entry.held ?? 0);
        acc.unknown += Number(entry.unknown ?? 0);
        acc.netRevenueMinor += Number(entry.netRevenueMinor ?? 0);
        acc.inferredRevenueMinor += Number(entry.inferredRevenueMinor ?? 0);
      }
      return acc;
    },
    {
      postsWithData: 0,
      accepted: 0,
      confirmedDelivery: 0,
      failed: 0,
      held: 0,
      unknown: 0,
      netRevenueMinor: 0,
      inferredRevenueMinor: 0,
    },
  );
  const stale = Object.values(perPost).some((entry) => entry.stale === true);
  return {
    period: { from: from.toISOString(), to: to.toISOString(), timezone },
    scope: { campaignId: query.campaignId ?? null, postId: query.postId ?? null },
    availability: Object.values(perPost).some((entry) => entry.availability === "available") ? "available" : "unavailable",
    stale,
    totals: {
      ...totals,
      // Inferred values are deliberately excluded from confirmed delivery and revenue totals.
      confirmedRevenueMinor: totals.netRevenueMinor,
    },
    byPostId: perPost,
    outcomes: outcomes.map((outcome) => ({
      id: outcome.id,
      dedupeKey: outcome.dedupeKey,
      type: outcome.type,
      status: outcome.status,
      campaignId: outcome.campaignId ?? null,
      postId: outcome.postId ?? null,
      amountMinor: outcome.amountMinor,
      currency: outcome.currency,
      occurredAt: outcome.occurredAt,
    })),
    generatedAt: new Date().toISOString(),
  };
}
