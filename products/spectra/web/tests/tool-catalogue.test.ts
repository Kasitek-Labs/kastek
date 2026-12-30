import test from "node:test";
import assert from "node:assert/strict";
import {
  groupToolCatalogueEntries,
  supportedToolCatalogueEntries,
  toolCatalogueRequirementSummary,
} from "../src/lib/profile-create";
import { createManagedWorkflowClient, normalizeToolCatalogue } from "../src/lib/workflow";

const rawCatalogue = {
  version: "catalogue-v1",
  tools: [
    {
      id: "builtin:web_search",
      name: "Web search",
      description: "Search the public web",
      kind: "builtin",
      installation: { runtime: "agent-server", mapping: "builtinTools" },
      inputSchema: { type: "object" },
    },
    {
      id: "integration:linear",
      name: "Linear",
      description: "Search and manage Linear issues",
      kind: "integration",
      icon: "L",
      installation: { runtime: "agent-server", mapping: "mcpCatalogueIds" },
      configurationFields: [{ name: "connection", label: "Linear connection", required: true, type: "mcp_connection" }],
      credentialSlots: [{ name: "oauth", label: "Linear authorization", required: true }],
    },
    {
      id: "integration:unsupported",
      name: "Unsupported",
      description: "Not installable yet",
      kind: "integration",
      installation: { runtime: "agno", mapping: "other" },
    },
    { id: "integration:linear", name: "Duplicate" },
    { id: "", name: "Missing id", kind: "builtin", installation: { runtime: "agent-server", mapping: "builtinTools" } },
    { id: "integration:missing-installation", name: "Missing installation", kind: "integration" },
  ],
};

test("tool catalogue normalizer keeps valid catalogue entries and their install metadata", () => {
  const catalogue = normalizeToolCatalogue(rawCatalogue);
  assert.equal(catalogue.version, "catalogue-v1");
  assert.deepEqual(catalogue.tools.map((tool) => tool.id), [
    "builtin:web_search",
    "integration:linear",
    "integration:unsupported",
  ]);
  assert.deepEqual(catalogue.tools[0], {
    id: "builtin:web_search",
    name: "Web search",
    description: "Search the public web",
    kind: "builtin",
    installation: { runtime: "agent-server", mapping: "builtinTools" },
    inputSchema: { type: "object" },
  });
  assert.deepEqual(catalogue.tools[1], {
    id: "integration:linear",
    name: "Linear",
    description: "Search and manage Linear issues",
    kind: "integration",
    icon: "L",
    installation: { runtime: "agent-server", mapping: "mcpCatalogueIds" },
    configurationFields: [{ name: "connection", label: "Linear connection", required: true, type: "mcp_connection" }],
    credentialSlots: [{ name: "oauth", label: "Linear authorization", required: true }],
  });
});

test("tool catalogue helpers expose only supported mappings, group kinds and requirement summaries", () => {
  const catalogue = normalizeToolCatalogue(rawCatalogue);
  const supported = supportedToolCatalogueEntries(catalogue.tools);
  assert.deepEqual(supported.map((tool) => tool.id), ["builtin:web_search", "integration:linear"]);

  const grouped = groupToolCatalogueEntries(supported);
  assert.deepEqual(grouped.builtins.map((tool) => tool.id), ["builtin:web_search"]);
  assert.deepEqual(grouped.integrations.map((tool) => tool.id), ["integration:linear"]);

  assert.equal(toolCatalogueRequirementSummary(supported[0]!), "");
  assert.equal(toolCatalogueRequirementSummary(supported[1]!), "Requires Linear connection · Linear authorization");
});

test("managed workflow client requests the workspace tool catalogue", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return new Response(JSON.stringify(rawCatalogue), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const catalogue = await createManagedWorkflowClient("ws-1").toolCatalogue();
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "/api/workspaces/ws-1/tool-catalogue");
    assert.equal(calls[0]!.init.credentials, "include");
    assert.equal(catalogue.version, "catalogue-v1");
    assert.equal(catalogue.tools.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
