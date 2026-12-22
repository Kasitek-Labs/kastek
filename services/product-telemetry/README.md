# Product telemetry ingestion service

Anonymous, privacy-first ingestion for KasiTek product telemetry (`POST /v1/events`) plus the
bearer-protected aggregate read used by `apps/admin-site` (`GET /v1/admin/summary`). It is independent
of `services/analytics`, agent execution evidence and customer data.

- Public data contract and opt-outs: [`docs/product-telemetry.md`](../../docs/product-telemetry.md)
- Google Cloud (Cloud Run + Cloud SQL) deployment: [`infra/gcp/product-telemetry`](../../infra/gcp/product-telemetry/README.md)

## Local

```sh
pnpm build:shared
pnpm build:product-telemetry
pnpm test:product-telemetry
PRODUCT_TELEMETRY_STORE=memory PRODUCT_TELEMETRY_ADMIN_SECRET=local-dev \
  pnpm start:product-telemetry
```

`PRODUCT_TELEMETRY_STORE` defaults to `postgres` when `PRODUCT_TELEMETRY_DATABASE_URL` is set, and to
`memory` otherwise. Run `pnpm migrate:product-telemetry` once against a Postgres database before
starting with the Postgres store. Production must use Postgres; the memory store is for tests and
local runs.

## Endpoints

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Liveness; reports the active store |
| `POST` | `/v1/events` | none | Single event or bounded batch (50 events / 16 KiB) |
| `GET` | `/v1/admin/summary?days=N` | bearer admin secret | Aggregates only; no raw `installId` values |

The service never stores client IPs, request headers, user agents, raw bodies, account IDs or
workspace IDs.
