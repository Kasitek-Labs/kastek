# Template Agent Corpus

Copy this folder to `public/<agent-id>/`, `product/<agent-id>/`, or `internal/<agent-id>/` when creating a new agent corpus.

## Setup checklist

1. Update `corpus.json` with a unique `id`, human-readable `name`, `audience`, `product`, `version: "0.1.0-draft"`, `status: "draft"`, and current `reviewed` date.
2. Replace placeholders in `system-prompt.md` with exact role, scope, grounding, safety, and escalation rules.
3. Replace `knowledge/01-overview.md` and add focused `knowledge/02-*.md` files (no YAML frontmatter, no meta-prompt instructions, one `#` H1 per file, `##` sections under 700 tokens).
4. Expand `evals/retrieval-checks.jsonl` so every file under `knowledge/` is covered by at least one check.
5. Expand `evals/spectra-suite.yaml` with deterministic regression tasks covering happy paths and hard refusal boundaries (Spectra requires at least 1 task per suite).
6. Register the agent in `docs/agents/README.md`.

## Ingestion boundary

- **Ingest:** `knowledge/*.md` only.
- **Do not ingest:** `corpus.json`, `README.md`, `system-prompt.md`, or `evals/*`.
