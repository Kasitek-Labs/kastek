# Approved landing pages

Standalone HTML prototypes for the approved KasiTek landing page directions.
Each file is self-contained (fonts, artwork and styles are inline) and can be
opened directly or through the designs workspace.

| Product | File | Approved direction |
| --- | --- | --- |
| Cloud | `cloud.html` | Landscape artwork and dashboard preview, ink and forest palette |
| Agencies | `agencies.html` | Editorial layout with interactive client folders, terracotta palette |
| Growth | `growth.html` | Single-screen hero with original citrus artwork, warm palette |
| Evals | `evals.html` | Typography-led poster with halftone artwork, paper and vermilion palette |

Earlier directions that were not approved stay outside this folder and are not
part of the review hub.

## Porting targets

- Growth: `products/growth/web/src/app/page.tsx` and `landing.module.css`
- Agency: `products/agency/web/src/screens/agency-landing.tsx` and `src/styles/marketing.css`
- Cloud: `products/cloud/web/` (no public landing route yet)
- Evals: `Kasitek-Labs/evals` (no public landing route yet)
