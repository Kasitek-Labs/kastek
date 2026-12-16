import * as React from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import type { ProductId } from "@/shared/data/types";
import { normalizeEmail } from "@/shared/simulation/auth";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import { useDemoStore } from "@/shared/store/demo-store";
import { AuthShell } from "./auth-shell";
import authStyles from "./auth-pages.module.css";
import styles from "./invite-pages.module.css";

const PRODUCT_LABEL: Record<ProductId, string> = { growth: "Growth", agency: "Agency" };

function formatInviteDate(timestamp: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(timestamp));
}

export function InviteLookupPage({ product }: { product: ProductId }) {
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
      <p className={authStyles.kicker}>{PRODUCT_LABEL[product]}</p>
      <h1 className={authStyles.heading}>Join a workspace.</h1>
      <p className={authStyles.description}>
        Paste the invitation link or code you received.
      </p>
      <form className={authStyles.form} onSubmit={submit} noValidate>
        <div className={authStyles.field}>
          <label className={authStyles.label} htmlFor="invite-lookup">
            Invitation link or code
          </label>
          <input
            id="invite-lookup"
            className={authStyles.input}
            value={value}
            placeholder="Paste invitation link or code"
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
          />
          {error ? (
            <p className={authStyles.fieldError} role="alert">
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

export function InviteAcceptPage({ product }: { product: ProductId }) {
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
      <p className={authStyles.kicker}>Invitation</p>
      <h1 className={authStyles.heading}>Join {workspace.name}.</h1>
      <p className={authStyles.description}>
        {invitation.invitedByName} invited you to join {workspace.name} as{" "}
        {invitation.role === "reviewer"
          ? `a client reviewer${client ? ` for ${client.name}` : ""}`
          : invitation.role}.
      </p>
      <div className={styles.context}>
        <dl className={styles.rows}>
          <div className={styles.row}>
            <dt>Workspace</dt>
            <dd>{workspace.name}</dd>
          </div>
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
              store.signOut();
              navigate(`/${product}/login?returnTo=${encodeURIComponent(returnTo)}`, {
                replace: true,
              });
            }}
          >
            Sign in with the invited account
            <ArrowRight size={17} aria-hidden="true" />
          </button>
          <Link
            className={authStyles.secondary}
            to={`/${product}/signup?returnTo=${encodeURIComponent(returnTo)}&invite=${encodeURIComponent(invitation.id)}&email=${encodeURIComponent(invitation.email)}`}
            onClick={() => store.signOut()}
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
