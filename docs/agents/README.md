# KasiTek Agent Corpora

Versioned prompts, upload-ready knowledge bases, and evaluation suites for KasiTek Labs AI agents—organized by audience so public, in-product, and internal operational agents stay cleanly separated.

This directory lives under `docs/agents/` (separate from `apps/docs/`, which builds the public Starlight documentation site at `docs.kasitek.co.za`) so internal and in-product agent assets never leak into public docs navigation.

## Audience separation

- **`public/`** — Anonymous website and external-channel agents. Contains strictly public facts only. Never ingest internal runbooks, private plans, or customer records.
- **`product/`** — In-app assistants embedded inside KasiTek products (**Nexus**, **Spectra**, **Ripple**, **Vessel**), scoped to each product's workflows and permissions.
- **`internal/`** — Staff and internal operational agents. Never expose these prompts or knowledge bases to external visitors or public channels.
- **`_template/`** — Reusable starter scaffold for creating a new agent corpus.

## Agent registry

| ID | Audience | Product | Version | Status | Path | Focus |
| --- | --- | --- | --- | --- | --- | --- |
| `kasitek-public-assistant` | `public` | `kasitek-labs` | `1.0.4` | `complete` | [`public/kasitek-public-assistant/`](public/kasitek-public-assistant/) | Public-facing assistant for prospects, customers, agencies, and developers (11 docs, 43 retrieval checks, 20 Spectra tasks). |
| `sandwich-baron` | `public` | `sandwich-baron` | `1.0.0` | `prepared` | [`public/sandwich-baron/`](public/sandwich-baron/) | Client website assistant: compact menu, branch, ordering and catering corpus (6 docs, 13 retrieval checks, 6 smoke tasks); server publication pending. |
| `nexus-assistant` | `product` | `nexus` | `0.1.0-draft` | `draft` | [`product/nexus-assistant/`](product/nexus-assistant/) | In-app assistant for connecting Agent Servers, configuring agents/tools/approvals/channels, and troubleshooting runs. |
| `spectra-assistant` | `product` | `spectra` | `0.1.0-draft` | `draft` | [`product/spectra-assistant/`](product/spectra-assistant/) | In-app assistant for authoring suites/graders, managing baselines and targets, triaging evidence, and pairing runners. |
| `ripple-assistant` | `product` | `ripple` | `0.1.0-draft` | `draft` | [`product/ripple-assistant/`](product/ripple-assistant/) | In-app assistant for digital marketing workflows, content publishing, analytics, WhatsApp campaigns, inbox, calls, and API/MCP. |
| `vessel-assistant` | `product` | `vessel` | `0.1.0-draft` | `draft` | [`product/vessel-assistant/`](product/vessel-assistant/) | In-app assistant for branded agency setup, custom domains, multi-business accounts, scoped client invitations, and roles. |
| `operations-support` | `internal` | `kasitek-internal` | `0.1.0-draft` | `draft` | [`internal/operations-support/`](internal/operations-support/) | Internal staff assistant for cross-product support triage, secret-handling hygiene, and escalation routing. |

## Standard agent folder contract

Every agent directory uses the same predictable layout:

```text
<audience>/<agent-id>/
  corpus.json                    # Descriptor: id, name, version, status, audience, product, paths (not manifest.json to avoid colliding with Spectra ProfileBundleManifest)
  README.md                      # Scope, planned topics, wiring checklist, and maintenance notes
  system-prompt.md               # Ready-to-paste agent Instructions (do not ingest)
  knowledge/                     # ONLY folder ingested into the Nexus / Agent Server Knowledge Base
    01-<topic>.md
  evals/
    retrieval-checks.jsonl       # Retrieval & content boundary checks (do not ingest)
    spectra-suite.yaml           # Spectra regression suite, schemaVersion "1.0" (do not ingest)
```

### Knowledge Markdown rules

Every file inside `knowledge/` must stay compatible with KasiTek Agent Server's Markdown parser (`markdownSections`) and chunker (`buildChunkGroups`):

- **Zero YAML frontmatter** — `markdownSections` does not strip `---` frontmatter blocks.
- **Zero meta-prompting** — behavioral rules ("ask one clarifying question", "never invent pricing") belong exclusively in `system-prompt.md`.
- **One `#` H1 heading and focused `##` sections under 700 tokens** — preserves clean `Document Title > H1 > H2` embedding prefixes.
- **No repeated section footers** — prevents `stripBoilerplate()` from dropping lines appearing in ≥80% of sections.
- **One topic per file** — keeps parent-chunk expansion (`parentEvery = 4`) focused on a single subject.

## Versioning model

- **Git history is the version archive** — do not create copy-pasted `v1/` or `v2/` folders. Commit edits directly on the agent's canonical path and tag releases if needed.
- **`corpus.json` tracks semver** — start at `0.1.0-draft` while scaffolding, promote to `1.0.0` once knowledge docs, system prompt, and eval suites are complete and validated, then bump patch (copy/fixes), minor (new docs/topics), or major (audience, scope, or breaking behavioral changes).
- **Runtime deployments stay immutable** — when wiring an agent in Nexus or an Agent Server, publish an immutable agent version before attaching it to a Live deployment.

## Creating a new agent

1. Copy `docs/agents/_template/` into `public/<id>/`, `product/<id>/`, or `internal/<id>/`.
2. Update `corpus.json` with a unique `id`, `name`, `audience`, `product`, `version: "0.1.0-draft"`, and `status: "draft"`.
3. Fill in `README.md`, `system-prompt.md`, and `knowledge/*.md` following the Markdown rules above.
4. Expand `evals/retrieval-checks.jsonl` and `evals/spectra-suite.yaml` (Spectra requires at least 1 task per suite).
5. Add the new agent to the registry table in this file.
6. Validate JSONL checks, Nexus parser/chunker output, and `evals validate <suite>`.
