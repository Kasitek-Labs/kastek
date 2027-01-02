---
id: platform-release-notes
title: Platform Release Notes
sidebar_position: 3
owner: platform-ops
last_reviewed: 2026-12-26
---

# Platform Release Notes

This file is the consolidated platform changelog and the source for published GitHub Release notes.
Component packages retain their independent versions; the platform version in `VERSION` and the
`platform-vX.Y.Z` tag identify the coordinated platform release.

## Preparing a release entry

1. Select the platform version in `VERSION`. Component package versions remain independent.
2. Add one entry at the top of this file using the exact heading format `## [X.Y.Z] - YYYY-MM-DD`:

   ```md
   ## [0.9.12] - 2026-12-31

   ### Summary
   - Brief description of the affected products and user surfaces.

   ### Component and dependency changes
   - Relevant component versions, package changes, or `None`.

   ### Migrations and operator instructions
   - Required migration order, operator action, or `None`.

   ### Validation and deployment
   - Source commit, required CI run, and selected deployment run links. List image digests or
     frontend deployment identifiers where available. Report failed or incomplete selected targets
     plainly.

   ### Recovery
   - Rollback or forward-fix notes when needed.
   ```

3. Keep the date a valid calendar date and do not leave the entry empty.
   `node scripts/release-version.mjs check` validates `VERSION`, the matching `platform-vX.Y.Z` tag
   when running from a tag (including tag pushes), and the dated entry. It runs in the release-version
   workflow and is reused by the deployment workflows.
4. Run `pnpm release:check` and `pnpm test:release`, and include the entry with the `VERSION` change.
   Normal pull-request CI only runs this lightweight validation.
5. Create the matching `platform-vX.Y.Z` tag only after the candidate commit passes the existing
   required CI and staging checks. Do not move or delete release tags.

## Publishing GitHub release notes

Publishing is a manual tagged-source procedure after required CI and the selected deployments for the
exact release commit have finished. It does not run another test suite or collect a cross-repository
manifest.

1. Resolve the exact source commit for the existing tag:

   ```bash
   git fetch --force --tags origin
   git rev-parse "refs/tags/platform-vX.Y.Z^{commit}"
   ```

   Confirm `VERSION` at that commit matches `X.Y.Z` and the dated entry above is present in that
   commit. If the tag does not match, stop; do not publish notes for a different SHA.
2. Verify required CI for the exact commit SHA. List the existing `Monorepo validation` runs and
   require one whose `headSha` equals the tag commit and whose conclusion is `success`:

   ```bash
   gh run list --workflow monorepo.yml --commit <SHA> \
     --json databaseId,headSha,status,conclusion,url
   ```

   If no run exists for that exact SHA, dispatch `Monorepo validation` once for the existing tag and
   wait for it to finish:

   ```bash
   gh workflow run monorepo.yml --ref platform-vX.Y.Z
   ```

   Reuse that result. If CI failed, retry only the failed jobs or fix the failure; do not publish
   release notes while required CI for the tag commit is not successful.
3. List the selected deployments for the same commit from existing workflow runs. Use only runs whose
   `headSha` matches `<SHA>`:

   ```bash
   gh run list --commit <SHA> \
     --json workflowName,headSha,status,conclusion,url
   ```

   - `Build and deploy`: link the run or runs containing the selected staging or production jobs, and
     copy the existing image digests and image groups from the build job output where available.
   - `Deploy frontends`: link the run containing the selected app jobs, and copy the promoted frontend
     deployment URLs and identifiers from the existing Vercel deployment output where available.

   Record only the targets selected for this release. A release is not required to include every
   frontend or both environments. Report any failed or missing selected target plainly in the entry
   instead of describing the release as complete.
4. Complete the dated entry's `Validation and deployment` section with:

   - Source commit link `https://github.com/Kasitek-Labs/kasitek/commit/<SHA>`.
   - The successful required CI run link for that commit.
   - Links to the selected `Build and deploy` and `Deploy frontends` runs, plus available image
     digests and frontend deployment identifiers.
5. Publish the GitHub Release for the existing immutable tag using the completed entry as the notes.
   Copy the matching dated entry into a temporary Markdown file, for example
   `/tmp/platform-vX.Y.Z-notes.md`, and create or update the release:

   ```bash
   gh release create platform-vX.Y.Z --title "KasiTek Platform platform-vX.Y.Z" \
     --notes-file /tmp/platform-vX.Y.Z-notes.md --verify-tag
   # If the GitHub Release already exists for this tag:
   gh release edit platform-vX.Y.Z --title "KasiTek Platform platform-vX.Y.Z" \
     --notes-file /tmp/platform-vX.Y.Z-notes.md
   ```

   Failures are reported plainly. Retry the failed publication step for the same tag; never move or
   delete the tag or overwrite a released package version.

## Workflows and timing

- **Release version** (`release-version.yml`, 10 minute timeout) validates `VERSION`, the matching
  release tag on tag pushes, and the dated entry. It runs on pull requests that change release files,
  on pushes to `main`, and on `platform-v*` tags. It runs the lightweight release-validation tests,
  not deployment checks.
- **Build and deploy** and **Deploy frontends** run the same version validation before selecting
  deployment targets, so an invalid `VERSION`, a mismatched tag ref, or a missing release entry stops
  promotion before any build or deployment. Their existing production environments, approvals,
  Coolify verification, Vercel candidate checks, and rollback logic are unchanged. They do not upload
  release metadata artifacts.
- **Publishing release notes** is the manual procedure above. It runs only during release preparation
  after the tag and selected deployments exist; it is not a pull-request check.

## Existing recovery and rollback steps

- `scripts/hosting/coolify-deploy.mjs` verifies updated application state and production health
  endpoints, then restores each changed Coolify service's previous `docker_compose_raw` and
  redeploys it when verification fails. Staging verification relies on Coolify application state
  because staging endpoints are IP-restricted.
- Vercel frontend deployments use immutable prebuilt deployment URLs; promote the previous verified
  deployment URL when a frontend rollout must be reversed.
- Database migrations run as one-shot services before applications and are expand/contract
  compatible. Rolling back images does not reverse applied schema changes; use the restore
  procedure in
  [Service deployment ownership](./deployment-topology.md#database-backups) or a forward fix.
- Rehearse recovery only when migrations, deployment logic, or recovery behavior changes; routine
  releases reuse these documented steps.

## Platform releases

## [0.9.12] - 2027-01-02

### Summary
- Central subscription billing lifecycle, catalog enforcement, checkout/webhook hardening, invoices, admin recovery, and shared seat/count admission across Ripple, Nexus, Spectra and Vessel.
- Nexus conversations observability and operator workspace in Cloud/Nexus and Agent Server, including scoped conversation APIs, managed entitlements, managed web search and the hosted conversations UI.
- Dependent Agents and Evals changes add conversation management, managed entitlement enforcement, native suite requirements and hosted async rubric judge pass-through; the Evals host artifact is vendored for Spectra.

### Component and dependency changes
- Kasitek platform release combines the local billing/subscription and Nexus conversations release line with the current `origin/main` history via a merge commit; shared contracts, server-support, dashboard and Console changes are included.
- Agent Server and Evals changes are released from their own repositories; Agent Server retains its independent package version and image digest identity.

### Migrations and operator instructions
- Growth, Cloud, Spectra and Agency schema changes are applied by their release one-shot migration jobs; Agent Server migration `0084_conversation_management` runs through the Nexus runtime migrate service.
- Central Billing production deployment requires the separately provisioned production Billing database and hostname, live-mode secrets and Paystack plan codes, then Billing migrations `001`–`020` in order. Migration `010_unified_kasitek_platform` has a fail-closed legacy-data preflight: populated legacy targets require a preserving rehearsal/migration and must never be reset or bypassed. Do not enable live checkout until the rollout runbook steps are complete.

### Validation and deployment
- Release candidate is the merge commit on this release branch; required `Monorepo validation`, secret scan, release-version and product checks are run for the merged commit. Staging and production deployment run links and image digests are recorded from the selected GitHub Actions runs for the exact release commit.

### Recovery
- Roll back application images to the previous Coolify digests and frontend aliases to the previous verified Vercel deployment; retain applied additive migrations. Stop live checkout by retiring active plan versions and restoring prior Paystack webhook configuration while preserving subscriber and invoice history.

## [0.9.11] - 2026-11-16

### Summary
- Baseline platform record for the tagged `platform-v0.9.11` release, covering Ripple (Growth),
  Nexus (Cloud), Vessel (Agency), shared platform services, Agents, and Labs sites.

### Component and dependency changes
- Component packages retain their independent versions; the platform version does not align
  component package versions.

### Migrations and operator instructions
- No additional migration or operator instruction is recorded for this baseline entry.

### Validation and deployment
- Historical release record created before consolidated release-note preparation; use the existing
  deployment run history and source commit `521de55c764decc31a71798b967964ffd9d252a0` for details.

### Recovery
- Use the existing Coolify compose rollback and Vercel deployment rollback steps documented above.
