# Review notes — 31 December 2026

## Authority retained from the existing client corpus

Source directory: `/home/enoch/aworkspace/agents/agents-knowledge/agents/sandwich-baron`. Existing Instructions, Encyclopedia and Menu JSON were inspected; old menu prices were replaced by current category listings. Client rules retained: set-menu platters, Highveld closed, moved Boksburg/Alberton, preferred branch contacts, egg filling preparation, Banting butter and phone/store loyalty registration.

## Conflicts and deliberate exclusions

- Alberton: live stores page still gives Lemon Tree. Client correction says moved, replacement address pending. Old address and premises-specific hours are excluded; approved contact retained.
- Boksburg: website confirms East Rand Value Mall. Website phones are 011 826 1916 / 065 972 8730; existing client-preferred contact is 083 287 4745. Client contact retained. Other preferred branch phones are likewise not silently overwritten.
- Hours: current site differs from the old snapshot at several branches. New site hours are labelled as published 31 December snapshots, not verified operational schedules; no separate pickup/delivery hours inferred.
- Ultimate French Bread platter: site explicitly offers choosing fillings; client rules forbid platter customisation. That conflicting offering is omitted pending clarification. This is stronger than merely an absence of policy on the website.
- Biltong: Banting add-on R34 versus Drinks and Snacks R25. No comparable size established; keep separate category prices.
- Lunch boxes: current listings/prices differ substantially from old data. Current names/prices retained without inventing contents from old descriptions.
- Duplicate same-name/same-price rows were deduplicated within a category. Different bread formats remain distinct; apparent spelling/name oddities in item labels remain rather than inventing equivalences.
- All Cheese differs from Cheese and Biscuit: the latter lists meat. Neither a name nor vegetarian label establishes allergen or vegan suitability.
- Archived loyalty PDF, old news, store-opening announcements, testimonials, stale specials and franchise financial projections are excluded. No assumed annual price-change cycle.

## Coverage and limits

Curated facts use the source allowlist in `sources.json`. Source collection fetched far more pages than needed; those pages are not part of this corpus. The broad crawl inventory stays outside the repo. The transaction portal was verified as an outbound official-site link, not scraped as a source of live stock or account-specific prices. No authenticated checkout, phone confirmation or live server-agent evaluation has been performed.

Deployment/versioning/rollback are not applicable to this docs-only preparation. No API, schema, analytics, logging, secrets or running application changes are made. Before eventual server publication, preserve the prior immutable agent version and replace only this agent's bound knowledge and instructions.

## Validation performed

- Spectra CLI: `validated sandwich-baron: 6 tasks`.
- All 13 retrieval-check records parse with unique IDs and existing source paths. These checks have not yet been executed against a live agent.
- Actual Agent Server Markdown parser/chunker: six files, 69 child chunks, maximum 263 estimated tokens, no parser warnings. These are ingestion checks, not a live retrieval quality claim.
- Repository product-import boundary check passed for 1,982 source/script files; `git diff --check` passed. Boundary check ran on local Node 26 with the workspace's Node 24 engine warning; no runtime source changed.
