---
title: Datasets and cases
description: Create versioned datasets, edit cases, and understand turns, graders, tags and severity in Spectra.
---

# Datasets and cases

A dataset is a versioned set of evaluation cases. Jobs always run against a dataset version, so editing cases creates a new version instead of changing an in-use version.

## Create a dataset

1. Open **Datasets** and select **New dataset**.
2. Enter a **Name** and choose the **Product** (Agents/Nexus, Growth/Ripple or Agency/Vessel).
3. Optionally add a **Description**.
4. Select **Create dataset**.

The dataset detail page shows the current version and its cases.

## Add and edit cases

Open a dataset and choose **New case** (or edit an existing case). A case can include:

- User turns that define the conversation or task.
- Graders that decide whether the result passed.
- Tags for filtering and analysis.
- Severity for prioritising failures.

When you save changes to an in-use dataset, Spectra creates a new version that copies the current cases. Existing jobs keep pointing at the version they ran against.

**Expected result:** the dataset list shows the new latest version number and case count, and new jobs can select that version.

## Save a failing trial as a case

From a job's **Trials** tab, select **Save as case** on a failing trial. Spectra adds the trial's user turns to a new dataset version. This is the fastest way to turn a production failure into a regression case.

## Good cases to start with

- A normal request that should succeed.
- A request with missing or ambiguous information.
- A request that triggers a guarded tool or external action.
- A previously failed case that should not regress.

Keep cases focused on one outcome. Use tags such as `billing`, `handoff` or `regression` so failures are easy to filter later.

## Common questions

**Why can't I edit a version?** Versions are immutable so existing jobs and comparisons remain reproducible. Edit the dataset to create a new version.

**Why is the case count different from my old job?** The job ran against an earlier version. Open the job's Config tab to see the resolved dataset version.

**Can I delete a dataset?** Use the delete action on the dataset detail page and confirm. Deleting a dataset does not rewrite artifacts already stored for completed jobs.
