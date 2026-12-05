export type AgencyBranding = {
  displayName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  supportEmail: string | null;
};

export type AgencySummary = {
  id: string;
  name: string;
  slug: string;
  hostedDomain: string | null;
  primaryDomain: string | null;
};

export type AgencyContext = {
  agency: AgencySummary | null;
  branding: AgencyBranding | null;
  features: { engagement: boolean };
};

export const EMPTY_AGENCY_CONTEXT: AgencyContext = {
  agency: null,
  branding: null,
  features: { engagement: true },
};

export function normalizeAgencyContext(payload: unknown): AgencyContext {
  if (!payload || typeof payload !== "object") return EMPTY_AGENCY_CONTEXT;
  const data = payload as {
    agency?: {
      id?: unknown;
      name?: unknown;
      slug?: unknown;
      hostedDomain?: unknown;
      primaryDomain?: unknown;
    } | null;
    branding?: {
      displayName?: unknown;
      logoUrl?: unknown;
      faviconUrl?: unknown;
      primaryColor?: unknown;
      secondaryColor?: unknown;
      supportEmail?: unknown;
    } | null;
    features?: { engagement?: unknown } | null;
  };
  if (!data.agency || typeof data.agency.id !== "string") return EMPTY_AGENCY_CONTEXT;
  const agencyName =
    typeof data.agency.name === "string" ? data.agency.name : "Agency";
  return {
    agency: {
      id: data.agency.id,
      name: agencyName,
      slug: typeof data.agency.slug === "string" ? data.agency.slug : "",
      hostedDomain:
        typeof data.agency.hostedDomain === "string" ? data.agency.hostedDomain : null,
      primaryDomain:
        typeof data.agency.primaryDomain === "string" ? data.agency.primaryDomain : null,
    },
    features: {
      engagement: data.features?.engagement !== false,
    },
    branding: data.branding
      ? {
          displayName:
            typeof data.branding.displayName === "string"
              ? data.branding.displayName
              : agencyName,
          logoUrl: typeof data.branding.logoUrl === "string" ? data.branding.logoUrl : null,
          faviconUrl:
            typeof data.branding.faviconUrl === "string" ? data.branding.faviconUrl : null,
          primaryColor:
            typeof data.branding.primaryColor === "string"
              ? data.branding.primaryColor
              : null,
          secondaryColor:
            typeof data.branding.secondaryColor === "string"
              ? data.branding.secondaryColor
              : null,
          supportEmail:
            typeof data.branding.supportEmail === "string"
              ? data.branding.supportEmail
              : null,
        }
      : null,
  };
}

export function getAgencyDisplayName(context: AgencyContext | null | undefined) {
  return context?.branding?.displayName || context?.agency?.name || "KasiTek Agency";
}

function normalizeCssColorToHsl(value: string | null | undefined) {
  if (!value) return null;
  const hex = value.trim();
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!match) return null;
  const [r, g, b] = [match[1]!, match[2]!, match[3]!].map(
    (part) => parseInt(part, 16) / 255,
  );
  const max = Math.max(r!, g!, b!);
  const min = Math.min(r!, g!, b!);
  const lightness = (max + min) / 2;
  const delta = max - min;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  let hue = 0;
  if (delta !== 0) {
    if (max === r) hue = ((g! - b!) / delta) % 6;
    else if (max === g) hue = (b! - r!) / delta + 2;
    else hue = (r! - g!) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return `${hue.toFixed(0)} ${(saturation * 100).toFixed(0)}% ${(lightness * 100).toFixed(0)}%`;
}

export function buildAgencyThemeStyle(context: AgencyContext | null | undefined) {
  const primary = normalizeCssColorToHsl(context?.branding?.primaryColor);
  const secondary = normalizeCssColorToHsl(context?.branding?.secondaryColor);
  const style: Record<string, string> = {};
  if (primary) {
    style["--primary"] = `hsl(${primary})`;
    style["--ring"] = `hsl(${primary})`;
    style["--sidebar-primary"] = `hsl(${primary})`;
    style["--sidebar-ring"] = `hsl(${primary})`;
    style["--chart-1"] = `hsl(${primary})`;
  }
  if (secondary) {
    style["--secondary"] = `hsl(${secondary})`;
    style["--accent"] = `hsl(${secondary})`;
    style["--sidebar-accent"] = `hsl(${secondary})`;
    style["--chart-2"] = `hsl(${secondary})`;
  }
  return style;
}
