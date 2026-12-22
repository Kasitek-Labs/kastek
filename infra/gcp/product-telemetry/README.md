# Product telemetry on Google Cloud

Deployment configuration for the intentionally tiny, anonymous `services/product-telemetry` service.
It is separate from `services/analytics`, product APIs, evaluation stores and the agent runtime. It must
not reuse their database, secrets or service accounts.

## Architecture

- **Cloud Run service:** `product-telemetry` — public `POST /v1/events`, bearer-protected `GET /v1/admin/summary`, `GET /health`
- **Cloud Run Job:** `product-telemetry-migrate` — one-shot, forward-only schema migration
- **Cloud SQL for PostgreSQL:** dedicated database and login; never the analytics/product database
- **Artifact Registry:** one image built from the existing monorepo backend Dockerfile
- **Secret Manager:** `product-telemetry-database-url` and `product-telemetry-admin-secret`
- **Admin UI:** the existing `apps/admin-site` `/telemetry` page reads the summary through an
  authenticated server-side proxy; set `PRODUCT_TELEMETRY_URL` and `PRODUCT_TELEMETRY_ADMIN_SECRET`
  on that server only

The service never stores client IPs, request headers, user agents, raw bodies, account IDs, workspace
IDs or prompts/outputs. See `docs/product-telemetry.md` for the public data contract and opt-outs.

## Prerequisites

Set the project values once (the example uses `europe-west1`):

```sh
export PROJECT_ID="$(gcloud config get-value project)"
export PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
export REGION=europe-west1
export INSTANCE=product-telemetry-pg
export DB_NAME=product_telemetry
export DB_USER=product_telemetry
```

Enable the APIs and create the image repository:

```sh
gcloud services enable run.googleapis.com sqladmin.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com \
  cloudbuild.googleapis.com
gcloud artifacts repositories create kasitek \
  --repository-format=docker --location="$REGION" \
  --description="KasiTek service images"
```

Create a dedicated Cloud SQL instance (smallest tier is enough for anonymous counters) and a
dedicated login. Generate the password once and keep it for the secret below:

```sh
export DB_PASSWORD="$(openssl rand -hex 24)"
gcloud sql instances create "$INSTANCE" \
  --database-version=POSTGRES_17 --tier=db-f1-micro \
  --region="$REGION" --storage-size=10GB --storage-auto-increase \
  --no-assign-ip
gcloud sql databases create "$DB_NAME" --instance="$INSTANCE"
gcloud sql users create "$DB_USER" --instance="$INSTANCE" --password="$DB_PASSWORD"
```

Store `DB_PASSWORD` in your password manager before closing the shell. If you already run a private
Cloud SQL instance, you may instead create a dedicated `product_telemetry` database and login on it;
still keep its credentials and secrets separate from product data.

Create the runtime service account and grant only the two roles it needs:

```sh
gcloud iam service-accounts create product-telemetry-run \
  --display-name="Product Telemetry Cloud Run"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:product-telemetry-run@$PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/cloudsql.client"
```

Grant Secret Manager access per secret, not project-wide, after the secrets exist (next section):

```sh
for secret in product-telemetry-database-url product-telemetry-admin-secret; do
  gcloud secrets add-iam-policy-binding "$secret" \
    --member="serviceAccount:product-telemetry-run@$PROJECT_ID.iam.gserviceaccount.com" \
    --role="roles/secretmanager.secretAccessor"
done
```

Allow the default Cloud Build service account to deploy as the runtime account:

```sh
gcloud iam service-accounts add-iam-policy-binding \
  "product-telemetry-run@$PROJECT_ID.iam.gserviceaccount.com" \
  --member="serviceAccount:$PROJECT_NUMBER@cloudbuild.gserviceaccount.com" \
  --role="roles/iam.serviceAccountUser"
```

## Secrets

Store the **Cloud SQL Unix socket URL** and the admin bearer token in Secret Manager. The URL must use
the instance connection name, not a public IP, and the password must be URL-encoded:

```sh
# DB_PASSWORD from the Cloud SQL step; a hex password needs no percent-encoding.
INSTANCE_CONNECTION_NAME="$PROJECT_ID:$REGION:$INSTANCE"
printf '%s' "postgresql://$DB_USER:$DB_PASSWORD@localhost/$DB_NAME?host=/cloudsql/$INSTANCE_CONNECTION_NAME" \
  | gcloud secrets create product-telemetry-database-url --data-file=-
printf '%s' "$(openssl rand -hex 32)" \
  | gcloud secrets create product-telemetry-admin-secret --data-file=-
```

`pg` accepts the `host` query parameter, so the service connects over the Cloud SQL Unix socket that
Cloud Run mounts when `--add-cloudsql-instances` is set. The database stays on a private IP.

Re-run the `add-iam-policy-binding` loop above after creating the secrets. When rotating the database
password or admin token, add a new secret version and redeploy. Never put these values in Cloud Build
substitutions, source, logs or the browser.

## Build and deploy

From the monorepo root, one command builds the image, pushes it to Artifact Registry, runs the
migration job, then deploys the Cloud Run service:

```sh
gcloud builds submit \
  --config infra/gcp/product-telemetry/cloudbuild.yaml \
  --substitutions=_REGION="$REGION",_ARTIFACT_REPOSITORY=kasitek,_CLOUD_SQL_INSTANCE="$PROJECT_ID:$REGION:$INSTANCE",_RUNTIME_SERVICE_ACCOUNT=product-telemetry-run,_DATABASE_SECRET=product-telemetry-database-url,_ADMIN_SECRET=product-telemetry-admin-secret
```

Images are tagged with `$BUILD_ID`, so every deploy is addressable for rollback. The Cloud Build
service account needs the `actAs` binding above, plus `roles/artifactregistry.writer` and
`roles/run.admin` if it does not already have them. The runtime service account needs
`roles/cloudsql.client` and the per-secret `secretmanager.secretAccessor` from the previous sections.
The image itself contains no credentials.

Redeploying does not change client behaviour: nothing sends telemetry until products set
`KASITEK_TELEMETRY_ENDPOINT` (see below).

### Optional: deploy on push

Create a Cloud Build trigger after the first manual deploy works:

```sh
gcloud builds triggers create github \
  --name=product-telemetry \
  --repo-name=kastek --repo-owner=Kasitek-Labs \
  --branch-pattern='^main$' \
  --build-config=infra/gcp/product-telemetry/cloudbuild.yaml \
  --substitutions=_REGION="$REGION",_ARTIFACT_REPOSITORY=kasitek,_CLOUD_SQL_INSTANCE="$PROJECT_ID:$REGION:$INSTANCE",_RUNTIME_SERVICE_ACCOUNT=product-telemetry-run,_DATABASE_SECRET=product-telemetry-database-url,_ADMIN_SECRET=product-telemetry-admin-secret
```

Connect the GitHub App for the repository first if `gcloud builds triggers list` shows none.

## Verify

The container binds `HOST=0.0.0.0` and Cloud Run's `$PORT` (8080). Check health, ingest one synthetic
event with a reserved test install ID, then read the admin summary:

```sh
SERVICE_URL=$(gcloud run services describe product-telemetry --region="$REGION" --format='value(status.url)')
curl -fsS "$SERVICE_URL/health"
curl -fsS -X POST "$SERVICE_URL/v1/events" \
  -H 'content-type: application/json' \
  -d '{"schemaVersion":"1","event":"server.started","installId":"11111111-1111-4111-8111-111111111111","product":"agent-server","version":"0.1.0","runtime":{"os":"linux","arch":"x64","nodeVersion":"v24"},"deployment":"self-hosted","properties":{"db":"postgres"}}'
```

The second request should return `202 {"accepted":1,"rejected":0}`. Read the summary with the secret
value kept out of shell history:

```sh
PRODUCT_TELEMETRY_ADMIN_SECRET="$(gcloud secrets versions access latest --secret=product-telemetry-admin-secret)"
curl -fsS -H "Authorization: Bearer $PRODUCT_TELEMETRY_ADMIN_SECRET" \
  "$SERVICE_URL/v1/admin/summary?days=1"
```

Confirmed working means: `/health` returns `{"status":"ok","service":"product-telemetry","store":"postgres"}`,
the POST is accepted, and the summary reports one event for one install.

For the internal dashboard, set these in the admin-site server environment (its hosting platform's
server-side variables), never on the browser bundle:

```sh
PRODUCT_TELEMETRY_URL="$SERVICE_URL"
PRODUCT_TELEMETRY_ADMIN_SECRET="$(gcloud secrets versions access latest --secret=product-telemetry-admin-secret)"
```

The `/telemetry` page then shows live aggregates and no raw `installId` values. Until both variables
are set it renders an explicit unconfigured state.

## Client cutover

Clients have no default endpoint, so deployment alone collects nothing. When you are ready, set the
same URL on each product environment:

```sh
KASITEK_TELEMETRY_ENDPOINT="$SERVICE_URL/v1/events"
```

Roll out to one product or one environment first and confirm the dashboard shows only expected
coarse dimensions. The endpoint is unauthenticated by design (public CLI and self-hosted clients
cannot safely embed a write secret); the service relies on strict schema validation, bounded batches
(50 events / 16 KiB), a per-instance ephemeral rate limiter and never storing client IPs.
`GET /v1/admin/summary` remains bearer-protected.

## Operations

```sh
gcloud run services logs read product-telemetry --region="$REGION" --limit=50
gcloud run jobs executions list --job=product-telemetry-migrate --region="$REGION"
```

- Scale to zero when idle; the first request after idle is slower but clients fail silently.
- Rate limiting is per Cloud Run instance, since no client identity is persisted. If abuse becomes a
  problem, add Cloud Armor or lower `PRODUCT_TELEMETRY_RATE_LIMIT_PER_MIN` rather than logging IPs.
- Migrations are additive and forward-only. Never drop the telemetry database during a rollback.

## Rollback

Redeploy a previous image tag recorded in Artifact Registry:

```sh
gcloud run deploy product-telemetry --region="$REGION" \
  --image="$REGION-docker.pkg.dev/$PROJECT_ID/kasitek/product-telemetry:$PREVIOUS_BUILD_ID"
```

To stop collection immediately, unset `KASITEK_TELEMETRY_ENDPOINT` in clients or set
`KASITEK_TELEMETRY=0`/`DO_NOT_TRACK=1`. The service and its database can then be deleted
independently of every product database.
