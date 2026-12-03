"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { PasswordField, PasswordStrengthMeter } from "@/components/password-field";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import Link from "@/lib/link";
import { passwordProblem } from "@/lib/password";

type InviteContext = {
  agency: { id: string; name: string; slug: string };
  branding: {
    displayName: string;
    logoUrl: string | null;
    faviconUrl: string | null;
    primaryColor: string | null;
    secondaryColor: string | null;
    supportEmail: string | null;
  };
  invite: { email: string; role: string; expiresAt: string };
};

export default function AgencyAcceptInviteScreen() {
  const router = useRouter();
  const [params] = useSearchParams();
  const { refresh } = useAgencyContext();
  const token = params.get("token");
  const started = useRef(false);
  const [context, setContext] = useState<InviteContext | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setError("This invite link is missing a token.");
      setLoading(false);
      return;
    }
    void tenantFetch<InviteContext>(
      `/api/public/agency-invite?token=${encodeURIComponent(token)}`,
    )
      .then((result) => setContext(result))
      .catch(() => setError("This invite link is invalid or has expired."))
      .finally(() => setLoading(false));
  }, [token]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setError("");
    const problem = passwordProblem(password);
    setPasswordError(problem ?? "");
    setConfirmError(
      problem ? "" : password === confirmPassword ? "" : "Passwords do not match.",
    );
    if (problem || password !== confirmPassword) return;
    setSaving(true);
    try {
      await tenantFetch("/api/agency/auth/accept-invite", {
        method: "POST",
        body: JSON.stringify({ token, password, displayName: displayName || undefined }),
      });
      await refresh();
      router.replace("/app/businesses");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not accept the invite.");
    } finally {
      setSaving(false);
    }
  }

  const brandName = context?.branding.displayName ?? "Agency invite";
  const logoUrl = context?.branding.logoUrl ?? null;

  if (loading)
    return (
      <AuthShell brandName={brandName} logoUrl={logoUrl}>
        <p className="auth-kicker">Invite</p>
        <h1 className="auth-card-title mt-3">Loading your invite.</h1>
      </AuthShell>
    );

  if (!context)
    return (
      <AuthShell brandName={brandName} logoUrl={logoUrl}>
        <p className="auth-kicker">Invite</p>
        <h1 className="auth-card-title mt-3">Link unavailable.</h1>
        <p className="auth-card-description">{error}</p>
        <Link className="auth-primary mt-7" href="/login">
          Back to sign in
        </Link>
      </AuthShell>
    );

  return (
    <AuthShell brandName={brandName} logoUrl={logoUrl}>
      <p className="auth-kicker">Join {brandName}</p>
      <h1 className="auth-card-title mt-3">You have been invited.</h1>
      <p className="auth-card-description">
        Join as <span className="font-medium text-foreground">{context.invite.role}</span> with{" "}
        {context.invite.email}.
      </p>
      <form onSubmit={onSubmit} className="mt-7 space-y-4">
        <div>
          <label htmlFor="invite-name" className="text-sm font-medium">
            Your name <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input
            id="invite-name"
            maxLength={120}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        <div>
          <PasswordField
            id="invite-password"
            label="Password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              setPasswordError("");
            }}
            autoComplete="new-password"
            error={passwordError}
            hint="At least 12 characters."
            disabled={saving}
          />
          <PasswordStrengthMeter value={password} />
        </div>
        <PasswordField
          id="invite-confirm-password"
          label="Verify password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setConfirmError("");
          }}
          autoComplete="new-password"
          error={confirmError}
          disabled={saving}
        />
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={saving} className="auth-primary w-full disabled:opacity-60">
          {saving ? "Joining…" : "Join agency"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
    </AuthShell>
  );
}
