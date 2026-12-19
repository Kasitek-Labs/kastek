import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorText, Notice, SpectraMark } from "../components/ui";
import { safeReturnTo } from "../lib/returnTo";

export function LoginPage() {
  const { authMode, unauthenticated, booting, account, loginWithDevIdentity, bootError } = useSpectra();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const providerError = params.get("error");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("invite") ? null : bootError);

  if (!booting && account && !unauthenticated) {
    return <Navigate to={returnTo} replace />;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await loginWithDevIdentity({ email: cleanEmail, name: name.trim() || cleanEmail.split("@")[0]! });
      navigate(returnTo, { replace: true });
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="auth-brand" aria-label="Spectra home">
          <SpectraMark size={40} />
          <span>Spectra</span>
        </Link>
        <h1>Sign in to Spectra</h1>
        <p className="muted">
          {authMode === "ory"
            ? "Use your KasiTek account. Spectra checks its own workspace permissions after sign-in."
            : "This deployment uses development sign-in. Enter any email to create or reopen that local development account."}
        </p>
        {providerError ? <Notice tone="warning">Sign-in was cancelled. You can try again below.</Notice> : null}
        {params.get("invite") ? (
          <Notice tone="info">
            Sign in with the email address that was invited, then open the invitation link again to accept it.
          </Notice>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}

        {authMode === "ory" ? (
          <a className="btn btn-primary btn-block btn-large" href={`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
            Continue with KasiTek
          </a>
        ) : (
          <form className="form-stack" onSubmit={submit}>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="field">
              <span>Display name</span>
              <input
                type="text"
                name="name"
                autoComplete="name"
                placeholder="Optional"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-block btn-large" disabled={busy}>
              {busy ? "Opening workspace…" : "Continue to workspace"}
            </button>
          </form>
        )}

        <p className="auth-foot">
          Testing a private deployment? <Link to="/servers">Connect your self-hosted server</Link> instead.
        </p>
      </div>
    </div>
  );
}
