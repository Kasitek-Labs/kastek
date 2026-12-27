# Design retirement map

Historical source audit for `kasitek-frontend` on the `kastek-design-pilot` worktree
(2026-12-26, after the default-on rollout and visual fixes). This pass was source-only:
no install, build, typecheck, test, browser, server, snapshot or delegated job ran.
Transition verification passed on 2026-12-26, and the pilot flags, parser and legacy
dashboard branches were retired in `aea274537`. The shared design system is now the only
visual path; there is no runtime flag or legacy fallback renderer.

Related documents: [ripple-vessel-design-migration.md](./ripple-vessel-design-migration.md),
[design-retirement-application.md](./design-retirement-application.md) and
[spectra-design-system-migration.md](./spectra-design-system-migration.md).

## Canonical contract

- **Provider and root:** visual application roots mount `SharedDesignProvider` from
  `@kasitek-labs/ui/design-provider`. It renders the canonical `.kt-design` root and
  supplies `DesignKitContext`, `useDesignKit()` and the shared appearance context.
  `useDesignKit()` throws outside a provider. The nullable
  `DesignPilotKitContext`/`useDesignPilotKit` API and the public `./pilot-kit` export
  were removed in `f0197b072`; adapters have one canonical renderer and no legacy
  fallback markup.
- **Appearance:** the provider owns theme (`system | light | dark`), accent
  (`teal | nexus | spectra | ripple | vessel`), density, UI/content/code sizes,
  contrast, motion, controlled/uncontrolled state and opt-in persistence. Server and
  first client render use deterministic defaults (system light, no reduced motion, no
  storage read); storage and `matchMedia` synchronize in effects. Runtime-free defaults,
  normalization and storage helpers live in `@kasitek-labs/ui/design-appearance`.
- **Portal:** one ref-counted body portal root
  (`div.kt-design[data-shared-design-portal-root][data-shared-design-portal="true"]`) is
  owned by `design-portal.ts`. The topmost provider mirrors resolved appearance, size
  tokens, provider `className`/`style`/custom tokens (including tenant `--kt-accent`)
  and safe `data-*`/`dir`/`lang` attributes; unmounting restores the previous owner or
  removes the root. Radix overlays and `Toaster` use the provider portal. Product CSS
  that must apply inside portals belongs on provider scope or uses canonical tokens.
- **Stylesheets:** `@kasitek-labs/ui/design.css` owns the palette and design tokens
  (`@kasitek/design` styles in the `components` layer plus adapter stylesheets).
  `@kasitek-labs/ui/theme.css` registers shared source for Tailwind, maps Tailwind
  theme utilities onto canonical `--kt-*` tokens, keeps shared document chrome tokens
  (`--overlay`, z-index) and imports `agent.css`; it does not import `design.css`.
  Consumers explicitly import `design.css` once and import
  `@kasitek-labs/ui/assistant.css` where needed. Keep design runtime imports out of
  the root UI barrel.
- **Public imports:** consumers import public `@kasitek-labs/ui` subpaths rather than
  `@kasitek/design` directly. Exports cover provider/appearance, brand/icons,
  shell/fields/code/feedback, overlays, navigation, content/studio, agent modules,
  primitives and stylesheets. Preserve harmless forwarding aliases such as `./editor`
  for `./code` and `./data-table` for the table adapter; do not delete public
  content/studio APIs solely because no in-repo consumer was found.

## Preserved boundaries and constraints

- Public routes keep the `kasitek-design-public` variant and natural height/scrolling;
  public surface classes (`kasitek-design-public`, `nexus-public-surface`,
  `spectra-public-surface`) and approved public art/fonts/layout remain scoped.
- Vessel's provider accent intentionally takes precedence over tenant
  `branding.primaryColor`; backend and tenant contracts are unchanged.
- `LabPanel` remains outside the design boundary under the outer
  `ConfirmationProvider` in the dashboard mount; design dialogs use the inner provider.
- `lab.css` remains unlayered and outranks `@layer components`; keep its live tokens,
  page/section/content primitives and LabPanel `.lab-panel-trigger`/`.lab-lab-*` rules.
  `social.css` and `editorial.css` still consume `--lab-*` tokens.
- The narrow admin plain `AgentMessageContent` path (`format="plain"`) stays
  provider-free and does not require the design runtime.
- The historical flags `VITE_RIPPLE_DESIGN_PILOT` and `VITE_VESSEL_DESIGN_PILOT` are
  retired and no longer select behavior. Roll back by reverting commits, not flags.

## Retired in prior passes

`aea274537` removed the flags, parser, flag tests, legacy dashboard shell branches and
dead shell rules in `lab.css`. Later UI batches removed `useDesignPilotKit` branches,
legacy fallback markup and the nullable public pilot-kit export (`f0197b072`). Current
static checks and runtime/visual verification are recorded with their own changes; this
map is not a verification record.
