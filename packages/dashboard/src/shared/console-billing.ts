const DEFAULT_CONSOLE_URL = "https://console.kasitek.co.za";

function safeHttpUrl(value: string | null | undefined, allowPath = true): string | null {
  if (!value || value.includes("\\")) return null;
  try {
    const parsed = new URL(value.trim());
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (!allowPath && (parsed.pathname !== "/" || parsed.search || parsed.hash)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeConsoleReturnUrl(value: string | null | undefined): string | null {
  return safeHttpUrl(value, true);
}

export function vesselPartnerConsoleBillingUrl(options: {
  baseUrl?: string | null;
  partnerId?: string | null;
  returnUrl?: string | null;
}): string {
  const configured = safeHttpUrl(options.baseUrl ?? null, true);
  const base = (configured ?? DEFAULT_CONSOLE_URL).replace(/\/+$/, "");
  const params = new URLSearchParams();
  const partnerId = options.partnerId?.trim();
  if (partnerId && /^[A-Za-z0-9_-]{1,120}$/.test(partnerId)) {
    params.set("org", `agency_partner:${partnerId}`);
  }
  const returnUrl = safeConsoleReturnUrl(options.returnUrl);
  if (returnUrl) params.set("return", returnUrl);
  const query = params.toString();
  return `${base}/${query ? `?${query}` : ""}#subscriptions`;
}
