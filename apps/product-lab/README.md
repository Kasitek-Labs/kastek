# Product Lab

A clickable UI prototype for Growth, Agency, and Agents. All three share the same shell, navigation primitives, theme, command palette, and component catalog. Growth has the first finished screens; Agency and Agents have working shells and placeholders for their screens.

This is not production code. It has no backend, no authentication, and no real customer data.

## Run

```bash
pnpm install
pnpm dev:product-lab
```

Open <http://127.0.0.1:3020>.

```bash
pnpm build:product-lab
```

## Routes

Growth:
- `/growth/workspace` — overview metrics, activity chart, needs attention, recent campaigns and quick access
- `/growth/contacts` — searchable contact list, add/edit/delete, opt-in filters
- `/growth/calls` — call history, live/missed filters, start and end calls
- `/growth/bookings` — services, upcoming bookings, new booking and status actions
- `/growth/content` — posts list, filters, composer, approval and editing
- `/growth/content/calendar` — post publishing calendar
- `/growth/content/media` — media library and asset detail
- `/growth/content/history` — published post history and performance
- `/growth/content/templates` — content template library and composer prefill
- `/growth/content/analytics` — activity chart, campaign performance, conversations and agent activity
- `/growth/templates` — WhatsApp template library, review states, create/duplicate/approve/delete
- `/growth/developers` — developer quick start
- `/growth/developers/api-keys` — API keys, creation with one-time secret, revocation
- `/growth/developers/api` — endpoint reference and code samples
- `/growth/developers/cli` — CLI setup and commands
- `/growth/developers/mcp` — MCP configuration
- `/growth/developers/resources` — authentication, webhooks, SDKs and support
- `/growth/connections` — channel cards, connect/disconnect and health states
- `/growth/agents` — agent cards, status controls and a runnable demo chat
- `/growth/workspace/settings` — workspace, profile, appearance, notification and billing settings
- `/growth/workspace/team` — members, invitations and role changes
- `/growth/calendar` — combined booking and post calendar
- `/growth/upgrade` — plan comparison and billing period switch
- `/growth/billing` — redirects to the billing settings section
- `/growth/campaigns` — campaign list, filters, status changes and reporting
- `/growth/campaigns/create` — campaign form with template prefill, audience, connection and scheduling
- `/growth/campaigns/:id` — campaign detail with metrics, progress, recipient groups, search, pagination, recipient sheet, template preview, launch scheduling, pause/resume, retry failed, edit, duplicate and delete
- `/growth/inbox` — channel tabs with counts, connection filters, search and starred/unread filters, rich conversation rows, message attachments, reactions, replies and receipts, quick contact menus, contact detail panel, composer tools (attachments, emoji, quick replies, agent draft), comments and social-agent dialogs, channel management, mark unread, close/reopen and delete
- `/growth/catalog` — shared component and state inventory

Campaigns now use dedicated create and detail pages. Contact, post, agent and team-invitation detail URLs still redirect into their interactive sheets or dialogs. Remaining unbuilt routes are WhatsApp onboarding, analytics playground, operations reviews and the agent conversation detail page.

Agency:
- `/agency/overview` — agency-level shell with Overview, Clients, Members
- `/agency/clients` — client list; open a client to enter its workspace
- `/agency/clients/:clientId/overview` — client workspace with its own sidebar: Overview, Business profile, Content, Campaigns, Work, Approvals, Reports, Team, Portal
- `/agency/clients/:clientId/*` — client workspace placeholders
- `/agency/catalog` — shared catalog in the Agency shell

Agents:
- `/agents/overview` — shell with Agents navigation
- `/agents/agents`, `/agents/customers`, `/agents/tasks`, and the rest — placeholders
- `/agents/catalog` — shared catalog in the Agents shell

The 9-dot switcher in the sidebar header moves between products. The org/client picker in the header switches the active workspace.

## Demo controls

- `Ctrl/Cmd + K` — command palette
- `Ctrl + Shift + L` — open lab controls
- **Lab** in the sidebar — open lab controls
- Lab controls can reset the in-memory data, switch theme and accent color, jump to product screens, and hide themselves for recordings
- Settings → Appearance exposes the eight-color lab accent palette; the shared product accent contract still has its original six colors
- `?new=1` on Growth Campaigns redirects to the create page; `?report=1` opens reporting
- Reloading the page resets the seeded data

## Structure

```text
src/
  shared/
    shell/       app shell, sidebar, topbar, org picker, command palette, account and notifications
    data/        typed fixtures and product types
    store/       in-memory demo store and actions
    screens/     shared placeholders
    components/  shared product components
    products.ts  product, navigation and route configuration
  products/
    growth/      Growth shell, Campaigns, Inbox, Catalog
    agency/      Agency shell
    agents/      Agents shell
```

The shell and composition components are shared. Product-specific screens live under `src/products/<product>`. Shared primitives come from `@kasitek-labs/ui`; do not import private source from a product web app.

## Data and state

All data is in `src/shared/data/fixtures.ts`. Mutations go through `src/shared/store/demo-store.tsx` and last only for the current page session. Use the Lab panel to reset.

Settings → Appearance and the Lab panel share browser-local preferences. Light is the initial scheme. System follows the device when it changes, including while the app is open. The topbar toggle selects a fixed light or dark scheme.

Glass, Wallpaper and Layout reset independently. Glass defaults to 50% strength and 56% page transparency. Wallpaper defaults to 0% blur, 0% overlay and 100% opacity. Blur ranges from 0 to 40px. The overlay uses the current theme’s page color. Layout defaults to 12px spacing and 16px corners.

The background is a placeholder landscape in `public/lab-bg.jpg`. Replace it with the intended demo image before recording.

## Adding a screen

1. Add the route under the product's shell in `src/app.tsx`.
2. Add the nav item in `src/shared/products.ts`.
3. Compose it from shared primitives and shell surfaces (`lab-page-surface`, `lab-table-surface`).
4. Reuse the catalog components and demo store before adding new primitives.
