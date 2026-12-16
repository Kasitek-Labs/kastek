import * as React from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";

import type { ProductId } from "@/shared/data/types";
import { isValidEmail, normalizeEmail } from "@/shared/simulation/auth";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import { usePageTitle } from "@/shared/lib/use-page-title";
import styles from "./onboarding-page.module.css";

const TIMEZONES = ["Africa/Johannesburg", "Europe/London", "America/New_York"];
const PRODUCT_LABEL: Record<ProductId, string> = { growth: "Growth", agency: "Agency" };

type InviteDraft = { email: string; role: "admin" | "member" };

type Draft = {
  step: string;
  displayName: string;
  timezone: string;
  organizationName: string;
  createdWorkspaceId: string;
  industry: string;
  logo: string;
  personalInvites: InviteDraft[];
  orgInvites: InviteDraft[];
  agencyName: string;
  agencyTimezone: string;
  agencyIndustry: string;
  agencyLogo: string;
  agencyInvites: InviteDraft[];
  clientName: string;
  clientTimezone: string;
  clientContactName: string;
  clientContactEmail: string;
  approvalWorkflow: boolean;
  channel: string;
  channelStatus: "idle" | "connecting" | "connected" | "error" | "skipped";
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

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  error,
  hint,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
  disabled?: boolean;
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
}

export function OnboardingPage({ product }: { product: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNew = searchParams.get("new") === "1";
  usePageTitle(`Set up ${PRODUCT_LABEL[product]} | KasiTek ${PRODUCT_LABEL[product]}`);

  const account = store.account;
  const key = account ? draftKey(product, account.id) : null;
  const loadedDraft = key ? loadDraft(key) : null;

  const [draft, setDraft] = React.useState<Draft>(() => ({
    step: product === "growth" ? "choice" : "agency",
    displayName: account?.name ?? "",
    timezone: "Africa/Johannesburg",
    organizationName: "",
    createdWorkspaceId: "",
    industry: "",
    logo: "",
    personalInvites: [{ email: "", role: "member" }],
    orgInvites: [{ email: "", role: "member" }],
    agencyName: "",
    agencyTimezone: "Africa/Johannesburg",
    agencyIndustry: "",
    agencyLogo: "",
    agencyInvites: [{ email: "", role: "member" }],
    clientName: "",
    clientTimezone: "Africa/Johannesburg",
    clientContactName: "",
    clientContactEmail: "",
    approvalWorkflow: true,
    channel: "WhatsApp",
    channelStatus: "idle",
    ...(loadedDraft ?? {}),
  }));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [notice, setNotice] = React.useState("");
  const finishedRef = React.useRef(false);
  const submittingRef = React.useRef(false);
  const channelTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!key || finishedRef.current) return;
    saveDraft(key, draft);
  }, [draft, key]);

  React.useEffect(
    () => () => {
      if (channelTimer.current) window.clearTimeout(channelTimer.current);
    },
    [],
  );

  if (store.session.status !== "signed-in" || !account) {
    return (
      <Navigate
        to={`/${product}/login?returnTo=${encodeURIComponent(`/${product}/onboarding`)}`}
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
    const safeReturn =
      pendingSignup?.returnTo?.startsWith(`/${product}/`) &&
      !pendingSignup.returnTo.includes("/invite") &&
      !pendingSignup.returnTo.includes("/onboarding") &&
      !pendingSignup.returnTo.includes("/login") &&
      !pendingSignup.returnTo.includes("/signup")
        ? pendingSignup.returnTo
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

  function connectChannel(simulateFailure = false) {
    if (channelTimer.current) window.clearTimeout(channelTimer.current);
    setDraft((current) => ({ ...current, channelStatus: "connecting" }));
    channelTimer.current = window.setTimeout(() => {
      setDraft((current) => ({
        ...current,
        channelStatus: simulateFailure ? "error" : "connected",
      }));
    }, 350);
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
      return;
    }
    submittingRef.current = true;
    const result = store.createPersonalWorkspace({
      name,
      timezone: draft.timezone,
    });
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
      return;
    }
    const invites = draft.orgInvites
      .map((invite) => ({ ...invite, email: normalizeEmail(invite.email) }))
      .filter((invite) => invite.email.length > 0);
    const invalid = invites.find((invite) => !isValidEmail(invite.email));
    if (invalid) {
      setErrors({ orgInvites: `Check the invitation email ${invalid.email}.` });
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
        timezone: draft.timezone,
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
        `${plan?.name ?? "Starter"} includes ${seatLimit} seats including you. Invitation drafts are saved — review plans or skip invitations.`,
      );
      return;
    }
    completeAndGo();
  }

  function growthContent() {
    if (draft.step === "personal") {
      return (
        <>
          <p className={styles.kicker}>Personal workspace</p>
          <h1 className={styles.heading}>Set up your personal workspace.</h1>
          <p className={styles.description}>
            This workspace belongs only to you. You can convert it to an organization later.
          </p>
          <form className={styles.form} onSubmit={submitPersonal} noValidate>
            <div className={styles.fieldsGrid}>
              <Field
                id="personal-display-name"
                label="Display name"
                value={draft.displayName}
                error={errors.displayName}
                onChange={(value) => update({ displayName: value })}
              />
              <div className={styles.field}>
                <label className={styles.label} htmlFor="personal-timezone">
                  Timezone
                </label>
                <select
                  id="personal-timezone"
                  className={styles.select}
                  value={draft.timezone}
                  onChange={(event) => update({ timezone: event.target.value })}
                >
                  {TIMEZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className={styles.hint}>
              Workspace name: <strong>{draft.displayName.trim() || "Your workspace"}</strong>
            </p>
            <div className={styles.channelBox}>
              <p className={styles.sectionTitle}>Connect a channel (optional)</p>
              <p className={styles.sectionHint}>
                Synthetic account only. You can connect channels later.
              </p>
              <div className={styles.channelRow}>
                <select
                  className={styles.select}
                  aria-label="Channel"
                  value={draft.channel}
                  disabled={draft.channelStatus === "connecting"}
                  onChange={(event) => update({ channel: event.target.value })}
                  style={{ width: 160 }}
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="Instagram">Instagram</option>
                  <option value="Email">Email</option>
                </select>
                {draft.channelStatus === "idle" ? (
                  <>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => connectChannel(false)}
                    >
                      Connect demo account
                    </button>
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => update({ channelStatus: "skipped" })}
                    >
                      Skip
                    </button>
                  </>
                ) : null}
                {draft.channelStatus === "connecting" ? (
                  <>
                    <span className={styles.statusLine}>Connecting {draft.channel}…</span>
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => {
                        if (channelTimer.current) window.clearTimeout(channelTimer.current);
                        update({ channelStatus: "idle" });
                      }}
                    >
                      Cancel
                    </button>
                  </>
                ) : null}
                {draft.channelStatus === "connected" ? (
                  <span className={styles.statusLine}>{draft.channel} demo connected.</span>
                ) : null}
                {draft.channelStatus === "skipped" ? (
                  <span className={styles.statusLine}>Channel setup skipped.</span>
                ) : null}
                {draft.channelStatus === "error" ? (
                  <>
                    <span className={styles.statusLine} role="alert">
                      Couldn't connect {draft.channel}.
                    </span>
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => connectChannel(false)}
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => update({ channelStatus: "skipped" })}
                    >
                      Skip
                    </button>
                  </>
                ) : null}
                {draft.channelStatus === "idle" ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => {
                      setDraft((current) => ({ ...current, channelStatus: "connecting" }));
                      if (channelTimer.current) window.clearTimeout(channelTimer.current);
                      channelTimer.current = window.setTimeout(() => {
                        setDraft((current) => ({ ...current, channelStatus: "error" }));
                      }, 350);
                    }}
                  >
                    Simulate failure
                  </button>
                ) : null}
              </div>
            </div>
            {notice ? (
              <p className={`${styles.alert} ${styles.alertError}`} role="alert">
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
          <p className={styles.kicker}>Organization workspace</p>
          <h1 className={styles.heading}>Set up your organization.</h1>
          <p className={styles.description}>
            Invite teammates when you're ready. The workspace is created once.
          </p>
          <form className={styles.form} onSubmit={submitOrganization} noValidate>
            <div className={styles.fieldsGrid}>
              <Field
                id="org-name"
                label="Organization name"
                value={draft.organizationName}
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
            <div className={styles.fieldsGrid}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="org-timezone">
                  Timezone
                </label>
                <select
                  id="org-timezone"
                  className={styles.select}
                  value={draft.timezone}
                  onChange={(event) => update({ timezone: event.target.value })}
                >
                  {TIMEZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </div>
              <Field
                id="org-logo"
                label="Logo URL (optional)"
                value={draft.logo}
                placeholder="https://…"
                onChange={(value) => update({ logo: value })}
              />
            </div>
            <div className={styles.section}>
              <p className={styles.sectionTitle}>Teammates (optional)</p>
              <p className={styles.sectionHint}>
                Starter includes 2 seats including you. Invitations are sent when you submit.
              </p>
              {draft.orgInvites.map((invite, index) => (
                <div className={styles.inviteRow} key={index}>
                  <input
                    className={styles.input}
                    type="email"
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
              <div className={`${styles.alert} ${styles.alertNotice}`} role="alert">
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
        <p className={styles.kicker}>Welcome, {account?.name.split(/\s+/)[0] ?? "there"}</p>
        <h1 className={styles.heading}>How will you use Growth?</h1>
        <p className={styles.description}>
          Choose a personal workspace or set up an organization for your team.
        </p>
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
          <div className={styles.choice}>
            <strong>For myself</strong>
            <span>A personal workspace for your own work.</span>
            {existingPersonal ? (
              <button
                type="button"
                className={styles.choiceLink}
                onClick={() => {
                  store.setActiveWorkspace(existingPersonal.id);
                  navigate("/growth/campaigns");
                }}
              >
                Open personal workspace
              </button>
            ) : (
              <button
                type="button"
                className={styles.textButton}
                onClick={() => update({ step: "personal" })}
              >
                Continue with personal
              </button>
            )}
          </div>
          <div className={styles.choice}>
            <strong>For an organization</strong>
            <span>Collaborate with teammates and manage roles.</span>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => update({ step: "organization" })}
            >
              Set up organization
            </button>
          </div>
        </div>
        <p className={styles.linkRow}>
          Have an invitation?{" "}
          <Link className={styles.link} to={`/${product}/invite`}>
            Join with invitation
          </Link>
        </p>
        {isNew ? (
          <p className={styles.linkRow}>
            <Link className={styles.link} to={product === "growth" ? "/growth/campaigns" : "/agency/overview"}>
              Cancel
            </Link>
          </p>
        ) : null}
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
      return;
    }
    if (draft.clientContactEmail.trim() && !isValidEmail(draft.clientContactEmail)) {
      setErrors({ clientContactEmail: "Enter a valid client contact email." });
      return;
    }
    submittingRef.current = true;
    const result = store.createOrganizationWorkspace({
      product: "agency",
      name,
      timezone: draft.agencyTimezone,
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
        timezone: draft.clientTimezone,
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
          <p className={styles.kicker}>Agency team</p>
          <h1 className={styles.heading}>Invite your team.</h1>
          <p className={styles.description}>
            Optional. You can add teammates later from Members.
          </p>
          <div className={styles.form}>
            <div className={styles.section} style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
              {draft.agencyInvites.map((invite, index) => (
                <div className={styles.inviteRow} key={index}>
                  <input
                    className={styles.input}
                    type="email"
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
          <p className={styles.kicker}>First client</p>
          <h1 className={styles.heading}>Add your first client.</h1>
          <p className={styles.description}>
            Optional. You can skip and add clients later from the Clients page.
          </p>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              createAgency(true);
            }}
            noValidate
          >
            <div className={styles.fieldsGrid}>
              <Field
                id="agency-client-name"
                label="Client name"
                value={draft.clientName}
                error={errors.clientName}
                onChange={(value) => update({ clientName: value })}
              />
              <div className={styles.field}>
                <label className={styles.label} htmlFor="agency-client-timezone">
                  Reporting timezone
                </label>
                <select
                  id="agency-client-timezone"
                  className={styles.select}
                  value={draft.clientTimezone}
                  onChange={(event) => update({ clientTimezone: event.target.value })}
                >
                  {TIMEZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className={styles.fieldsGrid}>
              <Field
                id="agency-client-contact"
                label="Client contact (optional)"
                value={draft.clientContactName}
                onChange={(value) => update({ clientContactName: value })}
              />
              <Field
                id="agency-client-email"
                label="Contact email (optional)"
                type="email"
                value={draft.clientContactEmail}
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
        <p className={styles.kicker}>Agency setup</p>
        <h1 className={styles.heading}>Create your agency workspace.</h1>
        <p className={styles.description}>
          This is separate from any Growth organization. Add your branding and team next.
        </p>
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
                    <strong>{workspace?.name ?? "Agency"}</strong>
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
            id="agency-name"
            label="Agency name"
            value={draft.agencyName}
            error={errors.agencyName}
            onChange={(value) => update({ agencyName: value })}
          />
          <div className={styles.fieldsGrid}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="agency-timezone">
                Timezone
              </label>
              <select
                id="agency-timezone"
                className={styles.select}
                value={draft.agencyTimezone}
                onChange={(event) => update({ agencyTimezone: event.target.value })}
              >
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </div>
            <Field
              id="agency-industry"
              label="Industry (optional)"
              value={draft.agencyIndustry}
              onChange={(value) => update({ agencyIndustry: value })}
            />
          </div>
          <Field
            id="agency-logo"
            label="Logo URL (optional)"
            value={draft.agencyLogo}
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

  const steps =
    product === "growth"
      ? [
          { id: "choice", label: "Choice" },
          ...(draft.step === "organization"
            ? [{ id: "organization", label: "Organization" }]
            : draft.step === "personal"
              ? [{ id: "personal", label: "Personal" }]
              : []),
        ]
      : [
          { id: "agency", label: "Agency" },
          { id: "team", label: "Team" },
          { id: "client", label: "First client" },
        ];

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to={`/${product}`} className={styles.brand} aria-label={`KasiTek ${PRODUCT_LABEL[product]} home`}>
            kasitek<span>/ {product}</span>
          </Link>
          <Link to={`/${product}`} className={styles.topLink}>
            Back to {PRODUCT_LABEL[product]}
          </Link>
        </header>
        <main className={styles.main}>
          <div className={styles.progress} aria-label="Setup progress">
            {steps.map((step) => (
              <span
                key={step.id}
                aria-current={draft.step === step.id ? "step" : undefined}
              >
                {step.label}
              </span>
            ))}
          </div>
          <section className={styles.card}>
            {product === "growth" ? growthContent() : agencyContent()}
          </section>
        </main>
      </div>
    </div>
  );
}
