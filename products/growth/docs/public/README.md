# Legacy Growth Public Docs (Docusaurus)

This Docusaurus site is the legacy Growth public documentation build. It is retained during
migration so existing routes and redirects can be verified. New public product documentation lives
in [`apps/docs/`](../../../../apps/docs) (Astro Starlight) and builds the `docs.kasitek.co.za` site
with product paths and legacy redirects. Use `node scripts/verify-docs.mjs` from the repository root
to verify the new site and help map.

## Intended deployment

- root: `docs/public`
- domain: `docs.kasitek.co.za`
- hosting: Vercel

Internal technical documentation is published by the separate Astro Starlight site under
`docs/internal-site` from the canonical Markdown in `docs/internal`.

## Runtime expectation

Use Node `22`.

This scaffold is pinned with:

- `.nvmrc` = `22`
- `package.json` engines = `>=20 <24`

## Local commands

```bash
cd docs/public
pnpm install
pnpm dev
```

Production build:

```bash
cd docs/public
pnpm build
```

## Content model

The public docs are structured around current supported behavior:

- getting started
- workspace setup
- operations
- client portal
- API and URL reference

Internal-only docs and temporary implementation plans live separately under `docs/internal` and
`docs/plans`.

Public documentation must be updated when a released feature changes user behavior, supported
configuration, or a public API. Future work, internal architecture, and temporary checklists do
not belong here.
