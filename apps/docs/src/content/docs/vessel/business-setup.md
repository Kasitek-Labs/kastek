---
title: Business setup and branding
description: Create a Vessel business, update its branding, preview the portal and manage the hosted portal address.
---

# Business setup and branding

A Vessel business is a private workspace for one agency brand and its clients. A partner can own more than one business and switch between them from **My businesses**.

## Create a business

1. Sign in as a partner and open **Create business**.
2. Enter the **Business name**, an IANA **Business time zone** and a **Brand color**.
3. Select **Create my business**.

Vessel creates the workspace and its hosted portal address automatically. You can use it before configuring a custom domain.

## Update branding

Open **My businesses → [business] → Business name and branding**:

- **Display name** — the brand name shown in the portal.
- **Primary color** — used for primary buttons and highlights.
- **Secondary color** — used for accents and surfaces.
- **Logo URL** — a publicly reachable HTTPS image URL.

Select **Save branding**. The **Portal preview** shows how the client portal will look. Select **Preview portal** to open the portal entry page.

## Portal addresses

Vessel gives each business a hosted portal:

```text
/portal/{business_slug}
```

When the platform base domain is configured, the hosted address is also available as:

```text
{workspace_slug}.portal.kasitek.co.za
```

The hosted address remains available as a fallback even after a custom domain is connected.

## Custom portal domain

Open the business workspace and go to **Settings**. Under **Portal address / Custom Domain**:

1. Enter the domain, for example `portal.clientbrand.com`.
2. Optionally mark it as primary after it is added.
3. Add the DNS record shown, typically:

```text
portal.clientbrand.com CNAME portal.kasitek.co.za
```

4. Once DNS propagates, select **Verify**.
5. After verification, select **Make Primary** if the domain should be the main portal address.

Domains can be `pending`, `verified` or `misconfigured`. Verification compares the submitted domain's resolved public IPs with the configured portal target host.

## Branding and feature flags

The public tenant context exposes display name, primary and secondary colors, logo URL, custom domain and `widgetConfig`. Vessel reads feature configuration from `widgetConfig.features` or `widgetConfig.enabledModules` to control modules such as clients, leads, content, reporting, nurturing, AEO, voice, reviews, ad creatives and settings.

## Related

- [Settings and email sending](/vessel/settings-and-email/)
- [Clients and invitations](/vessel/clients-and-invitations/)
