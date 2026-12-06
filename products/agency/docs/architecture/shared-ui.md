# Shared UI and domain studio boundary

Agency and Growth consume the same React primitives from `@kasitek-labs/ui`.
Agency must not keep a second implementation of a primitive that the shared
package already exports.

## Shared primitives

The following primitives live in `packages/ui/src/` and are imported directly by
Agency screens:

`alert-dialog`, `avatar`, `badge`, `button`, `card`, `checkbox`,
`confirmation-provider`, `dialog`, `dropdown-menu`, `empty`, `input`, `label`,
`page-header`, `progress`, `radio-group`, `scroll-area`, `select`, `separator`,
`sheet`, `skeleton`, `sonner`, `switch`, `table`, `tabs`, `textarea`, `tooltip`.

M0 promoted `label`, `separator`, `empty`, `page-header`, and `motion-reveal`.
`motion-reveal` stays product-aware through a `reducedMotion` prop; the product
adapter binds it to that product's appearance preference.

The remaining Agency files under `products/agency/web/src/components/ui/` are
product-specific or not yet shared: form and field composition, command palette,
calendar, drawer, pagination, toast/toaster, charts, and layout-specific helpers.

## Domain studio contract

`packages/ui/src/studio/index.ts` defines the reusable domain studio boundary:

- `DomainStudioAdapter` owns persistence, authorization, workflow transitions,
  and the product's available capabilities.
- `DomainStudioQuery` and `DomainStudioPage` define list and calendar reads.
- `DomainStudioSlots` define optional product-owned workflow surfaces:
  toolbar, empty state, item actions, detail aside, composer extras, approval
  bar, comment thread, version history, campaign field, and channel picker.
- `DomainStudioConfig` defines the title, views, default view, and labels.

This follows the same split as `AssistantAdapter` in `packages/ui/src/assistant`:
the shared package owns the interface and layout conventions; the product owns
data, permissions, and business rules. The content studio in M1 specializes
this contract; it does not fork it.

## Tenant branding

Shared primitives use the semantic CSS variables in `packages/ui/src/theme.css`
(`primary`, `foreground`, `muted-foreground`, `border`, `ink-*`, and so on).
Agency's white-label values stay in `products/agency/web/src/components/tenant-brand.tsx`
and the tenant context. Shared components must not hardcode a customer's brand
colour or logo.

The local verification checks the customer portal at `/portal/<workspace>` with
the workspace's configured primary colour. The current local workspace uses
`#0f766e`; the portal's primary action resolves to `rgb(15, 118, 110)`.

## Verification

```sh
pnpm build:shared
pnpm build:agency
pnpm --filter tenant-portal typecheck
pnpm verify:boundaries
```

Then open Agency on `:3010`, check the client hub and a client workspace, and
open the customer portal to confirm the tenant brand colour and logo.
