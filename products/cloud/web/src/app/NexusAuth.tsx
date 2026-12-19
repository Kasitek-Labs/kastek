import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import { Link, useNavigate } from "react-router-dom";
import { readDevAccount, saveDevAccount } from "./api";
import { useCloud } from "./session";
import "../styles/cloud-landing-fonts.css";
import "../styles/nexus-auth.css";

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
          Create and operate AI agents across your applications and business systems.
        </p>
        <Link className="nexus-auth-primary" to="/login">
          Continue to sign in
          <ArrowRight />
        </Link>
        <p className="nexus-auth-hint">You will be taken to the Nexus sign-in page.</p>
      </section>
    </NexusAuthShell>
  );
}

export function NexusLogin() {
  const navigate = useNavigate();
  const { refresh } = useCloud();
  const stored = readDevAccount();
  const [name, setName] = useState(stored?.name ?? "");
  const [email, setEmail] = useState(stored?.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Sign in — Nexus";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName) {
      setError("Enter your name to continue.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setSubmitting(true);
    setError(null);
    saveDevAccount({ name: trimmedName, email: trimmedEmail });
    await refresh();
    navigate("/overview");
  };

  return (
    <NexusAuthShell>
      <section className="nexus-auth-card">
        <p className="nexus-auth-eyebrow">Sign in</p>
        <h1>Welcome to Nexus.</h1>
        <p className="nexus-auth-description">Enter your details to open your agent workspace.</p>
        <form className="nexus-auth-form" onSubmit={submit} noValidate>
          <label>
            <span>Name</span>
            <input
              name="name"
              autoComplete="name"
              placeholder="Ada Lovelace"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            <span>Work email</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="ada@company.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          {error ? (
            <p className="nexus-auth-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="nexus-auth-primary" type="submit" disabled={submitting}>
            {submitting ? "Opening workspace…" : "Continue to workspace"}
            <ArrowRight />
          </button>
        </form>
        <p className="nexus-auth-hint">
          Nexus is in private preview. Sign-in uses KasiTek Identity in production.
        </p>
      </section>
    </NexusAuthShell>
  );
}
