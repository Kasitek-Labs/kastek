---
title: Troubleshooting
description: Resolve common Spectra sign-in, run, target, evidence and self-hosted connection issues.
---

# Troubleshooting

## Sign-in or workspace access fails

- Sign-in was cancelled or expired: start again from **Sign in** and return to your original deep link.
- You cannot see a team workspace: ask an owner to confirm your membership and role in **Settings → Members & invitations**.
- An action is denied: confirm your role in the workspace. Owners manage members and billing, editors author and publish, runners execute plans, and viewers have read-only access.
- Membership was revoked during an active session: reload. Server authorization is rechecked on requests and queued work.

## A run is queued or looks slow

- Check workspace concurrency and daily run limits in **Settings**.
- A queued execution may take a moment to appear in execution detail; keep the dialog open while Spectra rechecks the server.
- Reload the page to resume progress; reconnect does not duplicate trials.
- If a private runner is offline, bring the worker back or reassign/revoke the runner. Hosted execution does not silently take over private-runner jobs.

## A target test fails

- Confirm the target URL is reachable from the execution host and uses HTTPS outside local development.
- Check the request and reply mapping and the referenced workspace secret.
- Recheck provider setup and test the connection again.
- Redirects to private networks and arbitrary commands are blocked by design.
- HTTPS failures in managed execution usually mean a certificate or hostname mismatch on the target.

## A comparison is blocked or has no verdict

- A missing baseline, incompatible input fingerprint, stale evidence, incomplete run or cancelled run never becomes passing. Review which inputs changed and rerun with matching inputs or promote a new baseline.
- Baseline promotion or rollback can fail if the active baseline changed elsewhere; reload and confirm the current baseline before retrying.

## A capture does not publish

- Preview the sanitized capture, select a destination suite and create the draft first. Publication is a separate explicit step.
- If a draft already exists for that trial, open the existing draft instead of submitting it again.

## Evidence download is denied

- Evidence downloads require workspace authorization and are checked separately from the run view. Confirm you are in the correct workspace and have access.
- Retention may have expired old artifacts; check the retention information shown with the evidence.

## Self-hosted server connection fails

- Confirm the server URL is reachable from this browser and uses HTTPS for remote hosts.
- If the browser reports blocked local-network access, allow local-network access for the Spectra site or use an HTTPS address.
- If authorization was revoked, reconnect and authorize the server again. Disconnecting preserves server data; reconnect to see it again.
- Confirm the server version is supported and its capabilities include the workflow you are trying to use.
