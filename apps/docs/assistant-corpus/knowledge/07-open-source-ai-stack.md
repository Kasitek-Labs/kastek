# KasiTek Open-Source and Fair-Code AI Stack

## Overview of the KasiTek engineering stack

KasiTek Labs builds modular AI infrastructure primitives that power its commercial products and can be inspected, embedded, or self-hosted directly by engineering teams:

| Project | Purpose | Language / Runtime | License | Status & Source |
| --- | --- | --- | --- | --- |
| **KasiTek Runtime (`@kasitek/runtime`)** | Zero-dependency agent execution library for tool calling, context management, memory hooks, and multi-agent orchestration | TypeScript (ESM, Node.js 24+) | Apache-2.0 | Published — [GitHub](https://github.com/Kasitek-Labs/runtime) |
| **KasiTek Execution** | Durable execution engine with time-bounded leases, fencing tokens, step journals, crash recovery, and durable waits | Rust (SQLite or PostgreSQL) with Rust & TS clients | Apache-2.0 | Open source — [GitHub](https://github.com/Kasitek-Labs/execution) |
| **Spectra / KasiTek Evals** | Evaluation harness, CLI (`@kasitek/evals-cli`), and headless API server (`evals serve`) for agent regression testing and CI gating | TypeScript (Node.js 24+, SQLite or PostgreSQL) | Apache-2.0 | Open source — [GitHub](https://github.com/Kasitek-Labs/evals) |
| **Nexus Agent Server** | Self-hostable headless control plane and operational server for AI agents, knowledge/RAG, MCP tools, approvals, and channels | TypeScript (Node.js 24+, PostgreSQL + `pgvector`) | `SUL-1.0` (SDK: Apache-2.0) | Fair-code — [GitHub](https://github.com/Kasitek-Labs/agents) |
| **KasiTek Memory** | Embeddable memory infrastructure for authorization-scoped cross-session recall, correction, and erasure | TypeScript (in-memory, SQLite, PostgreSQL, `pgvector`) | MIT (in repository) | In active development (retrieval milestone; not yet published to a package registry) |

## What each infrastructure project provides

- **KasiTek Runtime (`@kasitek/runtime`)** — Lightweight, zero-dependency library with multi-provider adapters for OpenAI, Anthropic, Google, DeepSeek, OpenRouter, and OpenAI-compatible endpoints, plus a scripted model adapter for deterministic local testing without API keys.
- **KasiTek Execution** — General-purpose durable execution server for long-running AI agent and non-agent workloads. Workers take time-bounded leases with fencing tokens (preventing stale writes), commit step outputs to a journal so resumed workers skip committed steps, and persist durable waits for approvals, timers, and signals. It ships with a run inspector at `/ui` and uses SQLite for single-node setups or PostgreSQL for concurrent writers and replicas.
- **Spectra / KasiTek Evals** — Declarative YAML/JSON evaluation suites, deterministic graders, multi-target adapters (`agent-server`, `codex`, `opencode`, `http-json`, `cli-process`, `model-direct`, `fixture`), SHA-256-checksummed portable evidence bundles, ATIF v2.0 trajectories, and deterministic exit codes for CI gating.
- **Nexus Agent Server** — Operational server built on KasiTek Runtime and KasiTek Execution, adding agent versioning, immutable deployments, PostgreSQL-backed tools, MCP connectors, document ingestion with hybrid retrieval and citations, human-in-the-loop approvals, website widget/messaging channels, quotas, audit logs, and an Apache-2.0 TypeScript SDK (`@kasitek/agents-client`).
- **KasiTek Memory** — In-development embeddable memory package controlling what agents remember across sessions, who is authorized to recall it, and how memories are corrected or forgotten. It has reached the retrieval milestone with in-memory, SQLite, PostgreSQL, and optional `pgvector` adapters, and is not yet published to a package registry or integrated into managed Runtime/Agents.

## Understanding KasiTek's licensing in plain English

- **Apache-2.0 (permissive open source)** — Applies to **KasiTek Runtime**, **KasiTek Execution**, **Spectra / KasiTek Evals**, and the **`@kasitek/agents-client` TypeScript SDK**. Teams can use, modify, embed, and redistribute these projects in both commercial and open-source software under the Apache-2.0 terms.
- **SUL-1.0 (Sustainable Use License v1.0, fair-code)** — Applies to **Nexus Agent Server**. Teams can self-host, use, and modify it for free for internal business purposes, personal use, or non-commercial projects. Commercial redistribution, white-labeling, or offering Nexus as a hosted service requires a commercial license arranged via [contact@kasitek.co.za](mailto:contact@kasitek.co.za).

## Further reading

- [Nexus Agent Server](https://github.com/Kasitek-Labs/agents)
- [KasiTek Runtime](https://github.com/Kasitek-Labs/runtime)
- [KasiTek Execution](https://github.com/Kasitek-Labs/execution)
- [Spectra / KasiTek Evals](https://github.com/Kasitek-Labs/evals)
