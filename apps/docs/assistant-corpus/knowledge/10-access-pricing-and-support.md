# Access, Accounts, Pricing, and Support

## How to get access to KasiTek products

Access flows depend on the product you want to use:

- **Ripple** — Create a workspace from the Ripple landing page (**Get started**) or accept an invitation sent by an existing workspace owner.
- **Vessel** — Agency partners create an account from **Get started** on Vessel. Invited client users open the activation link emailed by their agency (`/activate?token=...`) to set a password and enter their scoped client portal rather than creating a partner account.
- **Nexus** — Customer sign-in for hosted Nexus is still rolling out. Join the waitlist at [kasitek.co.za/waitlist](https://kasitek.co.za/waitlist) or email [contact@kasitek.co.za](mailto:contact@kasitek.co.za) to request preview access. Engineering teams can also self-host the Community Agent Server immediately from [github.com/Kasitek-Labs/agents](https://github.com/Kasitek-Labs/agents).
- **Spectra** — Sign in with a KasiTek account for a managed workspace, or install and run the open-source CLI and headless server (`@kasitek/evals-cli` / `evals serve`) from [github.com/Kasitek-Labs/evals](https://github.com/Kasitek-Labs/evals).

## Accounts, KasiTek Identity, and sign-in

Where customer sign-in is enabled, shared **KasiTek Identity** supports email, Google, and passkeys (device screen lock, fingerprint, or security key). Sign-in flows and rollout status still vary by product—for example, hosted Nexus customer sign-in is still rolling out, and Vessel invited client users activate through agency-issued invitation links.

Invitations are bound to the invited email address. On shared devices, signing out clears that product's browser session.

## How pricing and licensing work

There is no single flat price covering all KasiTek products. Commercial billing and plans are managed per product workspace:

- **Ripple** — Managed under **Settings → Billing** and **Settings → Usage**.
- **Vessel** — Managed by workspace owners and admins under **Billing**.
- **Nexus** — Metered totals and plan snapshots appear under **Usage** (reflecting the workspace's connected billing service when configured).

Self-hosted open-source projects (**KasiTek Runtime**, **KasiTek Execution**, **Spectra / KasiTek Evals**, and the **`@kasitek/agents-client` SDK**) are available under **Apache-2.0**. Self-hosted **Nexus Agent Server Community** is free for internal business, personal, and non-commercial use under **`SUL-1.0`**.

For current commercial pricing, invoiced plans, Enterprise self-hosted licensing, or custom Studio project quotes, contact KasiTek via [kasitek.co.za/get-quote](https://kasitek.co.za/get-quote), [kasitek.co.za/contact](https://kasitek.co.za/contact), or [contact@kasitek.co.za](mailto:contact@kasitek.co.za).

## Getting support and reporting issues

For product issues, start with the relevant troubleshooting guide:

- [Nexus troubleshooting](https://docs.kasitek.co.za/nexus/troubleshooting/)
- [Ripple troubleshooting](https://docs.kasitek.co.za/ripple/troubleshooting/)
- [Vessel troubleshooting](https://docs.kasitek.co.za/vessel/troubleshooting/)
- [Spectra troubleshooting](https://docs.kasitek.co.za/spectra/troubleshooting/)

If the issue persists, email [contact@kasitek.co.za](mailto:contact@kasitek.co.za) with:

- The product and workspace or business name
- The page or task you were performing and the expected result
- The exact error message or message ID (with secrets and customer content removed)
- When the problem started and whether it is reproducible
- Your browser and device, for visual or browser-specific issues

Vessel client portal users are supported by their agency first; if no agency contact is available, they can email [contact@kasitek.co.za](mailto:contact@kasitek.co.za) and include the agency name shown in their portal.

## Protecting secrets when contacting support

Passwords, passkeys, one-time verification codes, API keys, OAuth tokens, activation links, private prompts, customer records, and message transcripts belong outside chat windows and support emails. When troubleshooting a specific record, reference its ID and share redacted screenshots only.

## Service status

KasiTek does not currently publish a separate public status page. If a product appears temporarily unavailable, retry after a short wait and include the timestamp of the failure when emailing [contact@kasitek.co.za](mailto:contact@kasitek.co.za).

## Further reading

- [Accounts and sign-in](https://docs.kasitek.co.za/platform/accounts/)
- [Billing and plans](https://docs.kasitek.co.za/platform/billing/)
- [Support](https://docs.kasitek.co.za/platform/support/)
- [Nexus usage and entitlements](https://docs.kasitek.co.za/nexus/usage/)
