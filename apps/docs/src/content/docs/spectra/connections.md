---
title: Connections
description: Configure Spectra agent targets, provider connections, private runners and self-hosted servers.
---

# Connections

Spectra keeps the Spectra server, the agent target and provider configuration as separate choices. Open **Connections** and choose the relevant tab. Managed workspaces and direct self-hosted sessions expose different runtime capabilities.

## Agent targets

An agent target is the HTTP JSON agent under test. Open **Targets** to add or edit a target, map request and reply fields, test it and save it. Targets use HTTPS in production; local-only targets require explicit capability opt-in and are blocked in hosted production deployments.

Credentials stay scoped to the execution host. Add a workspace secret and reference it from the target; never paste secrets into task content or prompts.

## Agent servers and OAuth

Connect an agent server with an API key or start an OAuth flow when the server supports it. You can inspect connection details, test connectivity, reconnect or remove a connection. Connected agent servers expose their capabilities and models for profile authoring and execution. The **Agents** tab also shows a read-only tools summary when the server permits discovery. Unavailable inventory means readiness is unknown, not that the agent has zero tools. Manage the agent’s actual connections, grants and credentials on its Agent Server through Nexus.

## Nexus agent targets

A Nexus target binds an authorized agent-server connection to a specific agent, published immutable revision and matching deployment. Open **Targets**, choose **Nexus agent (connected server)**, then select the server, agent, published revision and deployment explicitly. An optional model override is sent with the trial; leave it blank to use the revision default.

Targets and job snapshots store the connection ID, agent ID, version ID, deployment ID and safe server URL metadata. They never store a raw server key or a mutable `latest` alias. The resolved identity is shown before saving and on the job header. If the agent server has no connection, no published revision or no deployment for that revision, the form reports what is missing instead of selecting a fallback.

Managed workers reach approved endpoints directly. Localhost and private agent servers require an assigned private runner. Configure the runner-local credential named `nexus_<connectionId>`, for example `SPECTRA_RUNNER_SECRET_NEXUS_<ID>`, so the server key stays on the runner. Each trial creates an isolated temporary Nexus session keyed to the Spectra job and trial IDs.

## Model providers, tools and web search

Use **Connections** to manage evaluator providers and, where supported, independent-runtime tool definitions, web search configuration and MCP connections. These settings are separate from tools already owned by a connected agent. Evaluating that agent does not copy credentials, install tools or change its permissions. Provider connections reference workspace secrets rather than exposing raw credentials to the browser. MCP connections support API key/bearer authentication and OAuth, with setup checks before saving.

## Private runners

For hosted workspaces that execute on your infrastructure, open **Connections & runners** and create a private runner pairing. Pair an outbound worker with the short-lived grant, review which inputs leave the workspace and which results return, and revoke or reassign the runner when needed.

A revoked or disconnected private runner cannot claim more work. Execution does not silently fall back to managed workers, and the UI highlights the inputs and results boundary. Paired runners upload sanitized canonical execution evidence (ATIF trajectory, tool calls, metrics and verifier results) with each trial result, so private trials remain fully inspectable on the hosted job; legacy runners that do not upload evidence fall back to bounded response-only replay. Oversized evidence is omitted with a visible truncation reason instead of exceeding the upload bound.

## Self-hosted Spectra server

Open **Self-hosted servers** to connect a Spectra server you run yourself. Enter the server URL, authorize the connection, and confirm the detected workspace and capabilities. Saved metadata is non-secret; credentials are stored for that server and cleared when you disconnect.

In direct mode the browser talks to your server. Hosted Spectra never routes backend requests to your localhost. If the browser blocks access to a local network address, allow local-network access for the Spectra site or open the server over an HTTPS host reachable by the browser.

## Related

- [Agent profiles](/spectra/agent-profiles/)
- [Jobs and baselines](/spectra/runs-and-baselines/)
- [Troubleshooting](/spectra/troubleshooting/)
- [Platform credentials](/platform/credentials/)
