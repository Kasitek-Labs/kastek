---
title: Spectra
description: Spectra AI Evals Platform documentation. Formerly KasiTek Evals.
---

<span class="product-kicker">Spectra by KasiTek · AI Evals Platform</span>

# Spectra

Spectra is the evaluation control plane for agents. Use it to create isolated sandbox environments or connect a deployed product API, define versioned datasets, run jobs against agents, and inspect trials, verifier evidence, comparisons, calibration and artifacts.

Spectra does not own production product data, agent configuration, chat endpoints or a local evaluation database. It records environments and references, runs evaluations, and stores job evidence privately.

<div class="product-links">
  <a class="product-link" href="/spectra/quickstart/"><strong>Quickstart</strong><span>Open an environment and start a first job.</span></a>
  <a class="product-link" href="/spectra/environments/"><strong>Environments</strong><span>Create sandboxes or connect a deployed API.</span></a>
  <a class="product-link" href="/spectra/datasets/"><strong>Datasets and cases</strong><span>Version cases, turns, graders and tags.</span></a>
  <a class="product-link" href="/spectra/jobs/"><strong>Run a job</strong><span>Choose a dataset, agents, attempts and judge.</span></a>
  <a class="product-link" href="/spectra/results/"><strong>Results and comparisons</strong><span>Read pass rates, trials, evidence and regressions.</span></a>
  <a class="product-link" href="/spectra/troubleshooting/"><strong>Troubleshooting</strong><span>Recover setup, job and artifact problems.</span></a>
</div>

## What you can do in Spectra

- **Environments.** Create a local Agents sandbox or a Growth/Ripple sandbox with a paired Agents runtime, or connect a deployed product API.
- **Agent configuration.** Create and version agent profiles, apply a version to a sandbox, and open published agents in chat.
- **Datasets.** Define versioned case sets with turns, graders, tags and severity. New versions copy the current cases so an in-use version stays immutable.
- **Jobs.** Run a dataset against one or more agents with `k` attempts per case and a judge model.
- **Results.** Read pass rate with a Wilson 95% interval, `pass@k`, `pass^k`, case outcomes, verifier counts, tool usage, failures, job history, comparisons and calibration.
- **Evidence.** Inspect trial trajectories, verifier grades, transcripts, config and collected artifacts; save a failing trial as a new case.

## Before you start

You need:

- Access to a Spectra deployment. Customer sign-in is being rolled out; ask your KasiTek contact for preview access.
- For **Create sandbox**, a deployment with the local provisioner configured. If provisioning is not available, use **Connect API** or ask your administrator.
- For **Connect API**, a deployed product base URL and either a connected sandbox owner session or an application credential.

<aside class="starlight-aside starlight-aside--note">
<p class="starlight-aside__title">Formerly KasiTek Evals</p>
<p class="starlight-aside__content">Spectra was previously called KasiTek Evals. Package names, API routes and environment names that still use <code>evals</code> are unchanged.</p>
</aside>

## Related products

- [Nexus](/nexus/) manages Agent Servers and agent operations.
- [Ripple](/ripple/) is the business growth workspace.
- [Vessel](/vessel/) is the white-label agency platform.
