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
4. Edit the draft and save it. A draft never changes a published revision or any job already linked to one.
5. Validate the draft for model, target, tool and binding issues. Validation checks configuration and does not grant tool permissions or export secrets.
6. Publish the draft to create an immutable revision with its inputs and fingerprint.
7. Use **History** to browse revisions and restore an earlier revision as the next revision when needed. IDs and historical links remain stable.

You can duplicate a profile, attach or detach suites, and archive or restore it. Archived profiles keep their history and can be restored later.

## Preflight and launch

Before launching a regression plan, use preflight to confirm the selected profile revision, target, suite, dataset, baseline and grader bindings resolve. If preflight reports a missing binding or incompatible input, fix the draft or plan inputs before launching.

## Install a published revision on a server

Publishing a profile and installing it are separate actions. For a published Nexus profile in a managed workspace, choose **Install on server**, select a connected server, and review its tool requirements. Select the destination tool and account explicitly when more than one is available. Required tools must be ready; optional tools can be skipped deliberately.

Connections and provider credentials stay on the destination Agent Server. Spectra retains installation identifiers and approved bindings, not provider secrets. If setup is needed, use the offered connection action or **Manage on server**, then return and refresh readiness. A catalogue listing alone does not authorize a tool.

Review the destination, revision, permissions and skipped tools before confirming. Installation errors preserve selections. If an attempt reports an uncertain outcome, inspect the destination agent before trying a new request; an interrupted response does not prove that nothing was installed.

The installation list shows the referenced agent, version and deployment. **Run evaluation** carries the installation reference into plan creation. The API resolves and pins the workspace, connection, agent and deployment snapshot. An existing plan keeps its pinned snapshot after an upgrade; if that deployment is unavailable, launch is blocked instead of switching to the latest revision. Supported **Upgrade** and **Rebind** actions preview permission changes and require fresh approval for added access. Unsupported server lifecycle actions remain hidden. Uninstall is not currently offered by this integration; manage the agent and revoke access on its server without deleting shared provider connections.

Evaluating an existing agent does not install a profile or change its tools. Direct-mode and Agno evaluation remain separate runtime paths. Agno installations reject executable declarations that the available AgentOS conversion cannot configure; register those tools on the runtime and use a supported profile rather than treating a saved HTTP declaration as execution support.

## Compatibility matrix

| Surface | Support | Notes |
| --- | --- | --- |
| Agent Server API v1 (`agents` commit `6571390`) | Install, upgrade, rebind, run-pinning | Uses `GET /v1/capabilities`, `GET /v1/tools`, `GET /v1/mcp/connections` and `POST /v1/mcp/connections/:id/oauth/start`. Uninstall is not exposed and remains hidden. |
| Bundled `@kasitek/evals-core` `0.2.0` | Preflight, deployment, destination fingerprints | Spectra wraps `preflightProfileDeploy` and `deployStoredProfile` with global server mutations blocked during installation. |
| Managed Nexus profiles | Full installation workflow | Separate from **Connections → Agents** read-only inspection and existing-agent targets. |
| Direct self-hosted mode | Installation hidden | Direct mode preserves existing evaluation and server-local tool controls. |
| Agno AgentOS | Separate installer | Discovers executable tools from `GET /registry?resource_type=tool` and blocks unsupported HTTP or MCP declarations. |
| Older or restricted servers | Preserved read-only evaluation | Inaccessible tool inventory is reported as unknown readiness rather than empty; unsupported mutations stay hidden. |

Production release IDs are recorded when a rollout is authorized.

## Prompt to edit safely

Editing a draft is safe; publishing changes the revision new plans use. Use the discard action or confirm before leaving a dirty form so untracked edits are not lost accidentally.

## Related

- [Regression plans](/spectra/regression-plans/)
- [Suites](/spectra/suites/)
- [Jobs and baselines](/spectra/runs-and-baselines/)
