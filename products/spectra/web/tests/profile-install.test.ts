import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  buildManageOnServerUrl,
  buildRunEvaluationHref,
  buildServerSetupUrl,
  canInstallProfileRevision,
  clearInstallDraft,
  connectionAgentRecord,
  createInstallIdempotencyKey,
  destinationOptionLabel,
  effectiveRequirementStatus,
  emptyInstallDraft,
  installBlockers,
  installDraftStorageKey,
  installReady,
  installRequestSelections,
  loadInstallDraft,
  normalizeConnectionAgentSummary,
  normalizeConnectionAgentsResponse,
  normalizeInstallDestinations,
  normalizeInstallPreview,
  normalizeProfileInstallation,
  normalizeProfileInstallations,
  permissionApprovalIds,
  requirementAccountLabel,
  safeAppUrl,
  safeExternalUrl,
  saveInstallDraft,
  selectInstallDestination,
  setInstallSelection,
  setInstallSkipped,
  supportedInstallationActions,
} from "../src/lib/profile-install";
import {
  WorkflowUnsupportedError,
  createDirectWorkflowClient,
  createManagedWorkflowClient,
  isUnsupportedError,
} from "../src/lib/workflow";
import type { DirectConnection } from "../src/lib/types";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function recordFetch(
  handler: (url: string, init: RequestInit) => Response,
  calls: Array<{ url: string; init: RequestInit }>,
): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

const previewFixture = {
  preview: {
    ok: false,
    profileId: "support",
    revision: 2,
    contentHash: "hash-2",
    connectionId: "conn-1",
    destination: {
      connectionId: "conn-1",
      label: "Support server",
      baseUrl: "https://agents.example.com",
      tenantId: "tenant-1",
      status: "ready",
      capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
    },
    requirements: [
      {
        requirementId: "tool-lookup",
        kind: "tool",
        label: "Ticket lookup",
        toolName: "lookup_ticket",
        required: true,
        status: "choose_account",
        options: [
          { destinationToolId: "dest-lookup-1", label: "Lookup", accountId: "mcp-1", accountLabel: "Support account", status: "ready", risk: "read" },
          { destinationToolId: "dest-lookup-2", label: "Lookup", accountId: "mcp-2", accountLabel: "Billing account", status: "ready" },
        ],
        action: { kind: "choose_account", label: "Choose account" },
      },
      {
        requirementId: "tool-search",
        kind: "tool",
        label: "Docs search",
        required: false,
        status: "connect",
        options: [
          { destinationToolId: "dest-search", label: "Search", accountId: "mcp-3", accountLabel: "Docs", status: "connect" },
        ],
        action: {
          kind: "connect",
          label: "Connect",
          url: "https://agents.example.com/oauth/start",
          mcpConnectionId: "mcp-3",
          note: "Authorize docs",
        },
      },
      {
        requirementId: "tool-ready",
        kind: "tool",
        label: "Status",
        required: true,
        status: "ready",
        selected: { destinationToolId: "dest-ready", label: "Status", accountId: "mcp-1", accountLabel: "Support account" },
        options: [
          { destinationToolId: "dest-ready", label: "Status", accountId: "mcp-1", accountLabel: "Support account" },
        ],
      },
    ],
    blockers: ["Ticket lookup: choose account"],
    warnings: ["Docs search is optional"],
    checks: [{ name: "server", ok: true, detail: "reachable" }],
    skippedToolConfigIds: [],
    provisioning: true,
  },
};

test("destination and preview normalizers keep only sanitized contract fields", () => {
  const destinations = normalizeInstallDestinations({
    destinations: [
      {
        connectionId: "conn-1",
        label: "Support server",
        baseUrl: "https://agents.example.com",
        tenantId: "tenant-1",
        principalId: "acct-1",
        role: "admin",
        serverVersion: "0.4.0",
        status: "reconnect",
        health: { ok: false, checkedAt: "2026-12-28T00:00:00.000Z", message: "authorization expired" },
        capabilities: { upgrade: true, rebind: false, uninstall: false, manageOnServer: true },
        apiKey: "must-not-leak",
      },
    ],
  });
  assert.equal(destinations.length, 1);
  const destination = destinations[0]!;
  assert.equal(destination.status, "reconnect");
  assert.equal(destination.capabilities.upgrade, true);
  assert.equal(destination.capabilities.uninstall, false);
  assert.equal(destination.health?.message, "authorization expired");
  assert.equal("apiKey" in destination, false);
  assert.equal(destinationOptionLabel(destination), "Support server · tenant-1");
  assert.equal(buildServerSetupUrl(destination), "https://agents.example.com/app/connections");

  assert.equal(safeExternalUrl("javascript:alert(1)"), undefined);
  assert.equal(safeExternalUrl("data:text/html,hi"), undefined);
  assert.equal(safeExternalUrl("https://user:pass@agents.example.com"), undefined);
  assert.equal(safeAppUrl("//evil.example/path"), undefined);
  assert.equal(safeAppUrl("/plans?newFromProfile=support"), "/plans?newFromProfile=support");

  const mappedStatuses = normalizeInstallDestinations({
    destinations: [
      { connectionId: "a", label: "A", status: "needs_setup", capabilities: {} },
      { connectionId: "b", label: "B", status: "unauthorized", capabilities: {} },
      { connectionId: "c", label: "C", status: "unavailable", capabilities: {} },
    ],
  });
  assert.deepEqual(mappedStatuses.map((entry) => entry.status), ["connect", "insufficient_permission", "unknown"]);
  assert.equal(mappedStatuses[0]?.status, "connect");

  const preview = normalizeInstallPreview(previewFixture);
  assert.equal(preview.provisioning, false);
  assert.equal(preview.ok, false);
  assert.equal(preview.connectionId, "conn-1");
  assert.equal(preview.checks[0]?.message, "reachable");
  assert.deepEqual(preview.requirements.map((entry) => entry.id), ["tool-lookup", "tool-search", "tool-ready"]);
  const [lookup, search, ready] = preview.requirements;
  assert.equal(lookup?.status, "choose_account");
  assert.equal(lookup?.options.length, 2);
  assert.equal(lookup?.options[1]?.accountLabel, "Billing account");
  assert.equal(lookup?.action?.label, "Choose account");
  assert.equal(search?.required, false);
  assert.equal(search?.action?.url, "https://agents.example.com/oauth/start");
  assert.equal(search?.action?.mcpConnectionId, "mcp-3");
  assert.equal(search?.action?.note, "Authorize docs");
  assert.equal(ready?.selectedToolId, "dest-ready");
  assert.equal(ready?.selectedAccount?.label, "Support account");
  assert.equal(requirementAccountLabel(lookup!, emptyInstallDraft("conn-1")), "");
  assert.equal(requirementAccountLabel(ready!, emptyInstallDraft("conn-1")), "Support account");

  const upgrade = normalizeInstallPreview({
    preview: {
      ok: true,
      profileId: "support",
      revision: 3,
      connectionId: "conn-1",
      installationId: "inst-1",
      change: "upgrade",
      requirements: [],
      blockers: [],
      warnings: [],
      checks: [],
      skippedToolConfigIds: ["tool-search"],
      addedPermissions: [
        { requirementId: "tool-search", destinationToolId: "dest-search-new", label: "Docs search", accountId: "mcp-9", accountLabel: "Docs account" },
      ],
      permissionChanges: [
        {
          requirementId: "tool-search",
          label: "Docs search",
          from: { destinationToolId: "dest-search", label: "Search", accountLabel: "Old docs" },
          to: { destinationToolId: "dest-search-new", label: "Search", accountLabel: "New docs" },
        },
      ],
    },
  });
  assert.equal(upgrade.change, "upgrade");
  assert.equal(upgrade.installationId, "inst-1");
  assert.deepEqual(upgrade.skippedToolConfigIds, ["tool-search"]);
  assert.equal(upgrade.addedPermissions[0]?.accountLabel, "Docs account");
  assert.equal(permissionApprovalIds(upgrade)[0], "dest-search-new");
  assert.equal(upgrade.permissionChanges[0]?.from?.accountLabel, "Old docs");
  assert.equal(upgrade.permissionChanges[0]?.to?.destinationToolId, "dest-search-new");
});

test("selection and skip state blocks unresolved requirements and keeps skips explicit", () => {
  const preview = normalizeInstallPreview(previewFixture);
  const [lookup, search, ready] = preview.requirements;
  const draft = emptyInstallDraft("conn-1");
  assert.equal(effectiveRequirementStatus(lookup!, draft), "choose_account");
  assert.equal(effectiveRequirementStatus(search!, draft), "connect");
  assert.equal(effectiveRequirementStatus(ready!, draft), "ready");
  assert.equal(installReady(preview, draft, { profileId: "support", revision: 2 }), false);
  const blockers = installBlockers(preview, draft, { profileId: "support", revision: 2 });
  assert.ok(blockers.some((entry) => entry.includes("Ticket lookup")));
  assert.ok(blockers.some((entry) => entry.includes("Docs search")));

  const picked = setInstallSelection(draft, "tool-lookup", "dest-lookup-1");
  assert.equal(effectiveRequirementStatus(lookup!, picked), "pending");
  assert.equal(installReady(preview, picked, { profileId: "support", revision: 2 }), false);

  const skippedRequired = setInstallSkipped(picked, "tool-lookup", true);
  assert.notEqual(effectiveRequirementStatus(lookup!, skippedRequired), "skipped");
  assert.deepEqual(skippedRequired.skipped, ["tool-lookup"]);
  const requiredSelections = installRequestSelections(preview, skippedRequired);
  assert.equal(requiredSelections.skippedToolConfigIds.includes("tool-lookup"), false);

  const resolvedPreview = normalizeInstallPreview({
    preview: {
      ok: true,
      profileId: "support",
      revision: 2,
      contentHash: "hash-2",
      connectionId: "conn-1",
      destination: preview.destination,
      requirements: [
        { ...previewFixture.preview.requirements[0], status: "ready", selected: { destinationToolId: "dest-lookup-1", label: "Lookup", accountId: "mcp-1", accountLabel: "Support account" } },
        previewFixture.preview.requirements[1],
        previewFixture.preview.requirements[2],
      ],
      blockers: [],
      warnings: [],
      checks: [],
      skippedToolConfigIds: ["tool-search"],
      provisioning: false,
    },
  });
  const readyDraft = setInstallSkipped(picked, "tool-search", true);
  assert.equal(effectiveRequirementStatus(resolvedPreview.requirements[1]!, readyDraft), "skipped");
  assert.equal(installReady(resolvedPreview, readyDraft, { profileId: "support", revision: 2 }), true);
  const request = installRequestSelections(resolvedPreview, readyDraft);
  assert.deepEqual(request.selections, { "tool-lookup": "dest-lookup-1", "tool-ready": "dest-ready" });
  assert.deepEqual(request.skippedToolConfigIds, ["tool-search"]);

  const stale = installBlockers(resolvedPreview, { ...readyDraft, selections: { ...readyDraft.selections, "removed-tool": "dest-old" } }, { profileId: "support", revision: 2 });
  assert.ok(stale.some((entry) => entry.includes("requirements changed")));
  assert.ok(installBlockers(resolvedPreview, readyDraft, { profileId: "other", revision: 2 }).some((entry) => entry.includes("profile")));
  assert.ok(installBlockers(resolvedPreview, readyDraft, { profileId: "support", revision: 3 }).some((entry) => entry.includes("revision")));
  assert.ok(installBlockers(resolvedPreview, { ...readyDraft, connectionId: "conn-2" }, { profileId: "support", revision: 2 }).some((entry) => entry.includes("Refresh")));
});

test("installation drafts persist safe selections without approvals or secrets", () => {
  const storage = memoryStorage();
  const key = installDraftStorageKey("managed:ws-1", "support", 2);
  const draft = setInstallSkipped(
    setInstallSelection(emptyInstallDraft("conn-1"), "tool-lookup", "dest-lookup-1"),
    "tool-search",
    true,
  );
  const withApproval = { ...draft, approvedPermissions: ["dest-lookup-1"] };
  saveInstallDraft(storage, key, withApproval);
  const stored = storage.values.get(key);
  assert.ok(stored);
  assert.equal(stored.includes("approvedPermissions"), false);
  assert.equal(stored.includes("apiKey"), false);
  const loaded = loadInstallDraft(storage, key);
  assert.deepEqual(loaded, { connectionId: "conn-1", selections: { "tool-lookup": "dest-lookup-1" }, skipped: ["tool-search"] });
  assert.equal(loaded?.approvedPermissions, undefined);

  const switched = selectInstallDestination(draft, "conn-2");
  assert.deepEqual(switched, { connectionId: "conn-2", selections: {}, skipped: [], approvedPermissions: [] });
  assert.equal(selectInstallDestination(draft, "conn-1"), draft);

  const unskipped = setInstallSkipped(draft, "tool-search", false);
  assert.deepEqual(unskipped.skipped, []);
  assert.equal(effectiveRequirementStatus(normalizeInstallPreview(previewFixture).requirements[1]!, unskipped), "connect");

  storage.setItem(key, "{not-json");
  assert.equal(loadInstallDraft(storage, key), null);
  clearInstallDraft(storage, key);
  assert.equal(storage.values.has(key), false);
  assert.match(createInstallIdempotencyKey(), /[a-z0-9-]{8,}/i);
});

test("installation references expose supported lifecycle actions and safe result links only", () => {
  const installation = normalizeProfileInstallation({
    installation: {
      id: "inst-1",
      workspaceId: "ws-1",
      profileId: "support",
      profileRevision: 2,
      contentHash: "hash-2",
      connectionId: "conn-1",
      tenantId: "tenant-1",
      agentId: "agent-1",
      versionId: "version-1",
      version: 3,
      deploymentId: "deploy-1",
      status: "installed",
      bindings: [
        { requirementId: "tool-lookup", destinationToolId: "dest-lookup-1", label: "Lookup", accountId: "mcp-1", accountLabel: "Support account" },
      ],
      skippedToolConfigIds: ["tool-search"],
      capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
      references: {
        connectionId: "conn-1",
        baseUrl: "https://agents.example.com",
        tenantId: "tenant-1",
        agentId: "agent-1",
        versionId: "version-1",
        deploymentId: "deploy-1",
      },
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:05:00.000Z",
      apiKey: "must-not-leak",
    },
  });
  assert.equal(installation.agentId, "agent-1");
  assert.equal(installation.references.baseUrl, "https://agents.example.com/");
  assert.equal(installation.references.deploymentId, "deploy-1");
  assert.equal(installation.bindings[0]?.destinationToolId, "dest-lookup-1");
  assert.deepEqual(installation.skippedToolConfigIds, ["tool-search"]);
  assert.equal("apiKey" in installation, false);
  assert.deepEqual(supportedInstallationActions(installation), ["upgrade", "rebind"]);
  assert.equal(buildRunEvaluationHref("support", 2), "/plans?newFromProfile=support&profileRevision=2");
  assert.equal(
    buildRunEvaluationHref("support", 2, "/direct", installation),
    "/direct/plans?newFromProfile=support&profileRevision=2&installationId=inst-1",
  );
  assert.equal(buildManageOnServerUrl(installation, null), "https://agents.example.com/app/agents/agent-1");

  const hiddenManage = normalizeProfileInstallation({
    installation: { ...installation, capabilities: { ...installation.capabilities, manageOnServer: false } },
  });
  assert.equal(buildManageOnServerUrl(hiddenManage, null), undefined);
  const unsafeBase = normalizeProfileInstallation({
    installation: {
      ...installation,
      references: { ...installation.references, baseUrl: "javascript:alert(1)" },
    },
  });
  assert.equal(unsafeBase.references.baseUrl, undefined);
  assert.equal(buildManageOnServerUrl(unsafeBase, null), undefined);

  assert.deepEqual(normalizeProfileInstallations({ installations: [installation] }).map((entry) => entry.id), ["inst-1"]);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "managed", runtimeKind: "nexus", lifecycle: "published", revision: 2, canEdit: true }), true);
  assert.equal(canInstallProfileRevision({ profileInstall: false, mode: "managed", runtimeKind: "nexus", lifecycle: "published", revision: 2, canEdit: true }), false);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "direct", runtimeKind: "nexus", lifecycle: "published", revision: 2, canEdit: true }), false);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "managed", runtimeKind: "agno", lifecycle: "published", revision: 2, canEdit: true }), false);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "managed", runtimeKind: "nexus", lifecycle: "archived", revision: 2, canEdit: true }), false);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "managed", runtimeKind: "nexus", lifecycle: "published", revision: 0, canEdit: true }), false);
  assert.equal(canInstallProfileRevision({ profileInstall: true, mode: "managed", runtimeKind: "nexus", lifecycle: "published", revision: 2, canEdit: false }), false);
});

test("connection agent summaries are read-only, sanitized and distinguish unavailable tools from zero", () => {
  const view = normalizeConnectionAgentsResponse({
    connection: {
      connectionId: "conn-1",
      label: "Support server",
      baseUrl: "https://agents.example.com",
      tenantId: "tenant-1",
      status: "ready",
      capabilities: { upgrade: true, rebind: false, uninstall: false, manageOnServer: true, tools: true, mcp: true, oauth: true },
    },
    agents: [
      {
        id: "agent-1",
        name: "Support agent",
        description: "Replies",
        model: "openai/gpt-4.1-mini",
        latest_version: 3,
        latest_version_id: "ver-3",
        deployment_id: "dep-1",
        status: "active",
        toolsSummary: { count: 2, names: ["lookup_ticket", "search_docs"] },
        capabilities: { evaluate: true, manageOnServer: true, secretToken: "must-not-leak", rawConfig: { apiKey: "must-not-leak" } },
      },
      {
        id: "agent-2",
        name: "Empty agent",
        status: "draft",
        toolsSummary: { count: 0, names: [] },
        capabilities: { evaluate: false, manageOnServer: false },
      },
    ],
  });
  assert.equal(view.connection?.label, "Support server");
  assert.equal(view.connection?.capabilities.manageOnServer, true);
  assert.equal(view.connection?.capabilities.tools, true);
  assert.equal(view.connection?.capabilities.mcp, true);
  assert.equal(view.connection?.capabilities.oauth, true);
  const [support, empty] = view.agents;
  assert.equal(support?.latestVersion, 3);
  assert.equal(support?.latestVersionId, "ver-3");
  assert.equal(support?.deploymentId, "dep-1");
  assert.equal(support?.evaluate, true);
  assert.equal(support?.manageOnServer, true);
  assert.deepEqual(support?.toolsSummary, { count: 2, names: ["lookup_ticket", "search_docs"] });
  assert.equal(JSON.stringify(view).includes("must-not-leak"), false);
  assert.equal(empty?.evaluate, false);
  assert.equal(empty?.manageOnServer, false);
  assert.deepEqual(empty?.toolsSummary, { count: 0, names: [] });
  assert.equal(empty?.toolCount, 0);

  const legacy = connectionAgentRecord(support!);
  assert.equal(legacy.latest_version, 3);
  assert.equal(legacy.latestVersion, 3);
  assert.equal(legacy.latest_version_id, "ver-3");
  assert.equal("rawConfig" in legacy, false);
  assert.equal("secretToken" in legacy, false);

  const missingSummary = normalizeConnectionAgentsResponse({ agents: [{ id: "agent-3", name: "Unknown agent" }] });
  assert.equal(missingSummary.agents[0]?.toolCount, undefined);
  assert.equal(missingSummary.agents[0]?.toolsSummary, undefined);
  assert.deepEqual(missingSummary.agents[0]?.capabilities, {});

  const unavailableTools = normalizeConnectionAgentsResponse({
    agents: [{
      id: "agent-4",
      name: "Restricted agent",
      toolsSummary: { count: 0, names: [], available: false },
      capabilities: { readTools: false },
    }],
  });
  assert.equal(unavailableTools.agents[0]?.toolCount, undefined);
  assert.deepEqual(unavailableTools.agents[0]?.toolsSummary, { names: [], available: false });
  assert.equal(unavailableTools.agents[0]?.capabilities.readTools, false);

  const detail = normalizeConnectionAgentSummary({
    agent: { id: "agent-1", name: "Support agent", created_at: "2026-12-20T00:00:00.000Z" },
    versions: [{ id: "ver-3", version: 3, config: { apiKey: "must-not-leak" } }],
    deployments: [{ id: "dep-1", version_id: "ver-3" }],
    capabilities: { evaluate: true, manageOnServer: true },
    toolsSummary: { count: 1, names: ["lookup_ticket"] },
  });
  assert.equal(detail?.id, "agent-1");
  assert.equal(detail?.evaluate, true);
  assert.deepEqual(detail?.toolsSummary, { count: 1, names: ["lookup_ticket"] });
  assert.equal(JSON.stringify(detail).includes("must-not-leak"), false);
});

test("managed workflow client uses the agreed profile installation contract", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const destination = {
    connectionId: "conn-1",
    label: "Support server",
    baseUrl: "https://agents.example.com",
    tenantId: "tenant-1",
    status: "ready",
    capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
  };
  const installation = {
    id: "inst-1",
    workspaceId: "ws-123",
    profileId: "support",
    profileRevision: 2,
    contentHash: "hash-2",
    connectionId: "conn-1",
    tenantId: "tenant-1",
    agentId: "agent-1",
    versionId: "version-1",
    version: 3,
    deploymentId: "deploy-1",
    status: "installed",
    bindings: [{ requirementId: "tool-lookup", destinationToolId: "dest-lookup-1" }],
    skippedToolConfigIds: ["tool-search"],
    capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
    references: { connectionId: "conn-1", baseUrl: "https://agents.example.com", tenantId: "tenant-1", agentId: "agent-1", versionId: "version-1", deploymentId: "deploy-1" },
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:05:00.000Z",
  };
  globalThis.fetch = recordFetch((url, init) => {
    const method = init.method ?? "GET";
    if (url.endsWith("/profile-installations/destinations")) return jsonResponse({ destinations: [destination] });
    if (url.includes("/profiles/support/revisions/2/install-preview")) return jsonResponse({ preview: { ...previewFixture.preview } });
    if (url.endsWith("/profiles/support/installations") && method === "POST") return jsonResponse({ installation, replayed: true }, 201);
    if (url.includes("/profile-installations?") && method === "GET") return jsonResponse({ installations: [installation] });
    if (url.endsWith("/profile-installations/inst-1/upgrade-preview")) {
      return jsonResponse({
        preview: {
          ...previewFixture.preview,
          profileRevision: 3,
          installationId: "inst-1",
          change: "upgrade",
          addedPermissions: [{ requirementId: "tool-search", destinationToolId: "dest-search", label: "Docs search" }],
        },
      });
    }
    if (url.endsWith("/profile-installations/inst-1/rebind-preview")) {
      return jsonResponse({ preview: { ...previewFixture.preview, installationId: "inst-1", change: "rebind" } });
    }
    if (url.endsWith("/profile-installations/inst-1/upgrade")) return jsonResponse({ installation: { ...installation, profileRevision: 3 }, replayed: false });
    if (url.endsWith("/profile-installations/inst-1/rebind")) return jsonResponse({ installation, replayed: false });
    if (url.endsWith("/profile-installations/oauth/start")) {
      return jsonResponse({ status: "authorization_required", authorizationUrl: "https://agents.example.com/oauth/start" });
    }
    if (url.endsWith("/connections/conn-1/agents")) {
      return jsonResponse({
        connection: destination,
        agents: [
          {
            id: "agent-1",
            name: "Support agent",
            latest_version: 3,
            toolsSummary: { count: 1, names: ["lookup_ticket"] },
            capabilities: { evaluate: true, manageOnServer: true, apiKey: "must-not-leak" },
          },
        ],
      });
    }
    return jsonResponse({});
  }, calls);

  const client = createManagedWorkflowClient("ws-123");
  assert.equal(client.capabilities.profileInstall, true);

  const destinations = await client.profileInstallDestinations();
  assert.equal(destinations[0]?.connectionId, "conn-1");
  const destinationsCall = calls.at(-1)!;
  assert.equal(destinationsCall.url, "/api/workspaces/ws-123/profile-installations/destinations");
  assert.equal(destinationsCall.init.credentials, "include");

  const preview = await client.previewProfileInstall("support", 2, {
    connectionId: "conn-1",
    selections: { "tool-lookup": "dest-lookup-1" },
    skippedToolConfigIds: ["tool-search"],
  });
  assert.equal(preview.profileId, "support");
  const previewCall = calls.at(-1)!;
  assert.equal(previewCall.url, "/api/workspaces/ws-123/profiles/support/revisions/2/install-preview");
  assert.equal(previewCall.init.method, "POST");
  assert.deepEqual(JSON.parse(String(previewCall.init.body)), {
    connectionId: "conn-1",
    selections: { "tool-lookup": "dest-lookup-1" },
    skippedToolConfigIds: ["tool-search"],
  });

  const installed = await client.installProfile("support", {
    revision: 2,
    connectionId: "conn-1",
    selections: { "tool-lookup": "dest-lookup-1" },
    skippedToolConfigIds: ["tool-search"],
    idempotencyKey: "idem-1",
  });
  assert.equal(installed.replayed, true);
  assert.equal(installed.installation.agentId, "agent-1");
  const installCall = calls.at(-1)!;
  assert.equal(installCall.url, "/api/workspaces/ws-123/profiles/support/installations");
  assert.deepEqual(JSON.parse(String(installCall.init.body)), {
    revision: 2,
    connectionId: "conn-1",
    selections: { "tool-lookup": "dest-lookup-1" },
    skippedToolConfigIds: ["tool-search"],
    idempotencyKey: "idem-1",
  });

  const listed = await client.listProfileInstallations({ profileId: "support", connectionId: "conn-1", limit: 10 });
  assert.equal(listed[0]?.id, "inst-1");
  assert.equal(calls.at(-1)!.url, "/api/workspaces/ws-123/profile-installations?profileId=support&connectionId=conn-1&limit=10");

  const upgradePreview = await client.previewProfileInstallationUpgrade("inst-1", { revision: 3, selections: {}, skippedToolConfigIds: [] });
  assert.equal(upgradePreview.change, "upgrade");
  assert.equal(upgradePreview.addedPermissions[0]?.destinationToolId, "dest-search");
  assert.equal(calls.at(-1)!.url, "/api/workspaces/ws-123/profile-installations/inst-1/upgrade-preview");

  const rebindPreview = await client.previewProfileInstallationRebind("inst-1", { revision: 2, selections: {}, skippedToolConfigIds: ["tool-search"] });
  assert.equal(rebindPreview.change, "rebind");
  assert.equal(calls.at(-1)!.url, "/api/workspaces/ws-123/profile-installations/inst-1/rebind-preview");

  const upgraded = await client.upgradeProfileInstallation("inst-1", {
    revision: 3,
    selections: { "tool-search": "dest-search" },
    skippedToolConfigIds: [],
    approvedPermissions: ["dest-search"],
    idempotencyKey: "idem-2",
  });
  assert.equal(upgraded.installation.profileRevision, 3);
  const upgradeCall = calls.at(-1)!;
  assert.equal(upgradeCall.url, "/api/workspaces/ws-123/profile-installations/inst-1/upgrade");
  assert.deepEqual(JSON.parse(String(upgradeCall.init.body)), {
    revision: 3,
    selections: { "tool-search": "dest-search" },
    skippedToolConfigIds: [],
    approvedPermissions: ["dest-search"],
    idempotencyKey: "idem-2",
  });

  const rebound = await client.rebindProfileInstallation("inst-1", {
    revision: 2,
    selections: { "tool-lookup": "dest-lookup-2" },
    skippedToolConfigIds: ["tool-search"],
    approvedPermissions: [],
    idempotencyKey: "idem-3",
  });
  assert.equal(rebound.installation.id, "inst-1");
  assert.equal(calls.at(-1)!.url, "/api/workspaces/ws-123/profile-installations/inst-1/rebind");

  const oauth = await client.startProfileInstallOauth({ connectionId: "conn-1", mcpConnectionId: "mcp-3" });
  assert.equal(oauth.status, "authorization_required");
  const oauthCall = calls.at(-1)!;
  assert.equal(oauthCall.url, "/api/workspaces/ws-123/profile-installations/oauth/start");
  assert.deepEqual(JSON.parse(String(oauthCall.init.body)), { connectionId: "conn-1", mcpConnectionId: "mcp-3" });

  const summary = await client.connectionAgentsSummary("conn-1");
  assert.equal(summary.connection?.tenantId, "tenant-1");
  assert.equal(summary.agents[0]?.toolsSummary?.names[0], "lookup_ticket");
  assert.equal(JSON.stringify(summary).includes("must-not-leak"), false);
  const legacyAgents = await client.connectionAgents("conn-1");
  assert.equal(legacyAgents[0]?.latest_version, 3);
  assert.equal(JSON.stringify(legacyAgents).includes("must-not-leak"), false);
  assert.equal(calls.some((call) => call.init.method === "DELETE"), false);
});

const directConnection: DirectConnection = {
  id: "pair-profile-install",
  pairingId: "pair-profile-install",
  workspaceId: "11111111-1111-4111-8111-111111111111",
  name: "Local",
  baseUrl: "http://127.0.0.1:4320",
  apiVersion: "1.0",
  serverVersion: "0.2.0",
  workspaceName: "Local workspace",
  serverId: "esrv_profile_install",
  serverName: "Profile install fixture",
  serverKeyThumbprint: "profile-install-thumbprint",
  issuer: "http://127.0.0.1:3180",
  capabilities: ["profiles", "datasets", "regressionPlans"],
  permissions: ["read", "run", "write"],
  lastConnectedAt: "2026-12-20T00:00:00.000Z",
};

test("direct workflow client hides installation routes without contacting the server", async () => {
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return jsonResponse({});
  }) as typeof fetch;
  const client = createDirectWorkflowClient(directConnection, "tok");
  assert.equal(client.capabilities.profileInstall, false);
  const expectUnsupported = async (fn: () => Promise<unknown>) => {
    await assert.rejects(fn, (error: unknown) => {
      assert.equal(error instanceof WorkflowUnsupportedError, true);
      assert.equal(isUnsupportedError(error), true);
      return true;
    });
  };
  await expectUnsupported(() => client.profileInstallDestinations());
  await expectUnsupported(() => client.previewProfileInstall("support", 2, { connectionId: "conn-1" }));
  await expectUnsupported(() => client.installProfile("support", {
    revision: 2,
    connectionId: "conn-1",
    selections: {},
    skippedToolConfigIds: [],
    idempotencyKey: "idem-1",
  }));
  await expectUnsupported(() => client.listProfileInstallations({ profileId: "support" }));
  await expectUnsupported(() => client.previewProfileInstallationUpgrade("inst-1", { revision: 3 }));
  await expectUnsupported(() => client.previewProfileInstallationRebind("inst-1", {}));
  await expectUnsupported(() => client.upgradeProfileInstallation("inst-1", {
    revision: 3,
    selections: {},
    skippedToolConfigIds: [],
    approvedPermissions: [],
    idempotencyKey: "idem-2",
  }));
  await expectUnsupported(() => client.rebindProfileInstallation("inst-1", {
    selections: {},
    skippedToolConfigIds: [],
    idempotencyKey: "idem-3",
  }));
  await expectUnsupported(() => client.startProfileInstallOauth({ connectionId: "conn-1", mcpConnectionId: "mcp-3" }));
  assert.equal(fetchCalls, 0);
});
