export const productUrls = {
  growth: "https://app.kasitek.co.za",
  agency: "https://portal.kasitek.co.za",
} as const;

export const appUrl = productUrls.growth;

export const contactEmail =
  process.env.NEXT_PUBLIC_KASITEK_CONTACT_EMAIL ?? "hello@kasitek.co.za";

export function resolveWidgetScriptUrl(rawValue?: string): string | null {
  const trimmed = rawValue?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export const widgetScriptUrl = resolveWidgetScriptUrl(
  process.env.NEXT_PUBLIC_KASITEK_WIDGET_SCRIPT_URL,
);
