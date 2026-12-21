---
title: Runs and baselines
description: Inspect Spectra run trials and traces, compare candidate runs, and promote or roll back scoped baselines.
---

# Runs and baselines

A run records the trials and evidence produced by an evaluation. Baselines are reference runs that future candidates are compared against.

## Inspect a run

1. Open **Runs** and select a run, or open an execution from **Regression plans**.
2. Cases come first. Use the case filters to focus on failures or errors, then open a trial to inspect inputs, outputs, grader reasons, timings, cost and retries.
3. The run header shows the pinned suite and target, including a Nexus badge with the agent, revision, deployment, model override and server identity when pinned. Sample fixtures are labelled as scripted before launch; HTTP targets do not invent internal model counts.
4. Open **Trajectory** inside a trial to inspect ordered messages, model calls, tool/MCP actions, observations, errors, retries, nested agents and final output. Parallel actions in the same step stay grouped. Filter all steps, messages, model calls, tools or errors. Large traces show the first 50 steps until you choose to show all.
5. The trajectory header reports the source format, native versus converted source, producer, capture mode and per-field coverage. Missing or partial evidence is shown explicitly, and an unavailable or empty trace is never presented as proof that no tools were used.
6. Expand a step to review sanitized arguments, observations, timestamps, tokens, cost, model identity and linked event IDs. Grading and independent verifier assertions remain in a separate Verification panel above the agent trajectory, with expected/observed conditions, verifier version and spec digest, error categories (for example `unavailable_evidence` versus `assertion_failed`) and linked evidence references.
7. When ATIF v2 evidence was captured, download the sanitized consolidated trajectory (`?format=atif-v2`) or event stream from the trial endpoint. Historical ATIF v1.8 evidence remains viewable and is labelled legacy.
8. Run links persist across reloads and restarts. Reconnecting the event stream does not duplicate trials.
9. Stop a run that should not continue. Stopped runs are recorded as cancelled.
10. Download run evidence through the authorized artifact route when you need an export.

## Compare

Open **Compare** or a run's comparison view to select comparable runs. Spectra shows per-case deltas and side-by-side traces. Use retry when report loading fails, and export results when you need a copy. Incompatible comparisons are flagged rather than presented as equivalent.

## Baselines

1. Choose a completed run and promote it to a baseline for the relevant scope.
2. Confirm the promotion. Spectra checks for a current-baseline conflict and your workspace permission before changing the active baseline.
3. Browse baseline history to see previous baselines and the audit record.
4. To roll back, select an earlier baseline and confirm the rollback. Prior evidence is preserved; rollback changes which baseline is active, not what already ran.

Baseline actions are scoped, so a baseline for one suite or plan does not overwrite an unrelated scope.

## Related

- [Regression plans](/spectra/regression-plans/)
- [Regressions and captures](/spectra/regressions-and-captures/)
- [Agent profiles](/spectra/agent-profiles/)
