/**
 * Thin boundary over the shared evals readiness/admission engine.
 *
 * The single readiness implementation lives in `@kasitek/evals-core` (vendored
 * from the evals repository build). Spectra passes pinned deployment inputs and
 * persists the returned evidence; it does not reimplement matching rules.
 */
import type { TargetCapabilities } from "@kasitek/evals-contracts";
import { NATIVE_AGENT_SERVER_CAPABILITIES as SHARED_NATIVE_AGENT_SERVER_CAPABILITIES } from "@kasitek/evals-core";

export {
  AdmissionError,
  admitSuiteSelection,
  assertAdmitted,
  checkAgentServerReadiness,
  evaluateRequirement,
  evaluateSuiteReadiness,
  inspectAgentServerDeployment,
} from "@kasitek/evals-core";

/**
 * The hosted Agent Server adapter does not inject a fixture MCP endpoint into
 * the deployed agent session, so mock-mcp tasks cannot be evaluated against
 * their configured fixture. Keep negotiation/admission explicit about that.
 */
export const NATIVE_AGENT_SERVER_CAPABILITIES: TargetCapabilities = {
  ...SHARED_NATIVE_AGENT_SERVER_CAPABILITIES,
  mcpEndpoint: false,
};

export type {
  AdmitSuiteSelectionInput,
  AgentDeploymentApprovalPolicyRow,
  AgentDeploymentInspection,
  AgentDeploymentKnowledge,
  AgentDeploymentMcpOperation,
  AgentDeploymentResolution,
  AgentDeploymentTool,
  AgentServerConnectionInput,
  CheckAgentServerReadinessInput,
  EvaluateSuiteReadinessInput,
  InspectAgentServerDeploymentInput,
} from "@kasitek/evals-core";
