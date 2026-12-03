"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AuthShell } from "@/components/auth-shell";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import Link from "@/lib/link";

export default function AgencyVerifyEmailScreen() {
  const router = useRouter();
  const [params] = useSearchParams();
  const { displayName, logoUrl, refresh } = useAgencyContext();
  const [error, setError] = useState("");
  const started = useRef(false);
  const token = params.get("token");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setError("This verification link is missing a token.");
      return;
    }
    let active = true;
    void tenantFetch("/api/agency/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
    })
      .then(async () => {
        if (!active) return;
        await refresh();
        router.replace("/app/businesses");
      })
      .catch(() => {
        if (active) setError("This verification link is invalid or has expired.");
      });
    return () => {
      active = false;
    };
  }, [router, token]);

  return (
    <AuthShell brandName={displayName} logoUrl={logoUrl}>
      <p className="auth-kicker">Email verification</p>
      <h1 className="auth-card-title mt-3">
        {error ? "Link unavailable." : "Verifying your email."}
      </h1>
      {error ? (
        <>
          <p className="auth-card-description">{error}</p>
          <Link className="auth-primary mt-7" href="/login">
            Back to sign in
          </Link>
        </>
      ) : (
        <p className="auth-card-description">One moment.</p>
      )}
    </AuthShell>
  );
}
