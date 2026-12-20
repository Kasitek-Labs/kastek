---
title: Library
description: Manage Spectra datasets, deterministic graders and reusable evaluation resources with revision history.
---

# Library

**Library** holds reusable resources that plans and suites reference: dataset revisions and deterministic grader definitions.

## Datasets

1. Open **Library** and choose **Datasets**.
2. Import a dataset and review the preview and validation result.
3. Select a revision and pin it for use in plans, or unpin it when it should no longer be the preferred default.
4. Browse revision history. Existing plan executions keep the exact revision and fingerprint they pinned.

## Graders

Deterministic grader types are available without a hosted judge. Create a grader definition, qualify it against samples, and inspect its persisted qualification state.

When a grader changes, invalidate or recalibrate it from Library and review the history. Grader credentials, if any, remain scoped to the execution host and are referenced from workspace secrets rather than embedded in grader definitions.

## Related

- [Suites](/spectra/suites/)
- [Regression plans](/spectra/regression-plans/)
- [Connections](/spectra/connections/)
