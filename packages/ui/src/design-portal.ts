import type {
  SharedDesignAppearance,
  SharedResolvedTheme,
} from "./design-appearance.js";
import { sharedSizeToRem } from "./design-appearance.js";

export const SHARED_DESIGN_PORTAL_ROOT_ATTR =
  "data-shared-design-portal-root";

interface PortalOwner {
  id: symbol;
  appearance: SharedDesignAppearance;
  resolvedTheme: SharedResolvedTheme;
}

let portalRoot: HTMLDivElement | null = null;
let owners: PortalOwner[] = [];

function applyPortalAppearance(
  root: HTMLElement,
  appearance: SharedDesignAppearance,
  resolvedTheme: SharedResolvedTheme,
): void {
  root.dataset.mode = resolvedTheme;
  root.dataset.accent = appearance.accent;
  root.dataset.density = appearance.density;
  if (appearance.contrast === "system") delete root.dataset.contrast;
  else root.dataset.contrast = appearance.contrast;
  if (appearance.motion === "reduce") root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  root.style.setProperty("--kt-ui", sharedSizeToRem(appearance.uiSize));
  root.style.setProperty("--kt-content", sharedSizeToRem(appearance.contentSize));
  root.style.setProperty("--kt-code", sharedSizeToRem(appearance.codeSize));
  root.style.colorScheme = resolvedTheme;
}

function applyTopOwner(): void {
  if (!portalRoot || owners.length === 0) return;
  const top = owners[owners.length - 1];
  applyPortalAppearance(portalRoot, top.appearance, top.resolvedTheme);
}

function ensurePortalRoot(): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (portalRoot && portalRoot.isConnected) return portalRoot;
  const root = document.createElement("div");
  root.className = "kt-design";
  root.setAttribute(SHARED_DESIGN_PORTAL_ROOT_ATTR, "");
  root.setAttribute("data-shared-design-portal", "true");
  document.body.appendChild(root);
  portalRoot = root;
  return root;
}

/**
 * Registers a provider as an owner of the single shared portal root. The most
 * recently mounted owner supplies the mirrored attributes and size tokens;
 * unmounting restores the previous owner or removes the root entirely.
 */
export function acquireSharedDesignPortal(
  ownerId: symbol,
  appearance: SharedDesignAppearance,
  resolvedTheme: SharedResolvedTheme,
): HTMLElement | null {
  const root = ensurePortalRoot();
  if (!root) return null;
  const existing = owners.find((owner) => owner.id === ownerId);
  if (existing) {
    existing.appearance = appearance;
    existing.resolvedTheme = resolvedTheme;
  } else {
    owners.push({ id: ownerId, appearance, resolvedTheme });
  }
  applyTopOwner();
  return root;
}

export function releaseSharedDesignPortal(ownerId: symbol): void {
  owners = owners.filter((owner) => owner.id !== ownerId);
  if (owners.length > 0) {
    applyTopOwner();
    return;
  }
  if (portalRoot) {
    portalRoot.remove();
    portalRoot = null;
  }
}

/** Test-only visibility into the active root/owner count. */
export function sharedDesignPortalState(): {
  root: HTMLElement | null;
  ownerCount: number;
} {
  return { root: portalRoot, ownerCount: owners.length };
}
