import type { PublicTenantContext } from "./real-auth";

type ThemeStyle = Record<string, string>;

/**
 * Tenant branding writes legacy tokens inline on <html>. While the dashboard
 * design provider is mounted, @kasitek-labs/ui/theme.css maps Tailwind color
 * utilities (--color-primary, --color-ring, --color-sidebar-primary, etc.)
 * directly to var(--kt-accent) and .kt-design[data-dashboard-root] owns the
 * Vessel accent, so Vessel's accent intentionally overrides inline tenant
 * tokens on <html>. The tenant values remain available to consumers outside
 * the provider.
 */
export function buildTenantThemeStyle(
  context: PublicTenantContext | null | undefined,
): ThemeStyle {
  const primary = normalizeColorToHsl(context?.branding?.primaryColor);
  const secondary = normalizeColorToHsl(context?.branding?.secondaryColor);
  const style: ThemeStyle = {};

  if (primary) {
    style["--primary"] = `hsl(${primary})`;
    style["--ring"] = `hsl(${primary})`;
    style["--sidebar-primary"] = `hsl(${primary})`;
    style["--sidebar-ring"] = `hsl(${primary})`;
    style["--chart-1"] = `hsl(${primary})`;
    const foreground = readableForeground(primary);
    style["--primary-foreground"] = `hsl(${foreground})`;
    style["--sidebar-primary-foreground"] = `hsl(${foreground})`;
  }

  if (secondary) {
    style["--secondary"] = `hsl(${secondary})`;
    style["--accent"] = `hsl(${secondary})`;
    style["--sidebar-accent"] = `hsl(${secondary})`;
    style["--chart-2"] = `hsl(${secondary})`;
  }

  return style;
}

export const TENANT_THEME_KEYS = [
  "--primary",
  "--ring",
  "--sidebar-primary",
  "--sidebar-ring",
  "--chart-1",
  "--primary-foreground",
  "--sidebar-primary-foreground",
  "--secondary",
  "--accent",
  "--sidebar-accent",
  "--chart-2",
] as const;

function normalizeColorToHsl(color: string | null | undefined): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("hsl(")) {
    const match = trimmed.match(
      /hsl\(\s*([0-9.]+)(deg|rad|turn)?\s+([0-9.]+)%\s+([0-9.]+)%\s*(?:\/\s*([0-9.]+%?))?\s*\)/i,
    );
    if (!match) return null;
    const hue = normalizeHue(match[1], match[2]);
    const saturation = clamp(Number(match[3]), 0, 100);
    const lightness = clamp(Number(match[4]), 0, 100);
    return `${hue} ${saturation}% ${lightness}%`;
  }
  if (trimmed.startsWith("#")) {
    const normalized = trimmed.replace(/^#/, "").trim();
    const expanded =
      normalized.length === 3 || normalized.length === 4
        ? normalized
            .split("")
            .slice(0, 3)
            .map((char) => `${char}${char}`)
            .join("")
        : normalized.slice(0, 6);
    if (expanded.length !== 6) return null;
    const red = Number.parseInt(expanded.slice(0, 2), 16) / 255;
    const green = Number.parseInt(expanded.slice(2, 4), 16) / 255;
    const blue = Number.parseInt(expanded.slice(4, 6), 16) / 255;
    return rgbToHsl(red, green, blue);
  }
  if (trimmed.startsWith("rgb(") || trimmed.startsWith("rgba(")) {
    const values = trimmed.match(/rgba?\(([^)]+)\)/i)?.[1];
    if (!values) return null;
    const [red, green, blue] = values
      .split(",")
      .slice(0, 3)
      .map((value) => Number.parseFloat(value.trim()));
    if ([red, green, blue].some((value) => Number.isNaN(value))) return null;
    return rgbToHsl(red! / 255, green! / 255, blue! / 255);
  }
  return null;
}

function rgbToHsl(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return `0 0% ${round(lightness * 100)}%`;
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = 0;
  switch (max) {
    case red:
      hue = (green - blue) / delta + (green < blue ? 6 : 0);
      break;
    case green:
      hue = (blue - red) / delta + 2;
      break;
    case blue:
      hue = (red - green) / delta + 4;
      break;
  }
  return `${round((hue / 6) * 360)} ${round(saturation * 100)}% ${round(lightness * 100)}%`;
}

function normalizeHue(value: string, unit?: string | null) {
  const hue = Number.parseFloat(value);
  if (Number.isNaN(hue)) return 0;
  switch (unit) {
    case "rad":
      return round((hue * 180) / Math.PI) % 360;
    case "turn":
      return round(hue * 360) % 360;
    default:
      return round(hue) % 360;
  }
}

function readableForeground(hslColor: string) {
  const match = hslColor.match(/^\s*([0-9.]+)\s+([0-9.]+)%\s+([0-9.]+)%\s*$/);
  if (!match) return "210 40% 98%";
  const lightness = Number.parseFloat(match[3]);
  return lightness > 58 ? "222 47% 11%" : "210 40% 98%";
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number) {
  return Math.round(value);
}
