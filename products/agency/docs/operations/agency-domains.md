# Agency console domains

Agencies reach their console at a hosted fallback host or a verified custom
domain.

## Hosted fallback

Set `TENANT_AGENCY_BASE_DOMAIN` to the shared agency host, for example
`agency.kasitek.co.za`. An agency with slug `acme` is then available at
`acme.agency.kasitek.co.za`. The fallback works before a custom domain is
verified.

The **Domains** tab in **Settings** lists domains for the signed-in agency. On a
shared development host such as `localhost`, the hosted domain is still derived
from that agency's slug. If a settings section fails to load, retry that section
from the console.

## Custom domain verification

1. Open **Settings** from the account menu, select **Domains**, and add the custom domain.
2. Create a TXT record at `_kasitek-agency.<domain>` with the value shown in the
   domain's **DNS records**. The value has the form `kasitek-agency-verify=<token>`.
3. Point the domain at `TENANT_PORTAL_HOST_TARGET` with a CNAME, or with an A
   record that resolves to the same address.
4. Select **Verify**. Ownership and routing are checked together.
5. Only a verified domain resolves to the agency. A domain that owns the TXT
   record but does not route is marked `misconfigured`.

A domain belongs to one agency. The same hostname cannot be used by a business
portal.

## TLS

TLS terminates at the hosting provider. Adding a customer domain is an
operational step: register the domain with the provider, wait for the certificate
to become active, then verify in the portal. Do not assume a wildcard
certificate covers customer domains.

## Cookies

Agency session cookies are host-only. Do not set `TENANT_SESSION_COOKIE_DOMAIN`
for a multi-domain deployment; a parent-domain cookie would be sent to every
agency and business host.

## Re-verification

Run verification again after changing DNS. A domain that stops pointing at the
target is marked `misconfigured` and stops resolving the agency. Passkeys are
bound to the host where they were enrolled; changing the console domain requires
re-enrolment.
