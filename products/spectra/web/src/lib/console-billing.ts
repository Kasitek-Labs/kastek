const DEFAULT_CONSOLE_URL = "https://console.kasitek.co.za";

function safeHttpReturnUrl(value: string | null | undefined): string | null {
  if (!value || value.includes("\\")) return null;
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function consoleBillingUrl(options: {
  baseUrl?: string;
  organizationId?: string | null;
  returnUrl?: string | null;
}): string {
  const base = (options.baseUrl?.trim() || DEFAULT_CONSOLE_URL).replace(/\/+$/, "");
  const params = new URLSearchParams();
  const organizationId = options.organizationId?.trim();
  if (organizationId) params.set("org", organizationId);
  const returnUrl = safeHttpReturnUrl(options.returnUrl);
  if (returnUrl) params.set("return", returnUrl);
  const query = params.toString();
  return `${base}/${query ? `?${query}` : ""}#subscriptions`;
}
