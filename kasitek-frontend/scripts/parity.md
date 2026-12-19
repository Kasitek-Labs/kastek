# Visual parity checks

`scripts/parity.mjs` compares the tracked combined dashboard (`pnpm dev:dashboard`) with the split
apps at the same `/growth/...` and `/agency/...` paths.

## Targets

| Key | URL | Routes |
| --- | --- | --- |
| `original` | `http://127.0.0.1:3020` | Appearance settings, campaigns, Agency overview |
| `growth` | `http://127.0.0.1:3030` | Appearance settings, campaigns |
| `agency` | `http://127.0.0.1:3031` | Agency overview |
| `demo` | `http://127.0.0.1:3032` | Appearance settings, campaigns, Agency overview |

Routes:

- Appearance: `/growth/workspace/settings?section=appearance`
- Campaigns: `/growth/campaigns`
- Agency overview: `/agency/overview`

Each applicable route is captured at three viewports:

- Desktop: `1440x900`
- Tablet: `820x1180` with touch enabled
- Mobile: `390x844` with mobile emulation and touch enabled

## Usage

Servers must already be running. The script does not install dependencies or
start app servers.

```sh
export PATH=$HOME/.nvm/versions/node/v24.22.3/bin:$PATH
node scripts/parity.mjs
```

Options:

```sh
node scripts/parity.mjs --targets=original,growth --routes=appearance --viewports=desktop,mobile
node scripts/parity.mjs --max-diff=0        # require pixel-identical captures
node scripts/parity.mjs --report-only       # capture, report and diff without failing on visual differences
node scripts/parity.mjs --headed            # run Chromium with a visible window
node scripts/parity.mjs --help
```

The default `--max-diff` is `0.01` (1% of pixels over the full-page screenshot).
A dimension mismatch between baseline and candidate also fails the comparison
unless `--report-only`/`--max-diff=1` is used. Functional and UI-rendering
failures always fail the run.

## Stabilization and data isolation

- Playwright is resolved from `packages/dashboard/package.json`
  (`playwright`, `@playwright/test`, or `playwright-core`). Nothing is installed.
- Every capture gets a fresh browser context with cleared local/session storage
  and service workers blocked, so fixtures and mutations never cross targets,
  routes, or viewports.
- The browser clock is fixed to `2026-12-07T10:45:00+02:00` with the
  `Africa/Johannesburg` timezone and `en-ZA` locale before first load.
- `prefers-reduced-motion`, injected CSS, and Playwright screenshot animation
  disabling stop CSS transitions/animations and the route-enter animation.
- Captures wait for fonts, images, visible main content, two animation frames,
  and a short settle pause. Each page is checked for the expected route path and
  query, visible main region, minimum visible text, route-specific UI markers,
  no Vite/Next error overlay, and no runtime page errors.
- Screenshots are decoded in Chromium canvas to verify they are meaningful and
  nonblank: non-trivial dimensions, at least 8 color buckets, luminance standard
  deviation of at least 3, and at least 0.5% non-dominant pixels.

## Artifacts

Everything is written under the git-ignored `.playwright/parity/` directory:

- `screenshots/<target>/<viewport>/<route>.png` — full-page captures
- `diffs/<target>/<viewport>/<route>.png` — baseline/candidate diff overlays when
  any pixel differs
- `report.json` — machine-readable captures, page checks, comparisons, failures
- `report.md` — readable capture and comparison tables

Screenshots are full-page at CSS pixel scale with the caret hidden.
