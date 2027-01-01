import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { sessionHeaders, testConfig } from "./helpers.js";
import { FakeBillingClient, PAID_PLAN } from "./fake-billing.js";

const ORIGIN = "http://localhost:3000";
const SECRET_KEY = "d".repeat(64);

type Provider = "tavily" | "brave" | "exa";

interface ProviderContract {
  key: string;
  url: string;
  expectedUrl: string;
  method: string;
  authHeader: string;
  authValue: string;
  body: Record<string, unknown> | null;
  response: unknown;
  expectedSnippet: string;
}

function contractFor(provider: Provider): ProviderContract {
  const query = "provider contract query";
  if (provider === "tavily") {
    return {
      key: "tvly-contract-fixture",
      url: "https://api.tavily.com/search",
      expectedUrl: "https://api.tavily.com/search",
      method: "POST",
      authHeader: "authorization",
      authValue: "Bearer tvly-contract-fixture",
      body: {
        query,
        max_results: 2,
        search_depth: "basic",
        include_answer: false,
        include_domains: ["example.com"],
        exclude_domains: ["blocked.example"],
      },
      response: {
        results: [
          {
            title: "Tavily fixture result",
            url: "https://example.com/tavily",
            content: "Tavily fixture snippet",
            score: 0.91,
          },
        ],
      },
      expectedSnippet: "Tavily fixture snippet",
    };
  }
  if (provider === "brave") {
    const url = new URL("https://api.search.brave.com/res/v1/web/search");
    url.searchParams.set("q", query);
    url.searchParams.set("count", "2");
    url.searchParams.set("safesearch", "off");
    return {
      key: "brave-contract-fixture",
      url: "https://api.search.brave.com/res/v1/web/search",
      expectedUrl: url.toString(),
      method: "GET",
      authHeader: "x-subscription-token",
      authValue: "brave-contract-fixture",
      body: null,
      response: {
        web: {
          results: [
            {
              title: "Brave fixture result",
              url: "https://example.com/brave",
              description: "Brave fixture snippet",
            },
          ],
        },
      },
      expectedSnippet: "Brave fixture snippet",
    };
  }
  return {
    key: "exa-contract-fixture",
    url: "https://api.exa.ai/search",
    expectedUrl: "https://api.exa.ai/search",
    method: "POST",
    authHeader: "x-api-key",
    authValue: "exa-contract-fixture",
    body: {
      query,
      numResults: 2,
      type: "auto",
      includeDomains: ["example.com"],
      excludeDomains: ["blocked.example"],
    },
    response: {
      results: [
        {
          title: "Exa fixture result",
          url: "https://example.com/exa",
          text: "Exa fixture snippet",
        },
      ],
    },
    expectedSnippet: "Exa fixture snippet",
  };
}

for (const provider of ["tavily", "brave", "exa"] as const) {
  test(`${provider} managed-search HTTP contract sends provider auth/payload and settles one real response shape`, async () => {
    const contract = contractFor(provider);
    const store = new MemoryCloudStore();
    const fake = new FakeBillingClient();
    fake.defaults = { ...PAID_PLAN, creditsMicroUsd: "1000000" };
    const providerCalls: Array<{
      url: string;
      method: string;
      headers: Headers;
      body: string;
    }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      providerCalls.push({ url, method, headers, body });
      if (url !== contract.expectedUrl || method !== contract.method) {
        return new Response(JSON.stringify({ error: "unexpected provider request" }), {
          status: 404,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify(contract.response), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const app = await buildCloudApp({
      config: testConfig(
        {
          CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
          CLOUD_FRONTEND_URL: ORIGIN,
          CLOUD_SEARCH_PROVIDER: provider,
          CLOUD_SEARCH_API_KEY: contract.key,
          CLOUD_SEARCH_BASE_COST_MICRO_USD: "5000",
          CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
          CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
          CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
        },
        SECRET_KEY,
      ),
      store,
      fetchImpl,
      billingClient: fake,
    });
    try {
      const headers = {
        ...sessionHeaders("owner@example.com", "Owner"),
        origin: ORIGIN,
      };
      const session = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers,
      });
      assert.equal(session.statusCode, 200, session.body);
      const workspaceId = (session.json() as { workspaces: CloudWorkspace[] })
        .workspaces[0]!.id;
      const created = await app.inject({
        method: "POST",
        url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
        headers,
        payload: { label: "provider-contract" },
      });
      assert.equal(created.statusCode, 201, created.body);
      const token = created.json().token as string;

      const response = await app.inject({
        method: "POST",
        url: "/v1/search",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          query: "provider contract query",
          maxResults: 2,
          allowedDomains: ["example.com"],
          blockedDomains: ["blocked.example"],
          safeSearch: false,
        },
      });
      assert.equal(response.statusCode, 200, response.body);
      const body = response.json() as {
        provider: string;
        query: string;
        costMicroUsd: string;
        results: Array<{ title: string; url: string; snippet: string }>;
      };
      assert.equal(body.provider, provider);
      assert.equal(body.query, "provider contract query");
      assert.equal(body.costMicroUsd, "5750");
      assert.equal(response.headers["x-kasitek-search-provider"], provider);
      assert.equal(response.headers["x-kasitek-cost-micro-usd"], "5750");
      assert.equal(body.results.length, 1);
      assert.equal(body.results[0]!.snippet, contract.expectedSnippet);

      assert.equal(providerCalls.length, 1);
      const call = providerCalls[0]!;
      assert.equal(call.url, contract.expectedUrl);
      assert.equal(call.method, contract.method);
      assert.equal(call.headers.get(contract.authHeader), contract.authValue);
      if (contract.body) {
        assert.deepEqual(JSON.parse(call.body), contract.body);
      } else {
        assert.equal(call.body, "");
      }

      const reserve = fake.callsOf("reserveCredits").at(-1)!;
      assert.equal(reserve.amountMicroUsd, "5750");
      assert.deepEqual(reserve.metadata, {
        kind: "web_search",
        provider,
        queryCount: 1,
        requestId: reserve.reference,
      });
      assert.equal(fake.reservationsFor(workspaceId).at(-1)!.status, "settled");
      assert.equal(fake.ensureTenant(workspaceId).balance, 994_250n);
      const countReserve = fake.callsOf("reserveCount").at(-1)!;
      assert.equal(countReserve.meterKey, "web_search");
      assert.equal(countReserve.quantity, "1");
      assert.equal((countReserve.metadata as Record<string, unknown>).provider, provider);
    } finally {
      await app.close();
    }
  });
}
