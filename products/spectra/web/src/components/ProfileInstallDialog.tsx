import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import {
  buildManageOnServerUrl,
  buildRunEvaluationHref,
  buildServerSetupUrl,
  clearInstallDraft,
  createInstallIdempotencyKey,
  destinationOptionLabel,
  effectiveRequirementStatus,
  emptyInstallDraft,
  installBlockers,
  installDraftStorageKey,
  installRequestSelections,
  loadInstallDraft,
  permissionApprovalIds,
  requirementAccountLabel,
  requirementSelectedOption,
  requirementStatusLabel,
  safeExternalUrl,
  saveInstallDraft,
  selectInstallDestination,
  selectedRequirementToolId,
  setInstallSelection,
  setInstallSkipped,
  type InstallDraft,
  type InstallDestination,
  type InstallPreview,
  type InstallRequirement,
  type InstallRequirementStatus,
  type ProfileInstallation,
} from "../lib/profile-install";
import { useQuery } from "../lib/useQuery";
import { useWorkflow } from "../state/workflow";
import { ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "./ui";
import { ActionFeedback, MetaGrid, useAction } from "./workflow";

type InstallDialogMode = "install" | "upgrade" | "rebind";
const EMPTY_SELECT_VALUE = "__spectra_install_empty__";

function sessionStorageOrNull(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function domIdPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

function statusVisualToken(status: InstallRequirementStatus): string {
  switch (status) {
    case "ready":
      return "completed";
    case "pending":
    case "reconnect":
      return "running";
    case "choose_account":
    case "connect":
    case "unknown":
      return "queued";
    case "insufficient_permission":
    case "unsupported":
      return "failed";
    case "skipped":
      return "cancelled";
    default:
      return "queued";
  }
}

function RequirementStatusBadge({ status }: { status: InstallRequirementStatus }) {
  return <span className={`status-pill status-${statusVisualToken(status)}`}>{requirementStatusLabel(status)}</span>;
}

function optionLabel(option: { destinationToolId: string; label: string; accountLabel?: string }): string {
  const account = option.accountLabel ? `${option.accountLabel} · ` : "";
  return `${account}${option.label} (${option.destinationToolId})`;
}

function InstallRequirementRow({
  requirement,
  draft,
  busy,
  destination,
  onSelect,
  onToggleSkip,
  onStartOauth,
}: {
  requirement: InstallRequirement;
  draft: InstallDraft;
  busy: boolean;
  destination: InstallDestination | null;
  onSelect: (requirementId: string, destinationToolId: string) => void;
  onToggleSkip: (requirementId: string, skipped: boolean) => void;
  onStartOauth: (requirement: InstallRequirement) => void;
}) {
  const status = effectiveRequirementStatus(requirement, draft);
  const skipped = status === "skipped";
  const selectedId = selectedRequirementToolId(requirement, draft);
  const selectedOption = requirementSelectedOption(requirement, draft);
  const accountLabel = requirementAccountLabel(requirement, draft);
  const action = requirement.action;
  const needsAction = status !== "ready" && status !== "pending" && status !== "skipped";
  const showSelect = !skipped && (
    requirement.options.length > 1
    || (requirement.options.length === 1 && status !== "ready")
    || action?.kind === "choose_account"
    || status === "choose_account"
  );
  const setupUrl = buildServerSetupUrl(destination);
  const selectId = `install-requirement-${domIdPart(requirement.id)}`;
  const needExternalHandoff = action && (action.kind === "connect" || action.kind === "reconnect" || action.kind === "manual_setup");
  const actionLabel = action?.label || (action?.kind === "reconnect" || status === "reconnect" ? "Reconnect" : action?.kind === "manual_setup" ? "Set up on server" : "Connect");
  return (
    <div className="revision-row" data-testid={`install-requirement-${requirement.id}`}>
      <div className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <strong>{requirement.label}</strong>
          {requirement.kind ? <span className="chip">{requirement.kind.replace(/_/g, " ")}</span> : null}
          <span className="chip">{requirement.required ? "Required" : "Optional"}</span>
          <RequirementStatusBadge status={status} />
        </div>
        {requirement.toolName && requirement.toolName !== requirement.label ? (
          <div className="muted small"><code>{requirement.toolName}</code></div>
        ) : null}
        {!skipped && selectedId ? (
          <div className="muted small">
            {accountLabel || selectedOption?.label || requirement.selectedToolLabel || "Selected"} · <code>{selectedId}</code>
          </div>
        ) : skipped ? (
          <div className="muted small">Skipped</div>
        ) : (
          <div className="muted small">{requirementStatusLabel(status)}</div>
        )}
        {requirement.detail ? <div className="muted small">{requirement.detail}</div> : null}
        {action?.note && needsAction ? <div className="muted small">{action.note}</div> : null}
        {showSelect ? (
          <div className="field">
            <Label htmlFor={selectId}>Account</Label>
            <Select
              value={selectedId || EMPTY_SELECT_VALUE}
              onValueChange={(value) => onSelect(requirement.id, value === EMPTY_SELECT_VALUE ? "" : value)}
              disabled={busy}
            >
              <SelectTrigger id={selectId} aria-label={`${requirement.label} account`} className="w-full">
                <SelectValue placeholder="Choose account…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_SELECT_VALUE}>Choose account…</SelectItem>
                {selectedId && !requirement.options.some((option) => option.destinationToolId === selectedId) ? (
                  <SelectItem value={selectedId}>{selectedId}</SelectItem>
                ) : null}
                {requirement.options.map((option) => (
                  <SelectItem key={`${option.accountId ?? ""}:${option.destinationToolId}`} value={option.destinationToolId}>
                    {optionLabel(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {needsAction ? (
          <div className="chip-row" style={{ margin: 0 }}>
            {needExternalHandoff && action?.url ? (
              <Button asChild variant="outline" size="sm">
                <a href={action.url} target="_blank" rel="noopener noreferrer">
                  {actionLabel}
                </a>
              </Button>
            ) : null}
            {needExternalHandoff && !action?.url && action?.kind !== "manual_setup" ? (
              <Button variant="outline" size="sm" type="button" onClick={() => onStartOauth(requirement)} disabled={busy}>
                {actionLabel}
              </Button>
            ) : null}
            {!action && (status === "connect" || status === "reconnect") ? (
              <Button variant="outline" size="sm" type="button" onClick={() => onStartOauth(requirement)} disabled={busy}>
                {status === "reconnect" ? "Reconnect" : "Connect"}
              </Button>
            ) : null}
            {setupUrl ? (
              <Button asChild variant="ghost" size="sm">
                <a href={setupUrl} target="_blank" rel="noopener noreferrer">
                  Manage on server
                </a>
              </Button>
            ) : null}
          </div>
        ) : null}
        {!requirement.required ? (
          <div className="field-check" style={{ justifyContent: "flex-start" }}>
            <Checkbox
              id={`${selectId}-skip`}
              checked={skipped}
              onCheckedChange={(checked) => onToggleSkip(requirement.id, checked === true)}
              disabled={busy}
            />
            <Label htmlFor={`${selectId}-skip`}>Skip optional tool</Label>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function permissionEndpointLabel(entry?: { label?: string; destinationToolId?: string; accountLabel?: string }): string {
  if (!entry) return "—";
  const parts = [entry.accountLabel, entry.label ?? entry.destinationToolId].filter(Boolean);
  return parts.join(" · ") || "—";
}

export function ProfileInstallDialog({
  profileId,
  profileName,
  revision,
  revisions = [],
  mode = "install",
  installation,
  onClose,
  onChanged,
}: {
  profileId: string;
  profileName: string;
  revision: number;
  revisions?: number[];
  mode?: InstallDialogMode;
  installation?: ProfileInstallation | null;
  onClose: () => void;
  onChanged?: (installation: ProfileInstallation) => void;
}) {
  const { client, sourceKey, epoch } = useWorkflow();
  const lifecycle = mode !== "install";
  const installationId = installation?.id ?? "";
  const latestRevision = revisions.length > 0 ? Math.max(...revisions) : revision;
  const [targetRevision, setTargetRevision] = useState(() => {
    if (mode === "upgrade") return latestRevision;
    if (mode === "rebind") return installation?.profileRevision || revision;
    return revision;
  });
  const storageKey = installDraftStorageKey(
    sourceKey,
    lifecycle ? `${profileId}:${mode}:${installationId}` : profileId,
    lifecycle ? 0 : revision,
  );
  const [draft, setDraft] = useState<InstallDraft>(() => {
    const stored = loadInstallDraft(sessionStorageOrNull(), storageKey);
    if (stored) {
      if (installation) return { ...stored, connectionId: installation.connectionId };
      return stored;
    }
    if (installation) {
      return {
        connectionId: installation.connectionId,
        selections: Object.fromEntries(
          installation.bindings.map((binding): [string, string] => [binding.requirementId, binding.destinationToolId]),
        ),
        skipped: [...installation.skippedToolConfigIds],
      };
    }
    return emptyInstallDraft();
  });
  const [result, setResult] = useState<{ installation: ProfileInstallation; replayed: boolean } | null>(null);
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);
  const action = useAction();
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const dialogBodyRef = useRef<HTMLDivElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const restoreDialogFocus = (preferLast = true) => {
    if (typeof document === "undefined") return;
    const dialogEl = dialogBodyRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialogEl) return;
    const active = document.activeElement;
    const lost = !active || active === document.body || active === document.documentElement;
    if (!lost && !(preferLast && active === dialogEl)) return;
    if (preferLast) {
      const last = lastFocusedRef.current;
      if (
        last
        && last.isConnected
        && dialogEl.contains(last)
        && !last.matches(":disabled")
        && last.getAttribute("aria-disabled") !== "true"
      ) {
        last.focus({ preventScroll: true });
        return;
      }
    }
    if (lost) dialogEl.focus({ preventScroll: true });
  };

  const destinationsQuery = useQuery(
    ["profile-install-destinations", sourceKey, epoch],
    (signal) => client.profileInstallDestinations(signal),
  );
  const destinations = destinationsQuery.data ?? [];
  const selectionKey = JSON.stringify(draft.selections);
  const skipKey = JSON.stringify([...draft.skipped].sort());
  const previewEnabled = Boolean(draft.connectionId) && !result;
  const previewQuery = useQuery(
    [
      "profile-install-preview",
      sourceKey,
      epoch,
      profileId,
      mode,
      installationId,
      targetRevision,
      draft.connectionId,
      selectionKey,
      skipKey,
    ],
    () => {
      const selections = Object.keys(draft.selections).length > 0 ? draft.selections : undefined;
      const skippedToolConfigIds = draft.skipped.length > 0 ? draft.skipped : undefined;
      if (mode === "upgrade" && installationId) {
        return client.previewProfileInstallationUpgrade(installationId, {
          revision: targetRevision,
          ...(selections ? { selections } : {}),
          ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
        });
      }
      if (mode === "rebind" && installationId) {
        return client.previewProfileInstallationRebind(installationId, {
          revision: targetRevision,
          ...(selections ? { selections } : {}),
          ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
        });
      }
      return client.previewProfileInstall(profileId, targetRevision, {
        connectionId: draft.connectionId,
        ...(selections ? { selections } : {}),
        ...(skippedToolConfigIds ? { skippedToolConfigIds } : {}),
      });
    },
    previewEnabled,
  );

  const previewRaw = previewQuery.data;
  const activePreview: InstallPreview | null =
    previewRaw && previewRaw.connectionId === draft.connectionId && previewRaw.revision === targetRevision
      ? previewRaw
      : null;
  const selectedDestination: InstallDestination | null =
    destinations.find((destination) => destination.connectionId === draft.connectionId)
    ?? activePreview?.destination
    ?? null;
  const destination = selectedDestination;
  const setupUrl = buildServerSetupUrl(destination, installation);
  const blockers = activePreview ? installBlockers(activePreview, draft, { profileId, revision: targetRevision }) : [];
  const approvalIds = activePreview ? permissionApprovalIds(activePreview) : [];
  const approvalsOk = approvalIds.every((id) => (draft.approvedPermissions ?? []).includes(id));
  const ready = Boolean(activePreview) && !previewQuery.error && blockers.length === 0 && approvalsOk;

  useEffect(() => {
    saveInstallDraft(sessionStorageOrNull(), storageKey, draft);
  }, [draft, storageKey]);

  useEffect(() => {
    if (!activePreview) return;
    const known = new Set(activePreview.requirements.map((requirement) => requirement.id));
    setDraft((current) => {
      const selectionEntries = Object.entries(current.selections).filter(([id]) => known.has(id));
      const skipped = current.skipped.filter((id) => known.has(id));
      if (selectionEntries.length === Object.keys(current.selections).length && skipped.length === current.skipped.length) return current;
      return { ...current, selections: Object.fromEntries(selectionEntries), skipped };
    });
  }, [activePreview]);

  useEffect(() => {
    const refreshOnReturn = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      destinationsQuery.reload();
      previewQuery.reload();
      setDraft((current) => (current.approvedPermissions?.length ? { ...current, approvedPermissions: [] } : current));
      restoreDialogFocus(true);
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => restoreDialogFocus(true));
      }
    };
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [destinationsQuery.reload, previewQuery.reload]);

  useEffect(() => {
    restoreDialogFocus(!action.busy && !previewQuery.loading);
  }, [action.busy, previewQuery.loading, Boolean(result)]);

  const updateDraft = (updater: (current: InstallDraft) => InstallDraft) => {
    setHandoffMessage(null);
    setHandoffUrl(null);
    setDraft((current) => ({ ...updater(current), approvedPermissions: [] }));
  };

  const selectDestination = (connectionId: string) => {
    updateDraft((current) => selectInstallDestination(current, connectionId));
  };

  const selectRequirement = (requirementId: string, destinationToolId: string) => {
    updateDraft((current) => setInstallSelection(current, requirementId, destinationToolId));
  };

  const toggleSkip = (requirementId: string, skipped: boolean) => {
    updateDraft((current) => setInstallSkipped(current, requirementId, skipped));
  };

  const setApprovedPermissions = (checked: boolean) => {
    setDraft((current) => ({ ...current, approvedPermissions: checked ? approvalIds : [] }));
  };

  const startOauth = async (requirement: InstallRequirement) => {
    const selectedOption = requirementSelectedOption(requirement, draft);
    const mcpConnectionId =
      requirement.action?.mcpConnectionId
      ?? selectedOption?.accountId
      ?? requirement.options.find((option) => option.accountId)?.accountId
      ?? requirement.id;
    const started = await action.run(() =>
      client.startProfileInstallOauth({ connectionId: draft.connectionId, mcpConnectionId }),
    );
    if (!started) return;
    setDraft((current) => (current.approvedPermissions?.length ? { ...current, approvedPermissions: [] } : current));
    if (started.status === "connected") {
      setHandoffMessage("Account connected.");
      setHandoffUrl(null);
      destinationsQuery.reload();
      previewQuery.reload();
      return;
    }
    const url = safeExternalUrl(started.authorizationUrl);
    setHandoffUrl(url ?? null);
    setHandoffMessage(url ? "Authorization required." : "Authorization did not return a URL. Manage the account on the server.");
    if (url && typeof window !== "undefined") {
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (opened) opened.opener = null;
    }
  };

  const submit = async () => {
    if (!activePreview || action.busy || !ready) return;
    const requestSelections = installRequestSelections(activePreview, draft);
    const fingerprint = JSON.stringify({
      mode,
      installationId,
      profileId,
      revision: targetRevision,
      connectionId: draft.connectionId,
      selections: requestSelections.selections,
      skippedToolConfigIds: requestSelections.skippedToolConfigIds,
      approvedPermissions: lifecycle ? approvalIds : [],
    });
    if (idempotencyRef.current?.fingerprint !== fingerprint) {
      idempotencyRef.current = { fingerprint, key: createInstallIdempotencyKey() };
    }
    const idempotencyKey = idempotencyRef.current.key;
    const outcome = await action.run(async () => {
      if (mode === "upgrade" && installationId) {
        return await client.upgradeProfileInstallation(installationId, {
          revision: targetRevision,
          ...requestSelections,
          approvedPermissions: approvalIds,
          idempotencyKey,
        });
      }
      if (mode === "rebind" && installationId) {
        return await client.rebindProfileInstallation(installationId, {
          revision: targetRevision,
          ...requestSelections,
          approvedPermissions: approvalIds,
          idempotencyKey,
        });
      }
      return await client.installProfile(profileId, {
        revision: targetRevision,
        connectionId: draft.connectionId,
        ...requestSelections,
        idempotencyKey,
      });
    });
    if (!outcome) return;
    idempotencyRef.current = null;
    clearInstallDraft(sessionStorageOrNull(), storageKey);
    setResult(outcome);
    onChanged?.(outcome.installation);
  };

  const close = () => {
    if (action.busy) return;
    onClose();
  };

  const dialogTitle = mode === "upgrade" ? "Upgrade installation" : mode === "rebind" ? "Rebind installation" : "Install on server";
  const submitLabel = action.busy
    ? mode === "install" ? "Installing…" : mode === "upgrade" ? "Upgrading…" : "Rebinding…"
    : mode === "install" ? "Install profile" : mode === "upgrade" ? "Approve and upgrade" : "Rebind installation";

  if (result) {
    const installed = result.installation;
    const installedDestination = destinations.find((entry) => entry.connectionId === installed.connectionId) ?? activePreview?.destination ?? null;
    const manageUrl = buildManageOnServerUrl(installed, installedDestination);
    const runHref = buildRunEvaluationHref(installed.profileId || profileId, installed.profileRevision, "", installed);
    return (
      <Modal title={dialogTitle} onClose={close} wide>
        <div
          ref={dialogBodyRef}
          className="stack"
          data-testid="profile-install-result"
          onFocusCapture={(event) => {
            if (event.target instanceof HTMLElement) lastFocusedRef.current = event.target;
          }}
        >
          <Notice tone="success">
            {mode === "upgrade" ? "Installation upgraded." : mode === "rebind" ? "Installation rebound." : "Profile installed on server."}
            {result.replayed ? " Existing result reused." : ""}
          </Notice>
          <MetaGrid
            entries={[
              ["Server", <span key="server">{installedDestination?.label ?? installed.destinationLabel ?? installed.connectionId}</span>],
              ["Workspace", <code key="workspace">{installed.workspaceId ?? "—"}</code>],
              ["Tenant", <code key="tenant">{installed.references.tenantId ?? installed.tenantId ?? "—"}</code>],
              ["Profile", <span key="profile">{installed.profileId} · r{installed.profileRevision}</span>],
              ["Agent", <code key="agent">{installed.references.agentId || installed.agentId || "—"}</code>],
              [
                "Version",
                installed.versionId
                  ? <code key="version">{installed.versionId}</code>
                  : <span key="version">{installed.version !== undefined ? `v${installed.version}` : "—"}</span>,
              ],
              ["Deployment", <code key="deployment">{installed.references.deploymentId ?? installed.deploymentId ?? "—"}</code>],
              ["Installed", formatDate(installed.createdAt)],
              [
                "Skipped",
                installed.skippedToolConfigIds.length > 0
                  ? <span key="skipped">{installed.skippedToolConfigIds.join(", ")}</span>
                  : <span key="skipped">None</span>,
              ],
            ]}
          />
          <div className="modal-actions">
            <Button variant="outline" type="button" onClick={close}>
              Done
            </Button>
            <Button asChild variant="outline">
              <Link to={runHref} onClick={close}>
                Run evaluation
              </Link>
            </Button>
            {installed.capabilities.manageOnServer ? (
              manageUrl ? (
                <Button asChild variant="default">
                  <a href={manageUrl} target="_blank" rel="noopener noreferrer">
                    Manage on server
                  </a>
                </Button>
              ) : (
                <Button variant="outline" type="button" disabled title="Server URL is unavailable">
                  Manage on server
                </Button>
              )
            ) : null}
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={dialogTitle} onClose={close} wide>
      <div
        ref={dialogBodyRef}
        className="stack"
        onFocusCapture={(event) => {
          if (event.target instanceof HTMLElement) lastFocusedRef.current = event.target;
        }}
      >
        <div className="muted small">
          <strong>{profileName}</strong> · r{targetRevision}
        </div>
        {mode === "upgrade" && revisions.length > 1 ? (
          <div className="field">
            <Label htmlFor="profile-install-upgrade-revision">Profile revision</Label>
            <Select
              value={String(targetRevision)}
              onValueChange={(value) => {
                setTargetRevision(Number(value) || targetRevision);
                setDraft((current) => ({ ...current, approvedPermissions: [] }));
              }}
              disabled={action.busy}
            >
              <SelectTrigger id="profile-install-upgrade-revision" aria-label="Profile revision" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set(revisions)].sort((a, b) => b - a).map((value) => (
                  <SelectItem key={value} value={String(value)}>
                    r{value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {!lifecycle ? (
          <div className="field">
            <Label htmlFor="profile-install-destination">Destination server / workspace</Label>
            <Select
              value={draft.connectionId || EMPTY_SELECT_VALUE}
              onValueChange={(value) => selectDestination(value === EMPTY_SELECT_VALUE ? "" : value)}
              disabled={action.busy || destinationsQuery.loading}
            >
              <SelectTrigger id="profile-install-destination" aria-label="Destination server and workspace" className="w-full">
                <SelectValue placeholder="Select server…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_SELECT_VALUE}>Select server…</SelectItem>
                {draft.connectionId && !destinations.some((entry) => entry.connectionId === draft.connectionId) ? (
                  <SelectItem value={draft.connectionId}>{draft.connectionId} (unavailable)</SelectItem>
                ) : null}
                {destinations.map((entry) => (
                  <SelectItem key={entry.connectionId} value={entry.connectionId}>
                    {destinationOptionLabel(entry)}{entry.status !== "ready" ? ` · ${requirementStatusLabel(entry.status)}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <ErrorBanner error={destinationsQuery.error} onRetry={destinationsQuery.reload} />
        {destinationsQuery.loading && destinations.length === 0 ? <Loading label="Loading destinations…" /> : null}
        {!lifecycle && !destinationsQuery.loading && !destinationsQuery.error && destinations.length === 0 ? (
          <Notice tone="warning">
            No agent servers connected. <Link to="/connections" onClick={close}>Connections</Link>
          </Notice>
        ) : null}
        {destination ? (
          <div className="new-run-summary">
            <div className="chip-row" style={{ margin: 0 }}>
              <RequirementStatusBadge status={destination.status} />
              {destination.role ? <span className="chip">{destination.role}</span> : null}
              {destination.serverVersion ? <span className="chip">server {destination.serverVersion}</span> : null}
            </div>
            <div className="muted small">
              <strong>{destination.label}</strong>
              {destination.tenantId ? <> · workspace <code>{destination.tenantId}</code></> : null}
              {destination.principalId ? <> · account <code>{destination.principalId}</code></> : null}
            </div>
            {destination.health?.message ? <div className="muted small">{destination.health.message}</div> : null}
            {destination.status !== "ready" ? (
              <div className="chip-row" style={{ margin: 0 }}>
                {setupUrl ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={setupUrl} target="_blank" rel="noopener noreferrer">
                      Manage on server
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : lifecycle && installation ? (
          <div className="new-run-summary">
            <strong>{installation.connectionId}</strong>
          </div>
        ) : null}
        <div className="panel-head" style={{ paddingBottom: 0, borderBottom: 0 }}>
          <h2>Requirements</h2>
          <div className="chip-row" style={{ margin: 0 }}>
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => {
                setHandoffMessage(null);
                setHandoffUrl(null);
                destinationsQuery.reload();
                previewQuery.reload();
                setDraft((current) => (current.approvedPermissions?.length ? { ...current, approvedPermissions: [] } : current));
              }}
              disabled={action.busy || destinationsQuery.loading || previewQuery.loading}
            >
              Refresh
            </Button>
          </div>
        </div>
        {!draft.connectionId ? <div className="muted small">{lifecycle ? "No destination connection." : "Select a destination server."}</div> : null}
        <ErrorBanner error={previewQuery.error} onRetry={previewQuery.reload} />
        {action.error ? null : handoffMessage ? (
          <Notice tone="info">
            {handoffMessage}{" "}
            {handoffUrl ? (
              <a href={handoffUrl} target="_blank" rel="noopener noreferrer">
                Finish authorization
              </a>
            ) : null}
          </Notice>
        ) : null}
        <ActionFeedback error={action.error} />
        {previewQuery.loading && !activePreview && draft.connectionId ? <Loading label="Checking destination…" /> : null}
        {activePreview ? (
          activePreview.requirements.length > 0 ? (
            <div className="revision-list">
              {activePreview.requirements.map((requirement) => (
                <InstallRequirementRow
                  key={requirement.id}
                  requirement={requirement}
                  draft={draft}
                  busy={action.busy || previewQuery.loading}
                  destination={destination}
                  onSelect={selectRequirement}
                  onToggleSkip={toggleSkip}
                  onStartOauth={(entry) => {
                    void startOauth(entry);
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="muted small">No tool requirements.</div>
          )
        ) : null}
        {activePreview ? (
          <div className="stack" style={{ gap: 10 }}>
            {(activePreview.addedPermissions.length > 0 || activePreview.permissionChanges.length > 0) ? (
              <div className="new-run-summary">
                <strong>Permission changes</strong>
                {activePreview.permissionChanges.length > 0 ? (
                  <div className="revision-list">
                    {activePreview.permissionChanges.map((entry, index) => (
                      <div className="revision-row" key={`${entry.requirementId}-${index}`}>
                        <div>
                          <strong>{entry.label ?? entry.requirementId}</strong>
                          <div className="muted small">
                            {entry.change ? `${entry.change} · ` : ""}
                            {permissionEndpointLabel(entry.from)} → {permissionEndpointLabel(entry.to)}
                          </div>
                          {entry.detail ? <div className="muted small">{entry.detail}</div> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {activePreview.addedPermissions.length > 0 ? (
                  <div className="stack" style={{ gap: 6 }}>
                    <span className="muted small">Added access</span>
                    <ul className="simple-list">
                      {activePreview.addedPermissions.map((permission) => (
                        <li key={`${permission.requirementId}:${permission.destinationToolId ?? ""}`}>
                          <span>
                            {permission.label}
                            {permission.accountLabel ? ` · ${permission.accountLabel}` : ""}
                          </span>
                          <span className="muted small"><code>{permission.destinationToolId ?? permission.requirementId}</code></span>
                        </li>
                      ))}
                    </ul>
                    <div className="field-check" style={{ justifyContent: "flex-start" }}>
                      <Checkbox
                        id="profile-install-approve-added"
                        checked={approvalIds.length > 0 && approvalsOk}
                        onCheckedChange={(checked) => setApprovedPermissions(checked === true)}
                        disabled={action.busy}
                      />
                      <Label htmlFor="profile-install-approve-added">Approve added access</Label>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="new-run-summary">
              <strong>Summary</strong>
              <MetaGrid
                entries={[
                  ["Destination", <span key="destination">{destination?.label ?? draft.connectionId}</span>],
                  ["Workspace", <code key="workspace">{destination?.tenantId ?? installation?.tenantId ?? "—"}</code>],
                  ["Revision", <span key="revision">r{targetRevision}{activePreview.contentHash ? <> · <code>{activePreview.contentHash.slice(0, 12)}</code></> : null}</span>],
                  [
                    "Skipped",
                    activePreview.requirements.filter((requirement) => effectiveRequirementStatus(requirement, draft) === "skipped").length > 0
                      ? <span key="skipped">{activePreview.requirements.filter((requirement) => effectiveRequirementStatus(requirement, draft) === "skipped").map((requirement) => requirement.label).join(", ")}</span>
                      : <span key="skipped">None</span>,
                  ],
                ]}
              />
              {activePreview.requirements.length > 0 ? (
                <div className="stack" style={{ gap: 4 }}>
                  <span className="muted small">Permissions</span>
                  <ul className="simple-list">
                    {activePreview.requirements.map((requirement) => {
                      const status = effectiveRequirementStatus(requirement, draft);
                      const toolId = selectedRequirementToolId(requirement, draft);
                      const account = requirementAccountLabel(requirement, draft);
                      return (
                        <li key={requirement.id}>
                          <span>{requirement.label}{requirement.required ? "" : " (optional)"}</span>
                          <span className="muted small">
                            {status === "skipped"
                              ? "Skipped"
                              : toolId
                                ? <>{account ? `${account} · ` : ""}<code>{toolId}</code></>
                                : requirementStatusLabel(status)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              {activePreview.warnings.length > 0 ? (
                <Notice tone="warning">
                  <ul className="simple-list">
                    {activePreview.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {blockers.length > 0 ? (
                <Notice tone="warning">
                  <ul className="simple-list">
                    {blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {activePreview.checks.length > 0 ? (
                <Disclosure summaryClassName="small muted" summary="Checks">
                  <ul className="simple-list">
                    {activePreview.checks.map((check, index) => (
                      <li key={`${check.name ?? "check"}-${index}`}>
                        <span>{check.name ?? "Check"}</span>
                        <span className="muted small">
                          {check.ok === undefined ? "" : check.ok ? "ok" : "failed"}
                          {check.message ? ` · ${check.message}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              ) : null}
            </div>
          </div>
        ) : null}
        <div className="modal-actions">
          <Button variant="outline" type="button" onClick={close} disabled={action.busy}>
            Cancel
          </Button>
          <Button variant="default" type="button" onClick={() => void submit()} disabled={!ready || action.busy || previewQuery.loading}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
