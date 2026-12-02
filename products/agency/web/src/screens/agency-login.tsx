"use client";

import { useEffect, useState, type FormEvent } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { ArrowRight, Fingerprint, Mail } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { useAuth } from "@/lib/auth";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import Link from "@/lib/link";

export default function AgencyLoginScreen() {
  const router = useRouter();
  const { agencyLogin, agencyMagicLink, agency } = useAuth();
  const { context, displayName, logoUrl, isLoading } = useAgencyContext();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"password" | "magic" | "passkey" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (agency) router.replace("/app/businesses");
  }, [agency, router]);

  if (!isLoading && !context.agency) {
    return (
      <AuthShell brandName="KasiTek Agency">
        <p className="auth-kicker">Agency sign in</p>
        <h1 className="auth-card-title mt-3">Open your agency portal.</h1>
        <p className="auth-card-description">
          Use the address your agency was created with, or create a new agency.
        </p>
        <Link className="auth-primary mt-8" href="/register">
          Create an agency
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </AuthShell>
    );
  }

  async function onPassword(event: FormEvent) {
    event.preventDefault();
    setBusy("password");
    setError("");
    setNotice("");
    try {
      await agencyLogin(email, password);
      router.replace("/app/businesses");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not sign in.";
      if (message.toLowerCase().includes("verify your email")) {
        setNotice("Verify your email before signing in. We can send a new link.");
      } else {
        setError("Email or password is incorrect.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function onMagicLink() {
    if (!email.trim()) {
      setError("Enter your email first.");
      return;
    }
    setBusy("magic");
    setError("");
    setNotice("");
    try {
      await agencyMagicLink(email.trim());
      setNotice("Check your email for a sign-in link.");
    } catch {
      setError("Could not send the link. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function onPasskey() {
    setBusy("passkey");
    setError("");
    setNotice("");
    try {
      const { flowId, options } = await tenantFetch<{
        flowId: string;
        options: Parameters<typeof startAuthentication>[0]["optionsJSON"];
      }>("/api/agency/auth/passkey/options", {
        method: "POST",
        body: "{}",
      });
      const response = await startAuthentication({ optionsJSON: options });
      await tenantFetch("/api/agency/auth/passkey/verify", {
        method: "POST",
        body: JSON.stringify({ flowId, response }),
      });
      router.replace("/app/businesses");
    } catch {
      setError("Passkey sign-in was cancelled or is unavailable.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AuthShell brandName={displayName} logoUrl={logoUrl}>
      <p className="auth-kicker">Sign in</p>
      <h1 className="auth-card-title mt-3">Welcome back.</h1>
      <p className="auth-card-description">Sign in to {displayName}.</p>

      <form onSubmit={onPassword} className="mt-7 space-y-4">
        <div>
          <label htmlFor="agency-email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="agency-email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        <div>
          <label htmlFor="agency-password" className="text-sm font-medium">
            Password
          </label>
          <input
            id="agency-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full rounded-md border border-input bg-card px-4 py-3 text-foreground outline-none focus:border-ring"
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="rounded-md bg-secondary/40 p-3 text-sm">
            {notice}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy !== null}
          className="auth-primary w-full disabled:opacity-60"
        >
          {busy === "password" ? "Signing in…" : "Sign in"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>

      <div className="mt-4 grid gap-3">
        <button
          type="button"
          onClick={onPasskey}
          disabled={busy !== null}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border px-4 text-sm font-medium disabled:opacity-60"
        >
          <Fingerprint size={17} aria-hidden="true" />
          {busy === "passkey" ? "Waiting for passkey…" : "Use a passkey"}
        </button>
        <button
          type="button"
          onClick={onMagicLink}
          disabled={busy !== null}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border px-4 text-sm font-medium disabled:opacity-60"
        >
          <Mail size={17} aria-hidden="true" />
          {busy === "magic" ? "Sending…" : "Email me a sign-in link"}
        </button>
      </div>

      <p className="auth-secondary mt-6">
        New agency? <Link href="/register">Create one</Link>
      </p>
    </AuthShell>
  );
}
