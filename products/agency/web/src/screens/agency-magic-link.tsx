"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AuthShell } from "@/components/auth-shell";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import Link from "@/lib/link";

export default function AgencyMagicLinkScreen() {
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
      setError("This sign-in link is missing a token.");
      return;
    }
    let active = true;
    void tenantFetch("/api/agency/auth/magic-link/verify", {
      method: "POST",
      body: JSON.stringify({ token }),
    })
      .then(async () => {
        if (!active) return;
        await refresh();
        router.replace("/app/businesses");
      })
      .catch(() => {
        if (active) setError("This sign-in link is invalid, expired, or already used.");
      });
    return () => {
      active = false;
    };
  }, [router, token]);

  return (
    <AuthShell brandName={displayName} logoUrl={logoUrl}>
      <p className="auth-kicker">Sign in</p>
      <h1 className="auth-card-title mt-3">
        {error ? "Link unavailable." : "Signing you in."}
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
