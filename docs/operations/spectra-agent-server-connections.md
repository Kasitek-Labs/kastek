# Spectra profile installation with Agent Server connections

**Proposed implementation · 0 of 27 tasks complete.** Check each item when its acceptance condition is met. Record the commit and focused evidence under the relevant phase. Keep a single checklist across the kastek and agents repositories.

## Product decision

Connect a tool once per Agent Server tenant. When installing a published profile, select an existing connection and approve the specific tools that agent may use. Credentials, provider authorization, tool execution and revocation stay on the destination Agent Server. Spectra stores the evaluation setup and a reference to the installation. Nexus remains the management UI. No new central vault or credential transfer.

An existing agent selected for evaluation keeps its current tools. Evaluating it must never install a profile, change permissions or prompt for unrelated integrations. A new installation on another server needs its own bindings, even when account names match.

**First working example.** A published support profile requires ticket lookup and optionally uses documentation search. The operator selects a server, chooses the existing support account, skips search and approves lookup only. A test run records the lookup against the installed revision. Revoking lookup on the server prevents the next use. No second provider login occurs while the original grant is valid.

## Reuse map and scope

Start in **kastek**. No changes planned to Agent Server, Nexus or evals. Before expanding scope, record the failing use case, existing operation attempted, evidence of the missing capability and smallest compatible change. Keep any required upstream fix in its own repository. Never patch generated vendor files.

| Existing implementation | How to use it |
|---|---|
| Spectra API `src/environment-runner.ts` | Both ephemeral and persistent Nexus paths already call `deployStoredProfile`. Preserve Agno's separate installer and existing-agent evaluation. |
| Spectra API `src/environment-store.ts` | Extend `SpectraEvalStoreView.getAgentProfile` and reuse deployment records. Today the projection maps object and built-in tools, emits empty toolRefs and omits destination bindings. |
| `products/spectra/vendor/kasitek-evals-core-0.2.0.tgz` | This is the API dependency. Its compiled profile-deploy module already checks destinationToolId. Verify public exports and signatures against this artifact before using sibling checkout features. |
| evals `packages/core/src/{profile-deploy,profiles,agent-server}.ts` | Reuse preflight, destination resolution, AgentServerClient, version creation and deployment. Use CLI profile switch mapping as a reference for rebinding. Test-account provisioning in environment-bindings is separate from reusing existing connections. |
| agents `apps/api/src/app.ts` and Nexus `products/cloud/web/src/nexus-ui/toolBindings.ts` | Reuse tenant-scoped MCP discovery, OAuth, existing tools, agent lifecycle and server permission checks. Follow Nexus binding semantics without importing its private UI or duplicating its credential store. |

## 1. Prove the existing path before adding contracts

- [ ] Trace one published revision from Profiles through the Spectra store projection to bundled preflight and deployment. Add a focused fixture showing exactly where an existing server tool mapping is lost.
- [ ] Compare installed core exports, store methods and client calls with both managed and direct clients. Verify authorized discovery, setup, deployment and lifecycle operations using existing scopes. Document unsupported combinations.
- [ ] Establish stable destination identity across retries. The runner currently passes prepared.id as connectionId. Verify it against binding identity and distinguish a lease from a persistent connection. Never reuse a binding on an unrelated temporary host.
- [ ] Trace custom tools, MCP and search consumers in Spectra, CLI and runners. Record which paths need local configuration before changing navigation or storage.

## 2. Wire Spectra to existing profile and binding types

- [ ] Reuse core tool references, toolConfigIds, toolBindings and destinationToolId where supported. Map toolIds only for the verified destination. Keep account selection separate from immutable profile content and preserve old hashes.
- [ ] Complete the store projection and any required lookup methods such as getToolConfig. Use typed adapter tests to catch omitted fields hidden by casts. Preserve built-ins, inline tools, credential slots and Agno profiles.
- [ ] Reuse existing workspace connection resolution and AgentServerClient tools, mcpConnections and mcpConnectionTools. Expose only authorized labels, IDs and readiness. Never send provider credentials, raw configuration or callback parameters to Spectra.
- [ ] Keep draft validation separate from destination checks. Adapt bundled preflightProfileDeploy results for the UI. Verify that previews have no provisioning side effects. Never treat a name match as permission.

## 3. Reuse deployment and authorization

- [ ] Resolve each requirement to a server-owned tool. Distinguish ready, choose account, connect, reconnect, insufficient permission and unsupported. Ask for explicit selection on ambiguity. Skip optional tools only by deliberate choice.
- [ ] Reuse existing server OAuth or Nexus setup when needed. Preserve the installation draft across authorization, refresh discovery on return and handle cancellation. Offer a manual setup link when automated handoff is unavailable.
- [ ] Route installation through deployStoredProfile and existing deployment history. Verify revision pinning, idempotent retry and safe partial failure. Do not create a second installer or provision test accounts for normal reuse.
- [ ] Exercise server enforcement of workspace, tenant, operator and tool permissions at deployment and execution. Reject stale or revoked mappings. Record a failing case before proposing any agents change.

## 4. Build the installation experience

- [ ] Add **Install on server** to published profile revisions. Use the shared dialog, server/workspace selector and concise permission summary. Keep saving, publishing and installing separate actions.
- [ ] Show a row per requirement with tool, selected account, status and the next action. Offer **Connect**, **Reconnect** or **Choose account** only when applicable. Allow explicit skipping of optional tools.
- [ ] Block installation while required tools are unresolved. Summarize destination, revision, permissions and skipped tools before confirmation. Preserve selections across recoverable errors and prevent duplicate submissions.
- [ ] Reuse existing deployment, agent and version identifiers. Show **Run evaluation** and **Manage on server**. Persist references scoped to the Spectra workspace, server, tenant and revision. Keep drafts and URLs free of secrets.
- [ ] Map update, rebind and uninstall to supported lifecycle operations. Hide unsupported actions. Show permission changes on upgrade and require fresh approval for added access. Uninstall removes installation-owned bindings only. Verify that another agent sharing the account still works.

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
- [ ] Enable the Spectra workflow for an internal workspace on compatible servers first. Verify the pilot and rollback before wider release. Reconcile the implementation checklist against evidence.

## Release record

**Owner and risk.** Spectra maintainers, high risk due to authorization. Involve upstream owners only for demonstrated gaps. No release or deployment authorized by this plan.

**API and data.** Prefer existing endpoints, types and deployment records. No schema migration or new server contract assumed. Document any necessary additive change after phase 1. Preserve legacy readers and stored connections. Release IDs pending.

**Measurement.** Count readiness outcomes, existing connection reuse, setup completion, install failures and rebinds. Audit actor, destination, revision, approved operations and result using opaque identifiers. Monitor failed installs and authorization denials by reason. Investigate any cross-tenant access or secret exposure immediately. Do not include provider payloads or account labels in telemetry.

**Rollback.** Disable new installations and upgrades first. Preserve existing evaluations, revocation and uninstall. Revert client exposure before server changes. Keep additive records readable and never restore revoked grants. Review pilot outcomes within seven days of rollout.
