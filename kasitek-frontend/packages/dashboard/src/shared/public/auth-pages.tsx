import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { ProductId } from "@/shared/data/types";
import { DEMO_PASSWORD } from "@/shared/simulation/identity";
import { isValidEmail, maskEmail, normalizeEmail, passwordProblem } from "@/shared/simulation/auth";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { postAuthDestination } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import { AuthShell } from "./auth-shell";
import styles from "./auth-pages.module.css";

const PRODUCT_LABEL: Record<ProductId, string> = {
  growth: "Growth",
  agency: "Agency",
};

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  error,
  hint,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  error?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <button
          type="button"
          className={styles.passwordToggle}
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      <div className={styles.passwordWrap}>
        <input
          id={id}
          className={styles.input}
          type={visible ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  placeholder,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={`${id}-error`} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SignInPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const returnTo = searchParams.get("returnTo") ?? searchParams.get("callbackUrl");
  const resetNotice = searchParams.get("reset") === "1";
  const expiredNotice = searchParams.get("expired") === "1" || store.session.status === "expired";

  const [email, setEmail] = React.useState(searchParams.get("email") ?? "");
  const [password, setPassword] = React.useState("");
  const [emailError, setEmailError] = React.useState("");
  const [passwordError, setPasswordError] = React.useState("");
  const [formError, setFormError] = React.useState("");
  const [needsVerification, setNeedsVerification] = React.useState("");

  const demoAccounts = store.sim.accounts.filter((account) => account.isFixture);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setNeedsVerification("");
    let valid = true;
    if (!isValidEmail(email)) {
      setEmailError("Enter a valid email address.");
      valid = false;
    } else {
      setEmailError("");
    }
    if (!password) {
      setPasswordError("Enter your password.");
      valid = false;
    } else {
      setPasswordError("");
    }
    if (!valid) return;

    const result = store.signIn(email, password);
    if (result.error === "verification_required") {
      setNeedsVerification(normalizeEmail(email));
      return;
    }
    if (result.error || !result.userId) {
      setFormError("Email or password is incorrect.");
      return;
    }
    const destination = postAuthDestination(result.state, result.userId, product, returnTo);
    navigate(destination, { replace: true });
  }

  return (
    <AuthShell product={product} title="Sign in">
      <p className={styles.kicker}>{PRODUCT_LABEL[product]}</p>
      <h1 className={styles.heading}>Welcome back.</h1>
      <p className={styles.description}>
        {product === "growth" ? "Sign in to your workspace." : "Sign in to your agency."}
      </p>
      {resetNotice ? (
        <p className={`${styles.alert} ${styles.alertSuccess}`} role="status" style={{ marginTop: 18 }}>
          Password updated. Sign in with your new demo credential.
        </p>
      ) : null}
      {expiredNotice ? (
        <p className={`${styles.alert} ${styles.alertNotice}`} role="status" style={{ marginTop: 18 }}>
          Your session expired. Sign in again to continue.
        </p>
      ) : null}
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          id="sign-in-email"
          label="Email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(value) => {
            setEmail(value);
            setEmailError("");
            setFormError("");
          }}
          error={emailError}
        />
        <PasswordField
          id="sign-in-password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setPasswordError("");
            setFormError("");
          }}
          autoComplete="current-password"
          error={passwordError}
        />
        {formError ? (
          <p className={`${styles.alert} ${styles.alertError}`} role="alert">
            {formError}
          </p>
        ) : null}
        {needsVerification ? (
          <p className={`${styles.alert} ${styles.alertNotice}`} role="alert">
            Verify your email before signing in.{" "}
            <Link
              className={styles.link}
              to={`/${product}/verify?email=${encodeURIComponent(needsVerification)}`}
            >
              Open verification
            </Link>
          </p>
        ) : null}
        <button type="submit" className={styles.primary}>
          Sign in
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <div className={styles.inlineActions}>
        <Link
          className={styles.link}
          to={`/${product}/forgot-password${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
        >
          Forgot password
        </Link>
        <Link
          className={styles.link}
          to={`/${product}/signup${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
        >
          Create account
        </Link>
      </div>
      <p className={styles.linkRow}>
        {product === "growth" ? "New to KasiTek?" : "New agency?"}{" "}
        <Link
          className={styles.link}
          to={`/${product}/signup${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
        >
          {product === "growth" ? "Create an account" : "Create one"}
        </Link>
      </p>
      <details className={styles.demoBox}>
        <summary>Demo accounts</summary>
        <p>
          Demo password: <code>{DEMO_PASSWORD}</code>
        </p>
        <div className={styles.demoAccounts}>
          {demoAccounts.map((account) => (
            <button
              key={account.id}
              type="button"
              className={styles.demoButton}
              onClick={() => {
                setEmail(account.email);
                setPassword(DEMO_PASSWORD);
                setEmailError("");
                setPasswordError("");
                setFormError("");
                setNeedsVerification("");
              }}
            >
              {account.name}
            </button>
          ))}
        </div>
      </details>
    </AuthShell>
  );
}

export function SignUpPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const planId = searchParams.get("plan");
  const cadenceParam = searchParams.get("cadence");
  const inviteParam = searchParams.get("invite");
  const returnTo = searchParams.get("returnTo");
  const selectedPlan = planId ? store.planFor(planId, product) : undefined;
  const cadence =
    cadenceParam === "annual" || cadenceParam === "monthly" ? cadenceParam : undefined;
  const inviteFromReturn = returnTo?.match(/\/invite\/([^/?#]+)/)?.[1];
  const inviteId = inviteParam ?? inviteFromReturn;

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState(searchParams.get("email") ?? "");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState("");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = "Enter your name.";
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) nextErrors.email = "Enter a valid email address.";
    const passwordIssue = passwordProblem(password);
    if (passwordIssue) nextErrors.password = passwordIssue;
    if (!nextErrors.password && password !== confirmPassword) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const result = store.signUp({
      product,
      name: name.trim(),
      email: normalized,
      password,
      planId: selectedPlan?.id,
      cadence:
        selectedPlan && hasBillingCadence(selectedPlan) && cadence ? cadence : undefined,
      inviteId,
      returnTo: returnTo?.startsWith("/") ? returnTo : undefined,
    });
    if (result.error) {
      if (result.error === "email_in_use") {
        setFormError("An account with this email already exists. Sign in instead.");
      } else if (result.error === "weak_password") {
        setErrors((current) => ({ ...current, password: "Use at least 8 characters." }));
      } else if (result.error === "invalid_email") {
        setErrors((current) => ({ ...current, email: "Enter a valid email address." }));
      } else if (result.error === "name_required") {
        setErrors((current) => ({ ...current, name: "Enter your name." }));
      } else {
        setFormError("Could not create the account. Try again.");
      }
      return;
    }
    navigate(`/${product}/verify?email=${encodeURIComponent(normalized)}`);
  }

  const loginQuery = new URLSearchParams();
  if (returnTo) loginQuery.set("returnTo", returnTo);
  if (inviteId) loginQuery.set("returnTo", returnTo ?? `/${product}/invite/${inviteId}`);
  const loginTo = `/${product}/login${loginQuery.size ? `?${loginQuery.toString()}` : ""}`;

  return (
    <AuthShell product={product} title="Create account">
      <p className={styles.kicker}>{PRODUCT_LABEL[product]}</p>
      <h1 className={styles.heading}>Create your account</h1>
      <p className={styles.description}>
        {product === "growth"
          ? "Start with a workspace for your customers and campaigns."
          : "Create an agency workspace for your team and clients."}
      </p>
      {selectedPlan ? (
        <p className={styles.offer}>
          Selected offer: <strong>{selectedPlan.name}</strong>
          {cadence && hasBillingCadence(selectedPlan)
            ? ` · ${cadence === "annual" ? "Annual" : "Monthly"}`
            : ""}
        </p>
      ) : null}
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          id="sign-up-name"
          label="Display name"
          autoComplete="name"
          value={name}
          onChange={(value) => {
            setName(value);
            setErrors((current) => ({ ...current, name: "" }));
          }}
          error={errors.name}
        />
        <TextField
          id="sign-up-email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            setErrors((current) => ({ ...current, email: "" }));
            setFormError("");
          }}
          error={errors.email}
        />
        <PasswordField
          id="sign-up-password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: "" }));
          }}
          autoComplete="new-password"
          error={errors.password}
          hint="At least 8 characters. Stored only as a local demo fingerprint."
        />
        <PasswordField
          id="sign-up-confirm-password"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setErrors((current) => ({ ...current, confirmPassword: "" }));
          }}
          autoComplete="new-password"
          error={errors.confirmPassword}
        />
        {formError ? (
          <p className={`${styles.alert} ${styles.alertError}`} role="alert">
            {formError}
          </p>
        ) : null}
        <button type="submit" className={styles.primary}>
          Create account
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className={styles.linkRow}>
        Already have an account?{" "}
        <Link className={styles.link} to={loginTo}>
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export function VerifyPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const token = searchParams.get("token");
  const emailParam = searchParams.get("email") ?? store.pendingSignup?.email ?? "";

  const [outcome, setOutcome] = React.useState<{
    status: "idle" | "verifying" | "success" | "error";
    destination?: string;
    error?: string;
  }>({ status: token ? "verifying" : "idle" });
  const attemptedToken = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!token) {
      setOutcome({ status: "idle" });
      return;
    }
    if (attemptedToken.current === token) return;
    attemptedToken.current = token;
    setOutcome({ status: "verifying" });
    const result = store.verifyEmail(token);
    if (result.error) {
      setOutcome({ status: "error", error: result.error });
      return;
    }
    if (result.userId) {
      const pending =
        result.state.pendingSignup?.userId === result.userId
          ? result.state.pendingSignup
          : null;
      let destination = `/${product}/onboarding`;
      if (pending?.inviteId) {
        destination = pending.returnTo ?? `/${product}/invite/${pending.inviteId}`;
      } else if (pending?.returnTo?.includes("/invite")) {
        destination = pending.returnTo;
      } else if (!pending) {
        destination = postAuthDestination(result.state, result.userId, product);
      }
      setOutcome({ status: "success", destination });
    }
  }, [product, store, token]);

  React.useEffect(() => {
    if (outcome.status !== "success" || !outcome.destination) return;
    const timer = window.setTimeout(() => {
      navigate(outcome.destination!, { replace: true });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [navigate, outcome]);

  const [cooldown, setCooldown] = React.useState(0);
  const [resendMessage, setResendMessage] = React.useState("");
  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const normalizedEmail = normalizeEmail(emailParam);
  const account = store.sim.accounts.find(
    (item) => normalizeEmail(item.email) === normalizedEmail,
  );
  const latestChallenge = [...store.sim.challenges]
    .reverse()
    .find(
      (challenge) =>
        challenge.purpose === "verify" &&
        normalizeEmail(challenge.email) === normalizedEmail &&
        challenge.usedAt === null,
    );

  function resend() {
    if (!normalizedEmail) return;
    const result = store.resendVerification(normalizedEmail);
    if (result.error === "invalid_email") {
      setResendMessage("Enter the email you signed up with.");
      return;
    }
    if (result.error === "already_verified") {
      setResendMessage("This email is already verified. Sign in instead.");
      return;
    }
    if (result.challenge) {
      setResendMessage("A new verification link is ready in the local demo inbox.");
      setCooldown(3);
    }
  }

  if (token) {
    const errorText =
      outcome.error === "expired_token"
        ? "This link has expired."
        : outcome.error === "used_token"
          ? "This link has already been used."
          : outcome.error === "already_verified"
            ? "This email has already been verified."
            : "This link isn't valid.";
    const errorDescription =
      outcome.error === "expired_token"
        ? "Request a new verification email to continue."
        : outcome.error === "used_token"
          ? "Sign in instead, or request a new link."
          : outcome.error === "already_verified"
            ? "Sign in to continue to your workspace."
            : "Open the link from the demo inbox again.";

    return (
      <AuthShell product={product} title="Verifying your email">
        {outcome.status === "verifying" ? (
          <>
            <h1 className={styles.heading}>Verifying your email.</h1>
            <p className={styles.description}>This only takes a moment.</p>
            <div className={styles.loadingRow} role="status">
              <Loader2 className={styles.spinner} size={18} aria-hidden="true" />
              Checking your link…
            </div>
          </>
        ) : null}
        {outcome.status === "success" ? (
          <>
            <span className={`${styles.statusIcon} ${styles.statusIconSuccess}`}>
              <CheckCircle2 size={21} aria-hidden="true" />
            </span>
            <h1 className={`${styles.heading} ${styles.successHeading}`}>Email verified.</h1>
            <p className={styles.description}>Taking you to the next step.</p>
            <div className={styles.loadingRow} role="status">
              <CheckCircle2 size={17} aria-hidden="true" />
              You are signed in.
              <Loader2 className={styles.spinner} size={15} aria-hidden="true" />
            </div>
            <Link
              className={styles.primary}
              to={outcome.destination ?? `/${product}/onboarding`}
              replace
            >
              Continue
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </>
        ) : null}
        {outcome.status === "error" ? (
          <>
            <span className={`${styles.statusIcon} ${styles.statusIconError}`}>
              <AlertTriangle size={20} aria-hidden="true" />
            </span>
            <h1 className={`${styles.heading} ${styles.successHeading}`}>{errorText}</h1>
            <p className={styles.description} role="alert">
              {errorDescription}
            </p>
            <div className={styles.inlineActions}>
              <Link
                className={styles.smallButton}
                to={`/${product}/login?email=${encodeURIComponent(normalizedEmail)}`}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Back to sign in
              </Link>
              {outcome.error !== "already_verified" ? (
                <Link
                  className={styles.smallButton}
                  to={`/${product}/signup${normalizedEmail ? `?email=${encodeURIComponent(normalizedEmail)}` : ""}`}
                >
                  Use the signup form again
                </Link>
              ) : null}
            </div>
          </>
        ) : null}
      </AuthShell>
    );
  }

  if (account?.emailVerified) {
    return (
      <AuthShell product={product} title="Verify your email">
        <span className={`${styles.statusIcon} ${styles.statusIconSuccess}`}>
          <CheckCircle2 size={21} aria-hidden="true" />
        </span>
        <h1 className={`${styles.heading} ${styles.successHeading}`}>Email already verified.</h1>
        <p className={styles.description}>
          <strong>{normalizedEmail}</strong> is ready to sign in.
        </p>
        <Link className={styles.primary} to={`/${product}/login?email=${encodeURIComponent(normalizedEmail)}`}>
          Sign in
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Verify your email">
      <p className={styles.kicker}>Check your email</p>
      <h1 className={styles.heading}>Verify your address.</h1>
      <p className={styles.description}>
        We sent a verification link to{" "}
        <strong>{normalizedEmail ? maskEmail(normalizedEmail) : "your email"}</strong>.
      </p>
      <div className={styles.box}>
        <p className={styles.boxTitle}>Local demo inbox</p>
        {latestChallenge ? (
          <>
            <p className={styles.boxText}>
              No real email is sent. Open the local verification link below.
            </p>
            <Link
              className={styles.primary}
              to={`/${product}/verify?token=${encodeURIComponent(latestChallenge.token)}`}
            >
              Open verification link
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </>
        ) : (
          <p className={styles.boxText}>
            No active verification link. Resend below to create one.
          </p>
        )}
      </div>
      {resendMessage ? (
        <p
          className={`${styles.alert} ${styles.alertNotice}`}
          role="status"
          style={{ marginTop: 14 }}
        >
          {resendMessage}
        </p>
      ) : null}
      <button
        type="button"
        className={styles.secondary}
        onClick={resend}
        disabled={cooldown > 0 || !normalizedEmail}
      >
        {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend verification email"}
      </button>
      <div className={styles.inlineActions}>
        <Link className={styles.link} to={`/${product}/signup`}>
          Change email
        </Link>
        <Link className={styles.link} to={`/${product}/login?email=${encodeURIComponent(normalizedEmail)}`}>
          Back to sign in
        </Link>
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage({ product }: { product: ProductId }) {
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const returnTo = searchParams.get("returnTo");
  const [email, setEmail] = React.useState("");
  const [emailError, setEmailError] = React.useState("");
  const [submitted, setSubmitted] = React.useState(false);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValidEmail(email)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    setEmailError("");
    const result = store.requestPasswordReset(email);
    setChallengeToken(result.challenge?.token ?? null);
    setSubmitted(true);
  }

  const loginTo = `/${product}/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`;

  return (
    <AuthShell product={product} title="Forgot password">
      <p className={styles.kicker}>{PRODUCT_LABEL[product]}</p>
      <h1 className={styles.heading}>Reset your password.</h1>
      <p className={styles.description}>
        Enter your email and we will prepare a local demo reset link.
      </p>
      {submitted ? (
        <>
          <p
            className={`${styles.alert} ${styles.alertNotice}`}
            role="status"
            style={{ marginTop: 20 }}
          >
            If an account exists for <strong>{normalizeEmail(email)}</strong>, a reset link is
            ready.
          </p>
          <div className={styles.box}>
            <p className={styles.boxTitle}>Local demo inbox</p>
            {challengeToken ? (
              <>
                <p className={styles.boxText}>
                  No real email is sent. Open the single-use local reset link below.
                </p>
                <Link
                  className={styles.primary}
                  to={`/${product}/reset-password?token=${encodeURIComponent(challengeToken)}`}
                >
                  Open reset link
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </>
            ) : (
              <p className={styles.boxText}>No local demo messages for that address.</p>
            )}
          </div>
          <Link className={styles.primary} to={loginTo}>
            Back to sign in
          </Link>
        </>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField
            id="forgot-email"
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(value) => {
              setEmail(value);
              setEmailError("");
            }}
            error={emailError}
          />
          <button type="submit" className={styles.primary}>
            Send reset link
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </form>
      )}
      <p className={styles.linkRow}>
        Remembered it?{" "}
        <Link className={styles.link} to={loginTo}>
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export function ResetPasswordPage({ product }: { product: ProductId }) {
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const token = searchParams.get("token") ?? "";
  const challenge = store.sim.challenges.find(
    (item) => item.purpose === "reset" && item.token === token,
  );
  const tokenProblem = !challenge
    ? "invalid"
    : challenge.usedAt !== null
      ? "used"
      : challenge.expiresAt <= store.now
        ? "expired"
        : null;

  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState("");
  const [done, setDone] = React.useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const nextErrors: Record<string, string> = {};
    const issue = passwordProblem(password);
    if (issue) nextErrors.password = issue;
    if (!nextErrors.password && password !== confirmPassword) {
      nextErrors.confirmPassword = "Passwords do not match.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const result = store.resetPassword(token, password);
    if (result.error === "weak_password") {
      setErrors({ password: "Use at least 8 characters." });
      return;
    }
    if (result.error) {
      setFormError(
        result.error === "expired_token"
          ? "This reset link has expired."
          : result.error === "used_token"
            ? "This reset link has already been used."
            : "This reset link isn't valid.",
      );
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <AuthShell product={product} title="Password updated">
        <span className={`${styles.statusIcon} ${styles.statusIconSuccess}`}>
          <CheckCircle2 size={21} aria-hidden="true" />
        </span>
        <h1 className={`${styles.heading} ${styles.successHeading}`}>Password updated.</h1>
        <p className={styles.description}>Sign in with your new demo credential.</p>
        <Link className={styles.primary} to={`/${product}/login?reset=1`}>
          Sign in
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </AuthShell>
    );
  }

  if (tokenProblem && !formError) {
    const title =
      tokenProblem === "expired"
        ? "This link has expired."
        : tokenProblem === "used"
          ? "This link has already been used."
          : "This link isn't valid.";
    return (
      <AuthShell product={product} title="Reset password">
        <span className={`${styles.statusIcon} ${styles.statusIconError}`}>
          <AlertTriangle size={20} aria-hidden="true" />
        </span>
        <h1 className={`${styles.heading} ${styles.successHeading}`}>{title}</h1>
        <p className={styles.description}>Request a new demo reset link to continue.</p>
        <Link className={styles.primary} to={`/${product}/forgot-password`}>
          Request new link
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
        <Link className={styles.secondary} to={`/${product}/login`}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Reset password">
      <p className={styles.kicker}>{PRODUCT_LABEL[product]}</p>
      <h1 className={styles.heading}>Choose a new password.</h1>
      <p className={styles.description}>
        Use at least 8 characters. Earlier demo sessions for this account will be signed out.
      </p>
      <form className={styles.form} onSubmit={submit} noValidate>
        <PasswordField
          id="reset-password"
          label="New password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: "" }));
          }}
          autoComplete="new-password"
          error={errors.password}
        />
        <PasswordField
          id="reset-confirm-password"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setErrors((current) => ({ ...current, confirmPassword: "" }));
          }}
          autoComplete="new-password"
          error={errors.confirmPassword}
        />
        {formError ? (
          <p className={`${styles.alert} ${styles.alertError}`} role="alert">
            {formError}
          </p>
        ) : null}
        <button type="submit" className={styles.primary}>
          Update password
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className={styles.linkRow}>
        <Link className={styles.link} to={`/${product}/login`}>
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled. Please try again.",
  identity_unavailable: "Sign-in is temporarily unavailable. Please try again shortly.",
  email_unverified: "Verify your email before continuing.",
  invalid_state: "Your sign-in request expired. Please try again.",
};

export function AuthErrorPage({ product }: { product: ProductId }) {
  const [searchParams] = useSearchParams();
  const code = searchParams.get("code") ?? searchParams.get("error") ?? "";
  const message =
    AUTH_ERROR_MESSAGES[code] ?? "We could not sign you in. Please try again.";

  return (
    <AuthShell product={product} title="Sign-in error">
      <span className={`${styles.statusIcon} ${styles.statusIconError}`}>
        <AlertTriangle size={20} aria-hidden="true" />
      </span>
      <h1 className={`${styles.heading} ${styles.successHeading}`}>Unable to sign in.</h1>
      <p className={styles.description} role="alert">
        {message}
      </p>
      <Link className={styles.primary} to={`/${product}/login`}>
        <ArrowLeft size={17} aria-hidden="true" />
        Try again
      </Link>
      <Link className={styles.secondary} to={`/${product}`}>
        Back to {PRODUCT_LABEL[product]}
      </Link>
    </AuthShell>
  );
}
