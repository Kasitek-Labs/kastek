import { randomUUID } from "node:crypto";
import type { BillingSeatIdentity } from "@kasitek-labs/contracts";
import { BillingClient, BillingRequestError } from "@kasitek-labs/server-support/billing-client";
import type { TenantContext } from "../context.js";
import { TenantError } from "../error.js";

export function agencyBillingClient(
  context: TenantContext,
): BillingClient | null {
  const url = context.config.billing_service_url;
  const secret = context.config.billing_service_secret;
  const snapshotSecret = context.config.billing_snapshot_secret;
  if (!url || !secret || !snapshotSecret) return null;
  return new BillingClient({ url, secret, snapshotSecret, product: "agency" });
}

export interface AgencyWorkspacePartner {
  id: string;
  issuer: string;
  subject: string;
  email: string;
  display_name: string | null;
}

export function agencyPartnerPayerOrganizationId(partnerId: string): string {
  return `agency_partner:${partnerId}`;
}

/**
 * Resolve the verified Agency partner that owns a client workspace. This is
 * read from server-side membership rows, never from request input. Multiple
 * partners on one workspace are reported instead of guessing the payer.
 */
export async function resolveAgencyWorkspacePartner(
  pool: TenantContext["pool"],
  workspaceId: string,
): Promise<AgencyWorkspacePartner | null> {
  const rows = await pool.query<AgencyWorkspacePartner>(
    `SELECT p.id, p.issuer, p.subject, p.email, p.display_name
       FROM agency_partner_memberships m
       JOIN agency_partners p ON p.id=m.partner_id
      WHERE m.workspace_id=$1
      ORDER BY p.id
      LIMIT 2`,
    [workspaceId],
  );
  if (rows.rows.length > 1)
    throw new TenantError(
      409,
      "Workspace is linked to multiple Agency partners; resolve the payer mapping",
    );
  return rows.rows[0] ?? null;
}

export async function ensureAgencyPartnerBillingAccount(
  context: TenantContext,
  partner: AgencyWorkspacePartner,
  tenantId = partner.id,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!client) throw new TenantError(503, "Customer billing is not configured");
  const email = partner.email.trim();
  if (!email)
    throw new TenantError(409, "The Agency partner needs an email before billing can start");
  await client.ensureAccount({
    tenantId,
    name: partner.display_name?.trim() || email,
    billingEmail: email,
    ownerIssuer: partner.issuer,
    ownerSubject: partner.subject,
    payerOrganizationId: agencyPartnerPayerOrganizationId(partner.id),
  });
}

export async function ensureAgencyBillingAccount(
  context: TenantContext,
  workspaceId: string,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!client) throw new TenantError(503, "Customer billing is not configured");
  const partner = await resolveAgencyWorkspacePartner(context.pool, workspaceId);
  if (partner) {
    const email = partner.email.trim();
    if (!email)
      throw new TenantError(409, "The Agency partner needs an email before billing can start");
    await client.ensureAccount({
      tenantId: workspaceId,
      name: partner.display_name?.trim() || email,
      billingEmail: email,
      ownerIssuer: partner.issuer,
      ownerSubject: partner.subject,
      payerOrganizationId: agencyPartnerPayerOrganizationId(partner.id),
    });
    return;
  }
  const row = await context.pool.query<{
    display_name: string;
    email: string | null;
    issuer: string | null;
    subject: string | null;
  }>(
    `SELECT w.display_name, u.email, ap.issuer, ap.subject
       FROM workspaces w
       JOIN tenant_user_roles r ON r.role='owner'
       JOIN tenant_users u ON u.id=r.tenant_user_id AND u.workspace_id=w.id
       LEFT JOIN agency_partner_memberships pm
         ON pm.workspace_id=w.id AND pm.tenant_user_id=u.id
       LEFT JOIN agency_partners ap ON ap.id=pm.partner_id
      WHERE w.id=$1
      LIMIT 1`,
    [workspaceId],
  );
  if (!row.rows[0]) throw new TenantError(403, "Workspace owner not found");
  const email = row.rows[0].email?.trim();
  if (!email)
    throw new TenantError(409, "The workspace owner needs an email before billing can start");
  await client.ensureAccount({
    tenantId: workspaceId,
    name: row.rows[0].display_name,
    billingEmail: email,
    ownerIssuer: row.rows[0].issuer ?? null,
    ownerSubject: row.rows[0].subject ?? null,
  });
}

export async function assertAgencyWorkspaceLimit(
  context: TenantContext,
  partner: {
    id: string;
    issuer: string;
    subject: string;
    email: string;
    display_name: string | null;
  },
  currentWorkspaceCount: number,
  existingWorkspaceId?: string | null,
): Promise<void> {
  if (!context.config.billing_enforcement) return;
  const client = agencyBillingClient(context);
  if (!client) return;
  const tenantId = existingWorkspaceId?.trim() || partner.id;
  try {
    await ensureAgencyPartnerBillingAccount(context, partner, tenantId);
    const snapshot = await client.snapshot(tenantId);
    const raw = snapshot.limits["limit.agency_workspaces"];
    if (raw == null) return;
    const limit = Number(raw);
    if (!Number.isFinite(limit)) return;
    if (currentWorkspaceCount + 1 > limit) {
      throw new TenantError(
        403,
        `This KasiTek plan allows up to ${limit} client workspaces`,
      );
    }
  } catch (error) {
    if (error instanceof TenantError) throw error;
    throw new TenantError(
      503,
      error instanceof Error ? error.message : "Billing service is unavailable",
    );
  }
}

export async function assertAgencyFeature(
  context: TenantContext,
  workspaceId: string,
  key:
    | "agency.feature.agents"
    | "agency.feature.client_portal"
    | "agency.feature.white_label"
    | "agency.feature.bulk_templates",
  label: string,
): Promise<void> {
  if (!context.config.billing_enforcement) return;
  try {
    await ensureAgencyBillingAccount(context, workspaceId);
    const snapshot = await agencyBillingClient(context)!.snapshot(workspaceId);
    if (snapshot.access === "none")
      throw new TenantError(403, "An active Agency plan is required");
    if (snapshot.access === "read_only")
      throw new TenantError(403, "Agency is read-only while billing is past due");
    if (snapshot.features[key] !== true)
      throw new TenantError(
        403,
        `${label} is not included in the current plan`,
      );
  } catch (error) {
    if (error instanceof TenantError) throw error;
    throw new TenantError(
      503,
      error instanceof Error ? error.message : "Billing service is unavailable",
    );
  }
}

export function agencyStaffMembershipRef(
  workspaceId: string,
  tenantUserId: string,
): string {
  return `agency:staff:${workspaceId}:${tenantUserId}`;
}

export async function agencyStaffSeatIdentity(
  pool: TenantContext["pool"],
  workspaceId: string,
  tenantUserId: string,
  email: string,
): Promise<BillingSeatIdentity> {
  const normalizedEmail = email.trim().toLowerCase();
  const partner = await pool.query<{ issuer: string; subject: string }>(
    `SELECT p.issuer, p.subject
       FROM agency_partner_memberships m
       JOIN agency_partners p ON p.id=m.partner_id
      WHERE m.workspace_id=$1 AND m.tenant_user_id=$2
      LIMIT 1`,
    [workspaceId, tenantUserId],
  );
  if (partner.rows[0])
    return {
      issuer: partner.rows[0].issuer,
      subject: partner.rows[0].subject,
      email: normalizedEmail,
    };
  return { email: normalizedEmail };
}

export async function admitAgencyStaffSeat(
  context: TenantContext,
  input: {
    workspaceId: string;
    tenantUserId: string;
    email: string;
    status: "active" | "pending";
    role?: string | null;
    identity?: BillingSeatIdentity;
    /** Partner-owned tenant used before the workspace link is created. */
    partner?: AgencyWorkspacePartner;
  },
): Promise<void> {
  if (!context.config.billing_enforcement) return;
  const client = agencyBillingClient(context);
  if (!client) return;
  try {
    if (input.partner)
      await ensureAgencyPartnerBillingAccount(
        context,
        input.partner,
        input.partner.id,
      );
    else await ensureAgencyBillingAccount(context, input.workspaceId);
    const identity =
      input.identity ??
      (await agencyStaffSeatIdentity(
        context.pool,
        input.workspaceId,
        input.tenantUserId,
        input.email,
      ));
    const result = await client.admitSeat({
      tenantId: input.partner ? input.partner.id : input.workspaceId,
      membershipRef: agencyStaffMembershipRef(
        input.workspaceId,
        input.tenantUserId,
      ),
      identity,
      status: input.status,
      role: input.role ?? null,
      metadata: {
        workspaceId: input.workspaceId,
        tenantUserId: input.tenantUserId,
      },
    });
    if (!result.admitted)
      throw new TenantError(
        403,
        `This KasiTek plan allows up to ${result.limit ?? 0} organization seats`,
      );
  } catch (error) {
    if (error instanceof TenantError) throw error;
    if (error instanceof BillingRequestError && error.status === 403)
      throw new TenantError(403, error.message);
    throw new TenantError(
      503,
      error instanceof Error ? error.message : "Billing service is unavailable",
    );
  }
}

export async function releaseAgencyStaffSeat(
  context: TenantContext,
  workspaceId: string,
  tenantUserId: string,
  reason: string,
): Promise<void> {
  if (!context.config.billing_enforcement) return;
  const client = agencyBillingClient(context);
  if (!client) return;
  try {
    await client.releaseSeat({
      tenantId: workspaceId,
      membershipRef: agencyStaffMembershipRef(workspaceId, tenantUserId),
      reason,
    });
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) return;
    throw new TenantError(
      503,
      error instanceof Error ? error.message : "Billing service is unavailable",
    );
  }
}

export async function assertAgencyBillingAccess(
  context: TenantContext,
  workspaceId: string,
): Promise<void> {
  if (!context.config.billing_enforcement) return;
  try {
    await ensureAgencyBillingAccount(context, workspaceId);
    const snapshot = await agencyBillingClient(context)!.snapshot(workspaceId);
    if (snapshot.access === "none")
      throw new TenantError(403, "An active Agency plan is required");
    if (snapshot.access === "read_only")
      throw new TenantError(403, "Agency is read-only while billing is past due");
    if (snapshot.features["agency.feature.agents"] !== true)
      throw new TenantError(403, "Agency agents are not included in the current plan");
    const commands = snapshot.meters.agency_agent_commands;
    if (
      commands?.limit != null &&
      BigInt(commands.used) >= BigInt(commands.limit)
    )
      throw new TenantError(403, "The monthly agent command allowance is used up");
  } catch (error) {
    if (error instanceof TenantError) throw error;
    throw new TenantError(
      503,
      error instanceof Error ? error.message : "Billing service is unavailable",
    );
  }
}

export interface AgencyUsageOutboxRow {
  id: string;
  tenant_id: string;
  meter_key: string;
  quantity: string;
  source_type: string;
  source_id: string;
  idempotency_key: string;
  attempts: number;
}

export async function forwardAgencyUsageRow(
  pool: TenantContext["pool"],
  client: BillingClient,
  row: AgencyUsageOutboxRow,
): Promise<boolean> {
  try {
    await client.usage({
      tenantId: row.tenant_id,
      meterKey: row.meter_key,
      quantity: row.quantity,
      sourceType: row.source_type,
      sourceId: row.source_id,
      idempotencyKey: row.idempotency_key,
    });
    await pool.query(
      `UPDATE billing_usage_outbox
          SET delivered_at=now(), attempts=attempts+1, last_error=NULL, updated_at=now()
        WHERE id=$1`,
      [row.id],
    );
    return true;
  } catch (error) {
    const delaySeconds = Math.min(3600, 5 * 2 ** Math.min(row.attempts, 10));
    await pool.query(
      `UPDATE billing_usage_outbox
          SET attempts=attempts+1,
              next_attempt_at=now()+($2::int * interval '1 second'),
              last_error=$3, updated_at=now()
        WHERE id=$1`,
      [
        row.id,
        delaySeconds,
        error instanceof Error ? error.message.slice(0, 1000) : "unknown",
      ],
    );
    return false;
  }
}

export async function recordAgencyAgentCommand(
  context: TenantContext,
  workspaceId: string,
  requestId: string,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!client) return;
  const idempotencyKey = `agency:command:${requestId}`;
  try {
    await context.pool.query(
      `INSERT INTO billing_usage_outbox(
         id, tenant_id, meter_key, quantity, source_type, source_id, idempotency_key
       ) VALUES($1,$2,'agency_agent_commands',1,'agency_agent_command',$3,$4)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [randomUUID(), workspaceId, requestId, idempotencyKey],
    );
    const row = await context.pool.query<AgencyUsageOutboxRow>(
      `SELECT id, tenant_id, meter_key, quantity::text,
              source_type, source_id, idempotency_key, attempts
         FROM billing_usage_outbox
        WHERE idempotency_key=$1 AND delivered_at IS NULL`,
      [idempotencyKey],
    );
    if (row.rows[0]) {
      const delivered = await forwardAgencyUsageRow(
        context.pool,
        client,
        row.rows[0],
      );
      if (!delivered)
        console.error({
          event: "billing.usage.sync_failed",
          workspaceId,
          requestId,
        });
    }
  } catch (error) {
    console.error({
      event: "billing.usage.outbox_failed",
      workspaceId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
