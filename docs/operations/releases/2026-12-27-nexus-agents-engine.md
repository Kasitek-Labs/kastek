# Nexus Agent Server and Execution Engine production release · 2026-12-27

This record documents the permanent production deployment of the headless Nexus Agent Server
(`Kasitek-Labs/agents`) and the KasiTek Execution Engine (`Kasitek-Labs/execution`) on
`kasitek-prod`, along with the automated GHCR build and `kastek` rollout workflow.

## Release record

Change: Deploy a new isolated Coolify compose service `kasitek-nexus-agents` running the Nexus
Agent Server (`api`, `worker`, `knowledge-worker`, one-shot `migrate`) in `EXECUTION_MODE=engine`,
the private Rust Execution Engine (`engine` + `engine-ticker` calling `POST /v1/admin/tick` every
5 seconds), and dedicated PostgreSQL databases (`nexus-agents-db` with `pgvector/pgvector:pg16`
and `nexus-execution-db` with `postgres:17`). Legacy `kasitek-agents` (`agents-api.kasitek.co.za`)
was left untouched.

Owner: Enoch Chirima.

Risk: standard. New isolated Coolify service, databases, volumes, DNS record and backup env
entries were added; existing production services and volumes were not modified.

Affected services and user surfaces:
- Coolify project `KasiTek Production` (`fzmesujrpks7xyzf6j9ge3eh`), environment `production`
  (`mrsbapcc71jj5rju3kjimm8q`), server `kasitek-prod` (`pv7sxy45nq1ug7qbgzwfpts4`).
- Coolify service `kasitek-nexus-agents` (`ilufr0ck0yseyv6alrebgkln`):
  - `api` application (`ybclg38zdnjwiwugj1dssd0h`) -> `https://nexus-agents.kasitek.co.za` (port 3100).
  - `migrate` application (`vc4cqb7mnvsvqdixaxr3oe2v`, `exclude_from_status: true`).
  - `worker`, `knowledge-worker`, `engine` (internal `http://engine:8080`, no public route),
    `engine-ticker`, `nexus-agents-db`, `nexus-execution-db`.
- Cloudflare zone `a465908a5ef092c1b9b012349bda1f2a`: unproxied `A` record
  `nexus-agents.kasitek.co.za -> 34.35.135.199` (DNS only, TTL Auto).
- Nightly backups: `BACKUP_DB_NEXUS_AGENTS_URL` and `BACKUP_DB_NEXUS_EXECUTION_URL` added to
  `/opt/kasi/backups.env` and picked up by `kasitek-backups` (`qnejlygysnmjl1jlwrlg0nfn`).

## Deployed images and build pipelines

Both public repositories now publish attested GHCR images automatically on `main` pushes (via
`workflow_run` after CI succeeds) and on manual `workflow_dispatch`:
- `Kasitek-Labs/agents#172` (publish workflow) and `Kasitek-Labs/agents#173` (copy `vendor/` into
  Docker build stage).
- `Kasitek-Labs/execution#127` (publish workflow).

Pinned immutable production images:

| Service group | Repository SHA | GHCR image + digest |
| --- | --- | --- |
| `agents` (`migrate`, `api`, `worker`, `knowledge-worker`) | `ebdf9b9979017342beed538b12097271a8c66364` | `ghcr.io/kasitek-labs/agents:sha-ebdf9b9979017342beed538b12097271a8c66364@sha256:709cae785bd4beef07b42727ae50cbd9dd92194ad3dda26b15d2077fe0f8f827` |
| `execution` (`engine`) | `2c2c669f8c1e5f2c8048e497f99492b0b1c8b625` | `ghcr.io/kasitek-labs/execution:sha-2c2c669f8c1e5f2c8048e497f99492b0b1c8b625@sha256:dcdf1d5afabd6c1bb386a3c4a5f2a53ee0d41f4763949efcbd211ed664184c08` |

Supporting database / sidecar images:
- `nexus-agents-db`: `pgvector/pgvector:pg16` (volume `kasi_nexus_agents_pg`).
- `nexus-execution-db`: `postgres:17@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9`
  (volume `kasi_nexus_execution_pg`).
- `engine-ticker`: `curlimages/curl:8.12.1` (internal POST `/v1/admin/tick` every 5 seconds).
- Shared knowledge volume: `kasi_nexus_agents_knowledge` (`/data/knowledge`).

## Upgrade procedure

1. Push/merge changes to `main` in `Kasitek-Labs/agents` or `Kasitek-Labs/execution`. After CI
   passes, `Publish container image` pushes attested `:sha-<full>`, `:sha-<12>`, and `:main` tags
   to GHCR.
2. Run **Deploy Nexus runtime** (`.github/workflows/deploy-nexus-runtime.yml`) via
   `workflow_dispatch` in `Kasitek-Labs/kasitek` (`environment: production`), supplying `agents_tag`
   and/or `engine_tag` (default `main`; leave blank to keep a service unchanged; `dry_run: true`
   prints the planned digest diff without deploying).
3. `scripts/hosting/deploy-nexus-runtime.mjs` resolves the exact GHCR `@sha256:...` digest, updates
   only the target service image lines in Coolify `docker_compose_raw`, triggers deployment, waits
   for fresh running/healthy Coolify state plus HTTP 200 on `/health` and `/ready`, and restores the
   previous compose configuration on failure.
4. For Execution Engine schema changes, take a database backup first and roll forward (do not roll
   back past a `schema_version` bump).

## Configuration (non-secret values)

Root-owned `0600` env files live on `kasitek-prod` under `/opt/kasi/`:
- `/opt/kasi/nexus-agents-db.env` (`POSTGRES_USER=nexus_agents`, `POSTGRES_DB=kasitek_agents`)
- `/opt/kasi/nexus-execution-db.env` (`POSTGRES_USER=nexus_execution`, `POSTGRES_DB=kasitek_execution`)
- `/opt/kasi/nexus-agents.env` (`NODE_ENV=production`, `PORT=3100`,
  `PUBLIC_BASE_URL=https://nexus-agents.kasitek.co.za`,
  `CORS_ALLOWED_ORIGINS=https://nexus.kasitek.co.za`, `UI_SECURE_COOKIES=true`,
  `REGISTRATION_MODE=closed`, `RATE_LIMIT_STORE=postgres`, `EXECUTION_MODE=engine`,
  `ENGINE_URL=http://engine:8080`, `ENGINE_TENANT_ID=tenant-default`,
  `ENGINE_WORKER_CONCURRENCY=4`, `WORKER_INLINE=false`, `KNOWLEDGE_WORKER_INLINE=false`,
  `KNOWLEDGE_STORAGE_DIR=/data/knowledge`, `KNOWLEDGE_EMBEDDING_PROVIDER=deterministic`,
  `KASITEK_INFERENCE_URL=https://cloud-api.kasitek.co.za/v1/inference`, plus generated secrets)
- `/opt/kasi/nexus-execution.env` (`ENGINE_ADDR=0.0.0.0:8080`, `ENGINE_TENANT_ID=tenant-default`,
  `RUST_LOG=info`, plus matching `ENGINE_AUTH_TOKEN` / `ENGINE_WORKER_SECRET` and generated
  `ENGINE_TENANT_KEY`)

Traefik routing attaches exclusively to `api` (`Host(\`nexus-agents.kasitek.co.za\`)`,
`tls.certresolver=letsencrypt`, `gzip-no-media`, port `3100`). `engine`, `worker`,
`knowledge-worker`, `engine-ticker`, and both Postgres containers have no public routes.

## Validation evidence (2026-12-27)

- External HTTPS probes:
  - `GET https://nexus-agents.kasitek.co.za/health` -> HTTP 200 `{"status":"ok"}`.
  - `GET https://nexus-agents.kasitek.co.za/ready` -> HTTP 200
    `{"status":"ready","serverVersion":"0.1.0+ebdf9b997901","buildId":"ebdf9b9979017342beed538b12097271a8c66364"}`.
  - `GET https://nexus-agents.kasitek.co.za/v1/agents` -> HTTP 401 (fail-closed).
  - TLS certificate: `CN=nexus-agents.kasitek.co.za`, issuer `C=US, O=Let's Encrypt, CN=YR1`,
    valid `Dec 27 09:12:03 2026 GMT` to `Mar 27 09:12:02 2027 GMT`.
- Container & database state:
  - `migrate` exited `0`; `schema_migrations` count in `kasitek_agents` is `74`.
  - `nexus-agents-db`, `nexus-execution-db`, `engine`, and `api` running/healthy with
    `restarts=0`; `engine-ticker`, `worker`, and `knowledge-worker` running with `restarts=0`.
- Internal Execution Engine & worker checks:
  - `engine` `/health` -> HTTP 200, `/ready` -> HTTP 200, `/v1/protocol` -> HTTP 200
    `{"supported_versions":[1],"preferred_version":1,"minimum_supported_version":1}`,
    authenticated `POST /v1/admin/tick` -> HTTP 200.
  - `worker` log: `agent-server engine supervisor worker-1 started with 4 slots`.
  - `knowledge-worker` log: `agent-server knowledge worker knowledge-worker-1 started`.
- Authenticated `GET /v1/capabilities` confirmed:
  - `execution.mode`: `"engine"`, `execution.enabledModes`: `["engine"]`,
    `execution.engineConfigured`: `true`, `execution.queueConfigured`: `false`, capabilities
    `["workflow-steps", "durable-waits", "wait-replay", "restart-recovery"]`.
  - `providerConnections.managedInference`: `{"configured": true, "presetId": "kasitek-auto", "model": "openrouter/free"}`.
- Backup reachability: `backup-qnejlygysnmjl1jlwrlg0nfn` has `BACKUP_DB_NEXUS_AGENTS_URL` and
  `BACKUP_DB_NEXUS_EXECUTION_URL` configured, and `pg_isready` reported `accepting connections`
  for both `nexus-agents-db:5432` and `nexus-execution-db:5432`.

## Pairing a Nexus workspace

Mint a single-use 5-minute pairing code on `kasitek-prod` (replace `<WORKSPACE_ID>` with the target
workspace ID from `https://nexus.kasitek.co.za`):

```sh
gcloud compute ssh kasitek-prod --zone=africa-south1-a --tunnel-through-iap --command='sudo bash -c '\''
set -euo pipefail
API_KEY="$(grep "^SERVER_API_KEY=" /opt/kasi/nexus-agents.env | cut -d= -f2-)"
curl -fsS -X POST https://nexus-agents.kasitek.co.za/v1/pairing/requests \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"cloudIssuer\":\"https://cloud-api.kasitek.co.za\",\"cloudWorkspaceId\":\"<WORKSPACE_ID>\",\"serverUrl\":\"https://nexus-agents.kasitek.co.za\",\"preset\":\"full\",\"ttlSeconds\":300}"
'\'''
```

Then enter server URL `https://nexus-agents.kasitek.co.za` and the returned pairing code in
`https://nexus.kasitek.co.za`.

## Rollback plan

To roll back an upgrade, re-run **Deploy Nexus runtime** with the previous immutable `sha-<commit>`
tags for `agents` and/or `execution` (or let automatic rollback restore `docker_compose_raw`).
Keep `kasi_nexus_agents_pg`, `kasi_nexus_execution_pg`, and `kasi_nexus_agents_knowledge` intact
unless explicitly decommissioning the service.
