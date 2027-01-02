export interface OrganizationOption {
  id: string
}

export interface OrganizationSelectionInput {
  orgs: OrganizationOption[]
  activeOrgId: string | null
}

export interface OrganizationSelectionPreference {
  requestedOrgId: string | null
  preferredOrgId?: string | null
  storedOrgId: string | null
}

/**
 * Select an organization from the server-verified membership list.
 * An explicit product deep link must match a verified membership; it never
 * falls back to a stored or active organization when it does not.
 */
export function resolveOrganizationId(
  result: OrganizationSelectionInput,
  preference: OrganizationSelectionPreference,
): string | null {
  if (preference.preferredOrgId) {
    const preferred = result.orgs.find((org) => org.id === preference.preferredOrgId)
    if (preferred) return preferred.id
  }
  if (preference.requestedOrgId) {
    return result.orgs.find((org) => org.id === preference.requestedOrgId)?.id ?? null
  }
  if (preference.storedOrgId) {
    const stored = result.orgs.find((org) => org.id === preference.storedOrgId)
    if (stored) return stored.id
  }
  if (result.activeOrgId) {
    const active = result.orgs.find((org) => org.id === result.activeOrgId)
    if (active) return active.id
  }
  return result.orgs[0]?.id ?? null
}
