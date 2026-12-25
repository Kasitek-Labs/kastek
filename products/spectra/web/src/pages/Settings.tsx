import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSpectra } from "../state/session";
import { errorMessage, hasRole, managedApi } from "../lib/managed";
import { useQuery } from "../lib/useQuery";
import type { WorkspaceLimits, WorkspaceRole } from "../lib/types";
import { CopyField, EmptyState, ErrorBanner, formatDate, formatUsd, Loading, Notice, RolePill } from "../components/ui";
import { ConfirmDialog } from "../components/workflow";

type Tab = "workspace" | "members" | "secrets" | "audit" | "account";

const ROLE_OPTIONS: WorkspaceRole[] = ["owner", "editor", "runner", "viewer"];

export function SettingsPage() {
  const { activeWorkspace, account, epoch, refreshSession, selectWorkspace, logout, createWorkspace } = useSpectra();
  const workspace = activeWorkspace!;
  const workspaceId = workspace.id;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isOwner = hasRole(workspace.role, "owner");
  const canEdit = hasRole(workspace.role, "editor");
  const [tab, setTab] = useState<Tab>(params.get("tab") === "members" || params.get("invite") ? "members" : "workspace");

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "workspace", label: "Workspace" },
    { id: "members", label: "Members & invitations" },
    ...(canEdit ? [{ id: "secrets" as Tab, label: "Secrets" }] : []),
    ...(canEdit ? [{ id: "audit" as Tab, label: "Audit" }] : []),
    { id: "account", label: "Account" },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Configuration</span>
          <h1>Settings</h1>
          <p className="muted">
            Workspace {workspace.name} · your role is <RolePill role={workspace.role} />
          </p>
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="Settings sections">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab ${tab === item.id ? "active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "workspace" ? (
        <WorkspaceTab
          workspaceId={workspaceId}
          name={workspace.name}
          limits={workspace.limits}
          isOwner={isOwner}
          epoch={epoch}
          onSaveName={async (nextName) => {
            await managedApi.updateWorkspace(workspaceId, { name: nextName });
            await refreshSession();
          }}
          onSaveLimits={async (nextLimits) => {
            await managedApi.updateWorkspace(workspaceId, { limits: nextLimits });
            await refreshSession();
          }}
          createWorkspace={async (nextName) => {
            const created = await createWorkspace(nextName);
            navigate("/overview");
            return created;
          }}
        />
      ) : null}
      {tab === "members" ? (
        <MembersTab workspaceId={workspaceId} isOwner={isOwner} epoch={epoch} accountId={account?.id ?? ""} initialToken={params.get("invite") ?? ""} onAccepted={async (joinedWorkspaceId) => {
          await refreshSession();
          selectWorkspace(joinedWorkspaceId);
          navigate("/overview");
        }} />
      ) : null}
      {tab === "secrets" && canEdit ? <SecretsTab workspaceId={workspaceId} epoch={epoch} /> : null}
      {tab === "audit" && canEdit ? <AuditTab workspaceId={workspaceId} epoch={epoch} /> : null}
      {tab === "account" ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Account</h2>
          </div>
          <dl className="meta-grid">
            <div>
              <dt>Name</dt>
              <dd>{account?.displayName}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{account?.email}</dd>
            </div>
            <div>
              <dt>Sign-in mode</dt>
              <dd>Ory / KasiTek identity</dd>
            </div>
            <div>
              <dt>Account created</dt>
              <dd>{formatDate(account?.createdAt)}</dd>
            </div>
          </dl>
          <div className="page-actions">
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await logout();
                navigate("/login");
              }}
            >
              Sign out
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function WorkspaceTab({
  workspaceId,
  name,
  limits,
  isOwner,
  epoch,
  onSaveName,
  onSaveLimits,
  createWorkspace,
}: {
  workspaceId: string;
  name: string;
  limits: WorkspaceLimits;
  isOwner: boolean;
  epoch: number;
  onSaveName: (name: string) => Promise<void>;
  onSaveLimits: (limits: WorkspaceLimits) => Promise<void>;
  createWorkspace: (name: string) => Promise<unknown>;
}) {
  const usageQuery = useQuery(["settings-usage", workspaceId, epoch], (signal) => managedApi.usage(workspaceId, signal));
  const telemetryQuery = useQuery(["settings-telemetry", epoch], (signal) => managedApi.telemetry(signal));
  const [nextName, setNextName] = useState(name);
  const [limitDraft, setLimitDraft] = useState({
    maxCasesPerRun: String(limits.maxCasesPerRun),
    maxConcurrentRuns: String(limits.maxConcurrentRuns),
    maxCostUsd: String(limits.maxCostUsd),
    maxRunsPerDay: String(limits.maxRunsPerDay),
  });
  const [newWorkspace, setNewWorkspace] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const usage = usageQuery.data?.usage;

  const saveName = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("name");
    setNotice(null);
    try {
      await onSaveName(nextName.trim());
      setNotice({ tone: "success", text: "Workspace renamed." });
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const saveLimits = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("limits");
    setNotice(null);
    try {
      const parsed: WorkspaceLimits = {
        maxCasesPerRun: Number(limitDraft.maxCasesPerRun),
        maxConcurrentRuns: Number(limitDraft.maxConcurrentRuns),
        maxCostUsd: Number(limitDraft.maxCostUsd),
        maxRunsPerDay: Number(limitDraft.maxRunsPerDay),
      };
      if (Object.values(parsed).some((value) => !Number.isFinite(value) || value <= 0)) {
        throw new Error("Every limit must be a positive number");
      }
      await onSaveLimits(parsed);
      setNotice({ tone: "success", text: "Usage limits updated." });
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <section className="panel">
        <div className="panel-head">
          <h2>Usage &amp; limits</h2>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <a
              className="btn btn-small"
              href={`${import.meta.env.VITE_CONSOLE_URL ?? "https://console.kasitek.co.za"}/#subscriptions`}
              target="_blank"
              rel="noreferrer"
            >
              Billing &amp; plan →
            </a>
            <button type="button" className="btn btn-small" onClick={usageQuery.reload}>
              Refresh usage
            </button>
          </div>
        </div>
        <ErrorBanner error={usageQuery.error} onRetry={usageQuery.reload} />
        {usage ? (
          <div className="stat-grid stat-grid-tight">
            <div className="stat-card">
              <span className="stat-label">Runs today</span>
              <strong>{usage.runsToday}</strong>
              <small>limit {usage.limits.maxRunsPerDay} / day</small>
            </div>
            <div className="stat-card">
              <span className="stat-label">Active runs</span>
              <strong>{usage.activeRuns}</strong>
              <small>limit {usage.limits.maxConcurrentRuns} concurrent</small>
            </div>
            <div className="stat-card">
              <span className="stat-label">Trials &amp; cost</span>
              <strong>{usage.trialCount}</strong>
              <small>
                {formatUsd(usage.costUsd)} spent · {formatUsd(usage.reservedCostUsd)} reserved
              </small>
            </div>
          </div>
        ) : (
          <Loading />
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Workspace name</h2>
        </div>
        <form className="run-form run-form-inline" onSubmit={saveName}>
          <label className="field">
            <span>Name</span>
            <input type="text" value={nextName} disabled={!isOwner} onChange={(event) => setNextName(event.target.value)} maxLength={80} required />
          </label>
          {isOwner ? (
            <button type="submit" className="btn btn-primary" disabled={busy === "name"}>
              {busy === "name" ? "Saving…" : "Rename workspace"}
            </button>
          ) : (
            <span className="muted small">Only workspace owners can rename the workspace.</span>
          )}
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Execution limits</h2>
        </div>
        <form className="form-stack" onSubmit={saveLimits}>
          <div className="field-row field-row-4">
            <label className="field">
              <span>Max cases per run</span>
              <input type="number" min={1} value={limitDraft.maxCasesPerRun} disabled={!isOwner} onChange={(event) => setLimitDraft({ ...limitDraft, maxCasesPerRun: event.target.value })} />
            </label>
            <label className="field">
              <span>Max concurrent runs</span>
              <input type="number" min={1} value={limitDraft.maxConcurrentRuns} disabled={!isOwner} onChange={(event) => setLimitDraft({ ...limitDraft, maxConcurrentRuns: event.target.value })} />
            </label>
            <label className="field">
              <span>Max cost (USD)</span>
              <input type="number" min={0.0001} step="0.0001" value={limitDraft.maxCostUsd} disabled={!isOwner} onChange={(event) => setLimitDraft({ ...limitDraft, maxCostUsd: event.target.value })} />
            </label>
            <label className="field">
              <span>Max runs per day</span>
              <input type="number" min={1} value={limitDraft.maxRunsPerDay} disabled={!isOwner} onChange={(event) => setLimitDraft({ ...limitDraft, maxRunsPerDay: event.target.value })} />
            </label>
          </div>
          {isOwner ? (
            <div className="page-actions">
              <button type="submit" className="btn" disabled={busy === "limits"}>
                {busy === "limits" ? "Saving…" : "Save limits"}
              </button>
            </div>
          ) : (
            <p className="muted small">Only workspace owners can change execution limits.</p>
          )}
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Create a team workspace</h2>
        </div>
        <p className="muted small">Creates a new workspace where you are the owner. Invite teammates after switching to it.</p>
        <form
          className="run-form run-form-inline"
          onSubmit={async (event) => {
            event.preventDefault();
            const trimmed = newWorkspace.trim();
            if (!trimmed) return;
            setBusy("workspace");
            setNotice(null);
            try {
              await createWorkspace(trimmed);
            } catch (caught) {
              setNotice({ tone: "error", text: errorMessage(caught) });
              setBusy(null);
            }
          }}
        >
          <label className="field">
            <span>Workspace name</span>
            <input type="text" value={newWorkspace} onChange={(event) => setNewWorkspace(event.target.value)} maxLength={80} placeholder="Support quality" />
          </label>
          <button type="submit" className="btn" disabled={busy === "workspace" || !newWorkspace.trim()}>
            {busy === "workspace" ? "Creating…" : "Create workspace"}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Product telemetry &amp; privacy</h2>
        </div>
        {telemetryQuery.data ? (
          <dl className="meta-grid">
            <div>
              <dt>Status</dt>
              <dd>
                {telemetryQuery.data.active
                  ? telemetryQuery.data.debug
                    ? "Active (debug mode — local stderr only)"
                    : "Active"
                  : telemetryQuery.data.enabled
                    ? "Inactive (no endpoint configured)"
                    : `Disabled (${telemetryQuery.data.reason ?? "opt-out"})`}
              </dd>
            </div>
            <div>
              <dt>Opt-out variables</dt>
              <dd>
                <code>{telemetryQuery.data.optOutEnvVars.join(", ")}</code>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="muted small">Telemetry status unavailable from this server.</p>
        )}
        <p className="muted small">
          Anonymous product telemetry records only coarse usage, feature flags, token/cost totals, and scrubbed error
          diagnostics. It never collects prompts, outputs, secrets, workspace names, raw local paths, or IP addresses.
          Self-hosted operators can audit payloads locally with <code>KASITEK_TELEMETRY_DEBUG=1</code> or disable
          telemetry with <code>KASITEK_TELEMETRY=0</code> / <code>DO_NOT_TRACK=1</code>.{" "}
          <a href={telemetryQuery.data?.docsUrl ?? "https://docs.kasitek.co.za/platform/telemetry/"} target="_blank" rel="noreferrer">
            Schema &amp; privacy docs
          </a>
        </p>
      </section>
    </div>
  );
}

function MembersTab({
  workspaceId,
  isOwner,
  epoch,
  accountId,
  initialToken,
  onAccepted,
}: {
  workspaceId: string;
  isOwner: boolean;
  epoch: number;
  accountId: string;
  initialToken: string;
  onAccepted: (workspaceId: string) => Promise<void>;
}) {
  const membersQuery = useQuery(["members", workspaceId, epoch], (signal) => managedApi.members(workspaceId, signal));
  const invitationsQuery = useQuery(["invitations", workspaceId, epoch], (signal) => managedApi.invitations(workspaceId, signal), isOwner);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("editor");
  const [inviteResult, setInviteResult] = useState<{ email: string; token: string; role: string } | null>(null);
  const [acceptToken, setAcceptToken] = useState(initialToken);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; email: string } | null>(null);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("invite");
    setNotice(null);
    try {
      const result = await managedApi.invite(workspaceId, email.trim().toLowerCase(), role);
      setInviteResult({ email: result.invitation.email, token: result.token, role: result.invitation.role });
      setEmail("");
      invitationsQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const accept = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("accept");
    setNotice(null);
    try {
      const result = await managedApi.acceptInvitation(acceptToken.trim());
      setAcceptToken("");
      setNotice({ tone: "success", text: "Invitation accepted." });
      await onAccepted(result.workspaceId);
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const changeRole = async (memberId: string, nextRole: WorkspaceRole) => {
    setBusy(`role-${memberId}`);
    setNotice(null);
    try {
      await managedApi.updateMemberRole(workspaceId, memberId, nextRole);
      membersQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (memberId: string, memberEmail: string) => {
    setRemoveTarget(null);
    setBusy(`remove-${memberId}`);
    setNotice(null);
    try {
      const result = await managedApi.removeMember(workspaceId, memberId);
      setNotice({
        tone: "success",
        text: `${memberEmail} removed. ${result.cancelledRuns} active run(s) cancelled.`,
      });
      membersQuery.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(null);
    }
  };

  const inviteUrl = inviteResult
    ? `${window.location.origin}/login?returnTo=${encodeURIComponent(`/settings?invite=${inviteResult.token}&tab=members`)}`
    : "";

  return (
    <div className="stack">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Accept an invitation</h2>
        </div>
        <p className="muted small">Invitations are tied to your sign-in email address and can be accepted once.</p>
        <form className="run-form run-form-inline" onSubmit={accept}>
          <label className="field field-grow">
            <span>Invitation token</span>
            <input type="text" className="mono" value={acceptToken} onChange={(event) => setAcceptToken(event.target.value)} placeholder="Paste the one-time token" required />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy === "accept" || acceptToken.trim().length < 10}>
            {busy === "accept" ? "Joining…" : "Accept invitation"}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Members</h2>
          <span className="muted small">{membersQuery.data?.members.length ?? 0} member(s)</span>
        </div>
        <ErrorBanner error={membersQuery.error} onRetry={membersQuery.reload} />
        {membersQuery.loading && !membersQuery.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Joined</th>
                  {isOwner ? <th>Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {(membersQuery.data?.members ?? []).map((member) => (
                  <tr key={member.accountId}>
                    <td>
                      <strong>{member.displayName}</strong> {member.accountId === accountId ? <span className="muted small">(you)</span> : null}
                      <div className="muted small">{member.email}</div>
                    </td>
                    <td>
                      {isOwner ? (
                        <select
                          aria-label={`Role for ${member.email}`}
                          value={member.role}
                          disabled={busy === `role-${member.accountId}`}
                          onChange={(event) => changeRole(member.accountId, event.target.value as WorkspaceRole)}
                        >
                          {ROLE_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <RolePill role={member.role} />
                      )}
                    </td>
                    <td>{formatDate(member.createdAt)}</td>
                    {isOwner ? (
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger btn-small"
                          disabled={busy === `remove-${member.accountId}`}
                          onClick={() => setRemoveTarget({ id: member.accountId, email: member.email })}
                        >
                          Remove
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          Roles: <strong>owner</strong> manages members, limits and everything else; <strong>editor</strong> edits suites, targets, secrets and
          baselines; <strong>runner</strong> submits and cancels runs; <strong>viewer</strong> reads results and evidence. Access is re-checked on
          every request.
        </p>
      </section>

      {isOwner ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Invite a teammate</h2>
          </div>
          <form className="run-form run-form-inline" onSubmit={invite}>
            <label className="field">
              <span>Email</span>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder="teammate@example.com" />
            </label>
            <label className="field">
              <span>Role</span>
              <select value={role} onChange={(event) => setRole(event.target.value as WorkspaceRole)}>
                <option value="editor">editor</option>
                <option value="runner">runner</option>
                <option value="viewer">viewer</option>
                <option value="owner">owner</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy === "invite"}>
              {busy === "invite" ? "Inviting…" : "Create invitation"}
            </button>
          </form>
          {inviteResult ? (
            <div className="invite-result">
              <Notice tone="success">
                Invitation created for <strong>{inviteResult.email}</strong> as {inviteResult.role}. The token is shown once.
              </Notice>
              <CopyField value={inviteResult.token} label="token" />
              <CopyField value={inviteUrl} label="link" />
            </div>
          ) : null}
          <ErrorBanner error={invitationsQuery.error} onRetry={invitationsQuery.reload} />
          {(invitationsQuery.data?.invitations.length ?? 0) === 0 ? (
            <p className="muted small">No pending invitations.</p>
          ) : (
            <ul className="simple-list">
              {invitationsQuery.data!.invitations.map((invitation) => (
                <li key={invitation.id}>
                  <div>
                    <strong>{invitation.email}</strong> <RolePill role={invitation.role} />{" "}
                    <span className="muted small">{invitation.acceptedAt ? "accepted" : `expires ${formatDate(invitation.expiresAt)}`}</span>
                  </div>
                  {!invitation.acceptedAt ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={async () => {
                        try {
                          await managedApi.revokeInvitation(workspaceId, invitation.id);
                          invitationsQuery.reload();
                        } catch (caught) {
                          setNotice({ tone: "error", text: errorMessage(caught) });
                        }
                      }}
                    >
                      Revoke
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {removeTarget ? (
        <ConfirmDialog
          title={`Remove ${removeTarget.email}?`}
          confirmLabel="Remove member"
          danger
          busy={busy === `remove-${removeTarget.id}`}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => remove(removeTarget.id, removeTarget.email)}
        >
          They lose access to this workspace immediately. Their queued and running runs will be cancelled.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function SecretsTab({ workspaceId, epoch }: { workspaceId: string; epoch: number }) {
  const query = useQuery(["secrets", workspaceId, epoch], (signal) => managedApi.secrets(workspaceId, signal));
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await managedApi.setSecret(workspaceId, name.trim(), value);
      setNotice({ tone: "success", text: `Secret "${name.trim()}" stored. Values are write-only and never displayed again.` });
      setName("");
      setValue("");
      query.reload();
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <section className="panel">
        <div className="panel-head">
          <h2>Add or rotate a secret</h2>
        </div>
        <p className="muted small">
          Secrets are encrypted at rest with the deployment key. HTTP targets reference them by name and receive them only inside the worker at
          execution time.
        </p>
        <form className="run-form run-form-inline" onSubmit={save}>
          <label className="field">
            <span>Name</span>
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} pattern="[a-zA-Z0-9_.-]{1,80}" required placeholder="agent-api-key" />
          </label>
          <label className="field">
            <span>Value</span>
            <input type="password" autoComplete="new-password" value={value} onChange={(event) => setValue(event.target.value)} required />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Storing…" : "Store secret"}
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Workspace secrets</h2>
        </div>
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {query.loading && !query.data ? (
          <Loading />
        ) : (query.data?.secrets.length ?? 0) === 0 ? (
          <EmptyState title="No secrets stored">Add one above, then select it in an HTTP target configuration.</EmptyState>
        ) : (
          <ul className="simple-list">
            {query.data!.secrets.map((secret) => (
              <li key={secret.name}>
                <div>
                  <strong className="mono">{secret.name}</strong>
                  <div className="muted small">
                    Updated {formatDate(secret.updatedAt)} · value hidden
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-small"
                  onClick={() => setDeleteTarget(secret.name)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete secret "${deleteTarget}"?`}
          confirmLabel="Delete secret"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async () => {
            const secretName = deleteTarget;
            setDeleteTarget(null);
            try {
              await managedApi.deleteSecret(workspaceId, secretName);
              query.reload();
            } catch (caught) {
              setNotice({ tone: "error", text: errorMessage(caught) });
            }
          }}
        >
          Targets referencing it will fail until updated. Stored secret values cannot be recovered.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function AuditTab({ workspaceId, epoch }: { workspaceId: string; epoch: number }) {
  const query = useQuery(["audit", workspaceId, epoch], (signal) => managedApi.audit(workspaceId, 100, signal));
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Audit events</h2>
        <button type="button" className="btn btn-small" onClick={query.reload}>
          Refresh
        </button>
      </div>
      <ErrorBanner error={query.error} onRetry={query.reload} />
      {query.loading && !query.data ? (
        <Loading />
      ) : (query.data?.events.length ?? 0) === 0 ? (
        <EmptyState title="No audit events yet">Workspace activity such as runs, invitations and secret changes appears here.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {query.data!.events.map((event) => (
                <tr key={event.id}>
                  <td>{formatDate(event.createdAt)}</td>
                  <td>
                    <code>{event.action}</code>
                  </td>
                  <td>
                    {event.targetType}
                    {event.targetId ? ` · ${event.targetId.slice(0, 8)}` : ""}
                  </td>
                  <td className="mono small">{Object.keys(event.metadata).length ? JSON.stringify(event.metadata) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
