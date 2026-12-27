import { useEffect, type ReactNode } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Notice } from "@kasitek-labs/ui/feedback";
import { useCloud } from "./session";
import "../styles/cloud-landing-fonts.css";
import "../styles/nexus-auth.css";

/*
 * Approved public auth surface: light-only cream/ink palette, Geist Cloud
 * typography and the horizontal Nexus brand asset stay scoped in
 * nexus-auth.css. No console shell, reset or shared console chrome mounts
 * here; shared buttons/notices keep the approved styling through that scope.
 */

function ArrowRight() {
  return (
    <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6" aria-hidden="true">
      <path d="M2 10h15m-6-6 6 6-6 6" />
    </svg>
  );
}

function NexusAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="nexus-auth">
      <header>
        <Link className="nexus-auth-brand" to="/" aria-label="Nexus home">
          <img src="/nexus/svg/nexus-horizontal-on-light.svg" alt="Nexus" />
          <small>by KasiTek</small>
        </Link>
        <Link className="nexus-auth-back" to="/">
          Back to home
        </Link>
      </header>
      <main className="nexus-auth-main">
        {children}
        <p className="nexus-auth-legal">
          By continuing you agree to the{" "}
          <a href="https://kasitek.co.za/terms">Terms</a> and{" "}
          <a href="https://kasitek.co.za/privacy-policy">Privacy Policy</a>.
        </p>
      </main>
      <footer>
        <span>© KasiTek Labs</span>
        <div>
          <a href={docsHelpUrl("nexus", "overview")}>Docs</a>
          <a href="https://github.com/Kasitek-Labs/agents">GitHub</a>
          <a href="https://kasitek.co.za/terms">Terms</a>
          <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
          <a href="mailto:contact@kasitek.co.za">Contact</a>
        </div>
      </footer>
    </div>
  );
}

export function NexusGetStarted() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Get started — Nexus";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <NexusAuthShell>
      <section className="nexus-auth-card">
        <p className="nexus-auth-eyebrow">Get started</p>
        <h1>Start building with Nexus.</h1>
        <p className="nexus-auth-description">
          Create, deploy and manage AI agents.
        </p>
        <Button asChild variant="ghost" className="nexus-auth-primary">
          <Link to="/login">
            Continue to sign in
            <ArrowRight />
          </Link>
        </Button>
      </section>
    </NexusAuthShell>
  );
}

function safeReturnTo(value: string | null): string {
  if (!value) return "/resume";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/resume";
  return value;
}

export function NexusLogin() {
  const location = useLocation();
  const { account } = useCloud();
  const params = new URLSearchParams(location.search);
  const returnTo = safeReturnTo(params.get("returnTo"));
  const loginHref = `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
  const error = params.get("error");

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Sign in — Nexus";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <NexusAuthShell>
      <section className="nexus-auth-card">
        <h1>Welcome to Nexus.</h1>
        {error ? (
          <Notice tone="error" role="alert" className="nexus-auth-error">
            {error === "cancelled" ? "Sign-in cancelled." : "Sign-in did not complete."}
          </Notice>
        ) : null}
        <Button asChild variant="ghost" className="nexus-auth-primary">
          <a href={account ? returnTo : loginHref}>
            {account ? "Continue to workspace" : "Continue with KasiTek Identity"}
            <ArrowRight />
          </a>
        </Button>
      </section>
    </NexusAuthShell>
  );
}
