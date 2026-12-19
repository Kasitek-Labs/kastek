# KasiTek Labs Internal Docs Site

Astro Starlight site for private KasiTek documentation at `https://internal-docs.kasitek.co.za`.
The canonical content stays in [`../internal/`](../internal/README.md); edit those Markdown files,
not generated output. The site is a root pnpm workspace package using Node 24.

## Local commands

From the repository root:

```bash
pnpm install
pnpm --filter @kasitek/internal-docs dev      # http://127.0.0.1:3006
pnpm --filter @kasitek/internal-docs build
pnpm --filter @kasitek/internal-docs preview
node scripts/verify-internal-docs.mjs
```

Or from this directory after the root install:

```bash
pnpm dev
pnpm build
pnpm preview
pnpm verify
```

`pnpm dev` uses port 3006. `pnpm build` emits the static site to `dist/` and builds the Pagefind
search index. `pnpm verify` builds the site and checks every source route, internal link,
fragment, Pagefind index and branded header.

## Content conventions

- Every Markdown file in `../internal/` needs a frontmatter `title`; Starlight renders it as the
  page heading, so the build removes a duplicate leading `#` heading.
- `README.md` files are section indexes; existing `slug` frontmatter values are preserved for
  legacy URLs.
- Relative links between Markdown files stay as `.md` links in the repository; the build rewrites
  them to site routes.
- Private content is served only behind Vercel Authentication. Never publish this build to the
  public `docs.kasitek.co.za` project or index.
