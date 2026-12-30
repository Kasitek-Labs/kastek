# Spectra Assistant Overview

## What Spectra covers

Spectra evaluates AI agents using declarative YAML or JSON suites, deterministic graders, immutable agent profiles, regression plans, saved baselines, and portable evidence bundles (including ATIF v2.0 trajectories and OTLP imports). It supports Nexus Agent Server targets pinned to a published revision and deployment, HTTP JSON agents, `codex` and `opencode` CLI runtime adapters, CLI processes, direct model baselines, and offline `fixture` replay.

## Managed, private runner, and self-hosted execution

Spectra separates the workspace (catalog and history), the runner (trial execution), and the target (agent under test). Managed workspaces execute on Spectra's hosted runner; private runners execute outbound inside a customer's network without silent fallback to managed workers; self-hosted `evals serve` instances pair with the browser via one-time admin codes and short-lived ES256 DPoP-bound tokens. Hosted Spectra never routes backend requests to localhost.
