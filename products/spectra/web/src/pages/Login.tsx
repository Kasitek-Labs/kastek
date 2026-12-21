import { useEffect } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { Notice } from "../components/ui";
import { SpectraAuthShell } from "../components/AuthShell";
import { safeReturnTo } from "../lib/returnTo";

function ArrowRight() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
      <path d="M2 10h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export function LoginPage() {
  const { unauthenticated, booting, account, bootError } = useSpectra();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const providerError = params.get("error");

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Sign in — Spectra";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  if (!booting && account && !unauthenticated) {
    return <Navigate to={returnTo} replace />;
  }

  return (
    <SpectraAuthShell>
      <p className="spectra-auth-eyebrow">Sign in</p>
      <h1>Sign in to Spectra</h1>
      <p className="spectra-auth-description">
        Use your KasiTek account. Spectra checks its own workspace permissions after sign-in.
      </p>
      {providerError ? <Notice tone="warning">Sign-in was cancelled. You can try again below.</Notice> : null}
      {params.get("invite") ? (
        <Notice tone="info">
          Sign in with the email address that was invited, then open the invitation link again to accept it.
        </Notice>
      ) : null}
      {bootError ? <Notice tone="error">{bootError}</Notice> : null}
      <a className="spectra-auth-primary" href={`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
        Continue with KasiTek
        <ArrowRight />
      </a>
      <p className="spectra-auth-hint">
        Testing a private deployment? <Link to="/servers">Connect your self-hosted server</Link> instead.
      </p>
    </SpectraAuthShell>
  );
}
