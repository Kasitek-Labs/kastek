# Spectra: Agent Evaluation Platform

## What is Spectra?

**Spectra** is KasiTek's agent evaluation platform for testing AI agents before and after changes. It runs versioned evaluation suites against real agents, compares every job against a saved baseline, and surfaces task-level evidence whenever behavior regresses—helping teams catch failures systematically instead of relying on ad-hoc spot checks.

Spectra combines a hosted or self-hosted evaluation workspace with the open-source **KasiTek Evals** engine, CLI (`@kasitek/evals-cli`), and headless server (`evals serve`).

## How Spectra works

- **Agent profiles** — Manage versioned definitions of an agent under test with immutable published revisions, credential slot declarations (never storing secret values in exports), preflight checks, and portable bundle import/export.
- **Declarative suites and datasets** — Author versioned YAML or JSON suites with multi-turn tasks, prompts, assertions, reference solutions, and deterministic graders covering exact/regex/contains text matching, JSON Schema validation, tool-call discipline, outcome state, approval behavior, and transcript/latency/token/cost limits.
- **Regression plans, jobs, and baselines** — Pin a profile revision, suite, dataset, target, baseline, graders, thresholds, and trial budget. Run durable jobs with cancellation, safe resume, and linked reruns; promote trusted jobs as baselines with rollback; and fail CI builds deterministically on regressions.
- **Portable evidence bundles** — Every run writes a self-contained bundle with manifests, suite snapshots, streamed `trials.jsonl`, summaries, SHA-256 checksums, and ATIF v2.0 trajectory evidence (with OTLP ingestion supported for non-Nexus HTTP imports). Sanitized captures can be promoted into draft regression tasks with provenance.

## Supported agent targets

Spectra can evaluate both KasiTek and non-KasiTek agents:

- **Nexus / Agent Server targets** — Bind an authorized server connection to a specific agent, immutable published revision, and matching deployment (never a mutable `latest` alias). Each trial executes in an isolated temporary session.
- **HTTP JSON agents** — Evaluate arbitrary HTTPS agent endpoints with mapped request/reply fields and workspace secret references.
- **CLI runtime adapters and processes** — First-class `codex` and `opencode` runtime adapters capture native ATIF v2 trajectories, isolated workspace diffs, and verifier outputs, alongside general `cli-process` targets.
- **Direct model baselines** — Test prompts directly against OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, or custom model endpoints.
- **Offline fixtures** — Run deterministic `fixture` replay suites with zero model provider calls, network access, or credentials.

## Managed workspaces, private runners, and self-hosted Spectra

Spectra separates the workspace (catalog and history), the runner (trial execution), and the target (agent under test) across three deployment models:

- **Managed workspace** — Sign in with a KasiTek account to run evaluations on Spectra's hosted runner without operating evaluation infrastructure.
- **Private runners** — Pair an outbound worker inside your own network to evaluate localhost or private agents. Credentials stay on the runner, sanitized canonical evidence (ATIF trajectories, tool calls, metrics, and verifier results) uploads with each trial, and disconnecting a runner never falls back silently to managed workers.
- **Self-hosted server** — Run the open-source headless API server (`evals serve`) and CLI from `Kasitek-Labs/evals` using SQLite/filesystem or PostgreSQL and S3-compatible storage (including Docker Compose). Connect the Spectra browser UI through secure server pairing using an admin-approved one-time code and short-lived ES256 DPoP-bound tokens—hosted Spectra never routes backend requests to your localhost.

## Further reading

- [Spectra overview](https://docs.kasitek.co.za/spectra/)
- [Spectra quickstart](https://docs.kasitek.co.za/spectra/quickstart/)
- [Connections and runners](https://docs.kasitek.co.za/spectra/connections/)
- [Spectra / KasiTek Evals on GitHub](https://github.com/Kasitek-Labs/evals)
