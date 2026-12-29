import type {
  SharedDesignAppearance,
  SharedResolvedTheme,
} from "./design-appearance.js";
import { sharedSizeToRem } from "./design-appearance.js";

export const SHARED_DESIGN_PORTAL_ROOT_ATTR =
  "data-shared-design-portal-root";

export interface SharedDesignPortalScope {
  /** Additional provider-root classes mirrored for product/public scoping. */
  className?: string;
  /** Inline/custom properties mirrored to the portal root (tokens win last). */
  style?: Readonly<Record<string, unknown>> | null;
  /** Safe DOM attributes mirrored for scoped selectors. */
  attributes?: Readonly<Record<string, string | null | undefined>> | null;
}

interface PortalOwner {
  id: symbol;
  appearance: SharedDesignAppearance;
  resolvedTheme: SharedResolvedTheme;
  scope?: SharedDesignPortalScope;
}

const RESERVED_PORTAL_ATTRIBUTES = new Set([
  "class",
  "style",
  SHARED_DESIGN_PORTAL_ROOT_ATTR,
  "data-shared-design-portal",
  "data-mode",
  "data-accent",
  "data-density",
  "data-contrast",
  "data-motion",
]);

let portalRoot: HTMLDivElement | null = null;
let owners: PortalOwner[] = [];
let appliedScopeAttributes: string[] = [];
let appliedScopeStyleProperties: string[] = [];

function toCssPropertyName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("--")) return trimmed;
  return trimmed.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

function removeRootAttribute(root: HTMLElement, name: string): void {
  if (typeof root.removeAttribute === "function") {
    root.removeAttribute(name);
    return;
  }
  const attrs = (root as unknown as { attrs?: Record<string, unknown> }).attrs;
  if (attrs) delete attrs[name];
}

function removeRootStyleProperty(root: HTMLElement, name: string): void {
  if (typeof root.style.removeProperty === "function") {
    root.style.removeProperty(name);
    return;
  }
  const values = (
    root.style as unknown as { values?: Record<string, unknown> }
  ).values;
  if (values) delete values[name];
}

function clearAppliedScope(root: HTMLElement): void {
  for (const name of appliedScopeAttributes) {
    removeRootAttribute(root, name);
  }
  appliedScopeAttributes = [];
  for (const property of appliedScopeStyleProperties) {
    removeRootStyleProperty(root, property);
  }
  appliedScopeStyleProperties = [];
  root.className = "kt-design";
}

function applyPortalScope(
  root: HTMLElement,
  scope?: SharedDesignPortalScope,
): void {
  if (!scope) return;

  const className =
    typeof scope.className === "string" ? scope.className.trim() : "";
  if (className) {
    const tokens = className
      .split(/\s+/)
      .filter(Boolean)
      .filter((token) => token !== "kt-design");
    if (tokens.length > 0) {
      root.className = `kt-design ${tokens.join(" ")}`;
    }
  }

  if (scope.attributes) {
    for (const [name, value] of Object.entries(scope.attributes)) {
      if (!name || value === undefined || value === null) continue;
      if (RESERVED_PORTAL_ATTRIBUTES.has(name)) continue;
      root.setAttribute(name, String(value));
      appliedScopeAttributes.push(name);
    }
  }

  if (scope.style) {
    for (const [rawName, value] of Object.entries(scope.style)) {
      if (value === undefined || value === null || value === "") continue;
      const property = toCssPropertyName(rawName);
      if (!property) continue;
      root.style.setProperty(property, String(value));
      appliedScopeStyleProperties.push(property);
    }
  }
}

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
  // Clear the previous owner's scope before applying the new appearance so a
  // stale scope token override cannot remove freshly applied appearance
  // tokens. The new scope is layered on top afterwards.
  clearAppliedScope(portalRoot);
  applyPortalAppearance(portalRoot, top.appearance, top.resolvedTheme);
  applyPortalScope(portalRoot, top.scope);
  // Mirror typography/tokens and scoped selectors, never the app's layout box.
  // Overlays position themselves; a full-height provider class must not add
  // another viewport beneath the application.
  portalRoot.style.setProperty("display", "contents");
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
  appliedScopeAttributes = [];
  appliedScopeStyleProperties = [];
  return root;
}

/**
 * Registers a provider as an owner of the single shared portal root. The most
 * recently mounted owner supplies the mirrored attributes, scope and tokens;
 * unmounting restores the previous owner or removes the root entirely.
 */
export function acquireSharedDesignPortal(
  ownerId: symbol,
  appearance: SharedDesignAppearance,
  resolvedTheme: SharedResolvedTheme,
  scope?: SharedDesignPortalScope,
): HTMLElement | null {
  const root = ensurePortalRoot();
  if (!root) return null;
  const existing = owners.find((owner) => owner.id === ownerId);
  if (existing) {
    existing.appearance = appearance;
    existing.resolvedTheme = resolvedTheme;
    if (scope !== undefined) existing.scope = scope;
  } else {
    owners.push({ id: ownerId, appearance, resolvedTheme, scope });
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
  appliedScopeAttributes = [];
  appliedScopeStyleProperties = [];
}

/** Test-only visibility into the active root/owner count. */
export function sharedDesignPortalState(): {
  root: HTMLElement | null;
  ownerCount: number;
} {
  return { root: portalRoot, ownerCount: owners.length };
}
