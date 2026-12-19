---
title: Run a job
description: Start an evaluation job in Spectra with a dataset version, agents, attempts per case and a judge model.
---

# Run a job

A job runs one dataset version against one or more agents. Spectra records each trial, verifier grade, transcript, config and artifact.

## Prerequisites

- A dataset with at least one case and a latest version.
- At least one ready agent from a sandbox or API environment.
- Access to the judge model you want to use.

## Start a job

1. Open **Jobs** and select **New run**.
2. Choose the **Dataset** version.
3. Select one or more **Agents**. Agents are grouped by environment and show their version when available.
4. Set **Attempts per case** (`k`). The allowed range is 1–10.
5. Choose a **Judge model** from the suggestions or paste a model ID.
6. Select **Start run**.

If the job creates one run, Spectra opens its detail page. If it creates several runs (for example one per selected agent), they appear in the Jobs table. Pending and running jobs refresh automatically.

**Expected result:** the Jobs table shows the run with a batch ID, agent, dataset version, `k`, status and creation time.

## Job detail tabs

- **Summary** — pass rate with a Wilson 95% interval, `pass@k`, `pass^k`, case outcomes, verifier counts, tool usage, failures and recent job history.
- **Trials** — every trial with trajectory, verifier evidence, transcript, config and artifacts. Use the failures-only filter to focus on failures.
- **Compare** — choose a completed baseline to see fixed, regressed and unchanged cases with judge score deltas. Regressions are listed first.
- **Calibration** — judge review agreement when judge grades exist.
- **Config** — the resolved job configuration and lock.
- **Artifacts** — the job bundle file tree, sizes and downloads. Terminal jobs can generate or regenerate the bundle.

## Cancel a job

Open the job and select **Cancel job**. A cancelled job keeps partial evidence and can export it.

## Common questions

**Why is "New run" disabled?** No dataset has a latest version yet. Create a dataset and add at least one case.

**Why are no agents listed?** Create or apply an agent profile on a sandbox, or connect an API environment with agents.

**Why are some trials skipped?** A trial can be skipped when an infrastructure or target failure prevents a valid observation. Open the trial to see its status and evidence. Skipped trials are not counted as passing.

**How many attempts should I use?** `k=1` is fine for quick checks. Use `k>1` when you need pass@k/pass^k or want to measure variance across attempts.

See [Results and comparisons](/spectra/results/) for how to read the output.
