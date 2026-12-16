# Standalone Product Lab

This is the combined Growth and Agency prototype from kastek commit `dd08ec3f8`, immediately before the Lab split. The app, UI and contracts are local copies. The root workspace runs independently of kastek.

With Node 24 and pnpm 10.30.1, run `pnpm install --frozen-lockfile` followed by `pnpm dev`. Open http://127.0.0.1:3020/growth/workspace/settings?section=appearance for the workspace previews. Demo data is stored in the browser.

Run `pnpm build`, `pnpm verify:boundaries`, `pnpm test` and `pnpm test:e2e`. Browser tests need Playwright Chromium and port 3021.

See [the original app guide](apps/product-lab/README.md) for scenarios and controls.
