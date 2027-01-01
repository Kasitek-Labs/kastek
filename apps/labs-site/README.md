# Kasitek Labs website

Next.js website for KasiTek Labs, part of the root pnpm workspace.

## Local development

Requirements: Node.js 24 and pnpm 10.30.1.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter labs dev
```

The homepage runs at `http://localhost:3007/`. Run checks from the root:

```sh
pnpm --filter labs lint
pnpm --filter labs build
pnpm verify:boundaries
```

## Landing page

`src/app/page.tsx` renders the live homepage (**KasiTek Labs | Applied AI Lab** — *"AI systems for real-world work."*) using `src/components/landing/landing-page.tsx`, shared chrome (`src/components/site-header.tsx` and `src/components/site-footer.tsx`), and styles in `homepage.module.css` and `showcase.css`.

The homepage links to signup and to static product pages at `/products/ripple`, `/products/nexus`, `/products/vessel` and `/products/spectra`. Product copy, links and preview steps live in `src/components/landing/products.ts` and `src/components/landing/product-tour.tsx`. Active homepage graphics live in `public/labs-landing/` (`growth.svg`, `agents.svg`, `agencies.svg` and `spectra.svg` are explicitly mapped to the canonical product slugs, plus `mountains.jpg` and `stone.jpg`), and product tour images or illustrations live in `public/products/`. The preview dialog supports Escape and a close button.

Company and project enquiries stay on Labs routes. Legacy product URLs (`/products/growth`, `/products/agents`, `/products/agencies` and `/products/agency`) permanently redirect to their canonical product pages. Legacy links to `/playground`, `/demo` and `/pricing` temporarily redirect to the homepage product section. Product pricing is handled through the contact page because individual product pricing endpoints are not verified.

The early-access form keeps the legacy API identifiers `kasitek_growth`, `kasitek_agency` and `kasitek_agents` for the Ripple, Vessel and Nexus choices because the Core API contract still validates those values. Spectra is not offered in the early-access form until the Core API accepts a Spectra product identifier.

## Configuration

- `NEXT_PUBLIC_KASITEK_WIDGET_SCRIPT_URL` sets the public Nexus Agents website widget script
  mounted in the root layout. Leave it unset to disable the widget. Production uses
  `https://nexus-agents.kasitek.co.za/v1/public/widgets/wk_m6Sp2x11zaaO1r3JwF_dRo24/widget.js`.
- `NEXT_PUBLIC_KASITEK_CONTACT_EMAIL` sets the displayed contact address. It defaults to
  `hello@kasitek.co.za`.
- `CORE_API_BASE_URL`, `NEXT_PUBLIC_API_BASE_URL`, and `NEXT_PUBLIC_KASITEK_PUBLIC_API_URL` set
  the upstream API origin for the quote-request and waitlist routes, in that precedence order.
  In development they otherwise target `http://localhost:4000`; in production they default to
  `https://api.kasitek.co.za`.
- Vercel Web Analytics is rendered from the root layout and tracks page views across the public
  Labs site. It is enabled for the `kasitek-app` Vercel project. The privacy policy describes the
  aggregate page, referrer, device, and browser data collected; Vercel says Web Analytics does not
  use cookies. See [Vercel Web Analytics](https://vercel.com/docs/analytics).

Moving the source into this repository does not change the hosting project, domains, or deployed
environment. Those remain separate cutover work.
