# KasiTek public assistant corpus

This is a curated answer source for a public assistant serving prospective customers and current
customers. It is separate from the documentation site's navigation. Its facts come from public
KasiTek product documentation and the public Labs company page; it does not contain private
engineering plans, customer records, credentials or unreleased product promises.

## Files

- `company.md` — what KasiTek Labs does and the kinds of work it offers.
- `products.md` — product fit, the difference between Nexus and an Agent Server, and naming aliases.
- `questions.md` — common account, pricing, hosting, support and data-boundary answers.
- `retrieval-checks.jsonl` — sample questions and expected source documents for retrieval review.
  Do not ingest this file as answer content.

## Retrieval preparation

Do not split the existing documentation into arbitrary fixed-size blocks and call the result the
corpus. Index these answer-oriented pages alongside the existing public guides, preserving each
source URL and the metadata in its frontmatter.

Split on `##` headings. Keep each question with its complete answer, and prepend the page title,
topic and source URLs to every indexed passage. Keep a table row with its table header. If a long
answer needs another split, split at a sentence boundary and repeat the question as context. Avoid
overlap that repeats the same answer in several results.

When a question asks how to complete a product task, prefer the current product guide over this
overview. When it asks for current price, access, a release date, security commitments, service
availability or a product limit, resolve it from the live product page or a current KasiTek contact.
If no current source answers it, say so and point to [KasiTek support](https://docs.kasitek.co.za/platform/support/).

## Answer rules

- Answer the question first, then give one useful next step or source link.
- Name the relevant product. Do not imply every product has the same features, account flow or plan.
- Treat **Nexus** and **Agent Server** as different things. Do not map the ambiguous word **Agents**
  to Nexus without context.
- Do not make up pricing, access guarantees, availability, roadmap dates, certifications, uptime
  promises, customer names or results.
- Never ask a user to share a password, passkey, one-time code, API key, OAuth token, activation
  link, private prompt or customer record.
- Keep retrieval citations attached to the claim they support. Prefer the canonical public docs
  URLs listed in each page's frontmatter.

## Maintenance

The corpus summarizes public sources; those sources remain authoritative. Review it when the Labs
About page, product names, product overview pages, account guidance, billing guidance or support
policy changes. Each answer page has its review date and source list. Remove a claim when its source
no longer supports it rather than retaining it as historical truth.

Initial source review: 2026-12-30. This corpus is not connected to a deployed assistant or retrieval
index yet.

## Source conflict to resolve

The Labs About page calls “KasiTek” the company's first product, while the current product docs use
KasiTek as the platform/company umbrella and list Nexus, Ripple, Vessel and Spectra as named
products. The assistant corpus records both source statements. Until the owner approves one public
brand explanation, do not claim that the “KasiTek” product is identical to Ripple or to the whole
suite; ask which product the user means. This README is editorial guidance and must not be ingested.
