import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import { SpectraError, conflict, forbidden } from "../errors.js";
import type {
  InvitationRecord,
  SpectraAccount,
  SpectraWorkspace,
  WorkspaceRole,
} from "../types.js";
import type {
  RollbackAcceptedInvitationSeatInput,
  SeatOutboxRecord,
  SpectraStore,
} from "../store/types.js";

interface SeatIdentity {
  issuer?: string | null;
  subject?: string | null;
  email?: string | null;
}

export type SpectraSeatSyncOutcome =
  | { state: "noop" }
  | { state: "admitted"; replayed: boolean }
  | { state: "released"; replayed: boolean; seatReleased: boolean }
  | { state: "limit_exceeded"; limit: string | null; used: string }
  | { state: "error"; error: unknown };

export function spectraMembershipBillingClient(
  env: NodeJS.ProcessEnv = process.env,
): BillingClient | null {
  return BillingClient.fromEnvironment("spectra", env);
}

export function spectraMembershipRef(workspaceId: string, accountId: string): string {
  return `spectra:member:${workspaceId}:${accountId}`;
}

export function spectraInvitationRef(invitationId: string): string {
  return `spectra:invitation:${invitationId}`;
}

export async function spectraMemberSeatAdmitted(
  store: SpectraStore,
  workspaceId: string,
  accountId: string,
  client = spectraMembershipBillingClient(),
): Promise<boolean> {
  if (!client) return true;
  const tenantId = await store.getBillingTenantId(workspaceId);
  const row = await store.getSeatOutbox(
    tenantId,
    spectraMembershipRef(workspaceId, accountId),
  );
  if (!row) return true;
  return (
    row.action === "admit" &&
    row.status === "active" &&
    row.deliveredAt !== null
  );
}

export async function filterSpectraAdmittedWorkspaces(
  store: SpectraStore,
  accountId: string,
  workspaces: SpectraWorkspace[],
  client = spectraMembershipBillingClient(),
): Promise<SpectraWorkspace[]> {
  if (!client) return workspaces;
  const admitted: SpectraWorkspace[] = [];
  for (const workspace of workspaces) {
    if (
      await spectraMemberSeatAdmitted(
        store,
        workspace.id,
        accountId,
        client,
      )
    )
      admitted.push(workspace);
  }
  return admitted;
}

export function spectraSeatFailure(outcome: SpectraSeatSyncOutcome): never {
  if (outcome.state === "limit_exceeded")
    throw forbidden(`This KasiTek plan allows up to ${outcome.limit ?? 0} organization seats`);
  if (outcome.state === "error")
    throw new SpectraError(503, "BILLING_UNAVAILABLE", "Billing service is unavailable");
  throw new SpectraError(503, "BILLING_UNAVAILABLE", "Seat admission did not complete");
}

async function memberIdentity(
  store: SpectraStore,
  accountId: string,
): Promise<SeatIdentity | null> {
  const account = await store.getAccount(accountId);
  if (!account?.email) return null;
  const identity = await store.getAccountIdentity(accountId);
  const email = account.email.trim().toLowerCase();
  if (identity?.issuer && identity.subject)
    return { issuer: identity.issuer, subject: identity.subject, email };
  return { email };
}

async function ensureBillingAccount(
  store: SpectraStore,
  client: BillingClient,
  workspaceId: string,
  tenantId: string,
  fallback?: SpectraAccount,
): Promise<void> {
  const workspace = await store.getWorkspace(workspaceId);
  if (!workspace) return;
  const members = await store.listMembers(workspaceId);
  const owner = members.find((member) => member.role === "owner") ?? members[0];
  const ownerAccount = owner ? await store.getAccount(owner.accountId) : fallback;
  const identity = owner ? await store.getAccountIdentity(owner.accountId) : fallback ? await store.getAccountIdentity(fallback.id) : null;
  const email = ownerAccount?.email ?? fallback?.email;
  if (!email) return;
  const coreLinked = tenantId !== workspaceId;
  await client.ensureAccount({
    tenantId,
    name: workspace.name,
    billingEmail: email,
    ...(identity?.issuer && identity.subject
      ? { ownerIssuer: identity.issuer, ownerSubject: identity.subject }
      : {}),
    ...(coreLinked ? { payerOrganizationId: tenantId } : {}),
  });
}

export async function enqueueSpectraMemberAdmission(
  store: SpectraStore,
  input: {
    workspaceId: string;
    accountId: string;
    role: WorkspaceRole;
    status: "active" | "pending";
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const tenantId = await store.getBillingTenantId(input.workspaceId);
  await store.enqueueSeatOutbox({
    workspaceId: input.workspaceId,
    tenantId,
    membershipRef: spectraMembershipRef(input.workspaceId, input.accountId),
    action: "admit",
    status: input.status,
    role: input.role,
    sourceType: "member",
    sourceId: input.accountId,
    metadata: { workspaceId: input.workspaceId, accountId: input.accountId, ...(input.metadata ?? {}) },
  });
}

export async function enqueueSpectraInvitationAdmission(
  store: SpectraStore,
  input: {
    workspaceId: string;
    invitationId: string;
    role: WorkspaceRole;
  },
): Promise<void> {
  const tenantId = await store.getBillingTenantId(input.workspaceId);
  await store.enqueueSeatOutbox({
    workspaceId: input.workspaceId,
    tenantId,
    membershipRef: spectraInvitationRef(input.invitationId),
    action: "admit",
    status: "pending",
    role: input.role,
    sourceType: "invitation",
    sourceId: input.invitationId,
    metadata: { workspaceId: input.workspaceId, invitationId: input.invitationId },
  });
}

export async function enqueueSpectraMemberRelease(
  store: SpectraStore,
  workspaceId: string,
  accountId: string,
  reason: string,
): Promise<void> {
  const tenantId = await store.getBillingTenantId(workspaceId);
  await store.enqueueSeatOutbox({
    workspaceId,
    tenantId,
    membershipRef: spectraMembershipRef(workspaceId, accountId),
    action: "release",
    status: "active",
    sourceType: "member",
    sourceId: accountId,
    reason,
  });
}

export async function enqueueSpectraInvitationRelease(
  store: SpectraStore,
  workspaceId: string,
  invitationId: string,
  reason: string,
): Promise<void> {
  const tenantId = await store.getBillingTenantId(workspaceId);
  await store.enqueueSeatOutbox({
    workspaceId,
    tenantId,
    membershipRef: spectraInvitationRef(invitationId),
    action: "release",
    status: "active",
    sourceType: "invitation",
    sourceId: invitationId,
    reason,
  });
}

async function processSeatRow(
  store: SpectraStore,
  client: BillingClient,
  initial: SeatOutboxRecord,
): Promise<SpectraSeatSyncOutcome> {
  let row = initial;
  if (row.action === "admit") {
    let identity: SeatIdentity | null = null;
    let status: "active" | "pending" = row.status;
    let role: string | null = row.role;
    let missingReason: string | null = null;
    if (row.sourceType === "member") {
      const membership = await store.getMembership(row.workspaceId, row.sourceId);
      if (!membership) missingReason = "local_membership_missing";
      else {
        status = "active";
        role = role ?? membership;
        identity = await memberIdentity(store, row.sourceId);
        if (!identity) missingReason = "member_identity_unavailable";
      }
    } else {
      const invitations = await store.listInvitations(row.workspaceId);
      const invitation: InvitationRecord | undefined = invitations.find((item) => item.id === row.sourceId);
      if (!invitation) missingReason = "local_invitation_missing";
      else if (invitation.acceptedAt) missingReason = "invitation_accepted";
      else if (Date.parse(invitation.expiresAt) <= Date.now()) missingReason = "invitation_expired";
      else {
        identity = { email: invitation.email.trim().toLowerCase() };
        status = "pending";
        role = role ?? invitation.role;
      }
    }
    if (!identity || missingReason) {
      const converted = await store.convertSeatOutboxToRelease(
        row.id,
        row.revision,
        missingReason ?? "local_membership_missing",
      );
      if (!converted) return { state: "noop" };
      row = converted;
    } else {
      try {
        const account = row.sourceType === "member" ? await store.getAccount(row.sourceId) : undefined;
        await ensureBillingAccount(store, client, row.workspaceId, row.tenantId, account ?? undefined);
        const result = await client.admitSeat({
          tenantId: row.tenantId,
          membershipRef: row.membershipRef,
          identity,
          status,
          role,
          metadata: row.metadata,
          revision: row.revision,
        });
        if (result.stale) return { state: "noop" };
        if (result.admitted) {
          await store.markSeatOutboxDelivered(row.id, row.revision);
          return { state: "admitted", replayed: result.replayed };
        }
        if (
          row.sourceType === "member" &&
          typeof row.metadata?.invitationId === "string" &&
          row.metadata.invitationId.length > 0
        ) {
          const converted = await store.rollbackAcceptedInvitationSeat({
            invitationId: row.metadata.invitationId,
            accountId: row.sourceId,
            workspaceId: row.workspaceId,
            tenantId: row.tenantId,
            membershipRef: row.membershipRef,
            reason: "admission_rejected",
          });
          if (converted) {
            try {
              const releaseResult = await client.releaseSeat({
                tenantId: converted.tenantId,
                membershipRef: converted.membershipRef,
                reason: converted.reason ?? "admission_rejected",
                revision: converted.revision,
              });
              if (!releaseResult.stale)
                await store.markSeatOutboxDelivered(
                  converted.id,
                  converted.revision,
                );
            } catch (error) {
              const attempts = converted.attempts + 1;
              const delaySeconds = Math.min(
                300,
                2 ** Math.min(attempts, 8),
              );
              await store.markSeatOutboxFailed(
                converted.id,
                converted.revision,
                error instanceof Error
                  ? error.message
                  : "seat release failed",
                delaySeconds,
              );
            }
          }
          return { state: "limit_exceeded", limit: result.limit, used: result.used };
        }
        await store.markSeatOutboxLimitExceeded(row.id, row.revision);
        return { state: "limit_exceeded", limit: result.limit, used: result.used };
      } catch (error) {
        const attempts = row.attempts + 1;
        const delaySeconds = Math.min(300, 2 ** Math.min(attempts, 8));
        await store.markSeatOutboxFailed(
          row.id,
          row.revision,
          error instanceof Error ? error.message : "seat admission failed",
          delaySeconds,
        );
        return { state: "error", error };
      }
    }
  }
  try {
    const result = await client.releaseSeat({
      tenantId: row.tenantId,
      membershipRef: row.membershipRef,
      reason: row.reason ?? "released",
      revision: row.revision,
    });
    if (result.stale) return { state: "noop" };
    await store.markSeatOutboxDelivered(row.id, row.revision);
    return { state: "released", replayed: result.replayed, seatReleased: result.seatReleased };
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      await store.markSeatOutboxDelivered(row.id, row.revision);
      return { state: "released", replayed: true, seatReleased: false };
    }
    const attempts = row.attempts + 1;
    const delaySeconds = Math.min(300, 2 ** Math.min(attempts, 8));
    await store.markSeatOutboxFailed(
      row.id,
      row.revision,
      error instanceof Error ? error.message : "seat release failed",
      delaySeconds,
    );
    return { state: "error", error };
  }
}

export async function settleSpectraSeatAdmission(
  store: SpectraStore,
  tenantId: string,
  membershipRef: string,
  client = spectraMembershipBillingClient(),
): Promise<SpectraSeatSyncOutcome> {
  if (!client) return { state: "noop" };
  return store.withSeatOutboxLock(tenantId, membershipRef, async () => {
    const row = await store.getSeatOutbox(tenantId, membershipRef);
    if (!row || row.deliveredAt) return { state: "noop" };
    return processSeatRow(store, client, row);
  });
}

export async function rollbackSpectraAcceptedInvitation(
  store: SpectraStore,
  input: RollbackAcceptedInvitationSeatInput & {
    client?: BillingClient | null;
  },
): Promise<void> {
  const client =
    input.client === undefined
      ? spectraMembershipBillingClient()
      : input.client;
  await store.withSeatOutboxLock(
    input.tenantId,
    input.membershipRef,
    async () => {
      const row = await store.getSeatOutbox(
        input.tenantId,
        input.membershipRef,
      );
      if (row && row.action === "admit") {
        const converted = await store.rollbackAcceptedInvitationSeat(input);
        if (converted && client) await processSeatRow(store, client, converted);
        return;
      }
      if (row && !row.deliveredAt && client)
        await processSeatRow(store, client, row);
    },
  );
}

export async function compensateSpectraSeatAdmission(
  store: SpectraStore,
  tenantId: string,
  membershipRef: string,
  reason: string,
  client = spectraMembershipBillingClient(),
): Promise<void> {
  if (!client) return;
  await store.withSeatOutboxLock(tenantId, membershipRef, async () => {
    const row = await store.getSeatOutbox(tenantId, membershipRef);
    if (!row) return;
    if (row.action === "release" && row.deliveredAt) return;
    const converted =
      row.action === "admit"
        ? await store.convertSeatOutboxToRelease(row.id, row.revision, reason)
        : row;
    if (!converted) return;
    await processSeatRow(store, client, converted);
  });
}

export async function cancelSpectraSeatAdmission(
  store: SpectraStore,
  tenantId: string,
  membershipRef: string,
  reason: string,
  client = spectraMembershipBillingClient(),
): Promise<void> {
  await store.withSeatOutboxLock(tenantId, membershipRef, async () => {
    const row = await store.getSeatOutbox(tenantId, membershipRef);
    if (!row) return;
    if (row.action === "release" && row.deliveredAt) return;
    const converted =
      row.action === "admit"
        ? await store.convertSeatOutboxToRelease(row.id, row.revision, reason)
        : row;
    if (!converted) return;
    if (client) await processSeatRow(store, client, converted);
  });
}

export async function processSpectraSeatOutbox(
  store: SpectraStore,
  options: { limit?: number; membershipRef?: string } = {},
  client = spectraMembershipBillingClient(),
): Promise<{
  processed: number;
  outcomes: Array<{ tenantId: string; membershipRef: string; outcome: SpectraSeatSyncOutcome }>;
}> {
  if (!client) return { processed: 0, outcomes: [] };
  const rows = await store.listPendingSeatOutbox(options.limit ?? 100);
  const outcomes: Array<{ tenantId: string; membershipRef: string; outcome: SpectraSeatSyncOutcome }> = [];
  for (const row of rows) {
    if (options.membershipRef && row.membershipRef !== options.membershipRef) continue;
    const outcome = await store.withSeatOutboxLock(
      row.tenantId,
      row.membershipRef,
      async () => {
        const current = await store.getSeatOutbox(
          row.tenantId,
          row.membershipRef,
        );
        if (!current || current.deliveredAt) return { state: "noop" as const };
        if (Date.parse(current.nextAttemptAt) > Date.now())
          return { state: "noop" as const };
        return processSeatRow(store, client, current);
      },
    );
    outcomes.push({ tenantId: row.tenantId, membershipRef: row.membershipRef, outcome });
  }
  return { processed: outcomes.length, outcomes };
}

export async function reconcileSpectraSeats(
  store: SpectraStore,
  client = spectraMembershipBillingClient(),
): Promise<{ expiredInvitations: number; processed: number }> {
  if (!client) return { expiredInvitations: 0, processed: 0 };
  const expired = await store.listExpiredInvitations(200);
  let expiredInvitations = 0;
  for (const invitation of expired) {
    await enqueueSpectraInvitationRelease(store, invitation.workspaceId, invitation.id, "invitation_expired");
    const revoked = await store.revokeInvitation(invitation.workspaceId, invitation.id);
    if (!revoked) continue;
    expiredInvitations += 1;
  }
  const processed = await processSpectraSeatOutbox(store, { limit: 100 }, client);
  return { expiredInvitations, processed: processed.processed };
}

export async function ensureSpectraOwnerSeat(
  store: SpectraStore,
  workspaceId: string,
  account: SpectraAccount,
  role: WorkspaceRole = "owner",
): Promise<SpectraSeatSyncOutcome> {
  const client = spectraMembershipBillingClient();
  if (!client) return { state: "noop" };
  const tenantId = await store.getBillingTenantId(workspaceId);
  const ref = spectraMembershipRef(workspaceId, account.id);
  const existing = await store.getSeatOutbox(tenantId, ref);
  if (
    existing &&
    existing.action === "admit" &&
    existing.status === "active" &&
    existing.deliveredAt
  )
    return { state: "admitted", replayed: true };
  await enqueueSpectraMemberAdmission(store, {
    workspaceId,
    accountId: account.id,
    role,
    status: "active",
    metadata: { source: "workspace_owner" },
  });
  return settleSpectraSeatAdmission(store, tenantId, ref, client);
}

export async function assertSpectraLocalAdmissionAllowed(
  store: SpectraStore,
  workspaceId: string,
): Promise<void> {
  // Managed Spectra local memberships are wired to shared seats above.
  // Core-derived memberships are covered by Core organization admission and
  // standalone/self-hosted deployments have no billing client (no-op).
  if (!spectraMembershipBillingClient()) return;
  const tenantId = await store.getBillingTenantId(workspaceId);
  if (!tenantId) throw conflict("BILLING_TENANT_UNAVAILABLE", "Billing tenant is unavailable");
}
