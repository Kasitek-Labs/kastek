import { useEffect, type ReactNode } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Link } from "react-router-dom";
import "../landing-fonts.css";
import "../spectra-auth.css";

function ArrowRight() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
      <path d="M2 10h16m-7-7 7 7-7 7" />
    </svg>
  );
}

function SpectraAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="spectra-auth">
      <header className="spectra-auth-wrap">
        <Link className="spectra-auth-brand" to="/" aria-label="Spectra home">
          <img src="/spectra/svg/spectra-horizontal-on-light.svg" alt="Spectra" />
          <small>by KasiTek</small>
        </Link>
        <Link className="spectra-auth-back" to="/">
          Back to home
        </Link>
      </header>
      <main className="spectra-auth-main">
        <section className="spectra-auth-card">{children}</section>
      </main>
      <div className="spectra-auth-base">
        <footer className="spectra-auth-wrap">
          <span>© KasiTek Labs</span>
          <nav aria-label="Footer">
            <a href={docsHelpUrl("spectra", "overview")}>Docs</a>
            <a href="https://github.com/Kasitek-Labs/evals/blob/main/LICENSE">Apache 2.0</a>
            <a href="https://kasitek.co.za/terms">Terms</a>
            <a href="https://kasitek.co.za/privacy-policy">Privacy</a>
            <a href="mailto:contact@kasitek.co.za">Contact</a>
          </nav>
        </footer>
      </div>
    </div>
  );
}

export function SpectraGetStarted() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Get started — Spectra";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <SpectraAuthShell>
      <p className="spectra-auth-eyebrow">Get started</p>
      <h1>Get started with Spectra.</h1>
      <p className="spectra-auth-description">
        Run reproducible evaluations across agents, models and environments.
      </p>
      <Link className="spectra-auth-primary" to="/login">
        Continue to sign in
        <ArrowRight />
      </Link>
      <p className="spectra-auth-hint">You will be taken to the Spectra sign-in page.</p>
    </SpectraAuthShell>
  );
}

export function SpectraLogin() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Sign in — Spectra";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <SpectraAuthShell>
      <p className="spectra-auth-eyebrow">Sign in</p>
      <h1>Welcome to Spectra.</h1>
      <p className="spectra-auth-description">
        Open the operator workspace for your KasiTek Evals deployment.
      </p>
      <Link className="spectra-auth-primary" to="/environments">
        Continue to workspace
        <ArrowRight />
      </Link>
      <p className="spectra-auth-hint">Access is managed by the Evals server operator token.</p>
    </SpectraAuthShell>
  );
}
