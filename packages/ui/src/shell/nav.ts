import type { ComponentType } from "react";

/**
 * Shared shell navigation shapes (Plan 02 whole-frontend extraction).
 * Product configuration (labels, hrefs, icons, badges) stays with each
 * product/Lab; only the structural types are shared here.
 */
export type LabNavItem = {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string; size?: number }>;
  badgeKey?: "inbox";
};

export type LabNavGroup = {
  label: string;
  items: LabNavItem[];
};

export type ProductConfig = {
  id: string;
  name: string;
  tagline: string;
  basePath: string;
  homeHref: string;
  homeLabel: string;
  settingsHref: string;
  catalogHref: string;
  navGroups: LabNavGroup[];
};
