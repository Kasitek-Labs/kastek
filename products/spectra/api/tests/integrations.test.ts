import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { as, createTestApp, session } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

test("tools, web search and MCP settings perform persisted encrypted operations", async () => {
  const seen: Array<{ method: string; path: string; auth?: string }> = [];
  const stub = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      seen.push({
        method: request.method ?? "GET",
        path: url.pathname,
        ...(typeof request.headers.authorization === "string" ? { auth: request.headers.authorization } : {}),
      });
      const send = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        response.writeHead(status, { "content-type": "application/json", ...headers });
        response.end(JSON.stringify(payload));
      };
      if (url.pathname === "/web/tavily/search") {
        if (request.headers.authorization !== "Bearer tvly-secret-9999" && request.headers.authorization !== "Bearer tvly-rotated-7777") {
          return send(401, { error: "bad key" });
        }
        return send(200, { results: [{ title: "Kasitek" }] });
      }
      if (url.pathname === "/mcp" || url.pathname === "/mcp-oauth") {
        if (url.pathname === "/mcp-oauth" && !request.headers.authorization) {
          return send(
            401,
            { error: "auth required" },
            {
              "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp-oauth", scope="mcp:read"`,
            },
          );
        }
        const body = JSON.parse(raw || "{}") as { id?: number; method?: string };
        if (body.method === "initialize") {
          return send(200, { jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2024-11-05" } }, { "mcp-session-id": "mcp-session-1" });
        }
        if (body.method === "tools/list") {
          return send(200, { jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "echo" }, { name: "search" }] } });
        }
        return send(202, {});
      }
      if (url.pathname === "/.well-known/oauth-protected-resource/mcp-oauth") {
        return send(200, { resource: `${origin}/mcp-oauth`, authorization_servers: [origin], scopes_supported: ["mcp:read"] });
      }
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return send(200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          scopes_supported: ["mcp:read"],
        });
      }
      if (url.pathname === "/register" && request.method === "POST") {
        return send(201, { client_id: "spectra-mcp-client" });
      }
      if (url.pathname === "/authorize") {
        return send(200, { ok: true });
      }
      if (url.pathname === "/token" && request.method === "POST") {
        return send(200, { access_token: "mcp-access-token", refresh_token: "mcp-refresh-token", token_type: "Bearer", expires_in: 3600 });
      }
      return send(404, { error: "not found" });
    });
  });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const address = stub.address();
  if (!address || typeof address === "string") throw new Error("stub did not bind");
  const origin = `http://127.0.0.1:${address.port}`;

  const { app } = await createTestApp(
    { SPECTRA_ALLOW_HTTP_TARGETS: "true", SPECTRA_ALLOW_PRIVATE_TARGETS: "true" },
    { lookupImpl: async (hostname: string) => [{ address: hostname === "localhost" ? "127.0.0.1" : hostname, family: 4 }] },
  );
  const { base, headers } = await workspaceBase(app, "integrations-owner@example.com");
  try {
    // Tools CRUD, encrypted credentials, masking and update semantics.
    const emptyTools = await app.inject({ method: "GET", url: `${base}/settings/tools`, headers });
    assert.equal(emptyTools.statusCode, 200);
    assert.equal(emptyTools.json().tools.length, 0);
    assert.equal(emptyTools.json().secretsConfigured, true);
    const createdTool = await app.inject({
      method: "POST",
      url: `${base}/settings/tools`,
      headers,
      payload: {
        name: "search_kb",
        kind: "http",
        description: "Knowledge lookup",
        url: "https://tools.example.test/search",
        inputSchema: { type: "object", properties: { query: { type: "string" } } },
        config: { authorization: "Bearer {{credentials.token}}" },
        credentials: { token: "tool-secret-1234" },
      },
    });
    assert.equal(createdTool.statusCode, 201);
    assert.equal(createdTool.json().tool.name, "search_kb");
    assert.equal(createdTool.json().tool.maskedCredentials.token, "••••1234");
    assert.equal(createdTool.json().tool.hasCredentials, true);
    assert.equal(JSON.stringify(createdTool.json()).includes("tool-secret-1234"), false);
    const toolId = createdTool.json().tool.id as string;
    const dupTool = await app.inject({ method: "POST", url: `${base}/settings/tools`, headers, payload: { name: "SEARCH_KB" } });
    assert.equal(dupTool.statusCode, 409);
    const badKind = await app.inject({ method: "POST", url: `${base}/settings/tools`, headers, payload: { name: "other", kind: "shell" } });
    assert.equal(badKind.statusCode, 400);
    const updatedTool = await app.inject({
      method: "PUT",
      url: `${base}/settings/tools/${toolId}`,
      headers,
      payload: { description: "Updated lookup", credentials: { token: "rotated-secret-5678", apiKey: "second-9012" } },
    });
    assert.equal(updatedTool.statusCode, 200);
    assert.equal(updatedTool.json().tool.maskedCredentials.token, "••••5678");
    assert.equal(updatedTool.json().tool.maskedCredentials.apiKey, "••••9012");
    assert.equal(updatedTool.json().tool.description, "Updated lookup");
    const removedCred = await app.inject({
      method: "PUT",
      url: `${base}/settings/tools/${toolId}`,
      headers,
      payload: { removedCredentials: ["apiKey"] },
    });
    assert.deepEqual(removedCred.json().tool.credentialNames, ["token"]);
    const listedTool = await app.inject({ method: "GET", url: `${base}/settings/tools`, headers });
    assert.equal(listedTool.json().tools[0].description, "Updated lookup");
    assert.equal(JSON.stringify(listedTool.json()).includes("rotated-secret-5678"), false);

    // Web search credentials are encrypted and tested against the real provider stub.
    const webList = await app.inject({ method: "GET", url: `${base}/settings/web-search`, headers });
    assert.equal(webList.json().providers.length, 3);
    assert.equal(webList.json().providers.find((item: any) => item.id === "tavily").hasApiKey, false);
    const missingKey = await app.inject({ method: "PUT", url: `${base}/settings/web-search/tavily`, headers, payload: { baseUrl: `${origin}/web/tavily` } });
    assert.equal(missingKey.statusCode, 400);
    const savedWeb = await app.inject({
      method: "PUT",
      url: `${base}/settings/web-search/tavily`,
      headers,
      payload: { apiKey: "tvly-secret-9999", baseUrl: `${origin}/web/tavily` },
    });
    assert.equal(savedWeb.statusCode, 200);
    assert.equal(savedWeb.json().credential.maskedKey, "••••9999");
    assert.equal(JSON.stringify(savedWeb.json()).includes("tvly-secret-9999"), false);
    const testedWeb = await app.inject({ method: "POST", url: `${base}/settings/web-search/tavily/test`, headers, payload: {} });
    assert.equal(testedWeb.statusCode, 200);
    assert.equal(testedWeb.json().ok, true);
    assert.equal(testedWeb.json().resultCount, 1);
    assert.equal(seen.some((entry) => entry.path === "/web/tavily/search" && entry.auth === "Bearer tvly-secret-9999"), true);
    const unsupportedWeb = await app.inject({ method: "PUT", url: `${base}/settings/web-search/duckduckgo`, headers, payload: { apiKey: "x" } });
    assert.equal(unsupportedWeb.statusCode, 400);
    const deletedWeb = await app.inject({ method: "DELETE", url: `${base}/settings/web-search/tavily`, headers });
    assert.equal(deletedWeb.json().deleted, true);

    // MCP connection CRUD plus real JSON-RPC probe.
    const createdMcp = await app.inject({
      method: "POST",
      url: `${base}/settings/mcp-connections`,
      headers,
      payload: { name: "Local MCP", serverUrl: `${origin}/mcp`, authType: "bearer", token: "mcp-bearer-secret" },
    });
    assert.equal(createdMcp.statusCode, 201);
    assert.equal(createdMcp.json().connection.maskedToken, "••••cret");
    assert.equal(JSON.stringify(createdMcp.json()).includes("mcp-bearer-secret"), false);
    const mcpId = createdMcp.json().connection.id as string;
    const testedMcp = await app.inject({ method: "POST", url: `${base}/settings/mcp-connections/${mcpId}/test`, headers, payload: {} });
    assert.equal(testedMcp.statusCode, 200);
    assert.equal(testedMcp.json().toolCount, 2);
    assert.deepEqual(testedMcp.json().tools, ["echo", "search"]);
    assert.equal(seen.some((entry) => entry.path === "/mcp" && entry.auth === "Bearer mcp-bearer-secret"), true);
    const updatedMcp = await app.inject({
      method: "PUT",
      url: `${base}/settings/mcp-connections/${mcpId}`,
      headers,
      payload: { includeTools: ["echo"], risk: "LOW" },
    });
    assert.deepEqual(updatedMcp.json().connection.includeTools, ["echo"]);
    assert.equal(updatedMcp.json().connection.risk, "low");
    const clearedMcp = await app.inject({
      method: "PUT",
      url: `${base}/settings/mcp-connections/${mcpId}`,
      headers,
      payload: { clearToken: true, authType: "none" },
    });
    assert.equal(clearedMcp.json().connection.hasToken, false);

    // MCP OAuth discovery, dynamic registration, callback exchange and authenticated probe.
    const oauthStart = await app.inject({
      method: "POST",
      url: `${base}/settings/mcp-connections/oauth/start`,
      headers,
      payload: { name: "OAuth MCP", serverUrl: `${origin}/mcp-oauth` },
    });
    assert.equal(oauthStart.statusCode, 200);
    const authorizationUrl = new URL(oauthStart.json().authorizationUrl as string);
    assert.equal(authorizationUrl.pathname, "/authorize");
    assert.equal(authorizationUrl.searchParams.get("client_id"), "spectra-mcp-client");
    assert.equal(authorizationUrl.searchParams.get("resource"), `${origin}/mcp-oauth`);
    const state = authorizationUrl.searchParams.get("state") ?? "";
    const redirectUri = new URL(authorizationUrl.searchParams.get("redirect_uri") ?? "");
    const callback = await app.inject({
      method: "GET",
      url: `${redirectUri.pathname}?state=${encodeURIComponent(state)}&code=oauth-code`,
    });
    assert.equal(callback.statusCode, 200);
    assert.match(callback.body, /Connected OAuth MCP/);
    const listedMcp = await app.inject({ method: "GET", url: `${base}/settings/mcp-connections`, headers });
    const oauthConnection = listedMcp.json().connections.find((item: any) => item.name === "OAuth MCP");
    assert.equal(oauthConnection.authType, "oauth");
    assert.equal(oauthConnection.hasToken, true);
    assert.equal(JSON.stringify(listedMcp.json()).includes("mcp-access-token"), false);
    const oauthTested = await app.inject({
      method: "POST",
      url: `${base}/settings/mcp-connections/${oauthConnection.id}/test`,
      headers,
      payload: {},
    });
    assert.equal(oauthTested.statusCode, 200);
    assert.equal(oauthTested.json().toolCount, 2);
    assert.equal(seen.some((entry) => entry.path === "/mcp-oauth" && entry.auth === "Bearer mcp-access-token"), true);
    const deletedMcp = await app.inject({ method: "DELETE", url: `${base}/settings/mcp-connections/${oauthConnection.id}`, headers });
    assert.equal(deletedMcp.json().deleted, true);

    const deletedTool = await app.inject({ method: "DELETE", url: `${base}/settings/tools/${toolId}`, headers });
    assert.equal(deletedTool.json().deleted, true);
  } finally {
    await app.close();
    await new Promise<void>((resolve) => stub.close(() => resolve()));
  }
});
