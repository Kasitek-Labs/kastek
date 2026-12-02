# 0002: Agency member roles and invitations

## Context

Agency signup creates one owner identity. The console had no way to add a
colleague, even though the billing catalog already defines
`limit.agency_staff` as a product capability. An agency product that only one
person can use cannot delegate administration or operate client workspaces as a
team.

## Decision

Agency identities have three roles: `owner`, `admin` and `member`.

- Owners can manage every member, including other owners.
- Admins can invite and manage members, but cannot create or change an owner or
  manage another admin.
- Members can read agency and business pages but cannot invite, change branding,
  manage domains, or create businesses.
- Invitations are single-use, expiring tokens in `agency_invites`.
- The last active owner cannot be demoted or removed.
- A member who owns a business workspace cannot be removed until ownership is
  transferred.
- A member cannot remove their own account.

## Consequences

- An agency can be operated by more than one person without sharing credentials.
- Role checks are enforced by the API, not only hidden in the UI.
- Staff seats are now measurable for the existing `limit.agency_staff` billing
  capability.
- Business ownership transfer remains a separate action; removal is blocked
  rather than silently orphaning a workspace.
