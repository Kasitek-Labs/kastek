import * as React from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";

import {
  agencyAcceptAdminInvite,
  agencyAcceptClientInvite,
  agencyFetchAdminInvite,
  agencyFetchClientInvite,
  growthAcceptInvitation,
  growthFetchInvitation,
  useRealAuth,
  type AgencyAdminInvitePreview,
  type AgencyClientInvitePreview,
  type GrowthInvitationPreview,
} from "@/shared/auth/real-auth";
import type { ProductId } from "@/shared/data/types";
import { normalizeEmail } from "@/shared/simulation/auth";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import { AuthShell } from "./auth-shell";
import authStyles from "./auth-pages.module.css";
import styles from "./invite-pages.module.css";

const PRODUCT_LABEL: Record<ProductId, string> = { growth: "Ripple", agency: "Vessel" };

function formatInviteDate(value: number | string) {
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(timestamp));
}

function roleLabel(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}

function invitationExpired(expiresAt: string) {
  const timestamp = Date.parse(expiresAt);
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

function SimulationInviteLookupPage({ product }: { product: ProductId }) {
  const navigate = useNavigate();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState("");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Paste an invitation link or code.");
      return;
    }
    const match = trimmed.match(/\/invite\/([^/?#\s]+)/);
    const id = match?.[1] ?? trimmed.replace(/^\/+|\/+$/g, "");
    if (!id || id.includes("/") || id.includes(" ")) {
      setError("That invitation link or code isn't valid.");
      return;
    }
    navigate(`/${product}/invite/${encodeURIComponent(id)}`);
  }

  return (
    <AuthShell product={product} title="Join with invitation">
      <h1 className={authStyles.heading}>Join a workspace.</h1>
      <form className={authStyles.form} onSubmit={submit} noValidate>
        <div className={authStyles.field}>
          <label className={authStyles.label} htmlFor="invite-lookup">
            Invitation link or code
          </label>
          <input
            id="invite-lookup"
            className={authStyles.input}
            value={value}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "invite-lookup-error" : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
          />
          {error ? (
            <p id="invite-lookup-error" className={authStyles.fieldError} role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <button type="submit" className={authStyles.primary}>
          Continue
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className={authStyles.linkRow}>
        <Link className={authStyles.link} to={`/${product}/login`}>
          Sign in
        </Link>{" "}
        or{" "}
        <Link className={authStyles.link} to={`/${product}/signup`}>
          create an account
        </Link>
      </p>
    </AuthShell>
  );
}

function SimulationInviteAcceptPage({ product }: { product: ProductId }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const store = useDemoStore();
  const [message, setMessage] = React.useState("");
  const [declined, setDeclined] = React.useState(false);

  const invitation = store.sim.invitations.find((item) => item.id === id);
  const workspace = invitation
    ? store.sim.workspaces.find((item) => item.id === invitation.workspaceId)
    : undefined;
  const client = invitation?.clientId
    ? store.sim.clients.find((item) => item.id === invitation.clientId)
    : undefined;
  const status = invitation ? effectiveInvitationStatus(invitation, store.now) : null;
  const returnTo = `/${product}/invite/${encodeURIComponent(id ?? "")}`;
  const account = store.account;
  const signedIn = store.session.status === "signed-in" && Boolean(account);
  const emailMatches =
    account && invitation
      ? normalizeEmail(account.email) === normalizeEmail(invitation.email)
      : false;

  function destination() {
    if (!invitation || !workspace) return `/${product}`;
    if (invitation.clientId) return `/agency/clients/${invitation.clientId}/overview`;
    if (searchParams.get("returnTo")?.startsWith(`/${product}/`)) {
      return searchParams.get("returnTo")!;
    }
    return workspace.product === "growth" ? "/growth/campaigns" : "/agency/overview";
  }

  async function signOutTo(to: string) {
    const result = store.signOut();
    if (result instanceof Promise) {
      await result;
      return;
    }
    navigate(to, { replace: true });
  }

  function accept() {
    if (!invitation) return;
    setMessage("");
    const result = store.acceptInvitation(invitation.id);
    if (result.error === "seat_limit") {
      setMessage(
        "This workspace has no seats available right now. Ask the workspace owner to review the plan.",
      );
      return;
    }
    if (result.error) {
      const text =
        result.error === "expired"
          ? "This invitation has expired."
          : result.error === "revoked"
            ? "This invitation was revoked."
            : result.error === "already_accepted"
              ? "This invitation was already used by another account."
              : result.error === "wrong_account"
                ? "This invitation belongs to a different email address."
                : "This invitation could not be accepted.";
      setMessage(text);
      return;
    }
    navigate(destination(), { replace: true });
  }

  function decline() {
    if (!invitation) return;
    const result = store.declineInvitation(invitation.id);
    if (result.error) {
      setMessage("This invitation could not be declined.");
      return;
    }
    setDeclined(true);
  }

  if (!invitation || !workspace) {
    return (
      <AuthShell product={product} title="Invitation not found">
        <h1 className={authStyles.heading}>Invitation not found.</h1>
        <p className={authStyles.description}>
          Check the link, or ask the workspace owner for a new invitation.
        </p>
        <Link className={authStyles.primary} to={`/${product}/login`}>
          Sign in
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
        <Link className={authStyles.secondary} to={`/${product}`}>
          Back to {PRODUCT_LABEL[product]}
        </Link>
      </AuthShell>
    );
  }

  if (declined) {
    return (
      <AuthShell product={product} title="Invitation declined">
        <span className={`${authStyles.statusIcon} ${authStyles.statusIconSuccess}`}>
          <CheckCircle2 size={20} aria-hidden="true" />
        </span>
        <h1 className={`${authStyles.heading} ${authStyles.successHeading}`}>Invitation declined.</h1>
        <p className={authStyles.description}>
          You won't be added to {workspace.name}. The invitation is no longer active.
        </p>
        <Link className={authStyles.primary} to={`/${product}`}>
          Back to {PRODUCT_LABEL[product]}
        </Link>
      </AuthShell>
    );
  }

  if (status === "revoked") {
    return (
      <AuthShell product={product} title="Invitation revoked">
        <h1 className={authStyles.heading}>This invitation was revoked.</h1>
        <p className={authStyles.description}>
          Ask {invitation.invitedByName} for a new invitation to {workspace.name}.
        </p>
        <Link className={authStyles.primary} to={`/${product}`}>
          Back to {PRODUCT_LABEL[product]}
        </Link>
      </AuthShell>
    );
  }

  if (status === "expired") {
    return (
      <AuthShell product={product} title="Invitation expired">
        <h1 className={authStyles.heading}>This invitation has expired.</h1>
        <p className={authStyles.description}>
          Ask {invitation.invitedByName} to send a new invitation to {workspace.name}.
        </p>
        <Link className={authStyles.primary} to={`/${product}`}>
          Back to {PRODUCT_LABEL[product]}
        </Link>
      </AuthShell>
    );
  }

  if (status === "accepted") {
    const acceptedByCurrent = account?.id === invitation.acceptedByUserId;
    return (
      <AuthShell product={product} title="Invitation accepted">
        <span className={`${authStyles.statusIcon} ${authStyles.statusIconSuccess}`}>
          <CheckCircle2 size={20} aria-hidden="true" />
        </span>
        <h1 className={`${authStyles.heading} ${authStyles.successHeading}`}>
          {acceptedByCurrent ? "You're already in this workspace." : "This invitation was already accepted."}
        </h1>
        <p className={authStyles.description}>
          {acceptedByCurrent
            ? `${workspace.name} is ready in your workspace menu.`
            : `This invitation to ${workspace.name} was already used.`}
        </p>
        {acceptedByCurrent ? (
          <Link className={authStyles.primary} to={destination()}>
            Open workspace
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        ) : (
          <Link className={authStyles.primary} to={`/${product}/login?returnTo=${encodeURIComponent(returnTo)}`}>
            Sign in
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell product={product} title="Invitation">
      <h1 className={authStyles.heading}>Join {workspace.name}.</h1>
      <div className={styles.context}>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Invited by</dt>
            <dd>{invitation.invitedByName}</dd>
          </div>
          <div className={styles.row}>
            <dt>Role</dt>
            <dd>
              {invitation.role === "reviewer"
                ? `Client reviewer${client ? ` · ${client.name}` : ""}`
                : invitation.role.charAt(0).toUpperCase() + invitation.role.slice(1)}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Email</dt>
            <dd>{invitation.email}</dd>
          </div>
          <div className={styles.row}>
            <dt>Expires</dt>
            <dd>{formatInviteDate(invitation.expiresAt)}</dd>
          </div>
        </dl>
      </div>

      {!signedIn ? (
        <>
          <Link
            className={authStyles.primary}
            to={`/${product}/login?returnTo=${encodeURIComponent(returnTo)}`}
          >
            Sign in to accept
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
          <Link
            className={authStyles.secondary}
            to={`/${product}/signup?returnTo=${encodeURIComponent(returnTo)}&invite=${encodeURIComponent(invitation.id)}&email=${encodeURIComponent(invitation.email)}`}
          >
            Create account
          </Link>
          <p className={authStyles.linkRow}>
            <Link className={authStyles.link} to={`/${product}`}>
              Back to {PRODUCT_LABEL[product]}
            </Link>
          </p>
        </>
      ) : !emailMatches ? (
        <>
          <p className={`${authStyles.alert} ${authStyles.alertNotice}`} role="alert" style={{ marginTop: 18 }}>
            You're signed in as {account?.email}. This invitation is for {invitation.email}.
          </p>
          <button
            type="button"
            className={authStyles.primary}
            onClick={() => {
              void signOutTo(`/${product}/login?returnTo=${encodeURIComponent(returnTo)}`);
            }}
          >
            Sign in with the invited account
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          <Link
            className={authStyles.secondary}
            to={`/${product}/signup?returnTo=${encodeURIComponent(returnTo)}&invite=${encodeURIComponent(invitation.id)}&email=${encodeURIComponent(invitation.email)}`}
            onClick={() => void store.signOut()}
          >
            Create the invited account
          </Link>
        </>
      ) : (
        <>
          {message ? (
            <p className={`${authStyles.alert} ${authStyles.alertError}`} role="alert" style={{ marginTop: 18 }}>
              {message}
            </p>
          ) : null}
          <button type="button" className={authStyles.primary} onClick={accept}>
            Accept invitation
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className={authStyles.secondary} onClick={decline}>
            Decline
          </button>
          <p className={authStyles.linkRow}>
            Signed in as {account?.email}
          </p>
        </>
      )}
      {signedIn ? (
        <p className={authStyles.linkRow}>
          <Link className={authStyles.link} to={`/${product}`}>
            <ArrowLeft size={12} aria-hidden="true" style={{ display: "inline", verticalAlign: "middle" }} /> Back
            to {PRODUCT_LABEL[product]}
          </Link>
        </p>
      ) : null}
    </AuthShell>
  );
}

function InviteLoading({ product, title }: { product: ProductId; title: string }) {
  return (
    <AuthShell product={product} title={title}>
      <h1 className={authStyles.heading}>Checking invitation.</h1>
      <div className={authStyles.loadingRow} role="status">
        <Loader2 className={authStyles.spinner} size={18} aria-hidden="true" />
        Loading…
      </div>
    </AuthShell>
  );
}

function InviteProblem({
  product,
  title,
  heading,
  description,
}: {
  product: ProductId;
  title: string;
  heading: string;
  description: string;
}) {
  return (
    <AuthShell product={product} title={title}>
      <h1 className={authStyles.heading}>{heading}</h1>
      <p className={authStyles.description}>{description}</p>
      <Link className={authStyles.primary} to={`/${product}/login`}>
        Sign in
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
      <Link className={authStyles.secondary} to={`/${product}`}>
        Back to {PRODUCT_LABEL[product]}
      </Link>
    </AuthShell>
  );
}

function RealGrowthInviteAcceptPage({ token }: { token: string }) {
  const realAuth = useRealAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = React.useState(true);
  const [invitation, setInvitation] = React.useState<GrowthInvitationPreview | null>(null);
  const [loadError, setLoadError] = React.useState("");
  const [actionError, setActionError] = React.useState("");
  const [accepting, setAccepting] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setInvitation(null);
    setLoadError("");
    if (!token) {
      setLoadError("Invitation not found.");
      setLoading(false);
      return;
    }
    void growthFetchInvitation(token)
      .then((preview) => {
        if (active) setInvitation(preview);
      })
      .catch((error) => {
        if (active) {
          setLoadError(error instanceof Error ? error.message : "Invitation not found.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (realAuth.loading || loading) {
    return <InviteLoading product="growth" title="Invitation" />;
  }

  if (!invitation) {
    return (
      <InviteProblem
        product="growth"
        title="Invitation not found"
        heading="Invitation not found."
        description={loadError || "Check the link, or ask the workspace owner for a new invitation."}
      />
    );
  }

  if (invitation.acceptedAt) {
    return (
      <AuthShell product="growth" title="Invitation accepted">
        <span className={`${authStyles.statusIcon} ${authStyles.statusIconSuccess}`}>
          <CheckCircle2 size={20} aria-hidden="true" />
        </span>
        <h1 className={`${authStyles.heading} ${authStyles.successHeading}`}>
          This invitation was already accepted.
        </h1>
        <p className={authStyles.description}>
          Ask the workspace owner for a new invitation to {invitation.orgName}.
        </p>
        <Link className={authStyles.primary} to="/growth">
          Back to Ripple
        </Link>
      </AuthShell>
    );
  }

  if (invitationExpired(invitation.expiresAt)) {
    return (
      <AuthShell product="growth" title="Invitation expired">
        <h1 className={authStyles.heading}>This invitation has expired.</h1>
        <p className={authStyles.description}>
          Ask {invitation.invitedByName || "the workspace owner"} to send a new invitation to{" "}
          {invitation.orgName}.
        </p>
        <Link className={authStyles.primary} to="/growth">
          Back to Ripple
        </Link>
      </AuthShell>
    );
  }

  const returnTo = `/growth/invite/${encodeURIComponent(token)}`;
  const account = realAuth.user;
  const emailMatches =
    account && normalizeEmail(account.email) === normalizeEmail(invitation.email);

  async function accept() {
    if (accepting) return;
    setAccepting(true);
    setActionError("");
    try {
      await growthAcceptInvitation(token);
      await realAuth.refresh();
      navigate("/growth/campaigns", { replace: true });
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "This invitation could not be accepted.",
      );
    } finally {
      setAccepting(false);
    }
  }

  return (
    <AuthShell product="growth" title="Invitation">
      <h1 className={authStyles.heading}>Join {invitation.orgName}.</h1>
      <div className={styles.context}>
        <dl className={styles.rows}>
          {invitation.invitedByName ? (
            <div className={styles.row}>
              <dt>Invited by</dt>
              <dd>{invitation.invitedByName}</dd>
            </div>
          ) : null}
          <div className={styles.row}>
            <dt>Role</dt>
            <dd>{roleLabel(invitation.role)}</dd>
          </div>
          <div className={styles.row}>
            <dt>Email</dt>
            <dd>{invitation.email}</dd>
          </div>
          <div className={styles.row}>
            <dt>Expires</dt>
            <dd>{formatInviteDate(invitation.expiresAt)}</dd>
          </div>
        </dl>
      </div>

      {actionError ? (
        <p className={`${authStyles.alert} ${authStyles.alertError}`} role="alert" style={{ marginTop: 18 }}>
          {actionError}
        </p>
      ) : null}

      {!account ? (
        <>
          <a className={authStyles.primary} href={realAuth.growthLoginUrl({ returnTo })}>
            Sign in to accept
            <ArrowRight size={17} aria-hidden="true" />
          </a>
          <a
            className={authStyles.secondary}
            href={realAuth.growthLoginUrl({ signup: true, returnTo })}
          >
            Create account
          </a>
          <p className={authStyles.linkRow}>
            <Link className={authStyles.link} to="/growth">
              Back to Ripple
            </Link>
          </p>
        </>
      ) : !emailMatches ? (
        <>
          <p
            className={`${authStyles.alert} ${authStyles.alertNotice}`}
            role="alert"
            style={{ marginTop: 18 }}
          >
            You're signed in as {account.email}. This invitation is for {invitation.email}.
          </p>
          <button
            type="button"
            className={authStyles.primary}
            onClick={() => {
              void realAuth.logout();
            }}
          >
            Sign in with the invited account
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={authStyles.primary}
            onClick={() => void accept()}
            disabled={accepting}
          >
            {accepting ? "Joining..." : "Accept invitation"}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          <p className={authStyles.linkRow}>Signed in as {account.email}</p>
        </>
      )}
    </AuthShell>
  );
}

function RealAgencyInviteForm({
  email,
  defaultName,
  submitLabel,
  onSubmit,
}: {
  email: string;
  defaultName: string;
  submitLabel: string;
  onSubmit: (input: { password: string; name?: string }) => Promise<void>;
}) {
  const [name, setName] = React.useState(defaultName);
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [passwordError, setPasswordError] = React.useState("");
  const [confirmError, setConfirmError] = React.useState("");
  const [rootError, setRootError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRootError("");
    let valid = true;
    if (password.length < 8) {
      setPasswordError("Use at least 8 characters.");
      valid = false;
    } else {
      setPasswordError("");
    }
    if (!confirm) {
      setConfirmError("Confirm your password.");
      valid = false;
    } else if (password !== confirm) {
      setConfirmError("Passwords do not match.");
      valid = false;
    } else {
      setConfirmError("");
    }
    if (!valid) return;
    setSubmitting(true);
    try {
      await onSubmit({ password, name: name.trim() || undefined });
    } catch (error) {
      setRootError(error instanceof Error ? error.message : "Unable to complete setup.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className={authStyles.form} onSubmit={(event) => void submit(event)} noValidate>
      <div className={authStyles.box} style={{ marginTop: 0 }}>
        <p className={authStyles.boxText} style={{ fontWeight: 500, color: "#182b25" }}>
          {email}
        </p>
        <p className={authStyles.boxText}>This email will be used for workspace sign-in.</p>
      </div>
      <div className={authStyles.field}>
        <label className={authStyles.label} htmlFor="invite-name">
          Name
        </label>
        <input
          id="invite-name"
          className={authStyles.input}
          value={name}
          autoComplete="name"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className={authStyles.field}>
        <label className={authStyles.label} htmlFor="invite-password">
          Password
        </label>
        <input
          id="invite-password"
          className={authStyles.input}
          type="password"
          value={password}
          autoComplete="new-password"
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? "invite-password-error" : undefined}
          onChange={(event) => {
            setPassword(event.target.value);
            setPasswordError("");
            setRootError("");
          }}
        />
        {passwordError ? (
          <p id="invite-password-error" className={authStyles.fieldError} role="alert">
            {passwordError}
          </p>
        ) : null}
      </div>
      <div className={authStyles.field}>
        <label className={authStyles.label} htmlFor="invite-confirm">
          Confirm password
        </label>
        <input
          id="invite-confirm"
          className={authStyles.input}
          type="password"
          value={confirm}
          autoComplete="new-password"
          aria-invalid={confirmError ? true : undefined}
          aria-describedby={confirmError ? "invite-confirm-error" : undefined}
          onChange={(event) => {
            setConfirm(event.target.value);
            setConfirmError("");
            setRootError("");
          }}
        />
        {confirmError ? (
          <p id="invite-confirm-error" className={authStyles.fieldError} role="alert">
            {confirmError}
          </p>
        ) : null}
      </div>
      {rootError ? (
        <p className={`${authStyles.alert} ${authStyles.alertError}`} role="alert">
          {rootError}
        </p>
      ) : null}
      <button type="submit" className={authStyles.primary} disabled={submitting}>
        {submitting ? "Saving..." : submitLabel}
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}

function AgencyAdminInviteView({
  token,
  invite,
}: {
  token: string;
  invite: AgencyAdminInvitePreview;
}) {
  const realAuth = useRealAuth();
  const navigate = useNavigate();

  if (!invite.isValid) {
    return (
      <InviteProblem
        product="agency"
        title="Workspace setup"
        heading="This invite is no longer valid."
        description="Ask the workspace owner for a new invitation."
      />
    );
  }

  return (
    <AuthShell product="agency" title="Workspace setup">
      <h1 className={authStyles.heading}>Create your password.</h1>
      <p className={authStyles.description}>
        Set your password for {invite.workspaceDisplayName || realAuth.brandName}.
      </p>
      <RealAgencyInviteForm
        email={invite.email}
        defaultName={invite.name ?? ""}
        submitLabel="Complete setup"
        onSubmit={async (input) => {
          await agencyAcceptAdminInvite(token, input);
          await realAuth.refresh();
          navigate("/agency/overview", { replace: true });
        }}
      />
    </AuthShell>
  );
}

function AgencyClientInviteView({
  token,
  invite,
}: {
  token: string;
  invite: AgencyClientInvitePreview;
}) {
  const realAuth = useRealAuth();
  const navigate = useNavigate();

  if (!invite.isValid) {
    return (
      <InviteProblem
        product="agency"
        title="Client invitation"
        heading="This invite is no longer valid."
        description="Ask the workspace owner for a new invitation."
      />
    );
  }

  return (
    <AuthShell product="agency" title="Client invitation">
      <h1 className={authStyles.heading}>Activate client access.</h1>
      <p className={authStyles.description}>
        {invite.workspaceDisplayName && invite.tenantClientName
          ? `Set credentials for ${invite.tenantClientName} inside ${invite.workspaceDisplayName}.`
          : "Create credentials for your client portal."}
      </p>
      <RealAgencyInviteForm
        email={invite.email}
        defaultName={invite.name ?? ""}
        submitLabel="Activate client access"
        onSubmit={async (input) => {
          await agencyAcceptClientInvite(token, input);
          await realAuth.refresh();
          navigate("/agency/overview", { replace: true });
        }}
      />
    </AuthShell>
  );
}

function RealAgencyAdminSetupPage() {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") ?? "").trim();
  const [loading, setLoading] = React.useState(true);
  const [invite, setInvite] = React.useState<AgencyAdminInvitePreview | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setInvite(null);
    setError("");
    if (!token) {
      setError("Invite token is missing.");
      setLoading(false);
      return;
    }
    void agencyFetchAdminInvite(token)
      .then((payload) => {
        if (active) setInvite(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load invite.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (realAuth.mode !== "real") return <Navigate to="/" replace />;
  if (realAuth.loading || loading) return <InviteLoading product="agency" title="Workspace setup" />;
  if (!invite) {
    return (
      <InviteProblem
        product="agency"
        title="Workspace setup"
        heading="Invitation not found."
        description={error || "This invite link is invalid or has expired."}
      />
    );
  }
  return <AgencyAdminInviteView token={token} invite={invite} />;
}

function RealAgencyClientActivatePage() {
  const realAuth = useRealAuth();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") ?? "").trim();
  const [loading, setLoading] = React.useState(true);
  const [invite, setInvite] = React.useState<AgencyClientInvitePreview | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setInvite(null);
    setError("");
    if (!token) {
      setError("Invite token is missing.");
      setLoading(false);
      return;
    }
    void agencyFetchClientInvite(token)
      .then((payload) => {
        if (active) setInvite(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load invite.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (realAuth.mode !== "real") return <Navigate to="/" replace />;
  if (realAuth.loading || loading) {
    return <InviteLoading product="agency" title="Client invitation" />;
  }
  if (!invite) {
    return (
      <InviteProblem
        product="agency"
        title="Client invitation"
        heading="Invitation not found."
        description={error || "This invite link is invalid or has expired."}
      />
    );
  }
  return <AgencyClientInviteView token={token} invite={invite} />;
}

function RealAgencyInviteResolverPage({ token }: { token: string }) {
  const realAuth = useRealAuth();
  const [loading, setLoading] = React.useState(true);
  const [adminInvite, setAdminInvite] = React.useState<AgencyAdminInvitePreview | null>(null);
  const [clientInvite, setClientInvite] = React.useState<AgencyClientInvitePreview | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setAdminInvite(null);
    setClientInvite(null);
    setError("");
    if (!token) {
      setError("Invitation not found.");
      setLoading(false);
      return;
    }
    void (async () => {
      try {
        const admin = await agencyFetchAdminInvite(token);
        if (active) setAdminInvite(admin);
        return;
      } catch {
        // Try the client invitation endpoint next.
      }
      try {
        const client = await agencyFetchClientInvite(token);
        if (active) setClientInvite(client);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Invitation not found.");
      }
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [token]);

  if (realAuth.loading || loading) {
    return <InviteLoading product="agency" title="Invitation" />;
  }
  if (adminInvite) {
    return <AgencyAdminInviteView token={token} invite={adminInvite} />;
  }
  if (clientInvite) {
    return <AgencyClientInviteView token={token} invite={clientInvite} />;
  }
  return (
    <InviteProblem
      product="agency"
      title="Invitation not found"
      heading="Invitation not found."
      description={error || "Check the link, or ask the workspace owner for a new invitation."}
    />
  );
}

export function AgencyAdminSetupPage() {
  const realAuth = useRealAuth();
  if (realAuth.mode !== "real") return <Navigate to="/" replace />;
  return <RealAgencyAdminSetupPage />;
}

export function AgencyClientActivatePage() {
  const realAuth = useRealAuth();
  if (realAuth.mode !== "real") return <Navigate to="/" replace />;
  return <RealAgencyClientActivatePage />;
}

export function InviteLookupPage({ product }: { product: ProductId }) {
  const realAuth = useRealAuth();
  if (realAuth.mode === "real" && product === "agency") {
    return <RealAgencyInviteLookupPage />;
  }
  return <SimulationInviteLookupPage product={product} />;
}

function RealAgencyInviteLookupPage() {
  const navigate = useNavigate();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState("");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Paste an invitation link or code.");
      return;
    }
    try {
      const url = new URL(trimmed, window.location.origin);
      const token = url.searchParams.get("token")?.trim();
      if (token) {
        if (url.pathname.endsWith("/activate") || url.pathname.includes("/activate/")) {
          navigate(`/agency/activate?token=${encodeURIComponent(token)}`);
          return;
        }
        if (url.pathname.endsWith("/setup") || url.pathname.includes("/setup/")) {
          navigate(`/agency/setup?token=${encodeURIComponent(token)}`);
          return;
        }
      }
    } catch {
      // Fall through to token parsing.
    }
    const match = trimmed.match(/\/invite\/([^/?#\s]+)/);
    const id = match?.[1] ?? trimmed.replace(/^\/+|\/+$/g, "");
    if (!id || id.includes("/") || id.includes(" ")) {
      setError("That invitation link or code isn't valid.");
      return;
    }
    navigate(`/agency/invite/${encodeURIComponent(id)}`);
  }

  return (
    <AuthShell product="agency" title="Join with invitation">
      <h1 className={authStyles.heading}>Join a workspace.</h1>
      <form className={authStyles.form} onSubmit={submit} noValidate>
        <div className={authStyles.field}>
          <label className={authStyles.label} htmlFor="invite-lookup">
            Invitation link or code
          </label>
          <input
            id="invite-lookup"
            className={authStyles.input}
            value={value}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "invite-lookup-error" : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
          />
          {error ? (
            <p id="invite-lookup-error" className={authStyles.fieldError} role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <button type="submit" className={authStyles.primary}>
          Continue
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      <p className={authStyles.linkRow}>
        <Link className={authStyles.link} to="/agency/login">
          Sign in
        </Link>{" "}
        or{" "}
        <Link className={authStyles.link} to="/agency/signup">
          create an account
        </Link>
      </p>
    </AuthShell>
  );
}

export function InviteAcceptPage({ product }: { product: ProductId }) {
  const { id } = useParams();
  const realAuth = useRealAuth();
  if (realAuth.mode === "real") {
    if (product === "growth") return <RealGrowthInviteAcceptPage token={id ?? ""} />;
    return <RealAgencyInviteResolverPage token={id ?? ""} />;
  }
  return <SimulationInviteAcceptPage product={product} />;
}
