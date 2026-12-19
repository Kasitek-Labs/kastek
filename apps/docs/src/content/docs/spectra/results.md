---
title: Results and comparisons
description: Interpret pass rate, pass@k, pass^k, trials, verifier evidence, comparisons, calibration and artifacts in Spectra.
---

# Results and comparisons

Spectra stores evaluation evidence so a result can be inspected and compared later. The job detail page is the starting point.

## Summary metrics

- **Pass rate** — the share of evaluated cases that passed, shown with a Wilson 95% interval. The interval is wide with few cases; do not treat small samples as precise.
- **pass@k** — the chance that at least one of `k` attempts succeeds. It rewards finding any success.
- **pass^k** — the chance that all `k` attempts succeed. It rewards consistency and is usually lower than pass@k.
- **Case outcomes** — pass, fail, skipped or incomplete counts by case.
- **Verifier counts** — how many times each verifier passed or failed.
- **Tool usage** — which tools the agents called and how often.
- **Failures** — the cases and trials that did not pass.
- **History** — recent runs in the same batch or comparison family.

## Inspect a trial

Open **Trials** and choose a trial. Tabs show:

- **Trajectory** — the steps the agent took.
- **Verifier** — each verifier's verdict and evidence.
- **Transcript** — the recorded conversation.
- **Config** — the resolved configuration for the trial.
- **Artifacts** — collected files and download links.

A failed or cancelled job keeps partial evidence that you can export.

## Compare with a baseline

1. Open a completed job.
2. Select **Compare**.
3. Choose a completed baseline.
4. Select **Compare**.

Spectra lists regressions first, then fixed and unchanged cases, with judge score deltas. A regression is a case that passed in the baseline and failed in the current job. A fix is the reverse.

Comparisons are only meaningful when the dataset, graders and judge are comparable. If you changed the dataset version or judge model, note that in your review before drawing conclusions.

## Calibration

When judge grades exist, **Calibration** shows human agreement with the judge verdicts. Use it to spot a judge that disagrees with reviewers. Calibration does not replace human review of high-impact failures.

## Artifacts

The **Artifacts** tab lists the job bundle file tree, sizes and downloads. For terminal jobs, generate or regenerate the bundle if files are missing. A trial's **Artifacts** tab lists files collected for that trial.

## Limits

- Infrastructure failures and skipped observations are not passes. Read trial status and evidence before comparing pass rates.
- Spectra stores evaluation transcripts, traces, verifier evidence and job bundles as private evidence under the deployment's job directory, isolated from production customer databases.
- Future policy gates are outside the current reference; use the results as evidence for review, not as an automatic release gate unless your team adds one.

See [Spectra concepts](/spectra/concepts/) for data ownership and storage.
