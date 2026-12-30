---
title: Regression plans
description: Pin profile, suite, dataset, target and baseline inputs in Spectra regression plans, then launch, resume, cancel or rerun jobs.
---

# Regression plans

A regression plan is a saved, versioned configuration for an evaluation. Each job records the exact inputs it used so comparisons stay explainable.

## Create and configure a plan

1. Open **Regression plans**.
2. Create a plan from a preset or JSON, or duplicate an existing plan.
3. Choose the mode:
   - **Agent change** explicitly identifies the candidate profile revision. Use it to compare two profile revisions.
   - **Platform release** holds the profile revision fixed. Change only the platform or runner input you intend to test.
4. Select the profile revision, suite and dataset revisions, target, baseline, graders, thresholds and trial budget.
5. Validate the configuration and review the effective plan before launching. The effective plan shows the pinned inputs and fingerprints that will be recorded.

The plan list shows status, freshness, last job and the latest verdict. Plans can be edited, duplicated or archived.

## Execute safely

- **Quick smoke** runs a small check when configured for the plan.
- **Launch** queues a new job with the pinned inputs.
- Progress survives reload. Reopen the plan or job to follow an in-flight job.
- **Cancel** stops a job that should not continue. Cancelled and incomplete jobs never become a passing verdict.
- **Resume** continues a job safely without repeating uncertain external writes.
- **Rerun** creates a new job linked to the previous one so history shows that it is a rerun, not a resumed job.

## Comparison rules

Spectra records immutable input fingerprints and displays what changed. A comparison is flagged as incompatible when unrelated inputs differ, such as a different suite revision, dataset, target or grader set. Missing baselines, incompatible inputs, stale evidence, incomplete jobs and cancelled jobs never resolve to a passing verdict.

## Related

- [Suites](/spectra/suites/)
- [Jobs and baselines](/spectra/runs-and-baselines/)
- [Regressions and captures](/spectra/regressions-and-captures/)
