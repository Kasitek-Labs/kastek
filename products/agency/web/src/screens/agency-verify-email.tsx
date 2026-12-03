"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import Link from "@/lib/link";

type Status = "verifying" | "success" | "error";

/**
 * StrictMode mounts effects twice. Keep one request per token so the first
 * cleanup cannot abort the verification and leave the page stuck.
 */
const verificationRequests = new Map<string, Promise<unknown>>();

function verifyEmail(token: string) {
  let request = verificationRequests.get(token);
  if (!request) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    request = tenantFetch("/api/agency/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timeout));
    verificationRequests.set(token, request);
  }
  return request;
}

export default function AgencyVerifyEmailScreen() {
  const router = useRouter();
  const [params] = useSearchParams();
  const { displayName, logoUrl, refresh } = useAgencyContext();
  const [status, setStatus] = useState<Status>("verifying");
  const [error, setError] = useState("");
  const [errorTitle, setErrorTitle] = useState("We couldn't verify this link.");
  const token = params.get("token");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setErrorTitle("This link is incomplete.");
      setError("Open the link from your email again.");
      return;
    }
    let active = true;
    void verifyEmail(token)
      .then(async () => {
        if (!active) return;
        setStatus("success");
        await refresh();
        window.setTimeout(() => router.replace("/app/businesses"), 700);
      })
      .catch((reason) => {
        if (!active) return;
        setStatus("error");
        if (reason instanceof Error && reason.name === "AbortError") {
          setErrorTitle("We couldn't reach the server.");
          setError("Check your connection and try again.");
          return;
        }
        const message =
          reason instanceof Error ? reason.message : "";
        if (message.includes("expired")) {
          setErrorTitle("This link has expired.");
          setError("Request a new verification email.");
        } else if (message.includes("already been used")) {
          setErrorTitle("This link has already been used.");
          setError("Sign in instead, or request a new link.");
        } else if (message.includes("isn't valid")) {
          setErrorTitle("This link isn't valid.");
          setError("Check the email and try again.");
        } else {
          setErrorTitle("We couldn't verify this link.");
          setError(message || "Try again or request a new link.");
        }
      });
    return () => {
      active = false;
    };
  }, [refresh, router, token]);

  return (
    <AuthShell brandName={displayName} logoUrl={logoUrl}>
      {status === "verifying" ? (
        <>
          <h1 className="auth-card-title">Verifying your email.</h1>
          <p className="auth-card-description">This only takes a moment.</p>
          <div className="mt-7 flex items-center gap-3 rounded-md border border-border bg-secondary/30 px-4 py-3 text-sm">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" />
            Checking your link…
          </div>
        </>
      ) : null}

      {status === "success" ? (
        <>
          <h1 className="auth-card-title">Email verified.</h1>
          <p className="auth-card-description">Taking you to your agency.</p>
          <div className="mt-7 flex items-center gap-3 rounded-md border border-border bg-secondary/30 px-4 py-3 text-sm">
            <CheckCircle2 size={18} className="text-primary" aria-hidden="true" />
            You are signed in.
            <Loader2 size={16} className="ml-auto animate-spin" aria-hidden="true" />
          </div>
        </>
      ) : null}

      {status === "error" ? (
        <>
          <h1 className="auth-card-title">{errorTitle}</h1>
          <p className="auth-card-description">{error}</p>
          <Link className="auth-primary mt-7" href="/login">
            Back to sign in
          </Link>
        </>
      ) : null}
    </AuthShell>
  );
}
