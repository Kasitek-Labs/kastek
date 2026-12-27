# Spectra profile installation with Agent Server connections

**Proposed implementation · 0 of 28 tasks complete.** Check each item when its acceptance condition is met. Record the commit and focused evidence under the relevant phase. Keep a single checklist across the kastek and agents repositories.

## Product decision

Connect a tool once per Agent Server tenant. When installing a published profile, select an existing connection and approve the specific tools that agent may use. Credentials, provider authorization, tool execution and revocation stay on the destination Agent Server. Spectra stores the evaluation setup and a reference to the installation. Nexus remains the management UI. No new central vault or credential transfer.

An existing agent selected for evaluation keeps its current tools. Evaluating it must never install a profile, change permissions or prompt for unrelated integrations. A new installation on another server needs its own bindings, even when account names match.

**First working example.** A published support profile requires ticket lookup and optionally uses documentation search. The operator selects a server, chooses the existing support account, skips search and approves lookup only. A test run records the lookup against the installed revision. Revoking lookup on the server prevents the next use. No second provider login occurs while the original grant is valid.

## 1. Establish the contract first

- [ ] Trace managed and direct profile publication, target selection, installation, execution and cleanup. Document which runtime owns each path. Preserve the existing Agno deployment in `products/spectra/api/src/environment-runner.ts`.
- [ ] Inventory Agent Server routes in `agents/apps/api/src/app.ts` and Nexus bindings in `products/cloud/web/src/nexus-ui/toolBindings.ts`. Verify which paired identities can list, authorize, bind and install. Record missing operations before adding endpoints.
- [ ] Trace all consumers of Spectra custom tools, MCP and web search in managed, direct, CLI and runner code. Classify each as used, unused or unresolved before retiring any UI or storage.
- [ ] Agree a versioned capability contract and fixtures across both repos. Distinguish listing existing agents, tool discovery, connection setup and profile installation. Older servers retain existing evaluation access and show why installation is unavailable.

## 2. Declare portable requirements in Spectra

- [ ] Extend published revisions with stable requirement ID, provider or protocol, tool operation, compatible schema/version, required permissions and required/optional status. Exclude secrets, account identifiers and destination-specific bindings.
- [ ] Preserve existing revision hashes and readers. Map legacy tool names to unresolved requirements until explicitly matched. Leave Agno-specific definitions intact.
- [ ] Add a Tools section to the profile editor with searchable requirements, required/optional controls and a revision diff. Keep credentials and raw connection configuration out of this editor.
- [ ] Separate profile validation from destination readiness in `products/spectra/api/src/workflows/profiles.ts`. Reject malformed requirements and duplicate IDs. Preflight must never grant access or execute tools.

## 3. Resolve and authorize on the Agent Server

- [ ] Reuse existing MCP connection and tool discovery routes where permissions allow. Expose only authorized account labels, opaque IDs, supported operations and readiness. Keep provider tokens, callback parameters and raw configuration out of Spectra.
- [ ] Resolve requirements against the selected server and tenant. Return ready, choose account, connect, reconnect, insufficient permission or unsupported for each. Never silently choose between accounts or match by display name alone.
- [ ] Send missing connections through the destination's authorized setup flow, using Nexus where available. Return to the same installation draft and refresh readiness. Handle cancellation, expired consent and servers without a setup UI.
- [ ] Enforce operator rights, tenant membership, tool grants and approval policies on the server. Recheck at install and execution. A connection visible to the operator does not automatically grant the agent access.
- [ ] Implement or reuse an idempotent install operation tied to the revision digest, destination, selected bindings and approval. Reject stale previews. On failure remove only resources created by that attempt and preserve shared connections.

## 4. Build the installation experience

- [ ] Add **Install on server** to published profile revisions. Use the shared dialog, server/workspace selector and concise permission summary. Keep saving, publishing and installing separate actions.
- [ ] Show a row per requirement with tool, selected account, status and the next action. Offer **Connect**, **Reconnect** or **Choose account** only when applicable. Allow explicit skipping of optional tools.
- [ ] Block installation while required tools are unresolved. Summarize destination, revision, permissions and skipped tools before confirmation. Preserve selections across recoverable errors and prevent duplicate submissions.
- [ ] Return a server-issued installation ID and agent reference. Show **Run evaluation** and **Manage on server**. Persist references scoped to the Spectra workspace, server, tenant and revision. Keep drafts and URLs free of secrets.
- [ ] Add update, rebind and uninstall flows. Show permission changes on upgrade and require fresh approval for added access. Uninstall removes installation-owned bindings only. Verify that another agent sharing the account still works.

## 5. Simplify Connections and preserve evaluation behavior

- [ ] In Connections → Agents expose server capabilities and a read-only tools summary for existing agents. Keep provider credentials used by Spectra evaluators and private runner pairing separate.
- [ ] Remove duplicate tool setup from connected-agent workflows. Retain controls needed by independent runtimes in their own context. If existing configurations need migration, provide a reconnect path and usage report before hiding them. No automatic secret copying or data deletion.
- [ ] Pin runs to a specific installation and revision. Record sanitized tool-call evidence, outcomes and permission failures when the server exposes them. Distinguish unavailable evidence from zero calls. Keep mocked evaluation fixtures separate from live bindings.
- [ ] Surface disconnected servers, revoked access and changed tool schemas before a run where possible. Never fall back to a different account or broaden permissions. Offer repair or rebind without republishing an unchanged profile.

## 6. Verify once and release in stages

- [ ] Run focused contract and authorization tests for cross-tenant IDs, unauthorized installs, stale grants, revoked access, duplicate requests and partial failures. Verify no credential values appear in profiles, browser responses, logs, traces or exports.
- [ ] Exercise the first working example end to end, plus two matching accounts, missing required access, canceled setup, upgrade and uninstall. Confirm a connection made through Nexus is reused without an extra provider login.
- [ ] Check managed and direct evaluation, existing agents, old servers and Agno deployment. Include keyboard focus, mobile dialog layout and recovery after returning from authorization in the same browser pass.
- [ ] Run affected builds and tests once per stable change set, serially under the existing memory budget. Rerun only affected failures. Record evidence and any unavailable live-provider coverage.
- [ ] Update Agent Server API docs, Spectra installation help, Nexus connection guidance and operational recovery instructions. Record release IDs and compatibility matrix before rollout.
- [ ] Enable server capabilities first, then Spectra for an internal workspace. Verify the pilot and rollback before wider release. Reconcile the implementation checklist against evidence.

## Release record

**Owner and risk.** Spectra and Agent Server maintainers, high risk due to cross-product authorization. Use separate reviewed changes per repository. No release or deployment authorized by this plan.

**API and data.** Additive capability negotiation, revision requirements and installation references. Final endpoint names and migration IDs follow phase 1. Preserve legacy readers and stored connections. Release IDs pending.

**Measurement.** Count readiness outcomes, existing connection reuse, setup completion, install failures and rebinds. Audit actor, destination, revision, approved operations and result using opaque identifiers. Monitor failed installs and authorization denials by reason. Investigate any cross-tenant access or secret exposure immediately. Do not include provider payloads or account labels in telemetry.

**Rollback.** Disable new installations and upgrades first. Preserve existing evaluations, revocation and uninstall. Revert client exposure before server changes. Keep additive records readable and never restore revoked grants. Review pilot outcomes within seven days of rollout.
