import test from "node:test";
import assert from "node:assert/strict";
import { as, createTestApp, session } from "./helpers.js";
import { toolCatalogue } from "../src/tool-catalogue.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

test("tool catalogue exposes real builtin and MCP integration definitions with working Agent Server mappings", async () => {
  const { app } = await createTestApp();
  try {
    const { base, headers } = await workspaceBase(app, "tool-catalogue@example.com");
    const first = await app.inject({ method: "GET", url: `${base}/tool-catalogue`, headers });
    assert.equal(first.statusCode, 200, first.body);
    const body = first.json();
    assert.equal(typeof body.version, "string");
    assert.ok(body.version.length > 0);
    assert.ok(Array.isArray(body.tools));

    const ids = body.tools.map((tool: any) => tool.id);
    assert.equal(new Set(ids).size, ids.length, "catalogue IDs are unique and stable");

    const builtins = body.tools.filter((tool: any) => tool.kind === "builtin");
    assert.deepEqual(
      builtins.map((tool: any) => tool.id),
      [
        "builtin:web_search",
        "builtin:web_fetch",
        "builtin:system_health",
        "builtin:current_time",
        "builtin:calculate",
        "builtin:json_extract",
      ],
    );
    for (const tool of builtins) {
      assert.equal(tool.installation.runtime, "agent-server");
      assert.equal(tool.installation.mapping, "builtinTools");
      assert.equal(typeof tool.inputSchema, "object");
      assert.equal(tool.configurationFields, undefined);
      assert.equal(tool.credentialSlots, undefined);
    }

    const integrations = body.tools.filter((tool: any) => tool.kind === "integration");
    assert.equal(integrations.length, 24);
    assert.ok(integrations.some((tool: any) => tool.id === "integration:linear"));
    assert.ok(integrations.some((tool: any) => tool.id === "integration:github"));
    for (const tool of integrations) {
      assert.equal(tool.installation.runtime, "agent-server");
      assert.equal(tool.installation.mapping, "mcpCatalogueIds");
      assert.ok(tool.description.length > 0);
      assert.equal(tool.description.includes("discovered on the destination Agent Server"), false);
      assert.equal(tool.inputSchema, undefined);
      assert.equal(tool.outputSchema, undefined);
      assert.equal(tool.configurationFields[0].name, "connection");
      assert.equal(tool.configurationFields[0].required, true);
      assert.equal(tool.credentialSlots?.[0]?.name, "oauth");
    }

    assert.equal(JSON.stringify(body).includes("apiKey"), false);
    assert.equal(JSON.stringify(body).includes("access_token"), false);

    const second = await app.inject({ method: "GET", url: `${base}/tool-catalogue`, headers });
    assert.equal(second.statusCode, 200);
    assert.equal(second.json().version, body.version);
    assert.deepEqual(second.json().tools, body.tools);

    const direct = toolCatalogue();
    assert.equal(direct.version, body.version);
    assert.deepEqual(direct.tools, body.tools);
  } finally {
    await app.close();
  }
});

test("profile drafts persist portable catalogue selections without resource readiness and keep legacy tool fields", async () => {
  const { app } = await createTestApp();
  try {
    const { base, headers } = await workspaceBase(app, "tool-catalogue-profile@example.com");
    const draft = {
      name: "Catalogue profile",
      instructions: "Use the selected tools.",
      model: { provider: "openai", model: "gpt-4.1-mini" },
      toolCatalogueIds: ["builtin:current_time", "integration:linear"],
      toolConfigIds: ["tc-legacy"],
      toolRefs: ["legacy_tool_ref"],
      builtinTools: ["calculate"],
      toolBindings: [],
    };
    const created = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: { id: "catalogue-profile", draft },
    });
    assert.equal(created.statusCode, 201, created.body);
    assert.deepEqual(created.json().profile.draft.toolCatalogueIds, draft.toolCatalogueIds);
    assert.deepEqual(created.json().profile.draft.toolConfigIds, draft.toolConfigIds);
    assert.deepEqual(created.json().profile.draft.toolRefs, draft.toolRefs);
    assert.deepEqual(created.json().profile.draft.builtinTools, draft.builtinTools);

    const saved = await app.inject({
      method: "PUT",
      url: `${base}/profiles/catalogue-profile`,
      headers,
      payload: { draft: { ...draft, toolCatalogueIds: ["builtin:web_fetch", "integration:github"] } },
    });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.deepEqual(saved.json().profile.draft.toolCatalogueIds, ["builtin:web_fetch", "integration:github"]);

    const published = await app.inject({
      method: "POST",
      url: `${base}/profiles/catalogue-profile/publish`,
      headers,
      payload: {},
    });
    assert.equal(published.statusCode, 201, published.body);
    assert.deepEqual(published.json().revision.draft.toolCatalogueIds, ["builtin:web_fetch", "integration:github"]);

    const exported = await app.inject({ method: "GET", url: `${base}/profiles/catalogue-profile/export`, headers });
    assert.equal(exported.statusCode, 200, exported.body);
    assert.deepEqual(exported.json().profile.draft.toolCatalogueIds, ["builtin:web_fetch", "integration:github"]);

    for (const [label, toolCatalogueIds, pattern] of [
      ["not an array", "builtin:web_search", /toolCatalogueIds must be an array/i],
      ["empty entry", [""], /toolCatalogueIds must contain non-empty strings/i],
    ] as const) {
      const invalid = await app.inject({
        method: "POST",
        url: `${base}/profiles`,
        headers,
        payload: { id: `invalid-${Math.random().toString(16).slice(2)}`, draft: { ...draft, toolCatalogueIds } },
      });
      assert.equal(invalid.statusCode, 400, `${label}: ${invalid.body}`);
      assert.match(invalid.json().error.message, pattern, label);
    }
  } finally {
    await app.close();
  }
});
