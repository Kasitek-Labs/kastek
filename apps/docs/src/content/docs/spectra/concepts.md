---
title: Spectra concepts
description: How Spectra separates environments, datasets, jobs, trials, evidence and product runtimes.
---

# Spectra concepts

## Environment

An environment is either a **sandbox** provisioned by Spectra or an **API environment** that points at a deployed product. It holds workspace references, agent references and recorded sessions/outcomes.

## Sandbox

A sandbox is an isolated product environment created by the deployment's provisioner. An Agents/Nexus sandbox has one Agents runtime. A Growth/Ripple sandbox has a Growth environment and a paired Agents runtime; deleting either half deletes both.

## Agent profile and agent reference

An agent profile is a versioned configuration that can be applied to a sandbox. Creating a profile version starts setup. Applying a version publishes an agent reference that jobs can target. Agent configuration, channels and chat endpoints remain owned by the product runtime.

## Dataset and version

A dataset is a named set of cases. Each saved change creates an immutable version. A case contains turns, graders, tags and severity. Jobs always target a version.

## Job, batch and trial

A **job** runs one dataset version against one agent with `k` attempts per case. A **batch** groups runs started together. A **trial** is one attempt at one case. Trials record trajectory, verifier grades, transcript, config and artifacts.

## Grader and judge

A **grader** (verifier) checks a trial and produces a verdict with evidence. A **judge model** is a model used to grade cases when configured. Calibration compares judge verdicts with human review.

## Evidence and artifacts

Evidence is the stored proof for a trial: trajectory, verifier output, transcript, config and collected files. A job bundle is the downloadable artifact set for a job. Evidence is stored privately and separated from production customer databases.

## API environment

An API environment records a deployed product base URL, organization/application IDs and a server-side credential. Opening an agent calls `POST /v1/runs`; activity reads `GET /v1/runs/:taskId/activity`. The credential secret is never returned to the browser.

## Data ownership

| Data | Owner |
| --- | --- |
| Production conversations, agents, configuration and customer records | Product runtime |
| Sandbox provisioning, evaluation datasets, jobs, trials and bundles | Spectra / evaluation service |
| Credentials for API environments | Spectra server, stored privately |
| Product API keys and OAuth grants | The deployed product |

## Related

- [Spectra overview](/spectra/)
- [Results and comparisons](/spectra/results/)
- [Spectra troubleshooting](/spectra/troubleshooting/)
