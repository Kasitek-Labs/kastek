# Landing page HTML review build

Standalone HTML prototypes for the three KasiTek landing pages: Growth, Agency and Agents.
The files are meant for review before porting the approved direction into each product app.

## Files

- `index.html` — overview of the three directions and decisions used in this build.
- `growth.html` — Growth landing page.
- `agency.html` — Agency landing page.
- `agents.html` — Agents landing page.
- `styles.css` — shared design system and responsive rules.
- `app.js` — mobile menu, screenshot lightbox, FAQ and copy-to-clipboard behavior.
- `assets/` — fonts, favicon and product screenshots.

Open `index.html` or any product page directly in a browser. There is no build step or
server dependency; all local assets use relative paths.

## Decisions in this build

- **Growth** speaks to South African service businesses. Plan names, limits and rand prices
  use the current demo workspace catalog (`Starter`, `Growth`, `Scale`). Replace those values
  from billing configuration before production.
- **Agency** is positioned around isolated client workspaces, versioned client approvals,
  branded client portals and retainer tracking. Plan values use the current demo catalog
  (`Studio`, `Partner`).
- **Agents** leads with the free self-hosted Community edition under SUL-1.0, with Enterprise
  and KasiTek Cloud alongside it. The page uses the developer-tool layout from the agreed
  direction.
- **Screenshots** come from the Lab demo workspace and the KasiTek Agents console with demo
  data. The portal preview and approval request are styled UI examples, not screenshots.
- The three pages share Geist typography, a cream and ink base, spacing, nav, footer and
  screenshot framing. Growth uses green, Agency indigo and Agents deep green with lime.

## Porting later

- Growth: `products/growth/web/src/app/page.tsx` and `landing.module.css`
- Agency: `products/agency/web/src/screens/agency-landing.tsx` and `src/styles/marketing.css`
- Agents: `Kasitek-Labs/agents`, `apps/landing/src/App.tsx` and `src/styles/marketing.css`

Production routes and copy should be checked against each app before shipping. These
prototype links use the intended app paths (`/signup`, `/register`, `/pricing`, `/demo`,
`/ui/`) rather than the running local preview.
