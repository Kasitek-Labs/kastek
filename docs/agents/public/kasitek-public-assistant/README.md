# KasiTek Public Assistant Corpus

Version: **1.0.0** · Status: **complete** · Audience: **public** · Last reviewed: **2026-12-30**

Curated, upload-ready knowledge base, system prompt, and evaluation assets for a public-facing AI assistant representing **KasiTek Labs** to prospective customers, current customers, agencies, and developers.

See [docs/agents/README.md](../../README.md) for the multi-agent layout and versioning rules.

## Directory layout and ingestion boundary

| Path | Ingest into Knowledge Base? | Purpose |
| --- | --- | --- |
| `knowledge/*.md` (11 files) | **Yes — ingest only these** | Clean, self-contained Markdown answers about KasiTek Labs, its applied AI positioning, products (including Ripple digital marketing and ads boundaries), open-source stack, custom delivery, hosting/privacy/security, access/pricing/support, and glossary. |
| `corpus.json` | **No** | Machine-readable corpus descriptor (`id`, `version`, `status`, `audience`, paths). |
| `README.md` | **No** | Operator setup, chunking notes, and maintenance guide (this file). |
| `system-prompt.md` | **No** | Ready-to-paste agent **Instructions** for voice, routing, honesty boundaries, secret safety, and approved CTAs. |
| `evals/retrieval-checks.jsonl` | **No** | **42** structured retrieval & content checks (`id`, `category`, `question`, `expected_sources`, `expected_facts`, `must_not_claim`). |
| `evals/spectra-suite.yaml` | **No** | **19**-task declarative regression suite (`schemaVersion: "1.0"`) for validating assistant behavior in Spectra / KasiTek Evals. |

## How to wire this assistant in Nexus

1. **Create a Knowledge Base** on your connected Agent Server in Nexus and upload all 11 files from `knowledge/`. Do not upload `corpus.json`, `README.md`, `system-prompt.md`, or anything under `evals/`.
2. **Create or edit the assistant agent** and paste the prompt block from `system-prompt.md` into the agent's **Instructions** field.
3. **Bind the Knowledge Base** (usually the public assistant needs only the Knowledge Base).
4. **Publish an immutable version** and bind it to the **Live** deployment.
5. **Attach a channel** (website chat widget `<script>` tag with allowed domains, or WhatsApp / Instagram DM / Messenger / Telegram) under the agent's **Channels** tab.

## Why `knowledge/*.md` is structured this way

The 11 files are written specifically for KasiTek Agent Server's Markdown knowledge pipeline (`markdownSections` + `buildChunkGroups`):

- **No YAML frontmatter** — The current Markdown parser does not strip `---` frontmatter blocks, so omitting frontmatter prevents metadata headers from polluting chunk 0.
- **No meta-prompt instructions** — Behavioral rules ("never invent pricing", "ask one clarifying question") live exclusively in `system-prompt.md` rather than inside retrieved knowledge passages.
- **One topic per file** — Keeps parent-chunk expansion (`parentEvery = 4`) focused on a single product or subject instead of mixing Nexus, Ripple, Vessel, and Spectra into the same context block.
- **Self-contained `##` sections under 700 tokens** — Ensures every Q&A or concept section stays intact as a single child chunk with a clean `Document Title > H1 > H2` context prefix.
- **No repeated section footers** — Links live naturally in prose or a single `## Further reading` section at the end of each file so `stripBoilerplate()` (which drops lines appearing in ≥80% of sections when a file has ≥4 sections) never deletes useful links or content.

## Knowledge files

1. `knowledge/01-company-and-applied-ai.md` — KasiTek Labs identity, applied AI focus, three pillars, and why it builds both products and infrastructure.
2. `knowledge/02-choosing-a-product.md` — Intent-to-product overview table, selection guide, and cross-product boundaries.
3. `knowledge/03-nexus-and-agent-server.md` — Nexus vs Agent Server, versioning, RAG, MCP/HTTP tools, approvals, models, execution modes, website widget, messaging channels, and editions.
4. `knowledge/04-ripple.md` — Digital marketing & business growth workspace: content publishing, media library/templates, built-in AI assistants, content analytics, social/messaging channels, unified inbox & handoff, browser calling, WhatsApp campaigns, contacts/bookings, API/MCP, and honest paid-ads boundary.
5. `knowledge/05-vessel.md` — White-label agency workspaces, custom domains, multi-business management, client scoping, and client help boundary.
6. `knowledge/06-spectra-and-evals.md` — Agent profiles, suites/graders, regression plans/baselines, evidence bundles (ATIF/OTLP), targets, private runners, and self-hosted pairing.
7. `knowledge/07-open-source-ai-stack.md` — Runtime, Execution, Evals/Spectra, Nexus Agent Server (`SUL-1.0` vs Apache-2.0 SDK), and KasiTek Memory (in active development).
8. `knowledge/08-custom-delivery-and-studio.md` — Bespoke AI agents, integrations, operational web apps, when to choose Studio, and quote/contact paths.
9. `knowledge/09-hosting-privacy-and-security.md` — Per-product hosting matrix, isolation & ownership, secure pairing, anonymous product telemetry (zero outbound by default), and compliance/SLA status.
10. `knowledge/10-access-pricing-and-support.md` — Product access flows, KasiTek Identity, billing/licensing structure, troubleshooting/support email, secret safety, and status page.
11. `knowledge/11-glossary-and-product-names.md` — Former-name mapping (`Cloud → Nexus`, `Growth → Ripple`, `Agency → Vessel`, `Evals → Spectra`) and key technical terms.

## Validation

- Parse and check every line of `evals/retrieval-checks.jsonl` (valid JSON, unique IDs, all `expected_sources` exist, all 11 knowledge files covered).
- Run `evals validate docs/agents/public/kasitek-public-assistant/evals/spectra-suite.yaml` from the `evals` repository (or against `@kasitek/evals-cli`).
- Run `parseKnowledgeDocument` + `buildChunkGroups` from the `agents` repository against `knowledge/*.md` to confirm zero warnings, zero dropped sections, and child chunks under 700 tokens.

## Maintenance

Authoritative sources remain `https://kasitek.co.za/about`, `https://docs.kasitek.co.za/`, and the public component repositories (`agents`, `runtime`, `execution`, `evals`). Review this corpus whenever product names, capabilities, licensing, rollout status (such as Nexus customer sign-in or KasiTek Memory publication), telemetry policy, pricing pages, or support contacts change. Remove claims when their source no longer supports them, and bump `corpus.json` version accordingly.
