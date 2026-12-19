# KasiTek Console

Customer access console for KasiTek organisations. It manages organisation details, members,
invitations, product access, connected servers, API keys, subscriptions, usage, invoices,
sessions and audit activity. It does not embed product dashboards.

## Run

Use Node 24 and run pnpm commands from the repository root.

```sh
pnpm --filter @kasitek/console demo
```

The sample-data demo runs at `http://127.0.0.1:5180` by default. It is explicitly labelled
`Local demo` and persists edits in browser `localStorage` under `kasitek.console.demo.v1`.
Resetting the demo restores the sample state.

```sh
pnpm --filter @kasitek/console dev
```

Development and production builds do not load sample data. Sign-in requires an Ory OIDC public
client configured with the `VITE_OIDC_*` variables listed in `.env.example`. Without that
configuration the app shows a `Sign-in unavailable` state and loads no customer data. With a
configured provider, sign-in uses the authorization code flow with PKCE (S256) and no client
secret. Because no customer console API exists yet, a signed-in production session shows
`Console data unavailable` rather than fabricated records.

Product destinations are configured with `VITE_CONSOLE_<PRODUCT>_URL`. Invalid or unsafe
overrides fall back to the documented default URL.

## Verification

```sh
pnpm --filter @kasitek/console typecheck
pnpm --filter @kasitek/console test
pnpm --filter @kasitek/console build
pnpm --filter @kasitek/console test:e2e
```

`test:e2e` builds the production bundle, starts isolated demo, production-preview and
configured-OIDC dev servers on free ports, and verifies desktop and mobile behavior with
Playwright. Set `CONSOLE_E2E_SCREENSHOTS=/path` to keep screenshots.

Internal documentation:
[KasiTek Console](../../products/growth/docs/internal/development/console.md).
