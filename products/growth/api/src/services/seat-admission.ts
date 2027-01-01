import type { Pool, PoolClient } from "pg";
import type {
  BillingSeatAdmissionInput,
  BillingSeatIdentity,
} from "@kasitek-labs/contracts";
import { ApiError } from "../error.js";
import {
  billingServiceConfig,
  admitServiceSeat,
  releaseServiceSeat,
} from "./billing-service.js";

export function growthSeatConfig() {
  return billingServiceConfig(process.env);
}

export async function growthSeatIdentity(
  pool: Pool | PoolClient,
  userId: string,
): Promise<BillingSeatIdentity> {
  const user = await pool.query<{ email: string | null }>(
    'SELECT email FROM "User" WHERE id=$1',
    [userId],
  );
  const email = user.rows[0]?.email?.trim().toLowerCase() ?? null;
  if (!email)
    throw new ApiError(
      409,
      "conflict",
      "The member needs an email before seat admission",
    );
  try {
    const external = await pool.query<{ issuer: string; subject: string }>(
      'SELECT issuer, subject FROM "ExternalIdentity" WHERE "userId"=$1 LIMIT 1',
      [userId],
    );
    if (external.rows[0])
      return {
        issuer: external.rows[0].issuer,
        subject: external.rows[0].subject,
        email,
      };
  } catch (error) {
    // Synthetic Core tests may not create the optional ExternalIdentity table.
    if ((error as { code?: string }).code !== "42P01") throw error;
  }
  return { email };
}

export async function admitGrowthSeat(
  pool: Pool,
  orgId: string,
  input: Omit<BillingSeatAdmissionInput, "tenantId">,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  let result;
  try {
    result = await admitServiceSeat(pool, config, orgId, input);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, "service_unavailable", "Billing service is unavailable");
  }
  if (!result.admitted)
    throw new ApiError(
      403,
      "forbidden",
      "This workspace has reached its seats limit",
    );
}

export async function releaseGrowthSeat(
  pool: Pool,
  orgId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  try {
    await releaseServiceSeat(config, orgId, {
      membershipRef,
      reason,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return;
    throw error;
  }
}

export function growthMemberRef(orgId: string, userId: string): string {
  return `growth:member:${orgId}:${userId}`;
}

export function growthInvitationRef(invitationId: string): string {
  return `growth:invitation:${invitationId}`;
}
