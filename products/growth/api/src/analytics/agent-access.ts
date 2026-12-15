import type { Pool, PoolClient } from "pg";
import { growthOperations } from "@kasitek-labs/contracts";
import { transaction } from "../db.js";
import { enqueueFact, type Timestamp } from "./facts.js";

export type AgentAccessAction = "proposed" | "approved" | "rejected" | "succeeded" | "uncertain" | "failed" | "granted" | "revoked";
export interface AgentAccessEvent {
  orgId: string;
  subjectId: string;
  kind: "operation" | "connection";
  action: AgentAccessAction;
  operation?: string | null;
  time: Timestamp;
}
const knownOperations = new Set(growthOperations.map(operation => operation.name));
const admissions = new Set(["content.posts.publish", "content.posts.publish_batch", "content.posts.publish_batch.retry", "content.posts.schedule", "content.posts.reschedule", "content.jobs.retry", "inbox.messages.send"]);

/** Count access decisions and admissions, never infer a successful external publication. */
export async function enqueueGrowthAgentAccess(tx: PoolClient, input: AgentAccessEvent) {
  const operation = input.operation ?? null;
  if (input.kind === "connection" ? operation !== null || !["granted", "revoked"].includes(input.action) : !operation || !knownOperations.has(operation) || ["granted", "revoked"].includes(input.action))
    throw new Error("Invalid Growth agent access event");
  const outcome = input.action === "succeeded" ? admissions.has(operation!) ? "admitted" : "completed" : input.action === "uncertain" ? "unknown" : input.action === "proposed" ? "awaiting_review" : input.action;
  const result = await enqueueFact(tx, "agent_access", input.orgId, `growth-access:${input.kind}:${input.subjectId}:${input.action}`, "growth.agent.access@1", `growth_${input.kind}`, input.subjectId, input.time,
    { kind: input.kind, action: input.action, operation, outcome });
  if (result.kind === "conflict") throw new Error("Growth agent access event identity conflict");
  return result;
}
