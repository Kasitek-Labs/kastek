import test from "node:test";
import assert from "node:assert/strict";
import type { AgentServerClient } from "@kasitek/evals-core";
import type { EnvironmentLeaseRecord, StoredAgentProfile } from "@kasitek/evals-contracts";
import { SpectraEvalStoreView } from "../src/environment-store.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import {
  ProfileInstallationError,
  applyProfileInstallationRebind,
  applyProfileInstallationUpgrade,
  destinationIdentityKey,
  getProfileInstallation,
  installProfile,
  listProfileInstallations,
  preflightProfileInstallation,
  previewProfileInstallationRebind,
  previewProfileInstallationUpgrade,
  resolveInstallationDestination,
} from "../src/profile-installation-core.js";
import { ephemeralDestinationId, persistentDestinationId } from "../src/environment-runner.js";

const WORKSPACE = "ws-installation-tests";
const CONNECTION_ID = "support-server";
const PROFILE_ID = "support-agent";
const NOW = "2026-01-01T00:00:00.000Z";

const TICKET_SCHEMA = { type: "object", properties: { orderId: { type: "string" } }, required: ["orderId"] };
const DOCS_SCHEMA = { type: "object", properties: { query: { type: "string" } }, required: ["query"] };

interface FakeAgent {
  id: string;
  name: string;
  version: number;
  versionId: string;
  deploymentId?: string;
  versions: Array<{ id: string; version: number; config: Record<string, unknown> }>;
}

class FakeAgentServerClient {
  baseUrl: string;
  identityValue = {
    tenantId: "tenant-a",
    principalId: "operator-a",
    role: "admin" as const,
    grants: ["agents:read", "agents:write", "tools:read", "sessions:write"],
    serverVersion: "1.4.0",
  };
  healthValue = { ok: true, status: "ok" };
  toolsValue: Array<Record<string, unknown>> = [];
  mcpRows: Array<Record<string, unknown>> = [];
  mcpTools: Array<Record<string, unknown>> = [];
  webSearchValue: Record<string, unknown> = {
    settings: { enabled: true, provider: "tavily" },
    providers: [{ id: "tavily", hasApiKey: true }],
  };
  providerValue = {
    provider: { provider: "openai", model: "gpt-4.1-mini", hasApiKey: true },
    presets: [{ id: "openai", apiKeyOptional: false }],
  };
  agentsMap = new Map<string, FakeAgent>();
  calls: string[] = [];
  counter = 0;
  createAgentGate?: Promise<void>;
  failCreateAgent = false;
  failTools?: Error;

  constructor(baseUrl = "https://support.example.test") {
    this.baseUrl = baseUrl;
  }

  async health() {
    this.calls.push("health");
    return this.healthValue;
  }

  async identity() {
    this.calls.push("identity");
    return this.identityValue;
  }

  async tools() {
    this.calls.push("tools");
    if (this.failTools) throw this.failTools;
    return this.toolsValue;
  }

  async agents() {
    this.calls.push("agents");
    return [...this.agentsMap.values()].map((agent) => ({
      id: agent.id,
      name: agent.name,
      latestVersion: agent.version,
      latestVersionId: agent.versionId,
      ...(agent.deploymentId ? { deploymentId: agent.deploymentId } : {}),
    }));
  }

  async agent(id: string) {
    this.calls.push(`agent:${id}`);
    const agent = this.agentsMap.get(id);
    if (!agent) throw new Error(`agent ${id} not found`);
    return {
      agent: { id: agent.id, name: agent.name },
      versions: agent.versions.map((version) => ({ ...version, config: structuredClone(version.config) })),
      deployments: agent.deploymentId ? [{ id: agent.deploymentId }] : [],
    };
  }

  async createAgent(name: string, config: Record<string, unknown>) {
    this.calls.push(`createAgent:${name}`);
    if (this.createAgentGate) await this.createAgentGate;
    if (this.failCreateAgent) throw new Error("simulated external deploy failure");
    this.counter += 1;
    const id = `agent-${this.counter}`;
    const versionId = `${id}-v1`;
    this.agentsMap.set(id, {
      id,
      name,
      version: 1,
      versionId,
      versions: [{ id: versionId, version: 1, config: structuredClone(config) }],
    });
    return { id, versionId, version: 1, name, config };
  }

  async createVersion(agentId: string, config: Record<string, unknown>) {
    this.calls.push(`createVersion:${agentId}`);
    const agent = this.agentsMap.get(agentId);
    if (!agent) throw new Error(`agent ${agentId} not found`);
    agent.version += 1;
    const versionId = `${agentId}-v${agent.version}`;
    const version = { id: versionId, version: agent.version, config: structuredClone(config) };
    agent.versionId = versionId;
    agent.versions.push(version);
    return { id: versionId, version: agent.version, config };
  }

  async deploy(agentId: string, versionId?: string) {
    this.calls.push(`deploy:${agentId}`);
    const agent = this.agentsMap.get(agentId);
    if (!agent) throw new Error(`agent ${agentId} not found`);
    if (versionId) agent.versionId = versionId;
    this.counter += 1;
    agent.deploymentId = `deployment-${this.counter}`;
    return { id: agent.deploymentId, agentId, versionId: agent.versionId };
  }

  async providerConfig() {
    this.calls.push("providerConfig");
    return this.providerValue;
  }

  async webSearch() {
    this.calls.push("webSearch");
    return this.webSearchValue;
  }

  async mcpConnections() {
    this.calls.push("mcpConnections");
    return this.mcpRows;
  }

  async mcpConnectionTools() {
    this.calls.push("mcpConnectionTools");
    return this.mcpTools;
  }

  async knowledgeBases() {
    this.calls.push("knowledgeBases");
    return [];
  }

  async saveWebSearch() {
    this.calls.push("saveWebSearch");
    throw new Error("web search mutation is forbidden during installation");
  }

  async saveProviderConfig() {
    this.calls.push("saveProviderConfig");
    throw new Error("provider mutation is forbidden during installation");
  }

  async createMcpConnection() {
    this.calls.push("createMcpConnection");
    throw new Error("MCP connection creation is forbidden during installation");
  }

  async deleteMcpConnection() {
    this.calls.push("deleteMcpConnection");
    throw new Error("MCP connection deletion is forbidden during installation");
  }

  async discoverMcpConnection() {
    this.calls.push("discoverMcpConnection");
    throw new Error("MCP discovery mutation is forbidden during installation");
  }

  async startMcpOAuth() {
    this.calls.push("startMcpOAuth");
    throw new Error("MCP OAuth start is forbidden during installation");
  }

  async createTool() {
    this.calls.push("createTool");
    throw new Error("server tool creation is forbidden during installation");
  }
}

function ticketTool(id = "dest-ticket") {
  return {
    id,
    name: "ticket_lookup",
    kind: "http",
    schema: TICKET_SCHEMA,
    config: { url: "https://api.support.example.test/tickets", secretRef: "support-token" },
    requiredGrants: ["tickets:read"],
    requiresApproval: false,
  };
}

function docsTool() {
  return {
    id: "dest-docs",
    name: "documentation_search",
    kind: "http",
    schema: DOCS_SCHEMA,
    config: { url: "https://docs.example.test/search", secretRef: "docs-token" },
    requiredGrants: ["docs:read"],
    requiresApproval: false,
  };
}

function secondTicketTool() {
  return {
    ...ticketTool("dest-ticket-alt"),
    config: { url: "https://api.support.example.test/tickets", secretRef: "support-token-alt" },
  };
}

async function setup(input: { tools?: Array<Record<string, unknown>>; webSearch?: boolean } = {}) {
  const store = new MemorySpectraStore();
  const view = new SpectraEvalStoreView(store, WORKSPACE);
  await store.putWorkflow(WORKSPACE, "agent_connections", CONNECTION_ID, {
    label: "Support server",
    baseUrl: "https://support.example.test",
    authType: "apiKey",
    encryptedApiKey: "encrypted-token",
    tenantId: "tenant-a",
    principalId: "operator-a",
    createdAt: NOW,
    updatedAt: NOW,
  });
  await store.putWorkflow(WORKSPACE, "tool_configs", "tool-config-docs", {
    workspaceId: WORKSPACE,
    name: "documentation_search",
    kind: "http",
    description: "Search product documentation",
    url: "https://docs.example.test/search",
    inputSchema: DOCS_SCHEMA,
    config: { method: "POST" },
    requiredGrants: ["docs:read"],
    requiresApproval: false,
    encryptedCredentials: { apiKey: "encrypted-docs-key" },
    createdAt: NOW,
    updatedAt: NOW,
  });
  const client = new FakeAgentServerClient();
  const tools = input.tools ?? [ticketTool(), docsTool()];
  client.toolsValue = tools;
  if (input.webSearch === false) {
    client.webSearchValue = { settings: { enabled: false }, providers: [{ id: "tavily", hasApiKey: false }] };
  }
  return { store, view, client };
}

async function publishRevision(
  store: MemorySpectraStore,
  profileId: string,
  revision: number,
  draft: Record<string, unknown>,
) {
  const checksum = `checksum-r${revision}`;
  await store.putWorkflow(WORKSPACE, "profiles", profileId, {
    workspaceId: WORKSPACE,
    name: draft.name,
    description: draft.description ?? "",
    currentRevision: revision,
    latestChecksum: checksum,
    lifecycle: "published",
    createdAt: NOW,
    updatedAt: NOW,
  });
  await store.putWorkflow(WORKSPACE, "profile_revisions", `${profileId}:${revision}`, {
    profileId,
    revision,
    draft,
    checksum,
    immutable: true,
    publishedAt: NOW,
    publishedBy: "operator-a",
  });
  return checksum;
}

function baseDraft(overrides: Record<string, unknown> = {}) {
  return {
    name: "Support Agent",
    runtimeKind: "nexus",
    instructions: "Resolve support tickets.",
    model: { provider: "openai", model: "gpt-4.1-mini" },
    toolRefs: ["ticket_lookup"],
    toolConfigIds: ["tool-config-docs"],
    toolBindings: [],
    metadata: { team: "support" },
    ...overrides,
  };
}

test("Spectra store projection preserves published toolRefs, toolConfigIds and destinationToolId bindings and exposes getToolConfig", async () => {
  const store = new MemorySpectraStore();
  const view = new SpectraEvalStoreView(store, WORKSPACE);
  await store.putWorkflow(WORKSPACE, "tool_configs", "tool-config-1", {
    workspaceId: WORKSPACE,
    name: "documentation_search",
    kind: "http",
    description: "Search docs",
    url: "https://docs.example.test/search",
    inputSchema: DOCS_SCHEMA,
    config: { method: "POST" },
    requiredGrants: ["docs:read"],
    requiresApproval: true,
    timeoutMs: 5000,
    encryptedCredentials: { apiKey: "ciphertext" },
    createdAt: NOW,
    updatedAt: NOW,
  });
  const draft = {
    name: "Support Agent",
    description: "Published support profile",
    runtimeKind: "nexus",
    instructions: "Resolve tickets.",
    model: { provider: "openai", model: "gpt-4.1-mini" },
    builtinTools: ["web_fetch"],
    tools: ["legacy_named_tool", { name: "inline_tool", kind: "custom", config: { answer: 42 } }],
    toolRefs: ["ticket_lookup", "documentation_search"],
    toolConfigIds: ["tool-config-1"],
    toolBindings: [{
      toolConfigId: "tool-config-1",
      destinationToolId: "dest-docs-1",
      destinationFingerprint: "fingerprint-1",
      state: "verified",
      previousDestinationToolId: "dest-docs-0",
      previousDestinationFingerprint: "fingerprint-0",
      switchedRevision: 2,
      mappedAt: NOW,
    }],
    mcpConnectionConfigIds: ["mcp-1"],
    mcpCatalogueIds: ["catalogue-1"],
    webSearchProvider: "tavily",
    citationMode: "document",
    sessionPolicy: { memory: "temporary" },
    limits: { maxSteps: 8 },
    credentialSlots: [{ name: "support_key", target: "agent.apiKey", required: true }],
    metadata: { team: "support" },
  };
  await store.putWorkflow(WORKSPACE, "profiles", PROFILE_ID, {
    name: draft.name,
    currentRevision: 3,
    lifecycle: "published",
  });
  await store.putWorkflow(WORKSPACE, "profile_revisions", `${PROFILE_ID}:3`, {
    profileId: PROFILE_ID,
    revision: 3,
    draft,
    checksum: "published-checksum-3",
    publishedAt: NOW,
  });

  const profile = await view.getAgentProfile(PROFILE_ID, 3);
  assert.ok(profile, "published revision projects into StoredAgentProfile");
  const typed: StoredAgentProfile = profile;
  assert.equal(typed.contentHash, "published-checksum-3", "old hash is preserved without recomputation");
  assert.equal(typed.title, "Support Agent");
  assert.deepEqual(typed.requires?.toolRefs, ["ticket_lookup", "documentation_search"]);
  assert.deepEqual(typed.agent.toolConfigIds, ["tool-config-1"]);
  assert.deepEqual(typed.agent.toolBindings, [{
    toolConfigId: "tool-config-1",
    destinationToolId: "dest-docs-1",
    destinationFingerprint: "fingerprint-1",
    state: "verified",
    previousDestinationToolId: "dest-docs-0",
    previousDestinationFingerprint: "fingerprint-0",
    switchedRevision: 2,
    mappedAt: NOW,
  }]);
  assert.deepEqual(typed.agent.builtinTools, ["web_fetch", "legacy_named_tool"]);
  assert.deepEqual(typed.agent.tools, [{ name: "inline_tool", kind: "custom", config: { answer: 42 } }]);
  assert.deepEqual(typed.agent.mcpConnectionConfigIds, ["mcp-1"]);
  assert.deepEqual(typed.agent.mcpCatalogueIds, ["catalogue-1"]);
  assert.equal(typed.agent.webSearchProvider, "tavily");
  assert.equal(typed.agent.citationMode, "document");
  assert.deepEqual(typed.agent.sessionPolicy, { memory: "temporary" });
  assert.deepEqual(typed.agent.limits, { maxSteps: 8 });
  assert.equal(typed.agent.metadata?.team, "support");
  assert.equal(typed.agent.metadata?.spectraRuntimeKind, "nexus");
  assert.deepEqual(typed.credentials, [{ name: "support_key", label: "support_key", target: "agent.apiKey", required: true }]);

  const toolConfig = await view.getToolConfig("tool-config-1");
  assert.ok(toolConfig);
  assert.equal(toolConfig.name, "documentation_search");
  assert.equal(toolConfig.kind, "http");
  assert.equal(toolConfig.url, "https://docs.example.test/search");
  assert.deepEqual(toolConfig.inputSchema, DOCS_SCHEMA);
  assert.deepEqual(toolConfig.config, { method: "POST" });
  assert.deepEqual(toolConfig.requiredGrants, ["docs:read"]);
  assert.equal(toolConfig.requiresApproval, true);
  assert.equal(toolConfig.timeoutMs, 5000);
  assert.deepEqual(toolConfig.encryptedCredentials, { apiKey: "ciphertext" });

  // Agno profiles keep their runtime marker and existing approval behavior.
  await store.putWorkflow(WORKSPACE, "profiles", "agno-agent", { name: "Agno", currentRevision: 1 });
  await store.putWorkflow(WORKSPACE, "profile_revisions", "agno-agent:1", {
    profileId: "agno-agent",
    revision: 1,
    draft: { name: "Agno", runtimeKind: "agno", instructions: "Use tools", model: { model: "agno-model" }, tools: [{ name: "agno_tool" }] },
    checksum: "agno-checksum",
  });
  const agno = await view.getAgentProfile("agno-agent", 1);
  assert.equal(agno?.contentHash, "agno-checksum");
  assert.equal(agno?.agent.metadata?.spectraRuntimeKind, "agno");
  assert.deepEqual(agno?.agent.tools, [{ name: "agno_tool" }]);
});

test("destination identity derives from authorized server tenant and stored endpoint, not the request", async () => {
  const { store, view, client } = await setup();
  const first = await resolveInstallationDestination({ view, connectionId: CONNECTION_ID, client: client as unknown as AgentServerClient });
  const second = await resolveInstallationDestination({ view, connectionId: CONNECTION_ID, client: client as unknown as AgentServerClient });
  assert.equal(first.destination.status, "ready");
  assert.equal(first.destinationId, second.destinationId);
  assert.equal(first.destination.capabilities.upgrade, true);
  assert.equal(first.destination.capabilities.rebind, true);
  assert.equal(first.destination.capabilities.uninstall, false);
  assert.deepEqual(first.tools.map((tool) => tool.destinationToolId), ["dest-ticket", "dest-docs"]);
  assert.equal(first.destinationId, destinationIdentityKey("https://support.example.test", "tenant-a"));

  const otherTenant = new FakeAgentServerClient();
  otherTenant.identityValue = { ...otherTenant.identityValue, tenantId: "tenant-b" };
  otherTenant.toolsValue = [ticketTool(), docsTool()];
  const tenantB = await resolveInstallationDestination({ view, connectionId: CONNECTION_ID, client: otherTenant as unknown as AgentServerClient });
  assert.notEqual(tenantB.destinationId, first.destinationId);

  await store.putWorkflow(WORKSPACE, "agent_connections", CONNECTION_ID, {
    label: "Support server",
    baseUrl: "https://support-alt.example.test",
    authType: "apiKey",
    encryptedApiKey: "encrypted-token",
    createdAt: NOW,
    updatedAt: NOW,
  });
  const moved = await resolveInstallationDestination({ view, connectionId: CONNECTION_ID, client: client as unknown as AgentServerClient });
  assert.equal(moved.destinationId, destinationIdentityKey("https://support-alt.example.test", "tenant-a"));
  assert.notEqual(moved.destinationId, first.destinationId);
});

test("install preflight binds explicit toolRef mapping, allows deliberate optional skip and has no provisioning side effects", async () => {
  const { store, view, client } = await setup();
  await publishRevision(store, PROFILE_ID, 1, baseDraft());

  const unresolved = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(unresolved.ok, false);
  assert.equal(unresolved.provisioning, false);
  const ticketReq = unresolved.requirements.find((req) => req.requirementId === "toolRef:ticket_lookup");
  assert.equal(ticketReq?.required, true);
  assert.equal(ticketReq?.status, "choose_account", "name matching alone never grants permission");
  const docsReq = unresolved.requirements.find((req) => req.requirementId === "toolConfig:tool-config-docs");
  assert.equal(docsReq?.required, false);
  assert.equal(docsReq?.status, "choose_account");
  assert.equal(client.agentsMap.size, 0);
  assert.equal(client.calls.includes("createAgent:"), false);

  const ready = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  assert.equal(ready.ok, true, ready.blockers.join("; "));
  assert.equal(ready.provisioning, false);
  assert.deepEqual(ready.skippedToolConfigIds, ["tool-config-docs"]);
  assert.equal(ready.requirements.find((req) => req.requirementId === "toolRef:ticket_lookup")?.selected?.destinationToolId, "dest-ticket");
  assert.equal(ready.requirements.find((req) => req.requirementId === "toolConfig:tool-config-docs")?.status, "skipped");
  assert.equal(client.agentsMap.size, 0, "preflight never provisions agents");
  assert.equal(client.calls.some((call) => call.startsWith("createAgent") || call.startsWith("createVersion") || call.startsWith("deploy")), false);

  // Tool catalog read failure is reported as inaccessible, not as an empty catalog/missing tool.
  const inaccessible = new FakeAgentServerClient();
  inaccessible.failTools = new Error("Agent server /v1/tools: HTTP 403 forbidden");
  const blocked = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: inaccessible as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.requirements.find((req) => req.requirementId === "toolRef:ticket_lookup")?.status, "insufficient_permission");
  assert.match(blocked.blockers.join(" "), /inaccessible|unknown, not empty/i);
});

test("install routes through deployStoredProfile with stable destination identity, preserves published revision/hash, and replays idempotently", async () => {
  const { store, view, client } = await setup();
  const checksum = await publishRevision(store, PROFILE_ID, 1, baseDraft());
  const publishedBefore = await store.getWorkflow(WORKSPACE, "profile_revisions", `${PROFILE_ID}:1`);

  const installed = await installProfile({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
    idempotencyKey: "install-key-1",
  });
  assert.equal(installed.installation.connectionId, CONNECTION_ID);
  assert.equal(installed.installation.tenantId, "tenant-a");
  assert.equal(installed.installation.contentHash, checksum);
  assert.equal(installed.installation.profileRevision, 1);
  assert.equal(installed.installation.status, "installed");
  assert.equal(installed.installation.capabilities.uninstall, false);
  assert.deepEqual(installed.installation.skippedToolConfigIds, ["tool-config-docs"]);
  assert.deepEqual(installed.installation.selectedToolIds, ["dest-ticket"]);
  assert.equal(installed.installation.destinationId, destinationIdentityKey("https://support.example.test", "tenant-a"));
  assert.equal(installed.deployment.connectionId, installed.installation.destinationId, "deployment history uses stable destination identity, not workspace/lease id");
  assert.equal(installed.deployment.revision, 1);
  assert.equal(installed.deployment.contentHash, checksum);
  assert.equal(installed.deployment.agentId, installed.installation.agentId);
  assert.ok(installed.installation.agentId);
  assert.equal(installed.installation.deployedAgentName, "Support Agent");

  const agent = client.agentsMap.get(installed.installation.agentId);
  assert.ok(agent, "deploy created an installation-owned agent");
  assert.equal(agent.name, "Support Agent");
  const deployedConfig = agent.versions[0]!.config as Record<string, unknown>;
  assert.deepEqual(deployedConfig.toolIds, ["dest-ticket"], "only the verified destination tool id is mapped");
  assert.equal((deployedConfig.metadata as Record<string, unknown>).evalProfileHash, checksum);
  assert.equal((deployedConfig.metadata as Record<string, unknown>).spectraInstallationId, installed.installation.id);

  const publishedAfter = await store.getWorkflow(WORKSPACE, "profile_revisions", `${PROFILE_ID}:1`);
  assert.deepEqual(publishedAfter?.data, publishedBefore?.data, "installation never mutates the published revision or draft");
  assert.equal(publishedBefore?.data.checksum, checksum);

  const loaded = await getProfileInstallation(view, installed.installation.id);
  assert.equal(loaded?.id, installed.installation.id);
  const listed = await listProfileInstallations(view, { profileId: PROFILE_ID });
  assert.equal(listed.length, 1);

  let replay: any;
  await assert.rejects(
    () => installProfile({
      view,
      profileId: PROFILE_ID,
      revision: 1,
      connectionId: CONNECTION_ID,
      client: client as unknown as AgentServerClient,
      selections: { "toolRef:ticket_lookup": "dest-ticket" },
      skippedToolConfigIds: ["tool-config-docs"],
      idempotencyKey: "install-key-1",
    }),
    (error: unknown) => {
      assert.ok(error instanceof ProfileInstallationError);
      assert.equal(error.code, "INSTALLATION_IDEMPOTENT_REPLAY");
      replay = error.details;
      return true;
    },
  );
  assert.equal(replay.installation.id, installed.installation.id);
  assert.equal(replay.deployment.id, installed.deployment.id);
  assert.equal(client.agentsMap.size, 1);
  assert.equal(client.calls.filter((call) => call.startsWith("createAgent:")).length, 1);
  assert.equal((await view.listProfileDeployments({ profileId: PROFILE_ID })).length, 1);
});

test("concurrent same-key installs serialize and uncertain external failure prevents automatic replay", async () => {
  const { store, view, client } = await setup();
  await publishRevision(store, PROFILE_ID, 1, baseDraft());
  let releaseCreate!: () => void;
  client.createAgentGate = new Promise<void>((resolve) => {
    releaseCreate = resolve;
  });
  const common = {
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
    idempotencyKey: "concurrent-key",
  };
  const first = installProfile(common);
  while (!client.calls.some((call) => call.startsWith("createAgent:"))) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const second = installProfile(common);
  await new Promise((resolve) => setTimeout(resolve, 0));
  releaseCreate();
  const a = await first;
  let replay: any;
  await assert.rejects(
    () => second,
    (error: unknown) => {
      assert.ok(error instanceof ProfileInstallationError);
      assert.equal(error.code, "INSTALLATION_IDEMPOTENT_REPLAY");
      replay = error.details;
      return true;
    },
  );
  assert.equal(a.installation.id, replay.installation.id);
  assert.equal(client.calls.filter((call) => call.startsWith("createAgent:")).length, 1);

  const failedSetup = await setup();
  await publishRevision(failedSetup.store, "failing-agent", 1, baseDraft({ name: "Failing Agent" }));
  failedSetup.client.failCreateAgent = true;
  await assert.rejects(
    () => installProfile({
      view: failedSetup.view,
      profileId: "failing-agent",
      revision: 1,
      connectionId: CONNECTION_ID,
      client: failedSetup.client as unknown as AgentServerClient,
      selections: { "toolRef:ticket_lookup": "dest-ticket" },
      skippedToolConfigIds: ["tool-config-docs"],
      idempotencyKey: "uncertain-key",
    }),
    /simulated external deploy failure/,
  );
  const callsAfterFailure = failedSetup.client.calls.filter((call) => call.startsWith("createAgent:")).length;
  await assert.rejects(
    () => installProfile({
      view: failedSetup.view,
      profileId: "failing-agent",
      revision: 1,
      connectionId: CONNECTION_ID,
      client: failedSetup.client as unknown as AgentServerClient,
      selections: { "toolRef:ticket_lookup": "dest-ticket" },
      skippedToolConfigIds: ["tool-config-docs"],
      idempotencyKey: "uncertain-key",
    }),
    (error: unknown) => error instanceof ProfileInstallationError && error.code === "INSTALLATION_IDEMPOTENCY_UNCERTAIN",
  );
  assert.equal(failedSetup.client.calls.filter((call) => call.startsWith("createAgent:")).length, callsAfterFailure);
});

test("unowned agent name collision creates an installation-owned unique name without mutating the existing agent", async () => {
  const { store, view, client } = await setup();
  await publishRevision(store, PROFILE_ID, 1, baseDraft());
  client.agentsMap.set("foreign-agent", {
    id: "foreign-agent",
    name: "Support Agent",
    version: 1,
    versionId: "foreign-agent-v1",
    versions: [{ id: "foreign-agent-v1", version: 1, config: { instructions: "Existing evaluated agent", metadata: { evalProfileId: "different-profile" } } }],
  });
  const before = structuredClone(client.agentsMap.get("foreign-agent"));

  const preflight = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  assert.equal(preflight.ok, true, preflight.blockers.join("; "));
  assert.match(preflight.warnings.join(" "), /not owned by this installation|will not be modified/i);

  const installed = await installProfile({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  assert.notEqual(installed.installation.deployedAgentName, "Support Agent");
  assert.match(installed.installation.deployedAgentName, /^Support Agent \[spectra [a-f0-9]{8}\]$/);
  assert.notEqual(installed.installation.agentId, "foreign-agent");
  assert.deepEqual(client.agentsMap.get("foreign-agent"), before, "existing evaluated agent is untouched");
});

test("global web search setup is blocked unless already configured and never mutated during install", async () => {
  const { store, view, client } = await setup({ webSearch: false });
  await publishRevision(store, PROFILE_ID, 1, baseDraft({ webSearchProvider: "tavily", builtinTools: ["web_search"] }));

  const preflight = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  assert.equal(preflight.ok, false);
  const requirement = preflight.requirements.find((entry) => entry.requirementId === "global:web_search");
  assert.equal(requirement?.status, "unsupported");
  assert.match(requirement?.detail ?? "", /configure it on the server/i);
  assert.equal(client.calls.includes("saveWebSearch"), false);

  await assert.rejects(
    () => installProfile({
      view,
      profileId: PROFILE_ID,
      revision: 1,
      connectionId: CONNECTION_ID,
      client: client as unknown as AgentServerClient,
      selections: { "toolRef:ticket_lookup": "dest-ticket" },
      skippedToolConfigIds: ["tool-config-docs"],
      idempotencyKey: "websearch-blocked",
    }),
    (error: unknown) => error instanceof ProfileInstallationError && error.code === "INSTALLATION_PREFLIGHT_FAILED",
  );
  assert.equal(client.agentsMap.size, 0);
  assert.equal(client.calls.includes("saveWebSearch"), false);
});

test("portable catalogue selections resolve to builtins and MCP integration refs and block missing configuration", async () => {
  const { store, view, client } = await setup();
  const draft = {
    name: "Catalogue Agent",
    runtimeKind: "nexus",
    instructions: "Use catalogue tools.",
    model: { provider: "openai", model: "gpt-4.1-mini" },
    toolCatalogueIds: ["builtin:current_time", "integration:linear"],
  };
  await publishRevision(store, PROFILE_ID, 1, draft);

  const projected = await view.getAgentProfile(PROFILE_ID, 1);
  assert.deepEqual(projected?.agent.builtinTools, ["current_time"]);
  assert.deepEqual(projected?.agent.mcpCatalogueIds, ["linear"]);

  const missing = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(missing.ok, false);
  const missingRequirement = missing.requirements.find((entry) => entry.requirementId === "mcpCatalogue:linear");
  assert.equal(missingRequirement?.label, "Linear");
  assert.equal(missingRequirement?.status, "connect");
  assert.match(missingRequirement?.detail ?? "", /not connected/i);
  assert.match(missing.blockers.join(" "), /mcpCatalogue:linear/);
  assert.equal(client.agentsMap.size, 0);

  client.mcpRows = [{ id: "mcp-linear", name: "Linear", status: "connected", catalogue_id: "linear" }];
  client.toolsValue.push({
    id: "dest-linear",
    name: "linear_tool",
    kind: "mcp",
    schema: { type: "object", properties: {} },
    config: { mcp: { connectionId: "mcp-linear" } },
  });
  const ready = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(ready.ok, true, ready.blockers.join("; "));
  const readyRequirement = ready.requirements.find((entry) => entry.requirementId === "mcpCatalogue:linear");
  assert.equal(readyRequirement?.status, "ready");
  assert.equal(readyRequirement?.selected?.destinationToolId, "dest-linear");

  const installed = await installProfile({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    idempotencyKey: "catalogue-install",
  });
  assert.equal(installed.installation.status, "installed");
  const deployedConfig = client.agentsMap.get(installed.installation.agentId)!.versions[0]!.config as Record<string, unknown>;
  assert.deepEqual(deployedConfig.builtinTools, ["current_time"]);
  assert.deepEqual(deployedConfig.toolIds, ["dest-linear"]);
});

test("unknown portable catalogue selections produce an explicit installation blocker", async () => {
  const { store, view, client } = await setup();
  await publishRevision(store, PROFILE_ID, 1, {
    name: "Unknown catalogue Agent",
    runtimeKind: "nexus",
    instructions: "Use an unknown tool.",
    model: { provider: "openai", model: "gpt-4.1-mini" },
    toolCatalogueIds: ["builtin:not_a_real_tool"],
  });
  const preflight = await preflightProfileInstallation({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(preflight.ok, false);
  const requirement = preflight.requirements.find((entry) => entry.requirementId === "toolCatalogue:builtin:not_a_real_tool");
  assert.equal(requirement?.status, "unsupported");
  assert.match(requirement?.detail ?? "", /not available in this Spectra catalogue version/i);
  assert.match(preflight.blockers.join(" "), /toolCatalogue:builtin:not_a_real_tool/);
  assert.equal(client.agentsMap.size, 0);
});

test("upgrade and rebind require fresh approval for changed permissions and mutate only the installation-owned agent", async () => {
  const { store, view, client } = await setup();
  await publishRevision(store, PROFILE_ID, 1, baseDraft());
  const installed = await installProfile({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket" },
    skippedToolConfigIds: ["tool-config-docs"],
  });
  const originalAgentId = installed.installation.agentId;

  // Revision 2 adds documentation search as a required tool ref; existing revision/checksum stay immutable.
  const revision2Checksum = await publishRevision(store, PROFILE_ID, 2, baseDraft({ toolRefs: ["ticket_lookup", "documentation_search"] }));
  const upgrade = await previewProfileInstallationUpgrade({
    view,
    installationId: installed.installation.id,
    revision: 2,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:documentation_search": "dest-docs" },
  });
  assert.equal(upgrade.ok, true, upgrade.blockers.join("; "));
  assert.equal(upgrade.requiresApproval, true);
  assert.equal(upgrade.addedPermissions.length, 1);
  assert.equal(upgrade.addedPermissions[0]?.requirementId, "toolRef:documentation_search");
  assert.equal(upgrade.permissionChanges.find((change) => change.requirementId === "toolRef:ticket_lookup")?.change, "unchanged");
  assert.equal(upgrade.permissionChanges.find((change) => change.requirementId === "toolRef:documentation_search")?.change, "added");

  await assert.rejects(
    () => applyProfileInstallationUpgrade({
      view,
      installationId: installed.installation.id,
      revision: 2,
      client: client as unknown as AgentServerClient,
      selections: { "toolRef:documentation_search": "dest-docs" },
    }),
    (error: unknown) => error instanceof ProfileInstallationError && error.code === "INSTALLATION_APPROVAL_REQUIRED",
  );
  assert.equal(client.agentsMap.get(originalAgentId)?.version, 1, "unapproved upgrade did not deploy");

  const applied = await applyProfileInstallationUpgrade({
    view,
    installationId: installed.installation.id,
    revision: 2,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:documentation_search": "dest-docs" },
    approvedPermissions: upgrade.addedPermissions.map((permission) => permission.id),
    idempotencyKey: "upgrade-key-1",
  });
  assert.equal(applied.installation.id, installed.installation.id);
  assert.equal(applied.installation.profileRevision, 2);
  assert.equal(applied.installation.contentHash, revision2Checksum);
  assert.equal(applied.installation.agentId, originalAgentId, "upgrade updates the same installation-owned agent");
  assert.equal(applied.deployment.agentId, originalAgentId);
  assert.equal(client.agentsMap.size, 1);
  assert.equal(client.agentsMap.get(originalAgentId)?.version, 2);
  assert.equal((await store.getWorkflow(WORKSPACE, "profile_revisions", `${PROFILE_ID}:1`))?.data.checksum, "checksum-r1");

  // The destination account must actually exist before it can be selected.
  client.toolsValue.push(secondTicketTool());
  // Rebind changes a verified destination tool for the same revision and also requires fresh approval.
  const rebindPreview = await previewProfileInstallationRebind({
    view,
    installationId: installed.installation.id,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket-alt" },
  });
  assert.equal(rebindPreview.ok, true, rebindPreview.blockers.join("; "));
  assert.equal(rebindPreview.requiresApproval, true);
  assert.equal(rebindPreview.permissionChanges.find((change) => change.requirementId === "toolRef:ticket_lookup")?.change, "changed");
  const rebound = await applyProfileInstallationRebind({
    view,
    installationId: installed.installation.id,
    client: client as unknown as AgentServerClient,
    selections: { "toolRef:ticket_lookup": "dest-ticket-alt" },
    approvedPermissions: rebindPreview.addedPermissions.map((permission) => permission.id),
  });
  assert.equal(rebound.installation.agentId, originalAgentId);
  assert.equal(rebound.deployment.agentId, originalAgentId);
  const rebindPermissions = (await getProfileInstallation(view, installed.installation.id))?.permissions ?? [];
  assert.equal(
    rebindPermissions.find((permission) => permission.requirementId === "toolRef:ticket_lookup")?.destinationToolId,
    "dest-ticket-alt",
  );

  // Ownership guard: changing metadata on the destination agent blocks further changes.
  const owned = client.agentsMap.get(originalAgentId)!;
  owned.versions[owned.versions.length - 1]!.config = {
    ...owned.versions[owned.versions.length - 1]!.config,
    metadata: { evalProfileId: PROFILE_ID, evalProfileHash: revision2Checksum, spectraInstallationId: "different-installation" },
  };
  const blocked = await previewProfileInstallationUpgrade({
    view,
    installationId: installed.installation.id,
    revision: 2,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.blockers.join(" "), /different Spectra installation|refusing to modify/i);
});

test("ephemeral destination identity uses lease and owned resources; persistent identity is stable across leases", () => {
  const lease = (overrides: Partial<EnvironmentLeaseRecord> = {}): EnvironmentLeaseRecord => ({
    schemaVersion: "1.0",
    id: "lease-1",
    workspaceId: WORKSPACE,
    environmentId: "env-1",
    environmentRevision: 1,
    lifecycle: "ephemeral",
    executionId: "exec-1",
    jobId: "job-1",
    arm: "single",
    attempt: 1,
    leaseEpoch: 1,
    owner: "worker",
    scopeId: "scope-1",
    provider: "podman",
    phase: "ready",
    acquiredAt: NOW,
    heartbeatAt: NOW,
    expiresAt: NOW,
    resources: [{
      id: "resource-1",
      kind: "container",
      provider: "podman",
      resourceId: "container-a",
      scopeId: "scope-1",
      owned: true,
      createdAt: NOW,
      cleanupStatus: "pending",
    }],
    cleanupStatus: "pending",
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  });

  const ephemeralA = ephemeralDestinationId(lease(), "http://127.0.0.1:4100", "eval-tenant");
  const ephemeralRepeat = ephemeralDestinationId(lease(), "http://127.0.0.1:4100", "eval-tenant");
  assert.equal(ephemeralA, ephemeralRepeat);
  assert.match(ephemeralA, /^ephemeral:lease-1:/);
  const replacedResource = ephemeralDestinationId(lease({
    resources: [{
      id: "resource-2",
      kind: "container",
      provider: "podman",
      resourceId: "container-b",
      scopeId: "scope-1",
      owned: true,
      createdAt: NOW,
      cleanupStatus: "pending",
    }],
  }), "http://127.0.0.1:4100", "eval-tenant");
  assert.notEqual(ephemeralA, replacedResource, "replacement host gets a new destination identity");
  assert.notEqual(ephemeralA, ephemeralDestinationId(lease({ id: "lease-2" }), "http://127.0.0.1:4100", "eval-tenant"));
  assert.ok(!ephemeralA.includes(":" + "persistent"));

  const persistentA = persistentDestinationId("persistent-nexus", "http://127.0.0.1:5000", "tenant-a");
  const persistentB = persistentDestinationId("persistent-nexus", "http://127.0.0.1:5000", "tenant-a");
  assert.equal(persistentA, persistentB, "persistent identity stays stable across lease records and resets");
  assert.match(persistentA, /^persistent:persistent-nexus:/);
  assert.notEqual(persistentA, persistentDestinationId("persistent-nexus", "http://127.0.0.1:5001", "tenant-a"));
  assert.notEqual(persistentA, persistentDestinationId("persistent-nexus", "http://127.0.0.1:5000", "tenant-b"));
  assert.notEqual(persistentA, ephemeralA);
});

test("selected destination tool with needs_auth, revoked, or disabled status blocks preflight instead of ready", async () => {
  for (const [label, override, expectedStatus] of [
    ["needs_auth", { status: "needs_auth" }, "reconnect"],
    ["revoked", { status: "revoked" }, "reconnect"],
    ["disabled", { enabled: false }, "unsupported"],
  ] as const) {
    const { store, view, client } = await setup({
      tools: [{ ...ticketTool("dest-ticket"), ...override }],
    });
    await publishRevision(store, PROFILE_ID, 1, baseDraft());
    const preflight = await preflightProfileInstallation({
      view,
      profileId: PROFILE_ID,
      revision: 1,
      connectionId: CONNECTION_ID,
      client: client as unknown as AgentServerClient,
      selections: { "toolRef:ticket_lookup": "dest-ticket" },
      skippedToolConfigIds: ["tool-config-docs"],
    });
    assert.equal(preflight.ok, false, `${label} tool must block preflight`);
    const requirement = preflight.requirements.find((entry) => entry.requirementId === "toolRef:ticket_lookup");
    assert.equal(requirement?.status, expectedStatus, `${label} tool status`);
    assert.equal(requirement?.selected?.destinationToolId, "dest-ticket");
  }
});

test("destination tool schema drift on an existing installation blocks rebind preview until explicitly selected", async () => {
  const { store, view, client } = await setup({
    tools: [ticketTool(), docsTool()],
  });
  await publishRevision(store, PROFILE_ID, 1, baseDraft());
  const installed = await installProfile({
    view,
    profileId: PROFILE_ID,
    revision: 1,
    connectionId: CONNECTION_ID,
    client: client as unknown as AgentServerClient,
    selections: {
      "toolRef:ticket_lookup": "dest-ticket",
      "toolConfig:tool-config-docs": "dest-docs",
    },
  });
  assert.equal(installed.installation.bindings.length, 1);

  // Change destination schema in place without republishing the profile.
  const mutatedDocs = client.toolsValue.find((tool) => tool.id === "dest-docs")!;
  mutatedDocs.schema = {
    type: "object",
    properties: { query: { type: "string" }, scope: { type: "string" } },
    required: ["query"],
  };

  const rebindPreview = await previewProfileInstallationRebind({
    view,
    installationId: installed.installation.id,
    client: client as unknown as AgentServerClient,
  });
  assert.equal(rebindPreview.ok, false, "schema drift must block unchanged rebind preview");
  const docsReq = rebindPreview.requirements.find((entry) => entry.requirementId === "toolConfig:tool-config-docs");
  assert.equal(docsReq?.status, "choose_account");
  assert.match(docsReq?.detail ?? "", /schema|fingerprint/i);
  assert.equal((await store.getWorkflow(WORKSPACE, "profile_revisions", `${PROFILE_ID}:1`))?.data.checksum, "checksum-r1");
});
