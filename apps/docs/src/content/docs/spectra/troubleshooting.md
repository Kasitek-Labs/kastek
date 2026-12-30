---
title: Troubleshooting
description: Resolve common Spectra sign-in, job, target, evidence and self-hosted connection issues.
---

# Troubleshooting

## Sign-in or workspace access fails

- Sign-in was cancelled or expired: start again from **Sign in** and return to your original deep link.
- You cannot see a team workspace: ask an owner to confirm your membership and role in **Settings → Members & invitations**.
- An action is denied: confirm your role in the workspace. Owners manage members and billing, editors author and publish, runners execute plans, and viewers have read-only access.
- Membership was revoked during an active session: reload. Server authorization is rechecked on requests and queued work.

## A job is queued or looks slow

- Check workspace concurrency and daily job limits in **Settings**.
- Check the job's concurrency: it caps simultaneous trials within that job. Actual parallelism is also limited by available worker pool capacity, so trials can stay queued even when the job requests more.
- A queued job may take a moment to appear in job detail; keep the dialog open while Spectra rechecks the server.
- Reload the page to resume progress; reconnect does not duplicate trials.
- If a private runner is offline, bring the worker back or reassign/revoke the runner. Hosted execution does not silently take over private-runner jobs.

## A target test fails

- Confirm the target URL is reachable from the execution host and uses HTTPS outside local development.
- Check the request and reply mapping and the referenced workspace secret.
- Recheck provider setup and test the connection again.
- Redirects to private networks and arbitrary commands are blocked by design.
- HTTPS failures in managed execution usually mean a certificate or hostname mismatch on the target.

## A comparison is blocked or has no verdict

- A missing baseline, incompatible input fingerprint, stale evidence, incomplete job or cancelled job never becomes passing. Review which inputs changed and rerun with matching inputs or promote a new baseline.
- Baseline promotion or rollback can fail if the active baseline changed elsewhere; reload and confirm the current baseline before retrying.

## A capture does not publish

- Preview the sanitized capture, select a destination suite and create the draft first. Publication is a separate explicit step.
- If a draft already exists for that trial, open the existing draft instead of submitting it again.

## A Nexus target cannot be saved or run

- `NEXUS_CONNECTION_NOT_FOUND`: the selected agent-server connection was removed. Reconnect the server under **Connections** and choose it again.
- `NEXUS_REVISION_NOT_FOUND` or `NEXUS_REVISION_NOT_DEPLOYED`: refresh the agent list and choose a published revision that has a deployment. Draft revisions and mutable `latest` aliases are not accepted.
- `NEXUS_DEPLOYMENT_REVISION_MISMATCH`: choose the deployment bound to the selected revision, or deploy that revision on the agent server first.
- `nexus_connection_unavailable` on a hosted worker: the connection was revoked, its credential is missing or the server key could not be decrypted. Reconnect or rotate the credential and resubmit.
- Localhost and private agent servers require a private runner. Confirm the job is assigned to an online runner and that the runner has the local `nexus_<connectionId>` credential.

## Trajectory evidence is unavailable or incomplete

- A queued or running trial may not have a trajectory yet. Wait for terminal status or read the partial state shown by the trial.
- Fixture and plain HTTP targets return only a final answer unless they report structured telemetry; their trajectory view explains that no immutable artifact was captured.
- Partial or converted evidence lists warnings and conversion losses next to its coverage. A missing field is unknown, not zero.
- Verification assertions distinguish failed conditions from permission failures, interrupted checks, unavailable evidence and verifier errors. An inconclusive assertion is not shown as passing.
- Historical jobs without ATIF v1.8 or v2 artifacts remain readable; their switches are shown as unavailable rather than synthesized.

## Evidence download is denied

- Evidence downloads require workspace authorization and are checked separately from the job view. Confirm you are in the correct workspace and have access.
- Retention may have expired old artifacts; check the retention information shown with the evidence.

## Self-hosted server connection fails

- Confirm the server URL is reachable from this browser and uses HTTPS for remote hosts.
- If the browser reports blocked local-network access, allow local-network access for the Spectra site or use an HTTPS address.
- If authorization was revoked, reconnect and authorize the server again. Disconnecting preserves server data; reconnect to see it again.
- Confirm the server version is supported and its capabilities include the workflow you are trying to use.

## Profile installation needs attention

- A required tool must resolve to a currently authorized destination tool. Select the account explicitly when multiple accounts match. A name match or registry listing does not grant permission.
- Complete **Connect** or **Reconnect** on the destination server, return to the installation dialog and refresh readiness. Keep existing shared connections when repairing one installation.
- An uncertain or already-in-progress request must be checked on the destination server before retrying. Reusing the same key does not restart an uncertain operation; a fresh key should be used only after reconciliation.
- An upgrade or rebind that adds access needs fresh permission approval. Canceling authorization does not approve those changes.
- A pre-launch check blocks disconnected servers, revoked access or changed tool schemas before queuing a job. Reconnect the account on the server or choose **Rebind** on the installation to review and approve a current binding without republishing an unchanged profile. Spectra never falls back to a different account or broadens permissions automatically.
- Unsupported Agno tool registrations must be installed on the AgentOS runtime first. A saved HTTP endpoint declaration alone does not make a callable tool.
