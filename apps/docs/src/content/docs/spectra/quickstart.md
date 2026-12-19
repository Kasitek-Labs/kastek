---
title: Spectra quickstart
description: Open an evaluation environment, create a dataset and start a first job in Spectra.
---

# Spectra quickstart

**Goal:** open an evaluation environment and start a job against a dataset.

**Prerequisites**

- Access to a Spectra deployment.
- An environment: a sandbox or a connected API environment with at least one agent.
- A dataset with at least one case.

## 1. Open Environments

Sign in to Spectra and open **Environments**. The page lists sandboxes and connected API environments recorded by the evaluation service.

If you already have an environment, open it. If not, choose one of:

- **Create sandbox** — provisions a real isolated environment using the deployment's provisioner. Pick **Nexus** or **Ripple** (shown as Agents or Growth in some builds), enter a workspace or business name, and optionally add a sandbox label.
- **Connect API** — records a deployed product. Use **Create test org** or **Use existing credential**.

**Expected result:** the new environment opens on its detail page with a status badge. A provisioned sandbox also shows provisioning progress.

## 2. Create a dataset

1. Open **Datasets**.
2. Select **New dataset**.
3. Enter a name, choose the product, and add an optional description.
4. Select **Create dataset**.

Open the dataset and add at least one case with the turns and grader you want to evaluate. Save a new version when you change cases.

## 3. Start a job

1. Open **Jobs** and select **New run**.
2. Choose a **Dataset** version.
3. Select one or more agents.
4. Set **Attempts per case** (`k`, 1–10).
5. Choose a **Judge model** from the list or enter its model ID.
6. Select **Start run**.

If the job has one run, Spectra opens its detail page. Otherwise the new runs appear in the Jobs table and refresh while they are pending or running.

## 4. Read the result

Open the job. The **Summary** tab shows:

- Pass rate with a Wilson 95% interval.
- `pass@k` and `pass^k`.
- Case outcomes, verifier counts, tool usage and failures.
- Recent job history.

Open **Trials** to inspect each attempt's trajectory, verifier evidence, transcript, config and artifacts.

## If something does not work

- **The page shows "Operator token missing" or the client server returns 503** — the Spectra client server is not configured with its control-plane credential. Ask the deployment administrator to configure it. Never ask for or paste the token into the browser.
- **Create sandbox fails** — the deployment's provisioner is not configured or a dependency is unavailable. Use a connected API environment or contact the administrator.
- **No agents are available in New run** — create or apply an agent profile on a sandbox, or connect an API environment with agents.
- **Job stays pending** — check that the evaluation service and runtime are running, then refresh.

Next: [Environments](/spectra/environments/), [Datasets and cases](/spectra/datasets/), [Run a job](/spectra/jobs/).
