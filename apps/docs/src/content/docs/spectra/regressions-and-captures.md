---
title: Regressions, triage and captures
description: Triage Spectra regressions, turn sanitized trial captures into draft cases with provenance, and export evidence.
---

# Regressions, triage and captures

**Regressions & triage** tracks cases that changed or failed compared with a baseline. **Captures & evidence** turns a sanitized failing trial into a candidate test case and provides checksummed evidence exports.

## Triage regressions

1. Open **Regressions & triage**.
2. Filter by status, ownership, age, classification or delta, and open a regression to inspect linked runs, bundles, traces and history.
3. Assign an owner and confirm or classify the regression.
4. Add notes as you investigate.
5. Resolve or waive the regression. A reason is required for both actions.
6. Reopen a resolved or waived regression when more work is needed.

Transitions are enforced on the server and retain actor, time and history. A waiver records a decision; it never rewrites the underlying failing result.

## Create a case from a capture

1. Open **Captures & evidence** and select a failing trial.
2. Preview the sanitized capture content. Spectra redacts configured secret values before you review it.
3. Choose a destination suite and create a draft case with provenance linking it to the source trial.
4. Review the draft, edit it if needed, and publish explicitly. Publishing creates a new suite revision.
5. Rerun the plan or suite to confirm the new case behaves as expected.

Duplicate submissions are prevented during review. Private captures are never uploaded automatically; you choose when to create a draft and publish it.

## Evidence

Open evidence for a run or regression to preview and export the report, inspect the manifest and bundle files, verify checksums, copy the CI command and review retention information. Evidence links identify the exact run and baseline they describe.

## Related

- [Runs and baselines](/spectra/runs-and-baselines/)
- [Suites](/spectra/suites/)
- [Connections](/spectra/connections/)
