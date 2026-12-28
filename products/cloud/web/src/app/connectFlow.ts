import type { BrowserApprovalHandoff, HostEnrollmentView } from "./pairingTypes";

export const BROWSER_APPROVAL_PATH = "/ui/nexus/connect";

/**
 * Accept only the scoped Agent Server browser-approval handoff:
 * expected origin, exact approval path, and credentials in the fragment only.
 */
export function validatedBrowserApprovalUrl(
  handoff: BrowserApprovalHandoff | null | undefined,
  expectedOrigin: string | null | undefined,
): string | null {
  if (!handoff || !expectedOrigin) return null;
  if (typeof handoff.url !== "string" || typeof handoff.origin !== "string") return null;
  let url: URL;
  let expected: URL;
  try {
    url = new URL(handoff.url);
    expected = new URL(expectedOrigin);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.origin !== handoff.origin || url.origin !== expected.origin) return null;
  if (url.pathname !== BROWSER_APPROVAL_PATH) return null;
  if (url.search !== "") return null;
  if (!url.hash || url.hash === "#") return null;

  const fragment = new URLSearchParams(url.hash.slice(1));
  const token = fragment.get("token");
  const cloudIssuer = fragment.get("cloudIssuer");
  if (!token || !cloudIssuer) return null;
  if (fragment.getAll("token").length !== 1 || fragment.getAll("cloudIssuer").length !== 1) return null;
  for (const key of fragment.keys()) {
    if (key !== "token" && key !== "cloudIssuer") return null;
  }
  try {
    const issuer = new URL(cloudIssuer);
    if (issuer.protocol !== "http:" && issuer.protocol !== "https:") return null;
  } catch {
    return null;
  }
  return url.toString();
}

/**
 * The browser may auto-confirm only the intersection of what it requested and
 * what the server explicitly approved. The server still applies role ceilings
 * and rejects anything outside that intersection.
 */
export function grantedPermissions(
  enrollment: Pick<HostEnrollmentView, "requestedPermissions" | "approvedPermissions">,
): string[] {
  const approved = new Set(enrollment.approvedPermissions);
  return [...new Set(enrollment.requestedPermissions)].filter((permission) => approved.has(permission));
}
