import * as React from "react";
import { ArrowLeft, ArrowRight, Building2, UserRound } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";

import { useRealAuth } from "@/shared/auth/real-auth";
import { productLoginPath, productReturnTo } from "@/shared/auth/return-to";
import type { ProductId } from "@/shared/data/types";
import { DesignPilotBoundary } from "@/shared/design/pilot-boundary";
import { useDashboardHostOptions } from "@/shared/host-options";
import { isValidEmail, normalizeEmail } from "@/shared/simulation/auth";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import { usePageTitle } from "@/shared/lib/use-page-title";
import styles from "./onboarding-page.module.css";

const PRODUCT_LABEL: Record<ProductId, string> = { growth: "Ripple", agency: "Vessel" };

type InviteDraft = { email: string; role: "admin" | "member" };

type Draft = {
  step: string;
  displayName: string;
  organizationName: string;
  createdWorkspaceId: string;
  industry: string;
  logo: string;
  personalInvites: InviteDraft[];
  orgInvites: InviteDraft[];
  agencyName: string;
  agencyIndustry: string;
  agencyLogo: string;
  agencyInvites: InviteDraft[];
  clientName: string;
  clientContactName: string;
  clientContactEmail: string;
  approvalWorkflow: boolean;
};

function draftKey(product: ProductId, userId: string) {
  return `kasitek:sim-draft:onboarding:${product}:${userId}`;
}

function loadDraft(key: string): Partial<Draft> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Draft> | null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveDraft(key: string, draft: Draft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft stays in memory if storage is unavailable.
  }
}

function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

type FieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
  disabled?: boolean;
};

const Field = React.forwardRef<HTMLInputElement, FieldProps>(function Field(
  {
    id,
    label,
    value,
    onChange,
    type = "text",
    autoComplete,
    placeholder,
    error,
    hint,
    disabled,
  },
  ref,
) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        name={id}
        className={styles.input}
        type={type}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        disabled={disabled}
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
});

function OnboardingLoading({ product }: { product: ProductId }) {
  const hostOptions = useDashboardHostOptions();
  const homeHref =
    product === "growth"
      ? (hostOptions.growthEntryRedirect ?? "/growth")
      : hostOptions.landingAtRoot
        ? "/"
        : "/agency";
  return (
    <div className={`${styles.page} kt-public-theme`}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to={homeHref} className={styles.brand} aria-label={`${PRODUCT_LABEL[product]} home`}>
            <img
              src={`/${product === "growth" ? "ripple" : "vessel"}/svg/${product === "growth" ? "ripple" : "vessel"}-horizontal-on-light.svg`}
              alt={PRODUCT_LABEL[product]}
            />
          </Link>
          <Link to={homeHref} className={styles.topLink}>
            Back to {PRODUCT_LABEL[product]}
          </Link>
        </header>
        <main className={styles.main}>
          <section className={styles.card} role="status" aria-live="polite">
            <h1 className={styles.heading}>Loading your workspace.</h1>
          </section>
        </main>
      </div>
    </div>
  );
}

function RealGrowthOnboarding() {
  const realAuth = useRealAuth();
  const hostOptions = useDashboardHostOptions();
  const homeHref = hostOptions.growthEntryRedirect ?? "/growth";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNew = searchParams.get("new") === "1";
  const [organizationName, setOrganizationName] = React.useState("");
  const [logo, setLogo] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const organizationNameRef = React.useRef<HTMLInputElement>(null);
  const noticeRef = React.useRef<HTMLParagraphElement>(null);
  usePageTitle("Set up Ripple | Ripple");

  React.useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  if (realAuth.loading) {
    return <OnboardingLoading product="growth" />;
  }

  if (!realAuth.user) {
    return (
      <Navigate
        to={productLoginPath("growth", "/growth/onboarding")}
        replace
      />
    );
  }

  if (realAuth.workspaces.length > 0 && !isNew) {
    return <Navigate to="/growth/campaigns" replace />;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const name = organizationName.trim();
    if (!name) {
      setErrors({ organizationName: "Enter an organization name." });
      organizationNameRef.current?.focus();
      return;
    }
    setErrors({});
    setNotice("");
    setSubmitting(true);
    try {
      await realAuth.growthCreateOrg({ name, logo: logo.trim() || null });
      navigate("/growth/campaigns", { replace: true });
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not create the organization. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`${styles.page} kt-public-theme`}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to={homeHref} className={styles.brand} aria-label="Ripple home">
            <img src="/ripple/svg/ripple-horizontal-on-light.svg" alt="Ripple" />
          </Link>
          <Link to={homeHref} className={styles.topLink}>
            Back to Ripple
          </Link>
        </header>
        <main className={styles.main}>
          <section className={styles.card}>
            <h1 className={styles.heading}>Set up your organization.</h1>
            <form className={styles.form} onSubmit={submit} noValidate>
              <Field
                ref={organizationNameRef}
                id="org-name"
                label="Organization name"
                value={organizationName}
                autoComplete="organization"
                disabled={submitting}
                error={errors.organizationName}
                onChange={(value) => {
                  setOrganizationName(value);
                  setErrors({});
                  setNotice("");
                }}
              />
              <Field
                id="org-logo"
                label="Logo URL (optional)"
                value={logo}
                autoComplete="url"
                placeholder="https://…"
                disabled={submitting}
                onChange={(value) => setLogo(value)}
              />
              {notice ? (
                <p
                  ref={noticeRef}
                  tabIndex={-1}
                  className={`${styles.alert} ${styles.alertError}`}
                  role="alert"
                >
                  {notice}
                </p>
              ) : null}
              <div className={styles.actions}>
                <Link className={styles.secondary} to={homeHref}>
                  Cancel
                </Link>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={submitting}
                  aria-busy={submitting || undefined}
                >
                  {submitting ? "Creating organization..." : "Create organization"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </form>
            <p className={styles.linkRow}>
              <Link className={styles.link} to="/growth/invite">
                Have an invitation?
              </Link>
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}

function AgencyRealOnboarding() {
  const realAuth = useRealAuth();
  const hostOptions = useDashboardHostOptions();
  const homeHref = hostOptions.landingAtRoot ? "/" : "/agency";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNew = searchParams.get("new") === "1";
  const [businessName, setBusinessName] = React.useState("");
  const [reportingTimezone, setReportingTimezone] = React.useState("Africa/Johannesburg");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const noticeRef = React.useRef<HTMLParagraphElement>(null);
  usePageTitle("Set up Vessel | Vessel");

  React.useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  if (realAuth.loading) {
    return <OnboardingLoading product="agency" />;
  }
  if (!realAuth.user) {
    return <Navigate to={productLoginPath("agency", "/agency/onboarding")} replace />;
  }
  if (realAuth.workspaces.length > 0 && !isNew) {
    return <Navigate to="/agency/overview" replace />;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const name = businessName.trim();
    if (name.length < 2) {
      setErrors({ businessName: "Enter a business name (at least 2 characters)." });
      nameRef.current?.focus();
      return;
    }
    setErrors({});
    setNotice("");
    setSubmitting(true);
    try {
      await realAuth.agencyCreateBusiness({
        name,
        reportingTimezone: reportingTimezone.trim() || "Africa/Johannesburg",
      });
      navigate("/agency/overview", { replace: true });
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not create the business. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`${styles.page} kt-public-theme`}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to={homeHref} className={styles.brand} aria-label="Vessel home">
            <img src="/vessel/svg/vessel-horizontal-on-light.svg" alt="Vessel" />
          </Link>
          <Link to={homeHref} className={styles.topLink}>
            Back to Vessel
          </Link>
        </header>
        <main className={styles.main}>
          <section className={styles.card}>
            <h1 className={styles.heading}>Set up your agency business.</h1>
            <form className={styles.form} onSubmit={submit} noValidate>
              <Field
                ref={nameRef}
                id="agency-business-name"
                label="Business name"
                value={businessName}
                autoComplete="organization"
                disabled={submitting}
                error={errors.businessName}
                onChange={(value) => {
                  setBusinessName(value);
                  setErrors({});
                  setNotice("");
                }}
              />
              <Field
                id="agency-timezone"
                label="Reporting timezone"
                value={reportingTimezone}
                placeholder="Africa/Johannesburg"
                disabled={submitting}
                onChange={(value) => setReportingTimezone(value)}
              />
              {notice ? (
                <p
                  ref={noticeRef}
                  tabIndex={-1}
                  className={`${styles.alert} ${styles.alertError}`}
                  role="alert"
                >
                  {notice}
                </p>
              ) : null}
              <div className={styles.actions}>
                <Link className={styles.secondary} to={homeHref}>
                  Cancel
                </Link>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={submitting}
                  aria-busy={submitting || undefined}
                >
                  {submitting ? "Creating business..." : "Create business"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </form>
          </section>
        </main>
      </div>
    </div>
  );
}

export function OnboardingPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  return (
    <DesignPilotBoundary product={product} variant="public">
      {realAuth.mode === "real" ? (
        product === "growth" ? <RealGrowthOnboarding /> : <AgencyRealOnboarding />
      ) : (
        <SimulationOnboardingPage product={product} />
      )}
    </DesignPilotBoundary>
  );
}

function SimulationOnboardingPage({ product }: { product: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNew = searchParams.get("new") === "1";
  usePageTitle(`Set up ${PRODUCT_LABEL[product]} | ${PRODUCT_LABEL[product]}`);

  const account = store.account;
  const key = account ? draftKey(product, account.id) : null;
  const loadedDraft = key ? loadDraft(key) : null;

  const [draft, setDraft] = React.useState<Draft>(() => ({
    step: product === "growth" ? "choice" : "agency",
    displayName: account?.name ?? "",
    organizationName: "",
    createdWorkspaceId: "",
    industry: "",
    logo: "",
    personalInvites: [{ email: "", role: "member" }],
    orgInvites: [{ email: "", role: "member" }],
    agencyName: "",
    agencyIndustry: "",
    agencyLogo: "",
    agencyInvites: [{ email: "", role: "member" }],
    clientName: "",
    clientContactName: "",
    clientContactEmail: "",
    approvalWorkflow: true,
    ...(loadedDraft ?? {}),
  }));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState("");
  const finishedRef = React.useRef(false);
  const submittingRef = React.useRef(false);
  const displayNameRef = React.useRef<HTMLInputElement>(null);
  const organizationNameRef = React.useRef<HTMLInputElement>(null);
  const agencyNameRef = React.useRef<HTMLInputElement>(null);
  const clientNameRef = React.useRef<HTMLInputElement>(null);
  const clientContactEmailRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!key || finishedRef.current) return;
    saveDraft(key, draft);
  }, [draft, key]);

  React.useEffect(() => {
    if (notice) document.getElementById("onboarding-notice")?.focus();
  }, [notice]);

  if (store.session.status !== "signed-in" || !account) {
    return (
      <Navigate
        to={productLoginPath(product, `/${product}/onboarding`)}
        replace
      />
    );
  }

  const pendingSignup =
    store.pendingSignup?.product === product && store.pendingSignup.userId === account.id
      ? store.pendingSignup
      : null;
  const pendingPlan = pendingSignup?.planId ? store.planFor(pendingSignup.planId, product) : undefined;
  const pendingInvitations = store.sim.invitations.filter(
    (invitation) =>
      invitation.product === product &&
      normalizeEmail(invitation.email) === normalizeEmail(account.email) &&
      effectiveInvitationStatus(invitation, store.now) === "pending",
  );
  const existingPersonal = store.sim.workspaces.find(
    (workspace) =>
      workspace.product === "growth" &&
      workspace.kind === "personal" &&
      workspace.ownerId === account.id,
  );

  function update(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    setNotice("");
  }

  function finishDestination(): string {
    const home = product === "growth" ? "/growth/campaigns" : "/agency/overview";
    const candidate = productReturnTo(pendingSignup?.returnTo, product);
    const safeReturn =
      candidate &&
      !candidate.includes("/invite") &&
      !candidate.includes("/onboarding")
        ? candidate
        : null;
    if (pendingPlan && hasBillingCadence(pendingPlan) && pendingSignup) {
      const cadence = pendingSignup.cadence ?? "monthly";
      const returnQuery = safeReturn ? `&returnTo=${encodeURIComponent(safeReturn)}` : "";
      return `/${product}/checkout?plan=${encodeURIComponent(pendingPlan.id)}&cadence=${encodeURIComponent(cadence)}${returnQuery}`;
    }
    if (safeReturn) return safeReturn;
    return home;
  }

  function completeAndGo() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    submittingRef.current = true;
    if (key) clearDraft(key);
    const destination = finishDestination();
    store.clearPendingSignup();
    navigate(destination, { replace: true });
  }

  // -------------------------------------------------------------------------
  // Growth onboarding
  // -------------------------------------------------------------------------

  function submitPersonal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const name = draft.displayName.trim();
    if (!name) {
      setErrors({ displayName: "Enter your display name." });
      displayNameRef.current?.focus();
      return;
    }
    submittingRef.current = true;
    const result = store.createPersonalWorkspace({ name });
    if (result.error === "personal_exists") {
      completeAndGo();
      return;
    }
    if (result.error) {
      submittingRef.current = false;
      setNotice("Could not create the workspace. Try again.");
      return;
    }
    completeAndGo();
  }

  function submitOrganization(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const name = draft.organizationName.trim();
    if (!name) {
      setErrors({ organizationName: "Enter an organization name." });
      organizationNameRef.current?.focus();
      return;
    }
    const invites = draft.orgInvites
      .map((invite) => ({ ...invite, email: normalizeEmail(invite.email) }))
      .filter((invite) => invite.email.length > 0);
    const invalid = invites.find((invite) => !isValidEmail(invite.email));
    if (invalid) {
      setErrors({ orgInvites: `Check the invitation email ${invalid.email}.` });
      const invalidIndex = draft.orgInvites.findIndex(
        (invite) => normalizeEmail(invite.email) === invalid.email,
      );
      if (invalidIndex >= 0) {
        document.getElementById(`org-invite-email-${invalidIndex}`)?.focus();
      }
      return;
    }
    submittingRef.current = true;
    const existingCreated = draft.createdWorkspaceId
      ? store.sim.workspaces.find(
          (workspace) =>
            workspace.id === draft.createdWorkspaceId &&
            workspace.product === "growth" &&
            workspace.kind === "organization",
        )
      : undefined;
    const created =
      existingCreated ??
      store.createOrganizationWorkspace({
        product: "growth",
        name,
        industry: draft.industry.trim() || undefined,
        logo: draft.logo.trim() || null,
      }).workspace;
    if (!created) {
      submittingRef.current = false;
      setNotice("Could not create the workspace. Try again.");
      return;
    }
    const workspaceId = created.id;
    if (!existingCreated) {
      setDraft((current) => ({ ...current, createdWorkspaceId: workspaceId }));
    }
    const plan = store.planFor("starter", "growth");
    const seatLimit = plan?.seats ?? 2;
    const canInvite = invites.length <= seatLimit - 1;
    if (invites.length > 0 && canInvite) {
      let inviteProblem = "";
      for (const invite of invites) {
        const inviteResult = store.inviteMember(workspaceId, invite);
        if (inviteResult.error === "limit_reached") {
          inviteProblem = "The free plan cannot accommodate all invitations.";
          break;
        }
        if (inviteResult.error && inviteResult.error !== "duplicate_invite") {
          inviteProblem = "Some invitations could not be created.";
        }
      }
      if (inviteProblem) {
        submittingRef.current = false;
        setNotice(`${inviteProblem} Invitation drafts are saved.`);
        return;
      }
    }
    if (invites.length > 0 && !canInvite) {
      submittingRef.current = false;
      setNotice(
        `${plan?.name ?? "Starter"} includes ${seatLimit} seats including you. Invitations saved as drafts.`,
      );
      return;
    }
    completeAndGo();
  }

  function growthContent() {
    if (draft.step === "personal") {
      return (
        <>
          <h1 className={styles.heading}>Set up your personal workspace.</h1>
          <p className={styles.description}>
            You can switch to an organization later.
          </p>
          <form className={styles.form} onSubmit={submitPersonal} noValidate>
            <Field
              ref={displayNameRef}
              id="personal-display-name"
              label="Display name"
              value={draft.displayName}
              autoComplete="name"
              error={errors.displayName}
              onChange={(value) => update({ displayName: value })}
            />
            <p className={styles.hint}>
              Workspace name: <strong>{draft.displayName.trim() || "Your workspace"}</strong>
            </p>
            {notice ? (
              <p
                id="onboarding-notice"
                tabIndex={-1}
                className={`${styles.alert} ${styles.alertError}`}
                role="alert"
              >
                {notice}
              </p>
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => update({ step: "choice" })}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back
              </button>
              <button type="submit" className={styles.primary}>
                Create personal workspace
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </>
      );
    }

    if (draft.step === "organization") {
      return (
        <>
          <h1 className={styles.heading}>Set up your organization.</h1>
          <form className={styles.form} onSubmit={submitOrganization} noValidate>
            <div className={styles.fieldsGrid}>
              <Field
                ref={organizationNameRef}
                id="org-name"
                label="Organization name"
                value={draft.organizationName}
                autoComplete="organization"
                error={errors.organizationName}
                onChange={(value) => update({ organizationName: value })}
              />
              <Field
                id="org-industry"
                label="Industry (optional)"
                value={draft.industry}
                onChange={(value) => update({ industry: value })}
              />
            </div>
            <Field
              id="org-logo"
              label="Logo URL (optional)"
              value={draft.logo}
              autoComplete="url"
              placeholder="https://…"
              onChange={(value) => update({ logo: value })}
            />
            <div className={styles.section}>
              <p className={styles.sectionTitle}>Teammates (optional)</p>
              <p className={styles.sectionHint}>
                Starter includes one teammate. Demo invitations stay in this browser.
              </p>
              {draft.orgInvites.map((invite, index) => (
                <div className={styles.inviteRow} key={index}>
                  <input
                    id={`org-invite-email-${index}`}
                    className={styles.input}
                    type="email"
                    autoComplete="email"
                    aria-label={`Teammate ${index + 1} email`}
                    placeholder="colleague@example.com"
                    value={invite.email}
                    onChange={(event) => {
                      const orgInvites = draft.orgInvites.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, email: event.target.value } : item,
                      );
                      update({ orgInvites });
                    }}
                  />
                  <select
                    className={styles.select}
                    aria-label={`Teammate ${index + 1} role`}
                    value={invite.role}
                    onChange={(event) => {
                      const orgInvites = draft.orgInvites.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, role: event.target.value as InviteDraft["role"] }
                          : item,
                      );
                      update({ orgInvites });
                    }}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="button"
                    className={styles.inviteRemove}
                    onClick={() =>
                      update({ orgInvites: draft.orgInvites.filter((_, itemIndex) => itemIndex !== index) })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={styles.textButton}
                style={{ marginTop: 10 }}
                onClick={() =>
                  update({ orgInvites: [...draft.orgInvites, { email: "", role: "member" }] })
                }
              >
                Add teammate
              </button>
              {errors.orgInvites ? (
                <p className={styles.fieldError} role="alert">
                  {errors.orgInvites}
                </p>
              ) : null}
            </div>
            {notice ? (
              <div
                id="onboarding-notice"
                tabIndex={-1}
                className={`${styles.alert} ${styles.alertNotice}`}
                role="alert"
              >
                <p style={{ margin: 0 }}>{notice}</p>
                <div className={styles.actionsEnd} style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => navigate("/growth/upgrade")}
                  >
                    Review plans
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      update({ orgInvites: [] });
                      completeAndGo();
                    }}
                  >
                    Skip invitations
                  </button>
                </div>
              </div>
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => update({ step: "choice" })}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back
              </button>
              <button type="submit" className={styles.primary}>
                Create organization
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </>
      );
    }

    return (
      <>
        <h1 className={styles.heading}>How will you use Ripple?</h1>
        {pendingPlan ? (
          <p className={styles.offer}>
            Selected offer: <strong>{pendingPlan.name}</strong>
            {pendingSignup?.cadence && hasBillingCadence(pendingPlan)
              ? ` · ${pendingSignup.cadence === "annual" ? "Annual" : "Monthly"}`
              : ""}
          </p>
        ) : null}
        {pendingInvitations.length > 0 ? (
          <div className={styles.inviteList}>
            {pendingInvitations.map((invitation) => {
              const workspace = store.sim.workspaces.find(
                (item) => item.id === invitation.workspaceId,
              );
              return (
                <div className={styles.inviteCard} key={invitation.id}>
                  <div>
                    <strong>{workspace?.name ?? "Workspace"}</strong>
                    <span>Invited by {invitation.invitedByName}</span>
                  </div>
                  <Link
                    className={styles.link}
                    to={`/${product}/invite/${encodeURIComponent(invitation.id)}`}
                  >
                    Review invitation
                  </Link>
                </div>
              );
            })}
          </div>
        ) : null}
        <div className={styles.choiceGrid}>
          <button
            type="button"
            className={styles.choice}
            aria-labelledby="personal-label"
            aria-describedby="personal-detail"
            onClick={() => {
              if (!existingPersonal) return update({ step: "personal" });
              store.setActiveWorkspace(existingPersonal.id);
              navigate("/growth/campaigns");
            }}
          >
            <UserRound size={21} aria-hidden="true" />
            <strong id="personal-label">{existingPersonal ? "Open personal workspace" : "For myself"}</strong>
            <span id="personal-detail">{existingPersonal ? existingPersonal.name : "Only you have access."}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.choice}
            aria-labelledby="organization-label"
            aria-describedby="organization-detail"
            onClick={() => update({ step: "organization" })}
          >
            <Building2 size={21} aria-hidden="true" />
            <strong id="organization-label">For an organization</strong>
            <span id="organization-detail">Invite teammates and manage access.</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.linkRow}>
          <Link className={styles.link} to="/growth/invite">
            Join with an invitation
          </Link>
          {isNew && <Link className={styles.link} to="/growth/campaigns">Cancel</Link>}
        </div>
      </>
    );
  }

  // -------------------------------------------------------------------------
  // Agency onboarding
  // -------------------------------------------------------------------------

  function submitAgencyDetails(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.agencyName.trim()) {
      setErrors({ agencyName: "Enter your agency name." });
      agencyNameRef.current?.focus();
      return;
    }
    update({ step: "team" });
  }

  function createAgency(includeClient: boolean) {
    if (submittingRef.current) return;
    const name = draft.agencyName.trim();
    if (!name) {
      setErrors({ agencyName: "Enter your agency name." });
      setDraft((current) => ({ ...current, step: "agency" }));
      return;
    }
    const invites = draft.agencyInvites
      .map((invite) => ({ ...invite, email: normalizeEmail(invite.email) }))
      .filter((invite) => invite.email.length > 0);
    const invalidInvite = invites.find((invite) => !isValidEmail(invite.email));
    if (invalidInvite) {
      setErrors({ agencyInvites: `Check the invitation email ${invalidInvite.email}.` });
      setDraft((current) => ({ ...current, step: "team" }));
      return;
    }
    const clientName = draft.clientName.trim();
    if (includeClient && !clientName) {
      setErrors({ clientName: "Enter a client name, or skip the first client." });
      clientNameRef.current?.focus();
      return;
    }
    if (draft.clientContactEmail.trim() && !isValidEmail(draft.clientContactEmail)) {
      setErrors({ clientContactEmail: "Enter a valid client contact email." });
      clientContactEmailRef.current?.focus();
      return;
    }
    submittingRef.current = true;
    const result = store.createOrganizationWorkspace({
      product: "agency",
      name,
      industry: draft.agencyIndustry.trim() || undefined,
      logo: draft.agencyLogo.trim() || null,
    });
    if (!result.workspace) {
      submittingRef.current = false;
      setNotice("Could not create the agency workspace. Try again.");
      return;
    }
    const workspaceId = result.workspace.id;
    for (const invite of invites) {
      store.inviteMember(workspaceId, invite);
    }
    if (includeClient) {
      store.addAgencyClient(workspaceId, {
        name: clientName,
        contactName: draft.clientContactName.trim() || undefined,
        contactEmail: draft.clientContactEmail.trim() || undefined,
        approvalWorkflow: draft.approvalWorkflow,
        status: "onboarding",
      });
    }
    completeAndGo();
  }

  function agencyContent() {
    if (draft.step === "team") {
      return (
        <>
          <h1 className={styles.heading}>Invite your team.</h1>
          <div className={styles.form}>
            <div className={styles.section} style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
              {draft.agencyInvites.map((invite, index) => (
                <div className={styles.inviteRow} key={index}>
                  <input
                    id={`agency-invite-email-${index}`}
                    className={styles.input}
                    type="email"
                    autoComplete="email"
                    aria-label={`Teammate ${index + 1} email`}
                    placeholder="colleague@example.com"
                    value={invite.email}
                    onChange={(event) => {
                      const agencyInvites = draft.agencyInvites.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, email: event.target.value } : item,
                      );
                      update({ agencyInvites });
                    }}
                  />
                  <select
                    className={styles.select}
                    aria-label={`Teammate ${index + 1} role`}
                    value={invite.role}
                    onChange={(event) => {
                      const agencyInvites = draft.agencyInvites.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, role: event.target.value as InviteDraft["role"] }
                          : item,
                      );
                      update({ agencyInvites });
                    }}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="button"
                    className={styles.inviteRemove}
                    onClick={() =>
                      update({
                        agencyInvites: draft.agencyInvites.filter((_, itemIndex) => itemIndex !== index),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={styles.textButton}
                style={{ marginTop: 10 }}
                onClick={() =>
                  update({
                    agencyInvites: [...draft.agencyInvites, { email: "", role: "member" }],
                  })
                }
              >
                Add teammate
              </button>
              {errors.agencyInvites ? (
                <p className={styles.fieldError} role="alert">
                  {errors.agencyInvites}
                </p>
              ) : null}
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => update({ step: "agency" })}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={() => update({ step: "client" })}
              >
                Continue
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      );
    }

    if (draft.step === "client") {
      return (
        <>
          <h1 className={styles.heading}>Add your first client.</h1>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              createAgency(true);
            }}
            noValidate
          >
            <Field
              ref={clientNameRef}
              id="agency-client-name"
              label="Client name"
              value={draft.clientName}
              autoComplete="organization"
              error={errors.clientName}
              onChange={(value) => update({ clientName: value })}
            />
            <div className={styles.fieldsGrid}>
              <Field
                id="agency-client-contact"
                label="Client contact (optional)"
                value={draft.clientContactName}
                autoComplete="name"
                onChange={(value) => update({ clientContactName: value })}
              />
              <Field
                ref={clientContactEmailRef}
                id="agency-client-email"
                label="Contact email (optional)"
                type="email"
                value={draft.clientContactEmail}
                autoComplete="email"
                error={errors.clientContactEmail}
                onChange={(value) => update({ clientContactEmail: value })}
              />
            </div>
            <label className={styles.hint} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={draft.approvalWorkflow}
                onChange={(event) => update({ approvalWorkflow: event.target.checked })}
              />
              Require client approval before publishing
            </label>
            {notice ? (
              <p className={`${styles.alert} ${styles.alertNotice}`} role="status">
                {notice}
              </p>
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => update({ step: "team" })}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Back
              </button>
              <div className={styles.actionsEnd}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => createAgency(false)}
                >
                  Skip first client
                </button>
                <button type="submit" className={styles.primary}>
                  Create agency
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>
        </>
      );
    }

    return (
      <>
        <h1 className={styles.heading}>Create your agency workspace.</h1>
        {pendingPlan ? (
          <p className={styles.offer}>
            Selected offer: <strong>{pendingPlan.name}</strong>
            {pendingSignup?.cadence && hasBillingCadence(pendingPlan)
              ? ` · ${pendingSignup.cadence === "annual" ? "Annual" : "Monthly"}`
              : ""}
          </p>
        ) : null}
        {pendingInvitations.length > 0 ? (
          <div className={styles.inviteList}>
            {pendingInvitations.map((invitation) => {
              const workspace = store.sim.workspaces.find(
                (item) => item.id === invitation.workspaceId,
              );
              return (
                <div className={styles.inviteCard} key={invitation.id}>
                  <div>
                    <strong>{workspace?.name ?? "Vessel"}</strong>
                    <span>Invited by {invitation.invitedByName}</span>
                  </div>
                  <Link
                    className={styles.link}
                    to={`/agency/invite/${encodeURIComponent(invitation.id)}`}
                  >
                    Review invitation
                  </Link>
                </div>
              );
            })}
          </div>
        ) : null}
        <form className={styles.form} onSubmit={submitAgencyDetails} noValidate>
          <Field
            ref={agencyNameRef}
            id="agency-name"
            label="Agency name"
            value={draft.agencyName}
            autoComplete="organization"
            error={errors.agencyName}
            onChange={(value) => update({ agencyName: value })}
          />
          <Field
            id="agency-industry"
            label="Industry (optional)"
            value={draft.agencyIndustry}
            onChange={(value) => update({ agencyIndustry: value })}
          />
          <Field
            id="agency-logo"
            label="Logo URL (optional)"
            value={draft.agencyLogo}
            autoComplete="url"
            placeholder="https://…"
            onChange={(value) => update({ agencyLogo: value })}
          />
          <div className={styles.actions}>
            <Link className={styles.secondary} to="/agency">
              Cancel
            </Link>
            <button type="submit" className={styles.primary}>
              Continue
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <div className={`${styles.page} kt-public-theme`}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to={`/${product}`} className={styles.brand} aria-label={`${PRODUCT_LABEL[product]} home`}>
            <img
              src={`/${product === "growth" ? "ripple" : "vessel"}/svg/${product === "growth" ? "ripple" : "vessel"}-horizontal-on-light.svg`}
              alt={PRODUCT_LABEL[product]}
            />
          </Link>
          <Link to={`/${product}`} className={styles.topLink}>
            Back to {PRODUCT_LABEL[product]}
          </Link>
        </header>
        <main className={styles.main}>
          {product === "agency" && (
            <ol className={styles.progress} aria-label="Agency setup">
              {(["agency", "team", "client"] as const).map((step, index) => (
                <li key={step} aria-current={draft.step === step ? "step" : undefined}>
                  {index + 1}. {["Agency", "Team", "First client"][index]}
                </li>
              ))}
            </ol>
          )}
          <section className={styles.card}>
            {product === "growth" ? growthContent() : agencyContent()}
          </section>
        </main>
      </div>
    </div>
  );
}
