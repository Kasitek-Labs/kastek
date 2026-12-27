import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";

import {
  useRealAuth,
  TenantApiError,
  type AgencyContinueResponse,
} from "@/shared/auth/real-auth";
import type { ProductId } from "@/shared/data/types";
import { DEMO_PASSWORD } from "@/shared/simulation/identity";
import { isValidEmail, maskEmail, normalizeEmail, passwordProblem } from "@/shared/simulation/auth";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { postAuthDestination } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  productLoginPath,
  productPathWithReturnTo,
  productReturnTo,
} from "@/shared/auth/return-to";
import { PasswordField, TextField } from "./auth-fields";
import { AuthShell } from "./auth-shell";
import styles from "./auth-pages.module.css";

const PRODUCT_LABEL: Record<ProductId, string> = {
  growth: "Ripple",
  agency: "Vessel",
};

function GrowthRealSignIn({
  product,
  returnTo,
  resetNotice,
  expiredNotice,
  verifyNotice,
}: {
  product: ProductId;
  returnTo: string | null;
  resetNotice: boolean;
  expiredNotice: boolean;
  verifyNotice: boolean;
}) {
  const realAuth = useRealAuth();
  const store = useDemoStore();
  const navigate = useNavigate();
  const safeReturn = productReturnTo(returnTo, product);

  React.useEffect(() => {
    if (realAuth.loading || !store.account || store.session.status !== "signed-in") return;
    navigate(postAuthDestination(store.sim, store.account.id, product, safeReturn), {
      replace: true,
    });
  }, [navigate, product, realAuth.loading, safeReturn, store.account, store.session.status, store.sim]);

  const loginHref = realAuth.growthLoginUrl({ returnTo: safeReturn });
  const signupQuery = safeReturn ? `?returnTo=${encodeURIComponent(safeReturn)}` : "";

  if (realAuth.loading) {
    return (
      <AuthShell product={product} title="Sign in">
        <h1 className={styles.heading}>Checking your session.</h1>
        <div className={styles.loadingRow} role="status">
          <Loader2 className={styles.spinner} size={18} aria-hidden="true" />
          Loading…
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Sign in">
      <h1 className={styles.heading}>Welcome back.</h1>
      <p className={styles.description}>Sign in to your workspace.</p>
      {resetNotice ? (
        <p className={`${styles.alert} ${styles.alertSuccess}`} role="status" style={{ marginTop: 18 }}>
          Password updated. Sign in with your new password.
        </p>
      ) : null}
      {expiredNotice ? (
        <p className={`${styles.alert} ${styles.alertNotice}`} role="status" style={{ marginTop: 18 }}>
          Your session expired. Sign in again to continue.
        </p>
      ) : null}
      {verifyNotice || realAuth.unverified ? (
        <p className={`${styles.alert} ${styles.alertNotice}`} role="alert" style={{ marginTop: 18 }}>
          Verify your email before continuing.
        </p>
      ) : null}
      {realAuth.error ? (
        <p className={`${styles.alert} ${styles.alertError}`} role="alert" style={{ marginTop: 18 }}>
          {realAuth.error}
        </p>
      ) : null}
      <div className={styles.form}>
        <a className={styles.primary} href={loginHref}>
          Continue to sign in
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>
      <p className={styles.linkRow}>
        New to Ripple?{" "}
        <Link className={styles.link} to={`/growth/signup${signupQuery}`}>
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}

function GrowthRealSignUp({
  product,
  selectedPlanName,
  cadence,
  returnTo,
}: {
  product: ProductId;
  selectedPlanName?: string;
  cadence?: "monthly" | "annual";
  returnTo: string | null;
}) {
  const realAuth = useRealAuth();
  const safeReturn =
    productReturnTo(returnTo, product) ??
    (selectedPlanName ? `/${product}/onboarding` : null);
  const signupHref = realAuth.growthLoginUrl({ signup: true, returnTo: safeReturn });
  const loginHref = productLoginPath(product, safeReturn);

  return (
    <AuthShell product={product} title="Create account">
      <h1 className={styles.heading}>Create your account.</h1>
      <p className={styles.description}>Email, Google and passkeys are supported.</p>
      {selectedPlanName ? (
        <p className={styles.offer}>
          Selected offer: <strong>{selectedPlanName}</strong>
          {cadence ? ` · ${cadence === "annual" ? "Annual" : "Monthly"}` : ""}
        </p>
      ) : null}
      <div className={styles.form}>
        <a className={styles.primary} href={signupHref}>
          Continue to create account
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>
      <p className={styles.linkRow}>
        Already have an account?{" "}
        <Link className={styles.link} to={loginHref}>
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

function AgencyRealPartnerSignIn({
  intent,
  error,
  returnTo,
}: {
  intent: "login" | "register";
  error?: string | null;
  returnTo: string | null;
}) {
  const realAuth = useRealAuth();
  const register = intent === "register";
  const safeReturn = productReturnTo(returnTo, "agency");
  const errorRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  function start(google = false) {
    window.location.assign(
      realAuth.agencyPartnerStartUrl({
        intent: register ? "register" : "login",
        provider: google ? "google" : undefined,
        returnTo: safeReturn,
      }),
    );
  }

  const loginParams = new URLSearchParams({ audience: "partner" });
  if (safeReturn) loginParams.set("returnTo", safeReturn);
  const loginHref = `/agency/login?${loginParams.toString()}`;
  const signupHref = safeReturn
    ? `/agency/signup?returnTo=${encodeURIComponent(safeReturn)}`
    : "/agency/signup";

  return (
    <AuthShell product="agency" title={register ? "Create account" : "Sign in"}>
      <h1 className={styles.heading}>
        {register ? "Make it your business." : "Welcome back."}
      </h1>
      <p className={styles.description}>
        {register
          ? "Create your partner account, then set up your first white-label business."
          : "Sign in to manage your businesses, your team and your client portals."}
      </p>
      {error ? (
        <p
          ref={errorRef}
          tabIndex={-1}
          className={`${styles.alert} ${styles.alertError}`}
          role="alert"
          style={{ marginTop: 18 }}
        >
          {error}
        </p>
      ) : null}
      <div className={styles.form}>
        <button type="button" className={styles.primary} onClick={() => start()}>
          {register ? "Continue to create account" : "Continue with email or passkey"}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.secondary}
          style={{ marginTop: 0 }}
          onClick={() => start(true)}
        >
          Continue with Google
        </button>
      </div>
      <p className={styles.linkRow}>
        {register ? "Already have an account? " : "New here? "}
        <Link
          className={styles.link}
          to={register ? loginHref : signupHref}
        >
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
      {register ? (
        <p className={styles.hint} style={{ marginTop: 12 }}>
          Email registration requires verification.
        </p>
      ) : null}
      <p className={styles.hint} style={{ marginTop: 14 }}>
        Partner access uses KasiTek Identity. Your password and passkeys are never stored in this
        workspace.
      </p>
    </AuthShell>
  );
}

function AgencyRealSignIn({
  returnTo,
  resetNotice,
  expiredNotice,
}: {
  returnTo: string | null;
  resetNotice: boolean;
  expiredNotice: boolean;
}) {
  const realAuth = useRealAuth();
  const store = useDemoStore();
  const [stage, setStage] = React.useState<
    "email" | "password" | "setup_link_sent" | "partner_login" | "choose_audience"
  >("email");
  const [email, setEmail] = React.useState("");
  const [audience, setAudience] = React.useState<"tenant" | "client" | "partner" | null>(null);
  const [availableAudiences, setAvailableAudiences] = React.useState<
    Array<"tenant" | "client" | "partner">
  >([]);
  const [password, setPassword] = React.useState("");
  const [emailError, setEmailError] = React.useState("");
  const [passwordError, setPasswordError] = React.useState("");
  const [rootError, setRootError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [choosingAudience, setChoosingAudience] = React.useState(false);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const emailInputRef = React.useRef<HTMLInputElement>(null);
  const passwordInputRef = React.useRef<HTMLInputElement>(null);
  const formErrorRef = React.useRef<HTMLParagraphElement>(null);
  const previousStage = React.useRef(stage);
  const safeReturn = productReturnTo(returnTo, "agency");

  const portalMissing =
    !realAuth.loading &&
    !realAuth.tenantLoading &&
    !realAuth.tenantContext.workspace &&
    !realAuth.tenantContext.branding;

  React.useEffect(() => {
    if (previousStage.current === stage) return;
    previousStage.current = stage;
    if (stage === "password") passwordInputRef.current?.focus();
    else if (stage === "email") emailInputRef.current?.focus();
    else headingRef.current?.focus();
  }, [stage]);

  React.useEffect(() => {
    if (rootError) formErrorRef.current?.focus();
  }, [rootError]);

  if (!realAuth.loading && store.session.status === "signed-in" && store.account) {
    return (
      <Navigate
        to={postAuthDestination(store.sim, store.account.id, "agency", safeReturn)}
        replace
      />
    );
  }

  function resetToEmail() {
    setStage("email");
    setAudience(null);
    setAvailableAudiences([]);
    setPassword("");
    setPasswordError("");
    setRootError("");
  }

  function applyContinueResponse(payload: AgencyContinueResponse) {
    setAudience(payload.audience ?? null);
    setRootError("");
    if (payload.nextStep === "password") {
      setStage("password");
      setPassword("");
      setPasswordError("");
      return;
    }
    if (payload.nextStep === "setup_link_sent") {
      setStage("setup_link_sent");
      return;
    }
    if (payload.nextStep === "partner_login") {
      setStage("partner_login");
      return;
    }
    if (payload.nextStep === "choose_audience") {
      setAvailableAudiences(payload.availableAudiences ?? []);
      setStage("choose_audience");
      return;
    }
    setStage("email");
    setRootError("No access was found for that email in this portal.");
  }

  async function onContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRootError("");
    const normalized = normalizeEmail(email);
    if (!isValidEmail(normalized)) {
      setEmailError("Enter a valid email address.");
      emailInputRef.current?.focus();
      return;
    }
    setEmailError("");
    setSubmitting(true);
    try {
      const payload = await realAuth.agencyContinue({ email: normalized });
      setEmail(normalized);
      applyContinueResponse(payload);
    } catch (error) {
      setRootError(
        error instanceof Error ? error.message : "Unable to continue with that email.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function continueAsAudience(selectedAudience: "tenant" | "client" | "partner") {
    if (selectedAudience === "partner") {
      setAudience("partner");
      setStage("partner_login");
      return;
    }
    setChoosingAudience(true);
    setRootError("");
    try {
      const payload = await realAuth.agencyContinue({
        email: normalizeEmail(email),
        audience: selectedAudience,
      });
      applyContinueResponse(payload);
    } catch (error) {
      setRootError(
        error instanceof Error ? error.message : "Unable to continue with that account.",
      );
      setStage("email");
    } finally {
      setChoosingAudience(false);
    }
  }

  async function onPasswordSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRootError("");
    setPasswordError("");
    if (!password) {
      setPasswordError("Enter your password.");
      passwordInputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await realAuth.agencyLogin(normalizeEmail(email), password);
    } catch (error) {
      if (error instanceof TenantApiError && error.status === 401) {
        setRootError("Email or password is incorrect.");
      } else {
        setRootError(
          error instanceof Error ? error.message : "Unable to sign in with those credentials.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (realAuth.loading || realAuth.tenantLoading) {
    return (
      <AuthShell product="agency" title="Sign in">
        <h1 className={styles.heading}>Preparing your workspace.</h1>
        <p className={styles.description}>Checking this portal and your access.</p>
        <div className={styles.loadingRow} role="status">
          <Loader2 className={styles.spinner} size={18} aria-hidden="true" />
          Loading…
        </div>
      </AuthShell>
    );
  }

  if (portalMissing) {
    return (
      <AuthShell product="agency" title="Sign in">
        <h1 className={styles.heading}>This portal is not available.</h1>
        <p className={styles.description}>
          Check the link and try again, or contact support if you need a new portal setup.
        </p>
        <a className={styles.primary} href="mailto:support@kasitek.co.za" style={{ marginTop: 22 }}>
          Contact support
          <ArrowRight size={17} aria-hidden="true" />
        </a>
      </AuthShell>
    );
  }

  const brandName = realAuth.brandName;
  const title =
    stage === "email"
      ? brandName === "Portal"
        ? "Sign in to your portal."
        : `Sign in to ${brandName}.`
      : stage === "password"
        ? "Enter your password."
        : stage === "partner_login"
          ? "Partner sign in."
          : stage === "choose_audience"
            ? "Choose your account."
            : "Check your inbox.";
  const description =
    stage === "email"
      ? "Use the email connected to this workspace."
      : stage === "password"
        ? "This email already has access. Enter the password to continue."
        : stage === "partner_login"
          ? "This business is connected to your Vessel partner account."
          : stage === "choose_audience"
            ? "This email has more than one account in this business."
            : "We have sent a secure setup link to finish creating your access.";

  return (
    <AuthShell product="agency" title="Sign in">
      <h1 ref={headingRef} tabIndex={-1} className={styles.heading}>{title}</h1>
      <p className={styles.description}>{description}</p>
      {resetNotice ? (
        <p className={`${styles.alert} ${styles.alertSuccess}`} role="status" style={{ marginTop: 18 }}>
          Password updated. Sign in with your new password.
        </p>
      ) : null}
      {expiredNotice ? (
        <p className={`${styles.alert} ${styles.alertNotice}`} role="status" style={{ marginTop: 18 }}>
          Your session expired. Sign in again to continue.
        </p>
      ) : null}

      {stage === "email" ? (
        <form
          className={styles.form}
          onSubmit={(event) => void onContinue(event)}
          aria-busy={submitting || undefined}
          noValidate
        >
          <TextField
            ref={emailInputRef}
            id="agency-login-email"
            label="Email"
            type="email"
            autoComplete="username"
            value={email}
            disabled={submitting}
            onChange={(value) => {
              setEmail(value);
              setEmailError("");
              setRootError("");
            }}
            error={emailError}
          />
          {rootError ? (
            <p
              ref={formErrorRef}
              tabIndex={-1}
              className={`${styles.alert} ${styles.alertError}`}
              role="alert"
            >
              {rootError}
            </p>
          ) : null}
          <button type="submit" className={styles.primary} disabled={submitting}>
            {submitting ? "Checking access..." : "Continue"}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </form>
      ) : null}

      {stage === "password" ? (
        <form
          className={styles.form}
          onSubmit={(event) => void onPasswordSubmit(event)}
          aria-busy={submitting || undefined}
          noValidate
        >
          <div className={styles.box} style={{ marginTop: 0 }}>
            <p className={styles.boxText} style={{ fontWeight: 500 }}>
              {email}
            </p>
            <p className={styles.boxText}>
              {audience === "client" ? "Client portal access" : "Tenant admin access"}
            </p>
          </div>
          <PasswordField
            ref={passwordInputRef}
            id="agency-login-password"
            label="Password"
            value={password}
            disabled={submitting}
            onChange={(value) => {
              setPassword(value);
              setPasswordError("");
              setRootError("");
            }}
            autoComplete="current-password"
            error={passwordError}
          />
          {rootError ? (
            <p
              ref={formErrorRef}
              tabIndex={-1}
              className={`${styles.alert} ${styles.alertError}`}
              role="alert"
            >
              {rootError}
            </p>
          ) : null}
          <div style={{ display: "flex", gap: 10 }}>
            <button
              type="button"
              className={styles.secondary}
              style={{ marginTop: 0, flex: 1 }}
              disabled={submitting}
              onClick={resetToEmail}
            >
              Back
            </button>
            <button
              type="submit"
              className={styles.primary}
              style={{ marginTop: 0, flex: 1 }}
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Sign in"}
            </button>
          </div>
        </form>
      ) : null}

      {stage === "setup_link_sent" ? (
        <div className={styles.form}>
          <div className={styles.box} style={{ marginTop: 0 }}>
            <p className={styles.boxText}>
              We have sent a secure setup link to <strong>{email}</strong>.
            </p>
          </div>
          <button type="button" className={styles.secondary} style={{ marginTop: 0 }} onClick={resetToEmail}>
            Use a different email
          </button>
        </div>
      ) : null}

      {stage === "partner_login" ? (
        <div className={styles.form}>
          <div className={styles.box} style={{ marginTop: 0 }}>
            <p className={styles.boxText}>
              <strong>{email}</strong> signs in through KasiTek Login, not a separate portal password.
            </p>
          </div>
          <a
            className={styles.primary}
            href={realAuth.agencyPartnerStartUrl({
              returnTo:
                safeReturn ??
                (realAuth.tenantContext.workspace?.slug
                  ? `/portal/${realAuth.tenantContext.workspace.slug}`
                  : "/app/businesses"),
            })}
          >
            Continue with KasiTek Login
            <ArrowRight size={17} aria-hidden="true" />
          </a>
          <button type="button" className={styles.secondary} style={{ marginTop: 0 }} onClick={resetToEmail}>
            Use a different email
          </button>
        </div>
      ) : null}

      {stage === "choose_audience" ? (
        <div className={styles.form}>
          {rootError ? (
            <p
              ref={formErrorRef}
              tabIndex={-1}
              className={`${styles.alert} ${styles.alertError}`}
              role="alert"
            >
              {rootError}
            </p>
          ) : null}
          {availableAudiences.map((available) => (
            <button
              key={available}
              type="button"
              className={available === "partner" ? styles.primary : styles.secondary}
              style={available === "partner" ? undefined : { marginTop: 0 }}
              disabled={choosingAudience}
              onClick={() => void continueAsAudience(available)}
            >
              {choosingAudience
                ? "Checking account..."
                : available === "partner"
                  ? "Vessel partner account"
                  : available === "tenant"
                    ? "Vessel team account"
                    : "Client account"}
            </button>
          ))}
          <button
            type="button"
            className={styles.secondary}
            style={{ marginTop: 0 }}
            onClick={resetToEmail}
          >
            Use a different email
          </button>
        </div>
      ) : null}

      <p className={styles.hint} style={{ marginTop: 16 }}>
        Your access is scoped to this portal. Vessel staff sign in through KasiTek Identity.
      </p>
    </AuthShell>
  );
}

export function SignInPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  if (realAuth.mode === "real") {
    const returnTo = searchParams.get("returnTo") ?? searchParams.get("callbackUrl");
    const resetNotice = searchParams.get("reset") === "1";
    const expiredNotice = searchParams.get("expired") === "1";
    const verifyNotice = searchParams.get("verify") === "1";
    if (product === "agency") {
      const audienceParam = searchParams.get("audience");
      const isRootHost =
        !realAuth.tenantLoading &&
        !realAuth.tenantContext.workspace &&
        !realAuth.tenantContext.branding;
      if (audienceParam === "partner" || (audienceParam !== "tenant" && audienceParam !== "client" && isRootHost)) {
        return (
          <AgencyRealPartnerSignIn
            intent="login"
            error={searchParams.get("error")}
            returnTo={returnTo}
          />
        );
      }
      return (
        <AgencyRealSignIn
          returnTo={returnTo}
          resetNotice={resetNotice}
          expiredNotice={expiredNotice}
        />
      );
    }
    return (
      <GrowthRealSignIn
        product={product}
        returnTo={returnTo}
        resetNotice={resetNotice}
        expiredNotice={expiredNotice}
        verifyNotice={verifyNotice}
      />
    );
  }
  return <SimulationSignInPage product={product} />;
}

export function SignUpPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  if (realAuth.mode === "real") {
    if (product === "agency") {
      return (
        <AgencyRealPartnerSignIn
          intent="register"
          error={searchParams.get("error")}
          returnTo={searchParams.get("returnTo")}
        />
      );
    }
    const planId = searchParams.get("plan");
    const cadenceParam = searchParams.get("cadence");
    const selectedPlan = planId ? store.planFor(planId, product) : undefined;
    const cadence =
      cadenceParam === "annual" || cadenceParam === "monthly" ? cadenceParam : undefined;
    return (
      <GrowthRealSignUp
        product={product}
        selectedPlanName={selectedPlan?.name}
        cadence={cadence}
        returnTo={searchParams.get("returnTo")}
      />
    );
  }
  return <SimulationSignUpPage product={product} />;
}

function SimulationSignInPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const rawReturnTo = searchParams.get("returnTo") ?? searchParams.get("callbackUrl");
  const safeReturn = productReturnTo(rawReturnTo, product);
  const resetNotice = searchParams.get("reset") === "1";
  const expiredNotice = searchParams.get("expired") === "1" || store.session.status === "expired";

  const [email, setEmail] = React.useState(searchParams.get("email") ?? "");
  const [password, setPassword] = React.useState("");
  const [emailError, setEmailError] = React.useState("");
  const [passwordError, setPasswordError] = React.useState("");
  const [formError, setFormError] = React.useState("");
  const [needsVerification, setNeedsVerification] = React.useState("");
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const formErrorRef = React.useRef<HTMLParagraphElement>(null);

  const demoAccounts = store.sim.accounts.filter((account) => account.isFixture);

  React.useEffect(() => {
    if (formError) formErrorRef.current?.focus();
  }, [formError]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setNeedsVerification("");
    let valid = true;
    const emailValid = isValidEmail(email);
    if (!emailValid) {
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
    if (!valid) {
      if (!emailValid) emailRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }

    const result = store.signIn(email, password);
    if (result.error === "verification_required") {
      setNeedsVerification(normalizeEmail(email));
      return;
    }
    if (result.error || !result.userId) {
      setFormError("Email or password is incorrect.");
      return;
    }
    const destination = postAuthDestination(result.state, result.userId, product, safeReturn);
    navigate(destination, { replace: true });
  }

  return (
    <AuthShell product={product} title="Sign in">
      <h1 className={styles.heading}>Sign in</h1>
      {resetNotice ? (
        <p className={`${styles.alert} ${styles.alertSuccess}`} role="status" style={{ marginTop: 18 }}>
          Password updated. Sign in with your new password.
        </p>
      ) : null}
      {expiredNotice ? (
        <p className={`${styles.alert} ${styles.alertNotice}`} role="status" style={{ marginTop: 18 }}>
          Your session expired. Sign in again to continue.
        </p>
      ) : null}
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          ref={emailRef}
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
          ref={passwordRef}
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
          <p
            ref={formErrorRef}
            tabIndex={-1}
            className={`${styles.alert} ${styles.alertError}`}
            role="alert"
          >
            {formError}
          </p>
        ) : null}
        {needsVerification ? (
          <p className={`${styles.alert} ${styles.alertNotice}`} role="alert">
            Verify your email before signing in.{" "}
            <Link
              className={styles.link}
              to={productPathWithReturnTo(
                `/${product}/verify?email=${encodeURIComponent(needsVerification)}`,
                product,
                safeReturn,
              )}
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
          to={productPathWithReturnTo(`/${product}/forgot-password`, product, safeReturn)}
        >
          Forgot password
        </Link>
        <Link
          className={styles.link}
          to={productPathWithReturnTo(`/${product}/signup`, product, safeReturn)}
        >
          Create account
        </Link>
      </div>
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

function SimulationSignUpPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const planId = searchParams.get("plan");
  const cadenceParam = searchParams.get("cadence");
  const inviteParam = searchParams.get("invite");
  const returnTo = searchParams.get("returnTo");
  const safeReturn = productReturnTo(returnTo, product);
  const selectedPlan = planId ? store.planFor(planId, product) : undefined;
  const cadence =
    cadenceParam === "annual" || cadenceParam === "monthly" ? cadenceParam : undefined;
  const inviteFromReturn = safeReturn?.match(/\/invite\/([^/?#]+)/)?.[1];
  const inviteId = inviteParam ?? inviteFromReturn;

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState(searchParams.get("email") ?? "");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState("");
  const nameRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmRef = React.useRef<HTMLInputElement>(null);
  const formErrorRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    if (formError) formErrorRef.current?.focus();
  }, [formError]);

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
    const firstInvalid = nextErrors.name
      ? nameRef.current
      : nextErrors.email
        ? emailRef.current
        : nextErrors.password
          ? passwordRef.current
          : nextErrors.confirmPassword
            ? confirmRef.current
            : null;
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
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
      returnTo: safeReturn ?? undefined,
    });
    if (result.error) {
      if (result.error === "email_in_use") {
        setFormError("An account with this email already exists. Sign in instead.");
      } else if (result.error === "weak_password") {
        setErrors((current) => ({ ...current, password: "Use at least 8 characters." }));
        passwordRef.current?.focus();
      } else if (result.error === "invalid_email") {
        setErrors((current) => ({ ...current, email: "Enter a valid email address." }));
        emailRef.current?.focus();
      } else if (result.error === "name_required") {
        setErrors((current) => ({ ...current, name: "Enter your name." }));
        nameRef.current?.focus();
      } else {
        setFormError("Could not create the account. Try again.");
      }
      return;
    }
    navigate(
      productPathWithReturnTo(
        `/${product}/verify?email=${encodeURIComponent(normalized)}`,
        product,
        safeReturn,
      ),
    );
  }

  const loginQuery = new URLSearchParams();
  const loginReturnTo = safeReturn ?? (inviteId ? `/${product}/invite/${inviteId}` : null);
  if (loginReturnTo) loginQuery.set("returnTo", loginReturnTo);
  const loginTo = `/${product}/login${loginQuery.size ? `?${loginQuery.toString()}` : ""}`;

  return (
    <AuthShell product={product} title="Create account">
      <h1 className={styles.heading}>Create your account</h1>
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
          ref={nameRef}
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
          ref={emailRef}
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
          ref={passwordRef}
          id="sign-up-password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: "" }));
          }}
          autoComplete="new-password"
          error={errors.password}
          hint="At least 8 characters."
        />
        <PasswordField
          ref={confirmRef}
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
          <p
            ref={formErrorRef}
            tabIndex={-1}
            className={`${styles.alert} ${styles.alertError}`}
            role="alert"
          >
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

function SimulationVerifyPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const token = searchParams.get("token");
  const emailParam = searchParams.get("email") ?? store.pendingSignup?.email ?? "";
  const safeReturn = productReturnTo(
    searchParams.get("returnTo") ?? store.pendingSignup?.returnTo,
    product,
  );

  const [outcome, setOutcome] = React.useState<{
    status: "idle" | "verifying" | "success" | "error";
    destination?: string;
    error?: string;
  }>({ status: token ? "verifying" : "idle" });
  const attemptedToken = React.useRef<string | null>(null);
  const errorHeadingRef = React.useRef<HTMLHeadingElement>(null);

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
        destination =
          productReturnTo(pending.returnTo, product) ??
          `/${product}/invite/${pending.inviteId}`;
      } else if (pending?.returnTo?.includes("/invite")) {
        destination = productReturnTo(pending.returnTo, product) ?? destination;
      } else if (!pending) {
        destination = postAuthDestination(result.state, result.userId, product);
      }
      setOutcome({ status: "success", destination });
    }
  }, [product, store, token]);

  React.useEffect(() => {
    if (outcome.status === "error") errorHeadingRef.current?.focus();
  }, [outcome]);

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
        challenge.usedAt === null &&
        challenge.expiresAt > store.now,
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
      setResendMessage("New verification link ready.");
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
            <h1
              ref={errorHeadingRef}
              tabIndex={-1}
              className={`${styles.heading} ${styles.successHeading}`}
            >
              {errorText}
            </h1>
            <p className={styles.description} role="alert">
              {errorDescription}
            </p>
            <div className={styles.inlineActions}>
              <Link
                className={styles.smallButton}
                to={productLoginPath(product, safeReturn, {
                  email: normalizedEmail || undefined,
                })}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Back to sign in
              </Link>
              {outcome.error !== "already_verified" ? (
                normalizedEmail ? (
                  <Link
                    className={styles.smallButton}
                    to={productPathWithReturnTo(
                      `/${product}/verify?email=${encodeURIComponent(normalizedEmail)}`,
                      product,
                      safeReturn,
                    )}
                  >
                    Request new link
                  </Link>
                ) : (
                  <Link
                    className={styles.smallButton}
                    to={productPathWithReturnTo(`/${product}/signup`, product, safeReturn)}
                  >
                    Create an account
                  </Link>
                )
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
        <Link
          className={styles.primary}
          to={productLoginPath(product, safeReturn, {
            email: normalizedEmail || undefined,
          })}
        >
          Sign in
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Verify your email">
      <h1 className={styles.heading}>Verify your address.</h1>
      <p className={styles.description}>
        We sent a verification link to{" "}
        <strong>{normalizedEmail ? maskEmail(normalizedEmail) : "your email"}</strong>.
      </p>
      <div className={styles.box}>
        <p className={styles.boxTitle}>Demo inbox</p>
        {latestChallenge ? (
          <>
            <p className={styles.boxText}>
              No real email is sent. Open the local verification link below.
            </p>
            <Link
              className={styles.primary}
              to={productPathWithReturnTo(
                `/${product}/verify?token=${encodeURIComponent(latestChallenge.token)}`,
                product,
                safeReturn,
              )}
            >
              Open verification link
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </>
        ) : (
          <p className={styles.boxText}>
            Request a new verification link.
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
        <Link
          className={styles.link}
          to={productPathWithReturnTo(`/${product}/signup`, product, safeReturn)}
        >
          Change email
        </Link>
        <Link
          className={styles.link}
          to={productLoginPath(product, safeReturn, {
            email: normalizedEmail || undefined,
          })}
        >
          Back to sign in
        </Link>
      </div>
    </AuthShell>
  );
}

function SimulationForgotPasswordPage({ product }: { product: ProductId }) {
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const safeReturn = productReturnTo(searchParams.get("returnTo"), product);
  const [email, setEmail] = React.useState("");
  const [emailError, setEmailError] = React.useState("");
  const [submitted, setSubmitted] = React.useState(false);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValidEmail(email)) {
      setEmailError("Enter a valid email address.");
      emailRef.current?.focus();
      return;
    }
    setEmailError("");
    const result = store.requestPasswordReset(email);
    setChallengeToken(result.challenge?.token ?? null);
    setSubmitted(true);
  }

  const loginTo = productLoginPath(product, safeReturn);

  return (
    <AuthShell product={product} title="Forgot password">
      <h1 className={styles.heading}>Reset your password.</h1>
      <p className={styles.description}>Use the email on your account.</p>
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
            <p className={styles.boxTitle}>Demo inbox</p>
            {challengeToken ? (
              <>
                <p className={styles.boxText}>
                  No real email is sent. Open the single-use local reset link below.
                </p>
                <Link
                  className={styles.primary}
                  to={productPathWithReturnTo(
                    `/${product}/reset-password?token=${encodeURIComponent(challengeToken)}`,
                    product,
                    safeReturn,
                  )}
                >
                  Open reset link
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </>
            ) : (
              <p className={styles.boxText}>No messages for this address.</p>
            )}
          </div>
          <Link className={styles.primary} to={loginTo}>
            Back to sign in
          </Link>
        </>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField
            ref={emailRef}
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
      {!submitted ? (
        <p className={styles.linkRow}>
          <Link className={styles.link} to={loginTo}>
            Back to sign in
          </Link>
        </p>
      ) : null}
    </AuthShell>
  );
}

function SimulationResetPasswordPage({ product }: { product: ProductId }) {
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

  const safeReturn = productReturnTo(searchParams.get("returnTo"), product);
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState("");
  const [done, setDone] = React.useState(false);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmRef = React.useRef<HTMLInputElement>(null);
  const formErrorRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    if (formError) formErrorRef.current?.focus();
  }, [formError]);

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
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }
    if (nextErrors.confirmPassword) {
      confirmRef.current?.focus();
      return;
    }
    if (Object.keys(nextErrors).length > 0) return;
    const result = store.resetPassword(token, password);
    if (result.error === "weak_password") {
      setErrors({ password: "Use at least 8 characters." });
      passwordRef.current?.focus();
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
        <p className={styles.description}>Sign in with your new password.</p>
        <Link className={styles.primary} to={productLoginPath(product, safeReturn, { reset: "1" })}>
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
        <Link
          className={styles.primary}
          to={productPathWithReturnTo(`/${product}/forgot-password`, product, safeReturn)}
        >
          Request new link
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
        <Link className={styles.secondary} to={productLoginPath(product, safeReturn)}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Reset password">
      <h1 className={styles.heading}>Choose a new password.</h1>
      <p className={styles.description}>
        Use at least 8 characters. Earlier demo sessions for this account will be signed out.
      </p>
      <form className={styles.form} onSubmit={submit} noValidate>
        <PasswordField
          ref={passwordRef}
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
          ref={confirmRef}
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
          <p
            ref={formErrorRef}
            tabIndex={-1}
            className={`${styles.alert} ${styles.alertError}`}
            role="alert"
          >
            {formError}
          </p>
        ) : null}
        <button type="submit" className={styles.primary}>
          Update password
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className={styles.linkRow}>
        <Link className={styles.link} to={productLoginPath(product, safeReturn)}>
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export function VerifyPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  if (realAuth.mode === "real") {
    const params = new URLSearchParams();
    const returnTo = productReturnTo(searchParams.get("returnTo"), product);
    if (returnTo) params.set("returnTo", returnTo);
    const email = searchParams.get("email");
    if (email) params.set("email", email);
    const search = params.toString();
    return <Navigate to={`/${product}/login${search ? `?${search}` : ""}`} replace />;
  }
  return <SimulationVerifyPage product={product} />;
}

export function ForgotPasswordPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  if (realAuth.mode === "real") {
    const returnTo = productReturnTo(searchParams.get("returnTo"), product);
    return (
      <Navigate
        to={productLoginPath(product, returnTo)}
        replace
      />
    );
  }
  return <SimulationForgotPasswordPage product={product} />;
}

export function ResetPasswordPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  if (realAuth.mode === "real") {
    const returnTo = productReturnTo(searchParams.get("returnTo"), product);
    return (
      <Navigate
        to={productLoginPath(product, returnTo)}
        replace
      />
    );
  }
  return <SimulationResetPasswordPage product={product} />;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled. Please try again.",
  identity_unavailable: "Sign-in is temporarily unavailable. Please try again shortly.",
  email_unverified: "Verify your email before continuing.",
  invalid_state: "Your sign-in request expired. Please try again.",
  LOGIN_CANCELLED: "Sign-in was cancelled. Please try again.",
  LOGIN_FAILED: "We could not sign you in. Please try again.",
  IDENTITY_UNAVAILABLE: "Sign-in is temporarily unavailable. Please try again shortly.",
};

export function AuthErrorPage({ product }: { product: ProductId }) {
  const [searchParams] = useSearchParams();
  const code = searchParams.get("code") ?? searchParams.get("error") ?? "";
  const rawReturnTo =
    searchParams.get("returnTo") ?? searchParams.get("callbackUrl");
  const safeReturn = productReturnTo(rawReturnTo, product);
  const message =
    AUTH_ERROR_MESSAGES[code] ?? "We could not sign you in. Please try again.";
  const errorRef = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    errorRef.current?.focus();
  }, []);

  return (
    <AuthShell product={product} title="Sign-in error">
      <span className={`${styles.statusIcon} ${styles.statusIconError}`}>
        <AlertTriangle size={20} aria-hidden="true" />
      </span>
      <h1 className={`${styles.heading} ${styles.successHeading}`}>Unable to sign in.</h1>
      <p ref={errorRef} tabIndex={-1} className={styles.description} role="alert">
        {message}
      </p>
      <Link className={styles.primary} to={productLoginPath(product, safeReturn)}>
        <ArrowLeft size={17} aria-hidden="true" />
        Try again
      </Link>
      <Link className={styles.secondary} to={`/${product}`}>
        Back to {PRODUCT_LABEL[product]}
      </Link>
    </AuthShell>
  );
}
