# KasiTek Documentation

Current technical documentation lives in [`internal/`](internal/) and is published via the Astro
Starlight site in [`internal-site/`](internal-site/). Public product documentation lives in the
root [`apps/docs/`](../../../apps/docs) Astro Starlight site for `docs.kasitek.co.za`.

## Source-of-truth rules

- Current system behavior belongs in `internal/` or `apps/docs/src/content/docs/`, depending on the audience.
- Feature work should update the relevant living documentation in the same pull request whenever the
  feature changes user behavior, APIs, data contracts, operations, or developer workflow.
- Historical plans and superseded documentation remain accessible in Git history.
