export const MODEL_CREDITS_MESSAGE =
  "Out of AI credits. Top up or switch to a free model.";
export const MODEL_PLAN_MESSAGE =
  "This model requires a paid plan. Upgrade to use it.";

/**
 * Turns provider/gateway error payloads (JSON bodies, HTTP error text or plain
 * messages) into concise customer-facing text. Never returns raw credentials.
 */
export function modelErrorMessage(
  raw: string | null | undefined,
  fallbackCode?: string | null,
): string {
  const text = raw?.trim() ?? "";
  if (!text && !fallbackCode) {
    return "The model request failed. Try another model or openrouter/free.";
  }
  let code: string | null = fallbackCode ?? null;
  let parsedMessage: string | null = null;
  if (text) {
    const jsonStart = text.indexOf("{");
    if (jsonStart >= 0) {
      try {
        const parsed = JSON.parse(text.slice(jsonStart)) as {
          error?: { code?: unknown; message?: unknown };
        };
        if (typeof parsed.error?.code === "string") code = parsed.error.code;
        if (typeof parsed.error?.message === "string") {
          const message = parsed.error.message.trim();
          if (message) parsedMessage = message;
        }
      } catch {
        // Keep scanning the raw message when the JSON body is truncated.
      }
    }
  }
  const detected = code ?? detectCode(text);
  if (detected === "MODEL_NOT_ALLOWED")
    return "This model is not available for Nexus Default.";
  if (detected === "INSUFFICIENT_CREDITS") return MODEL_CREDITS_MESSAGE;
  if (detected === "PLAN_REQUIRED") return MODEL_PLAN_MESSAGE;
  if (
    detected === "BILLING_NOT_CONFIGURED" ||
    detected === "PAID_INFERENCE_NOT_CONFIGURED"
  )
    return "Paid models are not configured on this gateway.";
  if (detected === "BILLING_UNAVAILABLE")
    return "Billing is temporarily unavailable. Try again.";
  if (
    detected === "INFERENCE_UPSTREAM_REJECTED" ||
    detected === "UPSTREAM_REJECTED" ||
    text.includes("INFERENCE_UPSTREAM_REJECTED") ||
    text.includes("The free model could not complete this request")
  )
    return "OpenRouter could not serve this model right now. Try another free model or openrouter/free.";
  if (
    detected === "RETRYABLE_OPERATION_ERROR" ||
    /transient HTTP 50[234]/.test(text)
  )
    return "The model is temporarily unavailable. Try again or switch to openrouter/free.";
  if (parsedMessage) return parsedMessage;
  if (!text) return "The model request failed. Try another model or openrouter/free.";
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

function detectCode(raw: string): string | null {
  if (raw.includes("INSUFFICIENT_CREDITS")) return "INSUFFICIENT_CREDITS";
  if (raw.includes("PLAN_REQUIRED")) return "PLAN_REQUIRED";
  if (raw.includes("PAID_INFERENCE_NOT_CONFIGURED"))
    return "PAID_INFERENCE_NOT_CONFIGURED";
  if (raw.includes("BILLING_NOT_CONFIGURED")) return "BILLING_NOT_CONFIGURED";
  if (raw.includes("BILLING_UNAVAILABLE")) return "BILLING_UNAVAILABLE";
  return null;
}

export function modelBillingAction(
  message: string | null | undefined,
): "credits" | "upgrade" | null {
  if (!message) return null;
  if (message.startsWith("Out of AI credits")) return "credits";
  if (message.startsWith("This model requires a paid plan")) return "upgrade";
  return null;
}
