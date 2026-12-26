# @kasitek-labs/ui

Shared KasiTek workspace theme, appearance definitions and generic React controls.

## Exports

- `@kasitek-labs/ui` and subpath exports for buttons, inputs, dialogs, tables, tabs, toasts, skeletons, cards, badges, selectors, confirmation dialogs, page headers, empty states, motion helpers and appearance controls.
- `@kasitek-labs/ui/app-switcher` for Growth/Agency sibling links.
- `@kasitek-labs/ui/studio` for the domain studio contract and shared content studio presentation.
- `@kasitek-labs/ui/theme.css` for semantic light/dark tokens.

Product adapters own data loading, permissions, validation, routing and product-specific workflow controls. Removed legacy Agents/assistant UI exports (`agent`, `agent-memory`, `agent-model-picker`, assistant panel) are no longer part of this package; see `docs/operations/agents-evals-retirement.md`.

## Shared design pilot

Load `@kasitek-labs/ui/design-provider` lazily at the opted-in app boundary.
Import `@kasitek-labs/ui/design.css` in that lazy entry so utilities can override component styles.
Pass the resolved theme, accent and motion preference to `SharedDesignProvider`.
Keep one active product theme per document because legacy portals use the body.

Use the existing UI entry points for Button, Badge, Input and Textarea.
They render design controls inside the provider and keep the legacy implementation
elsewhere. Button preserves implicit form submission, loading labels and refs.
Outline badges, explicit aria-busy buttons, Slot composition and link buttons retain their legacy markup. For controls without
a compatible API, use the scoped kit temporarily. Add future adapters here so
product screens can share them. Keep design runtime imports out of the UI barrel.
