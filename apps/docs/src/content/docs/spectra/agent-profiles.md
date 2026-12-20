---
title: Agent profiles
description: Create, validate, publish, duplicate, archive and restore versioned Spectra agent profiles.
---

# Agent profiles

An agent profile describes the agent under evaluation: its model, target bindings, tools and related configuration. Profiles are versioned so plans and baselines can reference an immutable published revision.

## Work with profiles

1. Open **Agent profiles**.
2. Search and filter the inventory by name, ID, lifecycle, suite, plan or baseline.
3. Create a profile from scratch or import JSON. Imports are validated and previewed before anything is saved.
4. Edit the draft and save it. A draft never changes a published revision or any run already linked to one.
5. Validate the draft for model, target, tool and binding issues. Validation checks configuration and does not grant tool permissions or export secrets.
6. Publish the draft to create an immutable revision with its inputs and fingerprint.
7. Use **History** to browse revisions and restore an earlier revision as the next revision when needed. IDs and historical links remain stable.

You can duplicate a profile, attach or detach suites, and archive or restore it. Archived profiles keep their history and can be restored later.

## Preflight and launch

Before launching a regression plan, use preflight to confirm the selected profile revision, target, suite, dataset, baseline and grader bindings resolve. If preflight reports a missing binding or incompatible input, fix the draft or plan inputs before launching.

## Prompt to edit safely

Editing a draft is safe; publishing changes the revision new plans use. Use the discard action or confirm before leaving a dirty form so untracked edits are not lost accidentally.

## Related

- [Regression plans](/spectra/regression-plans/)
- [Suites](/spectra/suites/)
- [Runs and baselines](/spectra/runs-and-baselines/)
