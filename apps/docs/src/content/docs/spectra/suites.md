---
title: Suites and tasks
description: Edit Spectra suites and tasks, validate assertions, bind graders and publish immutable suite revisions.
---

# Suites and tasks

A suite contains the tasks, prompts and assertions used to evaluate an agent. Suites are versioned so historical jobs remain reproducible.

## Edit and publish

1. Open **Suites** and choose a suite, or create a new one.
2. Add, duplicate or delete tasks. Direct servers support multi-turn tasks with per-turn actions, approval policies and approval directives.
3. Write prompts and assertions, and bind the graders each task needs. Validation reports actionable field errors before you publish.
4. Save the draft. Review the published revision comparison before confirming publication.
5. Publish to create an immutable suite revision. Historical revisions remain available and linked from old jobs.

The editor warns before leaving with unsaved changes.

## Workspace limits

Direct self-hosted servers store canonical suite JSON and accept the full task schema: up to 20 turns, task metadata (`description`, `tags`, `polarity`, `critical`), environments (`none`, `temp-dir`, `mock-http`, `mock-mcp` with seed and policy fields), all grader families (`text`, `tool_calls`, `outcome_state`, `transcript_limits`, `approval_behavior`, `llm_rubric`, `effect_receipts`), grading weights and gates, `scoring`, `datasetRef`, `graderRefs` and `referenceSolution`.

Hosted workspaces run single-turn tasks with one deterministic text grader per task (`equals`, `contains` or `regex`), up to 500 tasks. Hosted suites do not store suite tags/kind, task metadata, environments, scoring, dataset or grader references, reference solutions or other grader families. Hosted import validation reports extra turns, missing text graders and unsupported graders; use a direct self-hosted server for the full task schema.

## Import and export

Export produces canonical `schemaVersion: "1.0"` suite JSON. Direct imports preserve the full task definition when saved back. Hosted imports validate the task structure and hosted limits before creating suite content.

## Related

- [Agent profiles](/spectra/agent-profiles/)
- [Regression plans](/spectra/regression-plans/)
- [Library](/spectra/library/)
