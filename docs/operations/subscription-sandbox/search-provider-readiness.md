# Supported managed-search provider readiness (1.3 / 7.5)

Status: **fail / external provider verification pending owner input**.

The post-completion review requires a genuine Tavily, Brave or Exa verification
through the unmodified Cloud managed-search path. No supported provider
credential exists in the local ignored environment files, so no real provider
query was executed and this item is not closed. No credential or provider was
fabricated.

## Current readiness report

Command (writes mode `0600` ignored report and exits non-zero while blocked):

```sh
infra/subscription-sandbox/sandbox.sh search-readiness
```

Report: `.runtime/subscription-sandbox/search-provider-readiness.json`.

Observed result (2027-01-01):

- `overall`: `fail`
- `configurationReady`: `false`
- `externalVerification`: `pending_owner_provider_credential`
- `acceptedAsExternalVerification`: `false`
- `configuredProvider`: `null`
- `credential.present`: `false`
- `fetchInterceptor.nodeOptionsPreloadDetected`: `false`
- `blockingIssues`: `["missing_provider", "missing_api_key"]`

Only key variable names/paths and empty/set states were inventoried; values
were never printed or written to the report.

## Local environment key-name inventory

| Path | Provider-related names | State |
| --- | --- | --- |
| `.runtime/subscription-sandbox/env` | `CLOUD_SEARCH_PROVIDER`, `CLOUD_SEARCH_API_KEY` | both empty |
| `products/cloud/api/.env` | — | no search variables |
| `.env.local` | — | no search variables |
| `services/billing/.env` | — | no search variables |
| `products/growth/api/.env`, `products/growth/.env`, `products/growth/.env.local` | — | no search variables |
| `products/agency/api/.env` | — | no search variables |
| `products/spectra/api/.env` | — | no search variables |
| `../marketing-local-env/local.env` | — | no search variables |
| `../agents/.env.local` | — | no search variables |
| workspace env sweep including `.env.example` / preserved examples | `CLOUD_SEARCH_PROVIDER`, `CLOUD_SEARCH_API_KEY`, `TAVILY_API_KEY` | empty only |

## Prior evidence correction — fixture, not supported-provider verification

`.runtime/subscription-sandbox/cloud-search-result.evidence.json` recorded 3
Parallel search results, Billing `web_search` count + 1 and a `5,750` micro-USD
debit. It is **fixture evidence only** and is not accepted as Exa/Tavily/Brave
verification:

- Cloud was started with `CLOUD_SEARCH_PROVIDER=exa` and a placeholder key
  value.
- `NODE_OPTIONS` preloaded `/tmp/opencode/exa-keyless-adapter.mjs`, which
  intercepted `https://api.exa.ai/search` in `globalThis.fetch` and redirected
  it to keyless `https://search.parallel.ai/mcp`.
- Therefore no Exa auth header, real Exa/Tavily/Brave URL, provider payload,
  provider price or supported-provider credential was exercised. The stored
  `provider: exa` metadata reflects the configured adapter label, not an Exa
  provider route.

That run still demonstrates the Cloud billing fixture path (grant, request
schema, count reservation, wallet reservation/settlement and runtime evidence
shape), but it does not close 1.3/7.5 external provider verification.

## What is covered by code contract tests (fixture only)

`products/cloud/api/tests/managed-search-provider-contract.test.ts` uses local
HTTP fixtures to verify exact provider contracts through the real Cloud
`/v1/search` route:

- **Tavily**: `POST https://api.tavily.com/search`, `Authorization: Bearer ...`,
  `query`/`max_results`/`search_depth`/`include_answer`/domain payload and
  `results` normalization.
- **Brave**: `GET https://api.search.brave.com/res/v1/web/search` with `q`,
  `count`, `safesearch`, `x-subscription-token` header and `web.results`
  normalization.
- **Exa**: `POST https://api.exa.ai/search`, `x-api-key` header,
  `query`/`numResults`/`type`/domains payload and `results` normalization.

Each fixture also asserts response provider/header, `web_search` count
reservation, `5,750` micro-USD wallet settlement from the configured `5,000`
base cost with `1,500` bps markup, and ledger/reservation metadata. Existing
Cloud managed-search tests cover plan/access/grant/upstream failures. These are
unit contract fixtures and explicitly do **not** close external verification.

## Pending owner input and bounded real verification procedure

1. Owner supplies an actual supported credential in ignored runtime env (never
   committed):
   - `CLOUD_SEARCH_PROVIDER` = `tavily`, `brave` or `exa`
   - `CLOUD_SEARCH_API_KEY` = owner-provided provider API key
2. Start Cloud through the normal Cloud entrypoint with no `NODE_OPTIONS`
   `--import`/`--require` fetch interceptor and without any adapter file.
3. Run `infra/subscription-sandbox/sandbox.sh search-readiness`; it should
   report `configurationReady: true` and
   `externalVerification: pending_owner_provider_credential`.
4. Execute exactly **one** authorized bounded `POST /v1/search` through the real
   Cloud route (no retries/loops/parallel paid calls), using the existing
   sandbox workspace grant or a new bounded grant, with a small bounded query
   and `maxResults` (for example `3`).
5. Verify and record:
   - HTTP 200 and `body.provider` / `x-kasitek-search-provider` equal the
     configured supported provider;
   - real result count and sample result URL/title without printing secrets;
   - Billing `web_search` count committed exactly once and wallet debit equal to
     the configured price basis (`5,000` micro-USD base × `1.15` = `5,750`
     micro-USD, unless owner configures a different documented base);
   - ledger/reservation metadata `provider` and `queryCount: 1` match the
     configured provider, and pricing-basis label/metadata is accurate;
   - no fetch interceptor (`NODE_OPTIONS` preload absent, provider URL genuine).
6. Only after that evidence is captured should 1.3/7.5 supported-provider
   verification be marked closed. No Google or MCP substitution is accepted.
