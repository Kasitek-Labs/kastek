---
title: Spectra
description: Spectra agent evaluation platform documentation. Evaluate agents against suites, baselines and evidence in a managed workspace or a self-hosted server.
---

<span class="product-kicker">Spectra by KasiTek · Agent Evaluation Platform</span>

# Spectra

Spectra runs your test suites against the agent you ship, compares every run with a saved baseline, and shows case-level evidence when something regresses. Use a managed hosted workspace, or connect a Spectra server you run yourself.

A workspace owns the catalog and history. A runner executes trials. A target is the agent under test. Managed workspaces execute on Spectra's hosted runner; a self-hosted server executes against your own target and keeps its catalog, run history and credentials on your infrastructure.

<div class="product-links">
  <a class="product-link" href="/spectra/quickstart/"><strong>Quickstart</strong><span>Sign in, run the sample evaluation and save a baseline.</span></a>
  <a class="product-link" href="/spectra/agent-profiles/"><strong>Agent profiles</strong><span>Draft, validate and publish immutable agent revisions.</span></a>
  <a class="product-link" href="/spectra/regression-plans/"><strong>Regression plans</strong><span>Pin inputs, choose comparison mode and run or resume an execution.</span></a>
  <a class="product-link" href="/spectra/suites/"><strong>Suites and cases</strong><span>Edit cases, prompts, assertions and grader bindings.</span></a>
  <a class="product-link" href="/spectra/runs-and-baselines/"><strong>Runs and baselines</strong><span>Inspect trials, compare candidates and manage baselines.</span></a>
  <a class="product-link" href="/spectra/regressions-and-captures/"><strong>Regressions and captures</strong><span>Triage regressions, create cases from captures and export evidence.</span></a>
  <a class="product-link" href="/spectra/connections/"><strong>Connections</strong><span>Targets, providers, agent servers, private runners and self-hosted servers.</span></a>
  <a class="product-link" href="/spectra/troubleshooting/"><strong>Troubleshooting</strong><span>Recover stuck runs, failed sign-ins and denied connections.</span></a>
</div>

## What a workspace contains

- **Agent profiles.** Versioned definitions of an agent under test, with immutable published revisions.
- **Suites and datasets.** Versioned test cases, prompts, assertions, deterministic graders and pinned data inputs.
- **Regression plans.** Saved plan configurations that pin a profile revision, suite, dataset, target, baseline, graders, thresholds and trial budget.
- **Runs and executions.** Durable executions with per-case trials, grader reasons, timings and evidence, plus cancellation, safe resume and linked reruns.
- **Baselines, regressions and captures.** Promoted reference runs, scoped baseline history and rollback, regression triage, and sanitized captures that can become draft cases with provenance.
- **Connections.** The Spectra server, agent targets, agent-server OAuth connections, model providers, tools, MCP connections and private runners.

## Hosted or self-hosted

- **Managed workspace.** Sign in with your KasiTek account, create or join a workspace, and run evaluations without setting up a server. Organisation workspaces and plan limits come from your KasiTek membership and entitlement snapshot.
- **Self-hosted server.** Connect the Spectra server you run from the browser. Hosted backend requests are never routed to your localhost, and your catalog, credentials and results stay on your server. The open-source evaluation engine and headless server live in `Kasitek-Labs/evals`.

## Before you start

You need a Spectra workspace. Hosted and local Spectra both use the shared KasiTek Ory sign-in; there is no separate development identity or fallback login. Local development points at the same local Ory stack using the deployment instructions in the product repository, not production credentials in this public guide.

To evaluate your own agent, you also need a target endpoint you are allowed to call and, when required, a workspace secret reference for its credential.

## Related products

- [Nexus](/nexus/) connects hosted Agent Servers for operations and approvals.
- [Ripple](/ripple/) is the business growth workspace.
- [Platform](/platform/) covers shared account, workspace, credential and billing questions.
- [Product telemetry & privacy](/platform/telemetry/) documents optional anonymous product telemetry and opt-out controls.
