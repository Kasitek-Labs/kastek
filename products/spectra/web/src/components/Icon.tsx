import type { CSSProperties } from "react";
import {
  Icon as SharedIcon,
  iconNames as sharedIconNames,
  type IconName as SharedIconName,
} from "@kasitek-labs/ui/icons";

const ICON_ALIASES: Record<string, SharedIconName> = {
  Braces: "CodeXml",
  ChevronUp: "ChevronDown",
  CircleDashed: "CircleDot",
  CircleX: "CircleAlert",
  Clock: "Clock3",
  Cpu: "Settings2",
  Crosshair: "CircleDot",
  EllipsisVertical: "Ellipsis",
  File: "FileText",
  Filter: "SlidersHorizontal",
  GitCompare: "ArrowUpDown",
  Headphones: "MessageSquareText",
  History: "Clock3",
  Import: "FileUp",
  Info: "CircleHelp",
  Library: "BookOpen",
  Link: "Link2",
  Play: "Activity",
  Plug: "Server",
  Target: "CircleDot",
  TrendingUp: "ChartNoAxesColumn",
  Upload: "FileUp",
  User: "UserRound",
  Wrench: "Settings2",
};

const available = new Set<string>(sharedIconNames);

export type IconName = SharedIconName | keyof typeof ICON_ALIASES;

function resolveIconName(name: string): SharedIconName {
  if (available.has(name)) return name as SharedIconName;
  return ICON_ALIASES[name] ?? "FileText";
}

export function Icon({
  name,
  size,
  className,
  style,
}: {
  name: IconName | string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`icon ${className ?? ""}`}
      style={size ? { width: size, height: size, ...style } : style}
      aria-hidden="true"
    >
      <SharedIcon name={resolveIconName(name)} size={size ?? 17} strokeWidth={1.7} />
    </span>
  );
}
