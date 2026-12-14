# 0001: Agency-owned partner identity and branded login

## Context

Agency partners signed in through the shared KasiTek identity stack using the
`agency-partner` client. The product promise is a white-label agency console on
the agency's own domain. A shared login page cannot carry per-agency
branding or a per-agency hostname: the shared issuer and passkey relying party
are tied to its own host, and a separate client per agency would make identity
operations per-customer infrastructure.

Agency had no customers at the time of this decision, so no credential, session
or partner data needed preservation.

## Decision

Agency owns partner identity and the login surface:

- Agency identities, passkeys, passwords, magic-link tokens and sessions live in
  the Agency database.
- The login page is Agency-hosted on the resolved agency host and uses the agency
  brand.
- The shared Ory identity stack remains the KasiTek operator identity provider
  and is used by Growth and Agents. It is removed from the Agency partner path.
- Agency owners receive a passwordless `tenant_users` workspace projection so
  existing workspace role checks continue to work.
- Business staff and client identities remain workspace-local and are not
  federated into the agency identity.

## Consequences

- Agency controls partner branding, domains, recovery and session policy.
- Partner sign-in no longer depends on the shared identity stack's availability.
- Agency must operate password policy, rate limiting, magic-link delivery,
  passkey verification and session revocation itself.
- A partner cannot use a KasiTek account to sign in to Agency. This is
  intentional: Agency partners are not platform operators.
- The obsolete `agency_partner_*` tables and OIDC code are deleted rather than
  kept behind a compatibility mode.
