# Agency partner identity

Agency owns the identity of the agencies that use the product. The shared
identity stack is not in the partner sign-in path.

## Identity planes

- **Platform:** KasiTek operators use the shared `labs-admin` Ory client.
  Growth keeps its own client; the legacy in-repo Agents client was retired.
- **Agency:** agency owners and members live in `agency_identities`. The login
  surface is hosted by Agency on the resolved agency host and carries the agency
  brand.
- **Business:** workspace staff and client users remain workspace-local in
  `tenant_users` and `tenant_client_users`.

An agency session authorizes only businesses linked in `agency_businesses`. A
business session authorizes only its workspace. The two session cookies have
different names and are host-only.

The agency console can open one of its linked businesses on the same host with an
explicit workspace slug header. The agency and workspace sessions still
authorize that request; the host's default principal remains the agency.

## Agency owners in a business

An agency owner needs a workspace role to use business screens. Agency creates a
`tenant_users` projection with `agency_identity_id` set, no password, and the
owner role. The row is a workspace membership, not a credential. It cannot sign
in directly, and staff management refuses to edit or remove it.

Accepting a workspace admin invite switches the browser to the workspace
account. The response sets the workspace session cookie and clears the agency
session cookie, so the invited account becomes the current principal even when
the agency console and workspace share a host. Sign in to the agency again to
return to the console.

## Credentials

One `agency_identities` row per agency and email. The same identity can use:

- a passkey stored in `agency_passkeys`;
- a password stored as a bcrypt hash;
- a single-use emailed link stored as a hash in `agency_login_tokens`.

Sessions are opaque tokens hashed in `agency_sessions`. The browser receives a
host-only `HttpOnly`, `SameSite=Lax` cookie. The token rotates on login and after
a password change. Password changes revoke every other session.

## Signup and verification

1. `POST /api/public/agency-signup` creates the agency, branding, owner identity,
   hosted slug and a verification token.
2. The verification link opens `/verify-email`, which posts the token to
   `POST /api/agency/auth/verify-email`.
3. Verification marks the email verified and issues a session.

Until the email is verified, password sign-in is refused. In development without
Resend, the signup response includes the verification URL.

## Hosts and branding

`GET /api/public/agency-context` resolves the agency from the request host. A
verified custom domain wins; otherwise the hosted fallback is
`<slug>.<TENANT_AGENCY_BASE_DOMAIN>`. Unknown hosts return 404 and never fall back
to another agency.

`TENANT_PROXY_SECRET` is shared with the portal proxy. The API trusts
`x-kasitek-tenant-host` and `x-forwarded-host` only when the proxy presents that
secret. Without it, the API resolves the real `Host` header.

## Email

Verification and magic-link messages use the agency display name and support
address. The shared verified sending domain is used until a per-agency sending
domain is configured. Message bodies never contain the recipient address in the
URL, and tokens are never logged.

## Passkeys

Registration and assertion use `@simplewebauthn/server` with a server-side,
single-use challenge. The RP ID is the resolved agency host, and user
verification is required. A passkey is bound to the host where it was enrolled;
changing the agency console domain requires re-enrolment.

## Failure behaviour

- Unknown hosts return 404.
- Invalid or expired links return 401.
- Suspended agencies and disabled identities are refused.
- Repeated password and magic-link attempts return 429 with `Retry-After`.
- Magic-link requests always return 202, whether or not the identity exists.

## Members and roles

An agency has three roles:

- **Owner:** manages every member, agency settings, domains, branding and businesses.
- **Admin:** manages members and business operations, but cannot create or change an owner, and cannot manage another admin.
- **Member:** read access to agency pages and business workspaces; cannot invite, change branding, manage domains, or create businesses.

Owners and admins invite by email. The invite is a single-use token in
`agency_invites`, expires after `TENANT_INVITE_TTL_HOURS`, and is accepted on the
agency host at `/accept-invite`. Acceptance creates the `agency_identities` row,
marks the email verified, and issues a normal agency session.

Guards:

- The last active owner cannot be demoted or removed.
- A member cannot remove their own account.
- A member who owns a business workspace cannot be removed until business
  ownership is transferred.
- An invite cannot be created for an email that is already a member or already
  has a pending invite.
- Cross-agency access is rejected at every member route.
