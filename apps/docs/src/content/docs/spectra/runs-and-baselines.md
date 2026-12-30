---
title: Jobs and baselines
description: Inspect Spectra job trials and traces, compare candidate jobs, and promote or roll back scoped baselines.
---

# Jobs and baselines

A job records the trials and evidence produced by an evaluation. Baselines are reference jobs that future candidates are compared against.

## Inspect a job

1. Open **Jobs** and select a job, or open a job from **Regression plans**.
2. Tasks come first. Use the task filters to focus on failures or errors, then open a trial to inspect inputs, outputs, grader reasons, timings, cost and retries.
3. The job header identifies the suite and target. The task table shows execution status and available metrics. Missing measurements appear as `—`.
4. Open **Trajectory** inside a trial to inspect ordered messages, model calls, tool/MCP actions, observations, errors, retries, nested agents and final output. Parallel actions in the same step stay grouped. Filter all steps, messages, model calls, tools or errors. Large traces show the first 50 steps until you choose to show all.
5. Expand **Trace details** to see the source format, native versus converted source, producer, capture mode and per-field coverage. Missing or partial evidence is shown explicitly, and an unavailable or empty trace is never presented as proof that no tools were used.
6. Expand a step to review sanitized arguments, observations, timestamps, tokens, cost, model identity and linked event IDs. Grading and independent verifier assertions remain in the task’s Grading tab, with expected/observed conditions, verifier version and spec digest, error categories (for example `unavailable_evidence` versus `assertion_failed`) and linked evidence references.
7. Open **Files** and select a file to preview or download it. The task section includes the trial record, trajectory response and any captured ATIF v2 trajectory and event files. Job evidence and stored artifacts apply to the whole job.
8. Job links persist across reloads and restarts. Reconnecting the event stream does not duplicate trials.
9. Stop a job that should not continue. Stopped jobs are recorded as cancelled.
10. Download job evidence through the authorized artifact route when you need an export.

## Concurrent evaluations

A workspace accepts up to four active jobs by default. This admission limit does not set trial execution parallelism. Each Spectra worker loop executes one trial at a time. Multiple workers can claim different trials concurrently.

For Agent Server targets, each trial creates a separate session with temporary memory. Turns within that trial share its session. Sessions isolate conversation history, while tools, knowledge and external resources can remain shared. Sessions are retained after completion.

## Compare

Open **Compare** or a job's comparison view to select comparable jobs. Spectra shows per-task deltas and side-by-side traces. Use retry when report loading fails, and export results when you need a copy. Incompatible comparisons are flagged rather than presented as equivalent.

## Baselines

1. Choose a completed job and promote it to a baseline for the relevant scope.
2. Confirm the promotion. Spectra checks for a current-baseline conflict and your workspace permission before changing the active baseline.
3. Browse baseline history to see previous baselines and the audit record.
4. To roll back, select an earlier baseline and confirm the rollback. Prior evidence is preserved; rollback changes which baseline is active, not what already ran.

Baseline actions are scoped, so a baseline for one suite or plan does not overwrite an unrelated scope.

## Related

- [Regression plans](/spectra/regression-plans/)
- [Regressions and captures](/spectra/regressions-and-captures/)
- [Agent profiles](/spectra/agent-profiles/)
