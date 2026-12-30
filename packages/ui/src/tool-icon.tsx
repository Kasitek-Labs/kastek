import { ToolIcon as DesignToolIcon, toolNames, type ToolName } from "@kasitek/design/integrations";
import { Icon, type IconName } from "./icons.js";

const BUILTIN_ICONS: Record<string, IconName> = {
  web_search: "Search",
  web_fetch: "Globe",
  system_health: "Activity",
  current_time: "Clock3",
  calculate: "Braces",
  json_extract: "Braces",
};

function isKnownTool(name: string): name is ToolName {
  return toolNames.includes(name as ToolName);
}

export function ToolIcon({
  id,
  name,
  icon,
  size = 24,
}: {
  id?: string | null;
  name?: string;
  icon?: string | null;
  size?: number;
}) {
  const rawId = (id ?? "").trim();
  const separator = rawId.indexOf(":");
  const kind = separator >= 0 ? rawId.slice(0, separator) : "";
  const key = separator >= 0 ? rawId.slice(separator + 1) : rawId;

  if (kind === "builtin") {
    return (
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          width: size,
          height: size,
          color: "var(--kt-ink)",
        }}
      >
        <Icon name={BUILTIN_ICONS[key] ?? "Wrench"} size={Math.round(size * 0.78)} strokeWidth={1.8} />
      </span>
    );
  }

  if (key === "http") {
    return (
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          width: size,
          height: size,
          color: "var(--kt-muted)",
        }}
      >
        <Icon name="Globe" size={Math.round(size * 0.78)} strokeWidth={1.8} />
      </span>
    );
  }

  if (isKnownTool(key)) {
    return (
      <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0, width: size, height: size }}>
        <DesignToolIcon name={key} size={size} />
      </span>
    );
  }

  if (kind === "integration") {
    const initial = Array.from((icon ?? name ?? key).trim())[0]?.toUpperCase() ?? "?";
    return (
      <span
        aria-hidden="true"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          width: size,
          height: size,
          borderRadius: "20%",
          border: "1px solid color-mix(in srgb, var(--kt-ink) 12%, transparent)",
          color: "var(--kt-muted)",
          fontSize: Math.max(10, Math.round(size * 0.42)),
          fontWeight: 650,
        }}
      >
        {initial}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: size,
        height: size,
        color: "var(--kt-muted)",
      }}
    >
      <Icon name="Plug" size={Math.round(size * 0.72)} strokeWidth={1.8} />
    </span>
  );
}
