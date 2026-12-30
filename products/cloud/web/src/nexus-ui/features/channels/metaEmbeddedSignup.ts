/**
 * On-demand loader and popup runner for Meta WhatsApp Embedded Signup.
 * Only validates session postMessage payloads from official Facebook origins.
 */

export interface WhatsappEmbeddedSignupResult {
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
}

interface FacebookLoginResponse {
  authResponse?: {
    code?: string;
  } | null;
  status?: string;
}

interface FacebookSdk {
  init(options: {
    appId: string;
    cookie: boolean;
    xfbml: boolean;
    version: string;
  }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

const FACEBOOK_SDK_URL = "https://connect.facebook.net/en_US/sdk.js";
const FACEBOOK_ORIGINS = new Set(["https://www.facebook.com", "https://web.facebook.com"]);

let sdkLoadPromise: Promise<FacebookSdk> | null = null;
let initializedAppId: string | null = null;

function loadFacebookSdk(appId: string): Promise<FacebookSdk> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Facebook signup requires a browser environment."));
  }
  const ensureInit = (fb: FacebookSdk): FacebookSdk => {
    if (initializedAppId !== appId) {
      fb.init({ appId, cookie: false, xfbml: false, version: "v24.0" });
      initializedAppId = appId;
    }
    return fb;
  };
  if (window.FB) {
    return Promise.resolve(ensureInit(window.FB));
  }
  if (!sdkLoadPromise) {
    sdkLoadPromise = new Promise<FacebookSdk>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${FACEBOOK_SDK_URL}"]`,
      );
      const handleError = () => {
        sdkLoadPromise = null;
        reject(new Error("Could not load Facebook SDK. Check your connection or ad blocker."));
      };
      const prevInit = window.fbAsyncInit;
      window.fbAsyncInit = () => {
        prevInit?.();
        if (window.FB) resolve(window.FB);
        else handleError();
      };
      if (existing) {
        existing.addEventListener("error", handleError, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = FACEBOOK_SDK_URL;
      script.async = true;
      script.defer = true;
      script.crossOrigin = "anonymous";
      script.addEventListener("error", handleError, { once: true });
      document.head.appendChild(script);
    });
  }
  return sdkLoadPromise.then(ensureInit);
}

export async function launchWhatsappEmbeddedSignup(options: {
  appId: string;
  configId: string;
}): Promise<WhatsappEmbeddedSignupResult> {
  const fb = await loadFacebookSdk(options.appId);
  return new Promise<WhatsappEmbeddedSignupResult>((resolve, reject) => {
    let wabaId: string | undefined;
    let phoneNumberId: string | undefined;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener("message", onMessage);
    };

    const onMessage = (event: MessageEvent) => {
      if (!FACEBOOK_ORIGINS.has(event.origin)) return;
      let parsed: unknown = event.data;
      if (typeof event.data === "string") {
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
      }
      if (!parsed || typeof parsed !== "object") return;
      const msg = parsed as {
        type?: unknown;
        event?: unknown;
        data?: { waba_id?: unknown; phone_number_id?: unknown; error_message?: unknown };
      };
      if (msg.type !== "WA_EMBEDDED_SIGNUP") return;
      if (msg.event === "FINISH" || msg.event === "FINISH_ONLY_WABA") {
        if (typeof msg.data?.waba_id === "string" && msg.data.waba_id.trim()) {
          wabaId = msg.data.waba_id.trim();
        }
        if (typeof msg.data?.phone_number_id === "string" && msg.data.phone_number_id.trim()) {
          phoneNumberId = msg.data.phone_number_id.trim();
        }
      } else if (msg.event === "ERROR" && !settled) {
        settled = true;
        cleanup();
        const detail =
          typeof msg.data?.error_message === "string" && msg.data.error_message.trim()
            ? msg.data.error_message.trim()
            : "Meta signup reported an error.";
        reject(new Error(detail));
      }
    };

    window.addEventListener("message", onMessage);

    try {
      fb.login(
        (response) => {
          if (settled) return;
          settled = true;
          cleanup();
          const code = response.authResponse?.code?.trim();
          if (!code) {
            reject(new Error("Facebook signup was cancelled."));
            return;
          }
          resolve({
            code,
            ...(wabaId ? { wabaId } : {}),
            ...(phoneNumberId ? { phoneNumberId } : {}),
          });
        },
        {
          config_id: options.configId,
          response_type: "code",
          override_response_type: true,
          extras: {
            setup: {},
            featureType: "",
            sessionInfoVersion: "3",
          },
        },
      );
    } catch (error) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error("Could not open Facebook signup."));
      }
    }
  });
}
