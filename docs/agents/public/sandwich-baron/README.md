# Sandwich Baron assistant

Compact replacement for the earlier Sandwich Baron encyclopedia, menu snapshot and instructions. Audience: public website customers. Maintained by KasiTek for this client; it is not a KasiTek product assistant. Website facts reviewed **31 December 2026**.

## Contents and setup

Upload only the six files in `knowledge/` to the agent's bound knowledge base. Paste `system-prompt.md` into Instructions. Keep `maintenance/`, this README, `corpus.json` and `evals/` outside ingestion. Publish an immutable version after review and a small live retrieval check. No agent has been created or changed on the server by this corpus update.

- Customer guide: ordering, delivery, dietary boundaries, loyalty and support.
- Sandwich menu: separate Sandwich, French and Footlong prices.
- Meals and sides: breakfast, salads, potatoes, wraps, tramezzini, tacos, lunch boxes and snacks.
- Banting: current meal components and prices.
- Platters: prices, serving ranges, half-size availability and a short selection guide.
- Stores: current website address/hour snapshot, client-preferred contacts and moved/closed branch corrections.

Menu tables retain factual choices rather than marketing descriptions. Blogs, testimonials, old promotions, archive pages and franchise investment figures are excluded. Raw crawl material remains in `/tmp/sandwich-baron-crawl`, not the knowledge base or repository. No periodic refresh job was installed.

## Source authority and outstanding conflicts

The client's existing instructions and encyclopedia supply operational policies and preferred contacts. Their 29 November 2026 branch/platter update takes precedence over contradictory website content. See `maintenance/review-notes.md`. Website hours are newer **published snapshots**, not independently confirmed store schedules. Preferred client phone contacts remain intact. Alberton's website address and hours are withheld for the moved premises.

The website's Ultimate French Bread platter customisation offer conflicts with client policy and is excluded. The older loyalty terms PDF is not treated as current terms. Allergy guarantees, certified dietary claims, delivery radii, order minimums and catering lead times are not established.

## Refresh process

Use only the URLs in `maintenance/sources.json`; follow a new link only when a core menu or store page actually moves. Compare current prices, discontinued/new items, branch addresses, hours and contacts. Do not crawl news or archives. Preserve format-specific prices and portion qualifiers; flag contradictory values rather than merge them.

Keep approved client corrections in place until the client explicitly changes them. Update the relevant knowledge file, source timestamp/hash, review notes and corpus version together. Review after client change notices; check menus and stores monthly while actively maintaining this account. The schedule is a recommendation, not a promise of live data.

Before publishing: validate JSON and retrieval-check references; ensure no metadata/frontmatter enters knowledge; inspect chunk sizes; run the Spectra suite against the actual bound agent. Deterministic suite checks are smoke tests, not proof of complete answer correctness. Confirm Alberton's address, preferred phone changes and policy conflicts with the client when possible.
