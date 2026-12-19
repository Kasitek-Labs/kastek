---
title: Spectra troubleshooting
description: Fix common Spectra sign-in, environment, dataset, job and artifact problems.
---

# Spectra troubleshooting

## "Operator token missing" or a 503 from the client server

The Spectra client server proxies the control-plane API and requires the operator credential from its environment. If it is missing, the client returns a clear 503 instead of exposing an unauthenticated control plane. Ask the deployment administrator to configure it. Never ask for the token in chat or paste it into the browser.

## I cannot sign in

Customer sign-in is still being rolled out. Contact [contact@kasitek.co.za](mailto:contact@kasitek.co.za) for preview access. Public docs do not publish operator or development credentials.

## Create sandbox fails

Check the deployment provisioner:

- PostgreSQL database-create access and Growth Prisma migration privileges.
- Local S3/MinIO credentials.
- Running Restate admin endpoint.
- Docker socket access.
- Signed Growth/Agents keys.
- A non-production billing service with sandbox plans and sandbox billing URL/secret.

If provisioning is not available, connect an API environment instead.

## Sandbox provisioning is stuck

Open the sandbox **Overview** tab for progress and errors. Select **Update sandbox** after a deployment change, or **Restart runtime** if the runtime stopped. The service checks stopped runtimes every 10 seconds.

## Connect API environment fails

- Confirm the base URL is the deployment origin.
- For **Create test org**, confirm a connected sandbox has an owner session for the same base URL.
- For **Use existing credential**, confirm the organization ID, application ID and secret are correct and the application has `agents:read`, `agents:manage`, `agents:publish`, `runs:start` and `runs:read`.
- Confirm the deployment is reachable from the Spectra service.

## New run has no agents or no datasets

- **No datasets** — create a dataset and add a case; jobs require a dataset version.
- **No agents** — create or apply an agent profile on a sandbox, or connect an API environment with agents.
- **Agents missing after a version change** — apply the new profile version so the published agent reference is updated.

## Job stays pending or fails

- Confirm the evaluation service and the runtime are running.
- Open the job and check its status and config.
- Inspect a trial's verifier and trajectory evidence for the failure.
- Infrastructure failures and skipped observations are not passes. Read the trial status before comparing pass rates.
- If a job is stuck, cancel it and start a new one after fixing the cause.

## Artifacts are missing

Open the job's **Artifacts** tab and generate or regenerate the bundle for a terminal job. A trial's **Artifacts** tab lists files collected for that trial. A failed or cancelled job keeps partial evidence.

## Compare shows no baseline or regressions look wrong

Compare requires a completed baseline. Regressions are computed against the baseline's dataset and judge. If the dataset version or judge changed, comparisons may not be meaningful. Check **Config** on both jobs.

See [Results and comparisons](/spectra/results/) and [Spectra concepts](/spectra/concepts/).
