---
title: Quickstart
description: Sign in to Spectra, connect a real agent target, create a suite, save a baseline and evaluate changes with a regression plan.
---

# Quickstart

Connect a real agent server, HTTP endpoint, or CLI runtime to run repeatable evaluations, compare results against a baseline, and track regressions.

## 1. Sign in and open a workspace

1. Open Spectra and choose **Sign in**.
2. Sign in with your KasiTek account, or connect a self-hosted Spectra server if you are evaluating an installation you run yourself.
3. Select the workspace you want to use, or create a new workspace from the workspace picker.

Workspace identity is shown in the sidebar. Switching workspace clears cached data, pending requests and subscriptions from the previous workspace.

## 2. Connect an agent and run your first evaluation

1. Open **Connections & runners** to connect a Nexus or Agno agent server, or open **Targets** to add an HTTP JSON endpoint or Codex/OpenCode runtime.
2. Open **Suites** and create a suite with your tasks, expected replies, and grader bindings.
3. Choose **New job** in the toolbar and select your suite and target, or use a regression plan from **Regression plans**. For a quick job, set **Concurrency** to cap simultaneous trials (default 4).
4. Follow the job until it completes and a signed gate verdict is shown.
5. Open the job to inspect each task, the expected and actual reply, grader reasons, timing and cost.
6. Promote the completed job to a baseline from the baseline or evidence view.

## 3. Evaluate your own agent

1. Open **Targets** and add the agent endpoint you are allowed to test. Map the request and reply, test the connection, then save it.
2. Store any target credential as a workspace secret and reference it from the target. Do not paste secrets into prompts, task text or documentation.
3. Open **Agent profiles**, create a profile for your agent, save the draft, validate it and publish an immutable revision.
4. Open **Suites** to adjust tasks, assertions and grader bindings, or import a dataset from **Library**.
5. Open **Regression plans**, choose the profile revision, suite, dataset, target, baseline, graders, thresholds and trial budget, review the effective plan, then launch.
6. Reload or return later to check progress. Open the completed job to compare it with the baseline and see which tasks changed.

## 4. Check a self-hosted server instead

If your data must stay on infrastructure you control, choose **Self-hosted servers** on the sign-in page or from the sidebar. Enter your server URL and authorize the connection, confirm the detected workspace and capabilities, then use the same hosted interface backed by your server. Hosted Spectra never calls your server; the browser talks to it directly.

## Next steps

- [Agent profiles](/spectra/agent-profiles/)
- [Regression plans](/spectra/regression-plans/)
- [Jobs and baselines](/spectra/runs-and-baselines/)
- [Regressions and captures](/spectra/regressions-and-captures/)
