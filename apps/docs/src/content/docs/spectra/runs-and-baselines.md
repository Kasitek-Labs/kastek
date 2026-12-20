---
title: Runs and baselines
description: Inspect Spectra run trials and traces, compare candidate runs, and promote or roll back scoped baselines.
---

# Runs and baselines

A run records the trials and evidence produced by an evaluation. Baselines are reference runs that future candidates are compared against.

## Inspect a run

1. Open **Runs** and select a run, or open an execution from **Regression plans**.
2. Review progress, per-case trials, inputs and outputs for each turn, traces, timings, grader reasons, retries and errors.
3. Run links persist across reloads and restarts. Reconnecting the event stream does not duplicate trials.
4. Stop a run that should not continue. Stopped runs are recorded as cancelled.
5. Download evidence through the authorized artifact route when you need an export.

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
