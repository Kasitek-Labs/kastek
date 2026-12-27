"use client";

import * as React from "react";
import * as DesignIcons from "@kasitek/design/icons";
import type { LucideIcon } from "@kasitek/design/icons";

export * from "@kasitek/design/icons";

export type IconName = keyof typeof DesignIcons;
export type IconComponent = LucideIcon;

export interface IconProps
  extends Omit<React.ComponentPropsWithoutRef<"svg">, "ref" | "name"> {
  name: IconName;
  size?: number | string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
}

/**
 * Render a canonical shared line icon by name. The available names mirror the
 * `@kasitek/design/icons` export surface; missing upstream icons are a design
 * package gap rather than product-local SVG copies.
 */
export function Icon({
  name,
  size = 16,
  strokeWidth = 1.75,
  ...props
}: IconProps) {
  const Component = (DesignIcons as Record<string, unknown>)[
    name
  ] as IconComponent | undefined;
  if (!Component) return null;
  return <Component size={size} strokeWidth={strokeWidth} {...props} />;
}

/** Stable runtime list of icon names available from the shared adapter. */
export const iconNames: readonly IconName[] = Object.keys(
  DesignIcons,
) as IconName[];
