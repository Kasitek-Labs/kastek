# Design style inventory

Section 5 read-only inventory for `kasitek-frontend` on the `kastek-design-pilot` worktree
(2026-12-26). This pass was source-only: ripgrep/find scans and file reads. Per the shared
OOM constraint, no install, build, typecheck, test, snapshot, browser, server, commit, or
delegated job was run; visual checks and viewport confirmation remain queued for the single
heavy verification slot.

## Snapshot

| Surface | Evidence |
| --- | --- |
| Dashboard/UI TSX files | 180 |
| CSS color literals (`#hex`, `rgb()`, `hsl()`) | 536 matching lines across 18 CSS files |
| — public/auth/landing modules | 241 (8 files: onboarding, auth-pages, public-pricing, demo-chooser, growth/agency landing, auth-shell, invite-pages) |
| — `lab.css` | 111 |
| — `shared/marketing/social.css` | 94 |
| — `shared/agents/agents.css` | 17 |
| — `settings.css` / `section-appearance.css` | 4 / 2 |
| — `packages/ui/src/theme.css` | 58 (light/dark token definitions) |
| — UI adapters (`overlay`, `form`, `nav`) | 8 (6 / 1 / 1) |
| — `pilot-topbar.css` | 1 |
| — `pilot-theme.css`, `pilot-shell.css` | 0 color literals (token mappings only) |
| TS/TSX color literals | 191 matching lines across 24 files, mostly token/palette/data definitions |
| Inline `style={{...}}` | 87 occurrences across 26 files |
| Arbitrary color utilities containing a token/hex | 144 occurrences across 36 files; 127 use `var(--*)` / `color-mix()`, 17 contain a raw hex |
| `var(--*)` references in TS/TSX | 233 occurrences |
| Legacy `lab-*` tokens in TS/TSX | 1,111 references across 128 files (341 unique tokens); 882 are `className` matches |
| Legacy CSS volume | `lab.css` 5,047 lines / 971 lines mentioning `lab-`; `social.css` 2,630; `agents.css` 900 |

Most remaining arbitrary utility classes already point at tokens (`text-[var(--brand)]`,
`border-[var(--lab-line)]`, status variables). The remaining problem is not Tailwind
arbitrary values in general; it is duplicated/literal palette values and unlayered legacy
CSS overriding the layered design adapters.

## Actionable priorities

| Priority | Finding | Evidence | Action |
| --- | --- | --- | --- |
| 1 — High | `lab.css` is unlayered and loaded on every route, while `@kasitek/design` and UI adapters live in `@layer components` (`packages/ui/src/design.css`, `*-adapters.css`). Unlayered author rules beat layered rules regardless of selector specificity. | `packages/dashboard/src/mount.tsx` imports `index.css` then `lab.css`; `lab.css` has no `@layer`. Pilot overrides must be re-declared unlayered in `pilot-*.css` to win. | Before adding more adapters, scope legacy root/component rules or move `lab.css` into an explicit legacy layer with lower priority than adapter components/utilities, after checking flag-off consumers. Keep this as the first migration guardrail. |
| 1 — High | Token definitions are duplicated with conflicting values and load-order dependence. `theme.css` defines `--ink-*`, `lab.css :root` redefines `--ink-*`/`--foreground` later, and `pilot-theme.css` remaps them again with a two-class selector. `lab.css :root[data-theme="dark"]` and pilot selectors tie on specificity; correctness currently depends on lazy CSS chunk order. | `packages/ui/src/theme.css:6-23`, `lab.css:27-65`, `pilot-theme.css:10-88`; `theme.css --ink-1 #191B1F` vs `lab.css --ink-1 #111317`. | Designate one owner for workspace tokens (`theme.css` or `lab.css`), scope the legacy block to non-pilot or a lower layer, and make pilot dark rules strictly more specific/scoped so chunk order cannot flip them. |
| 1 — High | Shared UI overlays/adapters hardcode shadow/backdrop literals despite design tokens. | `ui/src/dialog.tsx:37`, `sheet.tsx:37`, `alert-dialog.tsx:30` (`bg-[#080a1066]`), `alert-dialog.tsx:55` (`#0004`), `ui/src/overlay-adapters.css:16-54` (`#080a1066`, `#0004`, `#0003`), `form-adapters.css:262`, `nav-adapters.css:484`, `pilot-topbar.css:218` (`#00000038`). | Replace with `--kt-overlay`/`color-mix()` and `--kt-shadow-2`/`--kt-shadow-3`; verify light, dark, high-contrast and portal roots. |
| 2 — Medium | Legacy status, agent and social colors bypass semantic status tokens. Agent warning mixes use literal `#c2902f` in TSX and CSS; `agents.css` defines four agent tone hues; `social.css` repeats success/info/warning/danger pills and dark variants. | `shared/agents/agent-wizard-page.tsx:402,898,1172`, `agent-detail-page.tsx:226,974`, `agent-hub-page.tsx:763`; `agents.css:20-44,267-268`; `social.css:387-425,1043-1076`. | Map statuses to `--warning`/`--success`/`--danger`/`--info` and `--status-*-soft`; keep agent tone hues only as named data tokens if still needed for agent identity, otherwise replace with accent/status tokens. |
| 2 — Medium | Public/auth modules repeat the same ~15-value public palette across eight CSS modules and add layout inline overrides. | 241 literals in `shared/public/*.module.css` and the two public landing modules; dominant repeated values `#617168`, `#182b25`, `#f4f2ea`, `#f8f6ef`, `#699236`, `#a83c34`. `auth-pages.tsx` alone has 26 inline styles (mostly marginTop/gap fixes). | Consolidate the public palette into shared public-theme variables (with dark equivalents) used by all eight modules, keeping the existing `var(--kt-*, fallback)` bridge for pilot/public boundary. Replace repeated `marginTop` inline styles with layout classes once verified. |
| 2 — Medium | `lab.css` still mixes token-based chrome with raw WhatsApp/phone/preview and avatar-tone colors. | `lab.css:1594-1631` avatar tones; `1725-1737` channel colors; `3568-3760` phone/WhatsApp mock (`#075e54`, `#e5ddd5`, `#111b21`, `#0b141a`, `#202c33`, etc.); `social.css:1277-1575` media overlays. | Keep channel-brand and phone/mock/media-overlay colors as documented exceptions if they intentionally depict external products/media; move app chrome, pills, borders, and avatar chrome to tokens. Do not tokenize WhatsApp’s own green as an app status color. |
| 2 — Medium | Legacy selector surface is still large: `lab-*` classes remain in 128 TSX/TS files, with heavy concentration in inbox, campaigns, agents, calendar and legacy shell. | `lab-glass-card` 147 mentions, `lab-page` 67, `lab-line` 44, plus legacy shell/sidebar/topbar classes in `shared/shell/*.tsx`; `lab.css` 5,047 lines. | Track removal per migrated route rather than a global rewrite. Keep `lab.css` while either flag defaults off; when pilot is default-on, retire selectors route-by-route and keep `pilot-*.css` only for compatibility bridges. |
| 2 — Medium | `pilot-theme.css` collapses legacy elevation tokens: `--surface-2` and `--surface-3` both map to `--kt-hover`, `--brand-2` to accent, and `--v-motion-*`/`--lab-section-*` remain parallel scales. | `pilot-theme.css:10-88`; `theme.css` light/dark `--surface-2/3`, `--v-motion-*`. | Audit components that rely on surface hierarchy or motion timing; map `--surface-3` to a distinct token or remove consumers, and map legacy motion durations to `--kt-motion-*` or document intentional differences. |
| 3 — Low | Inline style count is modest outside public routes and mostly dynamic geometry/data, but a few are static layout/typography overrides. | `agent-detail-page.tsx:942`, `agent-hub-page.tsx:534` (`borderBottom: 0, padding: 0`), `catalog-page.tsx:174-190` inline typography demo, `campaigns-portfolio-view.tsx:1075` (`padding: 12`), `public/*` margin overrides. | Move static layout styles to classes when touching those files; retain dynamic widths/progress/grid positions, data colors, calendar source colors, and public alert spacing only until the public cleanup. |
| 3 — Low | Reduced-motion handling is duplicated across three mechanisms: `lab.css` media rule, UI adapters `data-motion="reduce"` + media rules, and design provider `motion` attribute. | `lab.css:4215`; `ui/src/*-adapters.css`; `theme.tsx` sets `data-reduce-motion`; design provider sets `data-motion`. | Keep `prefers-reduced-motion` fallback in adapters, but centralize dashboard-level motion overrides under one documented hook and verify sheet/drawer/route animations and portals. |

## Token mapping targets

| Legacy/current value family | Target shared token(s) | Notes |
| --- | --- | --- |
| `--lab-section-bg`, `--lab-floating-bg`, `--lab-chrome-bg`, `--lab-control-bg`, `--surface*`, `--canvas` | `--kt-bg`, `--kt-surface`, `--kt-hover`, `--kt-soft` | Audit glass/overlay variants separately; pilot theme already sets glass strength to 0. |
| `--ink-1/2/3`, `--foreground`, `--muted-foreground`, `#617168`/`#182b25` public ink | `--kt-ink`, `--kt-muted`, `--kt-accent` / public-theme aliases | One owner for `--ink-*`; do not let `lab.css :root` override `theme.css`. |
| `--lab-line`, `--lab-edge-line`, `--lab-border-soft`, `--line*` | `--kt-line`, `--kt-strong` | Status/surface borders remain `color-mix()` with semantic tokens. |
| Focus rings (`*:focus-visible` 2px 40% mix, adapter `--kt-focus-width`/`--kt-focus-offset` solid accent) | `--kt-focus-width`, `--kt-focus-offset`, `--kt-accent` | Pick one visible focus recipe; verify `forced-colors`. |
| `--lab-section-y/x`, `--lab-page-inset`, `--density-*`, `--kt-pad/--kt-inset` | `--kt-pad`, `--kt-inset`, control height `--kt-control` | Document intentional dense table spacing; verify enlarged text. |
| `--font-geist*`, `--kt-font-sans/mono`, `--v-motion-*`, `--kt-motion-*` | `--kt-font-*`, `--kt-motion-*` | Motion scales 150/220/250/400ms vs 120/160/240ms; map or mark intentional. |
| `--brand*`, `--appearance-accent*`, `LAB_ACCENTS`, `ui/appearance.ts` | Single accent contract | `dashboard/shared/accent-presets.ts` (56 literals) duplicates six palettes from `ui/src/appearance.ts` (20 literals) and adds teal/lime/plum; promote or share one table. |
| Status/agent/social severities | `--kt-green/red/warning/info`, `--status-*-soft` | Replace literal pill/alert colors and `#c2902f` warning mixes; keep data/brand exceptions below. |

## CSS bridge comparison

- **`kasitek-frontend/packages/dashboard/src/lab.css`** (5,047 lines, unlayered, imported by
  `mount.tsx`): global legacy shell, glass tokens, inbox/WhatsApp mock, tables, forms, and
  legacy public/auth descendants. It owns 58 root/custom properties and 111 color literals.
  Still required for flag-off routes and for dashboard primitives not yet migrated. Main risk:
  unlayered precedence over design adapters, plus duplicate `--ink-*` ownership.
- **`kasitek-frontend/packages/dashboard/src/shared/design/pilot-theme.css`** (171 lines,
  scoped to `.kt-design.kasitek-design-pilot` and the portal body class): maps workspace,
  sidebar, chart, shadow, focus, status, and legacy `--lab-*` variables to `--kt-*`; hides
  `.lab-bg`/`.lab-bg-overlay`; sets field focus and default-button styling. Zero raw color
  literals. Conflicts to watch: `--surface-2/3` collapse; tie with `lab.css` dark root rules;
  pilot-only overrides for legacy buttons/fields must stay scoped to portals too.
- **`kasitek-frontend/packages/dashboard/src/shared/shell/pilot-shell.css`** (198 lines,
  scoped to `.kasitek-design-pilot`): only layout/bridge rules for `.kt-app.lab-pilot-app`,
  `.lab-content` scroll container, sidebar brand/footer/account and collapsed sidebar
  spacing; zero color literals. Required while dashboard brand/back-link/account classes
  remain; candidates to promote into `@kasitek/design` or UI sidebar adapter later.
- **`kasitek-frontend/packages/dashboard/src/shared/shell/pilot-topbar.css`** (383 lines,
  scoped to `.kasitek-design-pilot`): topbar layout, search trigger, notifications surface,
  pilot menu footer and `.lab-icon-button` bridge for the legacy assistant button; one
  literal shadow (`#00000038`). Keep until assistant/notifications adopt shared primitives;
  replace the shadow with `--kt-shadow-*` and align breakpoints.
- **`kasitek-frontend/packages/ui/src/theme.css`** (251 lines): workspace token source for
  light/dark; adapters `*-adapters.css` are all inside `@layer components` and scoped to
  `.kt-design`. Ensure legacy CSS stays lower priority than these layers.

## Responsive search check (static only)

| Width | Expected behavior from source | Follow-up for browser slot |
| --- | --- | --- |
| 320 px | Pilot topbar hides desktop search trigger at `<=767px` and shows icon-only mobile search; legacy hides `.lab-mobile-search` until `<=767px` and shows `.lab-mobile-menu` until `<=860px`. Breadcrumb is truncated; `.kasitek-pilot-actions` is `flex: none`. | Confirm icon row + breadcrumb do not overflow or clip at 320 with long context names; design AppShell switches to narrow drawer below 460 container width. |
| 500 px | Same mobile search icon path as 320; sidebar remains drawer (design narrow) / hidden legacy sidebar (`<=860px`). | Confirm search icon and notification/account controls keep 36–40px targets without horizontal scroll. |
| 800 px | Pilot search trigger visible (`flex: 1 1 180px`, max 280 at `<=1100px`), label ellipsizes; legacy `.lab-command-trigger` is visible with `max-width: 440px` from the later `<=860px` rule (base/min-width 140px, flex basis 360px). | Confirm long breadcrumb plus search trigger stay inside header at 800 and with 200% text zoom. |
| 1440 px | Search trigger caps at 360px and centers with `margin-inline: auto`; design sidebar wide (13.4rem / collapsed 4rem). | Confirm centered trigger stays unclipped and collapsed rail labels/tooltips do not overlap. |

## Justified brand, tenant and data exceptions

These literals should not be blindly replaced with theme tokens; prefer named constants or
documented data/brand fields so they remain stable across themes:

- **Product/brand assets and marks**: `ripple`/`vessel` SVG assets and public brand
  palette (`#699236`, `#182b25`, `#f4f2ea`, `#c6e868` in agency landing
  `--marketing-accent`). Keep as brand assets; centralize the repeated public ink/surface
  fallbacks into public-theme aliases instead of per-module literals.
- **Channel/provider brand colors**: `ui/src/content/content-icons.tsx` platform colors
  (`#0866FF`, `#E4405F`, `#1185FE`, `#0A66C2`), `lab.css` channel colors (`#25a35a`,
  `#d9467f`, `#4a7bd0`, `#5a86c9`), `connections-workspace.tsx` provider colors and
  `social-fixtures.ts`/`social-composer.tsx` generated preview SVG media. These identify
  third-party channels or depict media; keep outside semantic status tokens.
- **Tenant/workspace branding**: `shared/auth/tenant-theme.ts` converts agency-provided
  primary/secondary colors to HSL and writes `--primary`/`--ring`/`--chart-*`; keep dynamic.
  `products/agency/data/workspace.ts` client tones/brand palettes and `client-workspace`/
  agency session branding are tenant data.
- **Data palettes and fixtures**: `products/growth/data/growth-data.ts` and
  `shared/data/fixtures.ts` gradient tones, `shared/calendar/calendar-seed.ts` and
  `calendar-store.tsx` calendar/source colors (external calendar identity), `inbox-calls.tsx`
  and `inbox-page.tsx` avatar/media tones, `overview-page.tsx` chart segment colors,
  `shared/agents/run-engine.ts` generated cover art, and `run-engine`/social fixtures SVG
  colors. Keep in data modules; optionally add a `--chart-*`/data-palette contract if chart
  colors must follow dark theme.
- **Media legibility overlays**: white/black overlays and text on user media in `social.css`
  (`#fff`, `rgba(17,19,23,0.72)`, preview gradients) and image placeholder gradients are
  content-overlay exceptions, but shared dialog/sheet backdrops should still use the design
  overlay token.

## Section 5 palette cleanup progress (source-only pass, 2026-12-26)

Source-only pass against the OOM constraint: no build, typecheck, test, lint, server, browser,
snapshot, install, commit, or delegated job was run. The single heavy verification slot remains
queued; no visual check is ticked by this pass.

### Changes

- Public/auth palette: added `packages/dashboard/src/shared/public/public-theme.css` (imported
  from `mount.tsx`) and applied `kt-public-theme` to the auth shell, all three onboarding roots,
  demo chooser, pricing, and both landing roots; `require-session.tsx` loading fallback now uses
  the same aliases. Removed duplicate `--auth-*` blocks from `auth-shell.module.css` and
  `onboarding-page.module.css` and the redundant per-rule fallback literals from
  `auth-pages.module.css`, `invite-pages.module.css`, and `onboarding-page.module.css`.
  Demo chooser, pricing, and landing modules now use the shared aliases for chrome, ink,
  borders, focus, buttons, and shadows. Matching literal lines in the eight public modules:
  241 → 1 (the agency landing `--marketing-accent`; the 17 public fallback definitions live once
  in `public-theme.css`).
- `social.css`: centralized chrome, status, neutral placeholder, shadow, and on-brand aliases on
  `.cs-page, .cs-media-dialog`; mapped pills/alerts/chips/summary states/links/errors to
  `--status-*` / `--danger` tokens and removed the literal dark overrides that duplicated the
  theme switch. Literal lines 94 → 31: 20 centralized alias/fallback lines plus 11 intentional
  media-overlay lines.
- `agents.css`: agent avatar tones now resolve through one `--agent-tone` custom property with
  four named identity tokens; pending action block uses `--status-attention`; on-accent icon,
  switch thumb, motion, focus, and chat shadow use `--kt-*` tokens with fallbacks. Literal lines
  17 → 9 (4 identity tones, 3 fallback anchors, 2 status-attention fallbacks).
- Agent TSX: `agent-wizard-page.tsx`, `agent-detail-page.tsx`, and `agent-hub-page.tsx` no longer
  use `#c2902f` warning mixes or the undefined `--status-warning`; they use
  `--status-attention` and `text-status-attention` / `text-status-success`.
- UI adapters: `dialog.tsx`, `sheet.tsx`, and `alert-dialog.tsx` use
  `bg-[var(--overlay,rgba(0,0,0,0.4))]` and `shadow-[var(--kt-shadow-3)]` instead of literal
  backdrop/explicit shadows; `overlay-adapters.css`, `form-adapters.css`, and `nav-adapters.css`
  use `--overlay` / `--kt-shadow-2` / `--kt-shadow-3` (only the overlay token fallback remains
  as an `rgba()` line; no hex literals remain in the three adapters). No sidebar-specific nav
  rules were changed.
- `pilot-theme.css`: strengthened the main pilot token selector to
  `html .kt-design.kasitek-design-pilot` so it beats `:root[data-theme="dark"]` regardless of
  chunk order; gave `--surface-3` a derived distinct step; removed the ink-tinted `--overlay`
  override so the theme.css dark scrim inherits; mapped `--v-motion-*` aliases to
  `--kt-motion-*` (content intentionally collapses to slow); documented the `--brand-2`
  single-accent alias. Still zero raw color literals.
- Source tests updated (not run): `packages/ui/test/overlay-adapters.test.mjs` expects the
  overlay/shadow tokens and rejects raw hex in overlay sources/CSS; `form-adapters.test.mjs` and
  `nav-adapters.test.mjs` assert token shadows and reject raw hex in those adapter CSS files.

### Scoped counts after pass

| Surface | Before literal lines | After literal lines | Notes |
| --- | --- | --- | --- |
| Public/auth/landing modules | 241 | 1 (+17 centralized fallbacks) | Brand light palette fallbacks consolidated in `public-theme.css`; agency `--marketing-accent` kept |
| `shared/marketing/social.css` | 94 | 31 | 20 alias/fallback lines; 11 content/media overlay lines |
| `shared/agents/agents.css` | 17 | 9 | 4 named agent identity tokens; token fallbacks |
| UI overlay/form/nav adapters | 8 | 1 | One `rgba()` fallback in `overlay-adapters.css`; no hex |
| `shared/design/pilot-theme.css` | 0 | 0 | Token mappings only |
| `lab.css` / `pilot-topbar.css` | 111 / 1 | 111 / 0 | `pilot-topbar.css:218` `#00000038` replaced with `var(--kt-shadow-3)` in `bd26e8b30`; `lab.css` remains intentionally unlayered until Section 8 retirement |

### Intentional exceptions recorded in this pass

- **Public brand palette**: `public-theme.css` keeps the established cream/green ink and surface
  fallbacks (`#f4f2ea`, `#fffdf8`, `#182b25`, `#617168`, `#699236`, `#a83c34`, `#405a17`,
  `#e8ebe1`, etc.) so flags-off public routes retain their brand appearance; pilot routes resolve
  the same aliases through `--kt-*`. `agency-landing-page.module.css --marketing-accent: #c6e868`
  remains a brand asset value. Standalone demo, pricing, and landing pages retain
  `color-scheme: light` intentionally because they sit outside `DesignPilotBoundary`.
- **Social media overlays**: dark scrims and white labels in `.cs-quick-cover`,
  `.cs-quick-add > span`, `.cs-media-video`, `.cs-media-brand`,
  `.cs-preview-video-badge`, and `.cs-preview-slide-index` stay literal because they convey
  legibility over user media. The `.cs-brand-strong` `#000` shade anchor is centralized in one
  alias. `--cs-danger-solid` maps to theme `--danger` (contrast to verify in dark mode).
- **Agent identity**: `.agent-avatar[data-tone]` emerald/slate/rose/violet hex values are named
  agent identity tokens, not app status colours.
- **UI overlay fallback**: `--overlay` primary token comes from `theme.css`; the
  `rgba(0, 0, 0, 0.4)` fallback remains in the overlay utility/adapter because the design
  package has no `--kt-overlay` token.
- **Untouched scope**: `lab.css` remains unlayered (not moved into a layer without consumer
  proof), and data/media palettes
  (`overview-page.tsx` chart `#c2902f`, `social-composer.tsx` preview SVG, `run-engine.ts`
  cover art, channel/provider colours) remain documented exceptions. `pilot-topbar.css` shadow
  `#00000038` was replaced with `var(--kt-shadow-3)` in `bd26e8b30` (`pilot-topbar.css` now has 0
  color literals).

### Remaining risks for the verification slot

- Tailwind arbitrary-value compilation for `bg-[var(--overlay,rgba(0,0,0,0.4))]` and nested
  `color-mix(... var(--status-attention) ...)` utilities is unverified without a build.
- Specificity and motion changes in `pilot-theme.css` need light/dark/portal and route-transition
  checks; dark contrast for `--cs-danger-solid` and `--cs-on-brand` needs browser review.
- `--auth-*` variables now depend on every public root carrying `kt-public-theme`; verify error,
  onboarding loading/real/simulation, invite, demo, pricing, and both landing entry points.
- `lab.css` precedence, duplicate token ownership, `pilot-topbar.css`, `editorial.css`,
  `marketing-tools.css`, settings/section-appearance modules, and non-scoped dashboard TSX were
  not changed in this pass.

## Verification queue

1. Browser slot: compare `lab.css` legacy token block with `theme.css` in both themes and
   portal roots; verify no token flips on route changes or lazy chunk load order.
2. Check 320/500/800/1440 px search/breadcrumb/actions and collapsed sidebar rail (including
   200% text zoom).
3. Run forced-colors, reduced motion and dark/light visual checks on dialogs, sheets, menus,
   sidebar groups and public auth modules.
4. Re-scan with the same ripgrep patterns after each migration batch; record count deltas
   and any newly introduced hardcoded literals in the migration evidence log.
