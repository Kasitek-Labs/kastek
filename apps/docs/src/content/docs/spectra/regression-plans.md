---
title: Regression plans
description: Pin profile, suite, dataset, target and baseline inputs in Spectra regression plans, then launch, resume, cancel or rerun executions.
---

# Regression plans

A regression plan is a saved, versioned configuration for an evaluation. Each execution records the exact inputs it used so comparisons stay explainable.

## Create and configure a plan

1. Open **Regression plans**.
2. Create a plan from a preset or JSON, or duplicate an existing plan.
3. Choose the mode:
   - **Agent change** explicitly identifies the candidate profile revision. Use it to compare two profile revisions.
   - **Platform release** holds the profile revision fixed. Change only the platform or runner input you intend to test.
4. Select the profile revision, suite and data revisions, target, baseline, graders, thresholds and trial budget.
5. Validate the configuration and review the effective plan before launching. The effective plan shows the pinned inputs and fingerprints that will be recorded.

The plan list shows status, freshness, last execution and the latest verdict. Plans can be edited, duplicated or archived.

## Execute safely

- **Quick smoke** runs a small check when configured for the plan.
- **Launch** queues a new execution with the pinned inputs.
- Progress survives reload. Reopen the plan or execution to follow an in-flight run.
- **Cancel** stops an execution that should not continue. Cancelled and incomplete executions never become a passing verdict.
- **Resume** continues an execution safely without repeating uncertain external writes.
- **Rerun** creates a new execution linked to the previous one so history shows that it is a rerun, not a resumed execution.

## Comparison rules

Spectra records immutable input fingerprints and displays what changed. A comparison is flagged as incompatible when unrelated inputs differ, such as a different suite revision, dataset, target or grader set. Missing baselines, incompatible inputs, stale evidence, incomplete runs and cancelled runs never resolve to a passing verdict.

## Related

- [Suites](/spectra/suites/)
- [Runs and baselines](/spectra/runs-and-baselines/)
- [Regressions and captures](/spectra/regressions-and-captures/)
