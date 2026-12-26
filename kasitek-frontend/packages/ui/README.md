# @kasitek-labs/ui

Shared KasiTek workspace theme, appearance definitions and generic React controls.

## Exports

- `@kasitek-labs/ui` and subpath exports for buttons, inputs, dialogs, tables, tabs, toasts, skeletons, cards, badges, selectors, confirmation dialogs, page headers, empty states, motion helpers and appearance controls.
- `@kasitek-labs/ui/app-switcher` for Growth/Agency sibling links.
- `@kasitek-labs/ui/studio` for the domain studio contract and shared content studio presentation.
- `@kasitek-labs/ui/theme.css` for semantic light/dark tokens.

Product adapters own data loading, permissions, validation, routing and product-specific workflow controls. Removed legacy Agents/assistant UI exports (`agent`, `agent-memory`, `agent-model-picker`, assistant panel) are no longer part of this package; see `docs/operations/agents-evals-retirement.md`.

## Shared design system

Load `@kasitek-labs/ui/design-provider` lazily at the app boundary that opts into
the shared design system. Import `@kasitek-labs/ui/design.css` in that lazy entry
so utilities can override component styles. Pass the resolved theme, accent and
motion preference to `SharedDesignProvider`. Keep one active product theme per
document because legacy portals use the body.

The dashboard mounts this provider at its permanent app and public boundaries;
there are no `VITE_*_DESIGN_PILOT` flags or opt-out switch. While the provider is
mounted, Vessel's `--kt-accent` overrides tenant `branding.primaryColor`; tenant
values remain available to consumers outside the provider.

Keep importing controls from their existing UI entry points. Inside the provider,
the adapters choose a design primitive when it can preserve the public API.
Outside the provider, existing applications and shared consumers keep their
legacy controls and fallbacks.

| Area | Integration |
| --- | --- |
| Application shell | The pilot kit exposes AppShell, Sidebar, WorkspaceSwitcher, ProductSwitcher and AccountMenu. Dashboard adapters supply routes, permissions and branding. |
| Buttons and fields | Button, Input, Textarea and Badge use design primitives. Slot composition, link buttons, explicit aria-busy buttons and outline badges keep their existing markup. |
| Selection and navigation | Compound controls keep Radix keyboard and ref contracts with scoped design styles. Checkbox keeps the button ref and mixed state. |
| Surfaces | Card, Heading and Divider use design primitives where compatible. Compound tables, empty states and avatars retain their slots. |
| Overlays | Dialogs and sheets keep Radix composition. Mount ConfirmationProvider inside the design scope for design confirmations and styled prompts. Dismissing a design confirmation on the backdrop cancels it. Keep the outer mount-level ConfirmationProvider for LabPanel and other consumers outside the design boundary. |
| Feedback | Progress and Skeleton use design primitives where compatible. Sonner reads the document theme. |
| Content Studio | Shared controls handle forms and actions. Studio adapters handle search, segmented actions and workflow-specific controls. |

For portals into the document body, the host must mirror the provider's design
class, theme, accent, motion and type sizes and restore them on teardown. See
[the dashboard bridge](../dashboard/src/shared/design/theme-bridge.tsx).
Avoid simultaneous product themes on the same portal root.

Keep design runtime imports out of the UI barrel. Add adapters here before
introducing product-specific alternatives. Run `pnpm --filter @kasitek-labs/ui test`
and exercise consumers both inside and outside the provider.
