"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { PasswordField, PasswordStrengthMeter } from "@/components/password-field";
import { tenantFetch } from "@/lib/api";
import Link from "@/lib/link";
import { passwordProblem } from "@/lib/password";

type SignupResponse = {
  agency: { id: string; name: string; slug: string };
  hostedDomain: string | null;
  portalUrl: string;
  verificationSent: boolean;
  verificationUrl?: string;
};

export default function AgencySignupScreen() {
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<SignupResponse | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const problem = passwordProblem(password);
    setPasswordError(problem ?? "");
    setConfirmError(
      problem ? "" : password === confirmPassword ? "" : "Passwords do not match.",
    );
    if (problem || password !== confirmPassword) return;
    setBusy(true);
    try {
      const result = await tenantFetch<SignupResponse>("/api/public/agency-signup", {
        method: "POST",
        body: JSON.stringify({
          name,
          displayName: displayName || undefined,
          email,
          password,
        }),
      });
      setCreated(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the agency.");
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (!created) return;
    setResending(true);
    setResent(false);
    try {
      await tenantFetch("/api/public/agency-resend-verification", {
        method: "POST",
        body: JSON.stringify({ email, slug: created.agency.slug }),
      });
      setResent(true);
    } catch {
      setError("Could not resend the verification email.");
    } finally {
      setResending(false);
    }
  }

  if (created) {
    return (
      <AuthShell brandName="KasiTek Agency">
        <p className="auth-kicker">Check your email</p>
        <h1 className="auth-card-title mt-3">Verify your address.</h1>
        <p className="auth-card-description">
          We sent a verification link to{" "}
          <span className="font-medium text-foreground">{email}</span> for{" "}
          {created.agency.name}.
        </p>
        {created.verificationUrl ? (
          <div className="mt-6 rounded-md border border-border bg-secondary/30 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Local development
            </p>
            <a
              className="auth-primary mt-3"
              href={created.verificationUrl}
            >
              Open verification link
              <ArrowRight size={17} aria-hidden="true" />
            </a>
          </div>
        ) : (
          <p className="auth-note mt-5">
            Open the link in that email to finish setting up your agency portal.
          </p>
        )}
        <button
          type="button"
          onClick={() => void resendVerification()}
          disabled={resending}
          className="mt-4 w-full rounded-md border border-border px-4 py-2.5 text-sm font-medium hover:bg-secondary disabled:opacity-50"
        >
          {resending ? "Sending…" : resent ? "Email sent" : "Resend verification email"}
        </button>
        <Link className="auth-secondary mt-6" href="/login">
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell brandName="KasiTek Agency">
      <p className="auth-kicker">Create an agency</p>
      <h1 className="auth-card-title mt-3">Make it yours.</h1>
      <p className="auth-card-description">
        Create a branded agency workspace, then invite your team and clients.
      </p>
      <form onSubmit={onSubmit} className="mt-7 space-y-4">
        <div>
          <label htmlFor="agency-name" className="text-sm font-medium">
            Agency name
          </label>
          <input
            id="agency-name"
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        <div>
          <label htmlFor="agency-display-name" className="text-sm font-medium">
            Your name <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input
            id="agency-display-name"
            maxLength={120}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        <div>
          <label htmlFor="agency-signup-email" className="text-sm font-medium">
            Work email
          </label>
          <input
            id="agency-signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        <div>
          <PasswordField
            id="agency-signup-password"
            label="Password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              setPasswordError("");
            }}
            autoComplete="new-password"
            error={passwordError}
            hint="At least 12 characters."
            disabled={busy}
          />
          <PasswordStrengthMeter value={password} />
        </div>
        <PasswordField
          id="agency-signup-confirm-password"
          label="Verify password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setConfirmError("");
          }}
          autoComplete="new-password"
          error={confirmError}
          disabled={busy}
        />
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="auth-primary w-full disabled:opacity-60">
          {busy ? "Creating…" : "Create agency"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className="auth-secondary mt-6">
        Already have an agency? <Link href="/login">Sign in</Link>
      </p>
    </AuthShell>
  );
}
