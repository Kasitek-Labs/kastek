"use client";

import * as React from "react";
import * as DesignIcons from "@kasitek/design/icons";
import type { LucideIcon } from "@kasitek/design/icons";
import type { IconType } from "react-icons";
import {
  LuBlocks,
  LuBrain,
  LuBraces,
  LuChartColumn,
  LuChevronUp,
  LuCircleDashed,
  LuCircleX,
  LuClock,
  LuCornerDownLeft,
  LuCpu,
  LuCrosshair,
  LuEllipsisVertical,
  LuFile,
  LuFilter,
  LuGitCompare,
  LuHeadphones,
  LuHistory,
  LuImport,
  LuInfo,
  LuLibrary,
  LuLink,
  LuListChecks,
  LuLogOut,
  LuMegaphone,
  LuPause,
  LuPenLine,
  LuPlay,
  LuPlug,
  LuTarget,
  LuTelescope,
  LuTrendingUp,
  LuUpload,
  LuUser,
  LuWallet,
  LuWorkflow,
  LuWrench,
} from "react-icons/lu";

export * from "@kasitek/design/icons";

/**
 * Exact Lucide glyphs for canonical icon names not yet exported by
 * `@kasitek/design/icons`. They use the shared `react-icons` dependency rather
 * than product-local SVG maps, and each name maps to its own glyph instead of a
 * semantic approximation.
 */
export const supplementalIcons = {
  BarChart3: LuChartColumn,
  Blocks: LuBlocks,
  Brain: LuBrain,
  Braces: LuBraces,
  ChevronUp: LuChevronUp,
  CircleDashed: LuCircleDashed,
  CircleX: LuCircleX,
  Clock: LuClock,
  CornerDownLeft: LuCornerDownLeft,
  Cpu: LuCpu,
  Crosshair: LuCrosshair,
  EllipsisVertical: LuEllipsisVertical,
  File: LuFile,
  Filter: LuFilter,
  GitCompare: LuGitCompare,
  Headphones: LuHeadphones,
  History: LuHistory,
  Import: LuImport,
  Info: LuInfo,
  Library: LuLibrary,
  Link: LuLink,
  ListChecks: LuListChecks,
  LogOut: LuLogOut,
  Megaphone: LuMegaphone,
  Pause: LuPause,
  PenLine: LuPenLine,
  Play: LuPlay,
  Plug: LuPlug,
  Target: LuTarget,
  Telescope: LuTelescope,
  TrendingUp: LuTrendingUp,
  Upload: LuUpload,
  User: LuUser,
  Wallet: LuWallet,
  Workflow: LuWorkflow,
  Wrench: LuWrench,
} as const satisfies Record<string, IconType>;

export const {
  BarChart3,
  Blocks,
  Brain,
  Braces,
  ChevronUp,
  CircleDashed,
  CircleX,
  Clock,
  CornerDownLeft,
  Cpu,
  Crosshair,
  EllipsisVertical,
  File,
  Filter,
  GitCompare,
  Headphones,
  History,
  Import,
  Info,
  Library,
  Link,
  ListChecks,
  LogOut,
  Megaphone,
  Pause,
  PenLine,
  Play,
  Plug,
  Target,
  Telescope,
  TrendingUp,
  Upload,
  User,
  Wallet,
  Workflow,
  Wrench,
} = supplementalIcons;

export type SupplementalIconName = keyof typeof supplementalIcons;
export type IconName = keyof typeof DesignIcons | SupplementalIconName;
export type IconComponent = LucideIcon | IconType;

export interface IconProps
  extends Omit<React.ComponentPropsWithoutRef<"svg">, "ref" | "name"> {
  name: IconName;
  size?: number | string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
}

/**
 * Render a shared line icon by canonical name. Names resolve from
 * `@kasitek/design/icons` first and then the exact supplemental Lucide glyphs;
 * an unknown name renders nothing instead of silently substituting an
 * unrelated icon. Decorative icons default to `aria-hidden="true"` unless an
 * accessible label is supplied.
 */
export function Icon({
  name,
  size = 16,
  strokeWidth = 1.75,
  absoluteStrokeWidth = false,
  "aria-hidden": ariaHidden,
  ...props
}: IconProps) {
  const DesignComponent = (DesignIcons as Record<string, unknown>)[
    name
  ] as LucideIcon | undefined;
  const SupplementalComponent = (supplementalIcons as Record<string, unknown>)[
    name
  ] as IconType | undefined;
  if (!DesignComponent && !SupplementalComponent) return null;

  const labelled = Boolean(props["aria-label"] || props["aria-labelledby"]);
  const hidden = ariaHidden ?? (labelled ? undefined : true);

  if (DesignComponent) {
    return (
      <DesignComponent
        {...props}
        size={size}
        strokeWidth={strokeWidth}
        absoluteStrokeWidth={absoluteStrokeWidth}
        aria-hidden={hidden}
      />
    );
  }

  if (!SupplementalComponent) return null;

  const resolvedStrokeWidth =
    absoluteStrokeWidth &&
    typeof size === "number" &&
    Number.isFinite(size) &&
    size > 0
      ? (Number(strokeWidth) * 24) / size
      : strokeWidth;

  return (
    <SupplementalComponent
      {...props}
      size={size}
      strokeWidth={resolvedStrokeWidth}
      aria-hidden={hidden}
    />
  );
}

/** Stable runtime list of icon names available from the shared adapter. */
export const supplementalIconNames = Object.keys(
  supplementalIcons,
) as SupplementalIconName[];

export const iconNames: readonly IconName[] = [
  ...(Object.keys(DesignIcons) as Array<keyof typeof DesignIcons>),
  ...supplementalIconNames.filter((name) => !(name in DesignIcons)),
];
