import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "../../lib/useQuery";
import { useDirtyFlag, useWorkflow } from "../../state/workflow";
import type { JsonObject, ProfilePreflight } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Modal, Notice, StatusPill } from "../../components/ui";
import {
  ActionFeedback,
  CapabilityBanner,
  ConfirmDialog,
  JsonEditor,
  JsonPreview,
  MetaGrid,
  PageIntro,
  downloadBlob,
  parseJsonObject,
  useAction,
} from "../../components/workflow";
import { isUnsupportedError } from "../../lib/workflow";

function pretty(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
}

function lineDiff(before: string, after: string): Array<{ kind: "same" | "add" | "remove"; text: string }> {
  const a = before.split("\n");
  const b = after.split("\n");
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: Array<{ kind: "same" | "add" | "remove"; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: "remove", text: a[i] });
      i += 1;
    } else {
      out.push({ kind: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) out.push({ kind: "remove", text: a[i++] });
  while (j < b.length) out.push({ kind: "add", text: b[j++] });
  return out;
}

/* -------------------------------------------------------------------- list */

export function ProfilesPage() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const [includeArchived, setIncludeArchived] = useState(false);
  const [lifecycle, setLifecycle] = useState("");
  const [suiteFilter, setSuiteFilter] = useState("");
  const [planFilter, setPlanFilter] = useState("");
  const [baselineFilter, setBaselineFilter] = useState("");
  const [q, setQ] = useState("");
  const suitesQuery = useQuery(["profile-filter-suites", sourceKey, epoch], (signal) => client.listSuites(signal));
  const plansQuery = useQuery(["profile-filter-plans", sourceKey, epoch], (signal) => client.listPlans(true, signal));
  const suites = suitesQuery.data ?? [];
  const plans = plansQuery.data ?? [];
  const query = useQuery(
    ["profiles", sourceKey, epoch, includeArchived, lifecycle, suiteFilter, planFilter, baselineFilter],
    (signal) =>
      client.listProfiles(
        {
          includeArchived,
          ...(lifecycle ? { lifecycle } : {}),
          ...(suiteFilter ? { suiteId: suiteFilter } : {}),
          ...(planFilter ? { planId: planFilter } : {}),
          ...(baselineFilter ? { baselineStatus: baselineFilter } : {}),
        },
        signal,
      ),
  );
  const profiles = useMemo(() => {
    const items = query.data ?? [];
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      [item.id, item.name, item.description, item.lifecycle, item.linkedSuiteIds.join(" ")].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
  }, [query.data, q]);

  const action = useAction();
  const [createOpen, setCreateOpen] = useState(false);
  const [createId, setCreateId] = useState("");
  const [createText, setCreateText] = useState(() => pretty(client.newProfileTemplate("")));
  const [createPublish, setCreatePublish] = useState(mode === "managed");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<Record<string, unknown> | null>(null);
  const navigate = useNavigate();

  const createProfile = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseJsonObject(createText);
    if (!parsed.ok) {
      action.clear();
      return;
    }
    const draft: JsonObject = { ...parsed.value };
    if (createId.trim()) draft.id = createId.trim();
    const result = await action.run(
      () =>
        client.createProfile({
          draft,
          ...(createId.trim() ? { id: createId.trim() } : {}),
          publish: mode === "managed" ? createPublish : true,
        }),
      "Profile created.",
    );
    if (result?.id) {
      setCreateOpen(false);
      navigate(`${base}/profiles/${encodeURIComponent(result.id)}`);
    }
  };

  const previewImport = async () => {
    const parsed = parseJsonObject(importText);
    if (!parsed.ok) {
      action.clear();
      return;
    }
    const result = await action.run(() => client.importProfile(parsed.value, true));
    if (result) setImportPreview(result);
  };

  const commitImport = async () => {
    const parsed = parseJsonObject(importText);
    if (!parsed.ok) return;
    const result = await action.run(() => client.importProfile(parsed.value, false), "Profile imported.");
    if (result) {
      setImportOpen(false);
      setImportPreview(null);
      query.reload();
    }
  };

  return (
    <div className="page">
      <PageIntro
        eyebrow="Agent profiles"
        title="Agent profiles & revisions"
        actions={
          canEdit ? (
            <>
              <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                Import
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
                New profile
              </button>
            </>
          ) : null
        }
      >
        Draft, validate and publish immutable revisions.
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />
      <div className="panel">
        <div className="toolbar">
          <div className="inline-filter">
            <input
              type="search"
              aria-label="Search profiles"
              placeholder="Search profiles, suites…"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </div>
          <label className="field-check">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            Include archived
          </label>
          <label className="field" style={{ minWidth: 160 }}>
            <span>Lifecycle</span>
            <select value={lifecycle} onChange={(event) => setLifecycle(event.target.value)} aria-label="Lifecycle filter">
              <option value="">Any</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="field" style={{ minWidth: 180 }}>
            <span>Suite</span>
            <select value={suiteFilter} onChange={(event) => setSuiteFilter(event.target.value)} aria-label="Suite filter">
              <option value="">Any suite</option>
              {suites.map((suite) => (
                <option key={suite.id} value={suite.id}>
                  {suite.name} ({suite.id})
                </option>
              ))}
              {suiteFilter && !suites.some((suite) => suite.id === suiteFilter) ? <option value={suiteFilter}>{suiteFilter}</option> : null}
            </select>
          </label>
          <label className="field" style={{ minWidth: 180 }}>
            <span>Plan</span>
            <select value={planFilter} onChange={(event) => setPlanFilter(event.target.value)} aria-label="Plan filter">
              <option value="">Any plan</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} ({plan.id})
                </option>
              ))}
              {planFilter && !plans.some((plan) => plan.id === planFilter) ? <option value={planFilter}>{planFilter}</option> : null}
            </select>
          </label>
          <label className="field" style={{ minWidth: 160 }}>
            <span>Baseline</span>
            <select value={baselineFilter} onChange={(event) => setBaselineFilter(event.target.value)} aria-label="Baseline filter">
              <option value="">Any baseline</option>
              <option value="active">Active</option>
              <option value="stale">Stale</option>
              <option value="none">Missing</option>
            </select>
          </label>
          <button type="button" className="btn btn-small" onClick={query.reload}>
            Refresh
          </button>
        </div>
        {query.loading ? <Loading label="Loading agent profiles…" /> : null}
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {!query.loading && !query.error && profiles.length === 0 ? (
          <EmptyState title="No agent profiles yet">
            {mode === "managed"
              ? "Create a profile to version instructions, link suites, and drive regression plans."
              : "Create a profile bundle on this direct server, or adjust the filters."}
          </EmptyState>
        ) : null}
        {profiles.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Profile</th>
                  <th>Lifecycle</th>
                  <th>Revision</th>
                  <th>Suites</th>
                  <th>Plans</th>
                  <th>Baseline</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((profile) => (
                  <tr key={profile.id}>
                    <td>
                      <Link to={`${base}/profiles/${encodeURIComponent(profile.id)}`}>
                        <strong>{profile.name}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{profile.id}</code> {profile.description ? `· ${profile.description}` : ""}
                      </div>
                    </td>
                    <td>
                      <StatusPill status={profile.lifecycle} />
                      {profile.hasUnpublishedChanges ? <span className="chip" style={{ marginLeft: 6 }}>draft changes</span> : null}
                    </td>
                    <td>
                      {profile.currentRevision > 0 ? <span className="version-badge">r{profile.currentRevision}</span> : <span className="muted">—</span>}
                    </td>
                    <td>{profile.linkedSuiteIds.length > 0 ? profile.linkedSuiteIds.join(", ") : <span className="muted">—</span>}</td>
                    <td>{profile.affectedPlans && profile.affectedPlans.length > 0 ? profile.affectedPlans.join(", ") : <span className="muted">—</span>}</td>
                    <td>{profile.baselineStatus ? <StatusPill status={profile.baselineStatus} /> : <span className="muted">—</span>}</td>
                    <td>{formatDate(profile.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {createOpen ? (
        <Modal title="New agent profile" onClose={() => setCreateOpen(false)} wide>
          <form className="stack" onSubmit={createProfile}>
            <label className="field">
              <span>Profile ID (optional)</span>
              <input value={createId} onChange={(event) => setCreateId(event.target.value)} placeholder="support-agent" disabled={!canEdit} />
            </label>
            <JsonEditor
              label={mode === "managed" ? "Profile draft (managed schema)" : "Profile bundle (direct server schema)"}
              value={createText}
              onChange={setCreateText}
              rows={16}
              disabled={!canEdit}
              hint={mode === "managed" ? "Requires name, instructions, and model; optional runtimeKind (nexus or agno) and credentialSlots declarations (never secret values). Publishing creates revision 1." : "Direct profile bundles use id, title, version, source, and agent."}
            />
            {mode === "managed" ? (
              <label className="field-check">
                <input type="checkbox" checked={createPublish} onChange={(event) => setCreatePublish(event.target.checked)} />
                Publish immediately
              </label>
            ) : null}
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={action.busy || !parseJsonObject(createText).ok}>
                {action.busy ? "Creating…" : "Create profile"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {importOpen ? (
        <Modal title="Import profile" onClose={() => setImportOpen(false)} wide>
          <div className="stack">
            <JsonEditor
              label="Exported profile JSON"
              value={importText}
              onChange={(value) => {
                setImportText(value);
                setImportPreview(null);
              }}
              rows={14}
              hint="Paste a managed profile export or a profile bundle. Preview validates before importing."
            />
            <ActionFeedback error={action.error} notice={action.notice} />
            {importPreview ? <JsonPreview value={importPreview} /> : null}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn" onClick={previewImport} disabled={action.busy || !parseJsonObject(importText).ok}>
                Preview / validate
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={commitImport}
                disabled={action.busy || !importPreview || !parseJsonObject(importText).ok}
              >
                Import profile
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ detail */

export function ProfileDetailPage() {
  const { profileId = "" } = useParams();
  const { client, mode, sourceKey, epoch, canEdit, setDirty } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const location = useLocation();
  const navigate = useNavigate();
  const query = useQuery(["profile", sourceKey, epoch, profileId], (signal) => client.getProfile(profileId, signal));
  const detail = query.data;

  const [editorText, setEditorText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [note, setNote] = useState("");
  const [validation, setValidation] = useState<{ ok: boolean; issues: Array<{ path: string; message: string }> } | null>(null);
  const [preflight, setPreflight] = useState<ProfilePreflight | null>(null);
  const [suiteId, setSuiteId] = useState("");
  const [directConnectionId, setDirectConnectionId] = useState("");
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateId, setDuplicateId] = useState("");
  const [duplicateName, setDuplicateName] = useState("");
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffRevision, setDiffRevision] = useState<number | null>(null);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false);
  const action = useAction();

  const dirty = draftLoaded && editorText !== savedText;
  useDirtyFlag(dirty);

  // Reset the editor when the persisted profile identity or revision changes.
  useEffect(() => {
    if (!detail) return;
    if (detail.id !== profileId) return;
    const next = pretty(detail.draft);
    setEditorText(next);
    setSavedText(next);
    setDraftLoaded(true);
  }, [detail?.id, detail?.updatedAt, detail?.currentRevision, detail?.hasUnpublishedChanges, detail?.lifecycle, profileId]);

  const parsedEditor = parseJsonObject(editorText);

  const guard = (fn: () => void) => {
    if (dirty) setPending(() => fn);
    else fn();
  };

  const saveDraft = async () => {
    if (!parsedEditor.ok) return;
    const result = await action.run(
      () => client.saveProfileDraft(profileId, parsedEditor.value),
      mode === "managed" ? "Draft saved." : "Draft saved on the self-hosted server.",
    );
    if (result !== undefined) {
      setSavedText(editorText);
      query.reload();
    }
  };

  const validate = async () => {
    if (!parsedEditor.ok) return;
    const result = await action.run(() => client.validateProfile(parsedEditor.value));
    if (result) {
      setValidation(result);
      if (result.ok) action.clear();
    }
  };

  const publish = async () => {
    if (!parsedEditor.ok) return;
    const ok = await action.run(async () => {
      await client.saveProfileDraft(profileId, parsedEditor.value);
      await client.publishProfile(profileId, note.trim() || undefined);
      return true;
    }, "Published an immutable revision.");
    if (ok) {
      setNote("");
      setValidation(null);
      query.reload();
    }
  };

  const doDiscardDraft = async () => {
    const ok = await action.run(async () => {
      await client.discardProfileDraft(profileId);
      return true;
    }, "Draft discarded.");
    if (ok !== undefined) {
      setConfirmDiscardDraft(false);
      setValidation(null);
      query.reload();
    }
  };

  const restoreRevision = (revision: number) => {
    guard(
      () => void action.run(async () => {
        await client.restoreProfileRevision(profileId, revision);
        return true;
      }, mode === "managed" ? `Revision r${revision} copied into the draft.` : `Revision r${revision} restored as a new revision.`).then((ok) => {
        if (ok) query.reload();
      }),
    );
  };

  const doArchive = async (restore: boolean) => {
    const ok = await action.run(async () => {
      await client.archiveProfile(profileId, restore);
      return true;
    }, restore ? "Profile restored." : "Profile archived.");
    if (ok !== undefined) {
      setConfirmArchive(false);
      query.reload();
    }
  };

  const attachSuite = async (actionType: "attach" | "detach") => {
    if (!suiteId.trim()) return;
    const ok = await action.run(async () => {
      await client.attachProfileSuite(profileId, suiteId.trim(), actionType);
      return true;
    }, actionType === "attach" ? "Suite linked." : "Suite unlinked.");
    if (ok !== undefined) {
      setSuiteId("");
      query.reload();
    }
  };

  const runPreflight = async () => {
    if (mode === "direct" && !directConnectionId.trim()) {
      action.clear();
      return;
    }
    const result = await action.run(() => client.preflightProfile(profileId, mode === "direct" ? { connectionId: directConnectionId.trim() } : undefined));
    if (result) setPreflight(result);
  };

  const doDuplicate = async () => {
    if (!duplicateId.trim()) return;
    const result = await action.run(
      () => client.duplicateProfile(profileId, { newId: duplicateId.trim(), ...(duplicateName.trim() ? { name: duplicateName.trim() } : {}) }),
      "Profile duplicated.",
    );
    if (result?.id) {
      setDuplicateOpen(false);
      navigate(`${base}/profiles/${encodeURIComponent(result.id)}`);
    }
  };

  const exportProfile = async () => {
    const result = await action.run(() => client.exportProfile(profileId, `${profileId}.bundle.zip`));
    if (result) downloadBlob(result.blob, result.name);
  };

  if (query.loading && !detail) {
    return (
      <div className="page">
        <Loading label="Loading profile…" />
      </div>
    );
  }
  if (query.error) {
    return (
      <div className="page">
        <Link className="breadcrumb" to={`${base}/profiles`}>
          ← Agent profiles
        </Link>
        <ErrorBanner error={query.error} onRetry={query.reload} />
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="page">
        <EmptyState title="Profile not found">It may have been removed or belongs to another workspace.</EmptyState>
      </div>
    );
  }

  const revisionForDiff = detail.revisions.find((entry) => entry.revision === diffRevision) ?? null;
  const diffLines = revisionForDiff
    ? lineDiff(pretty(revisionForDiff.draft), editorText)
    : [];

  return (
    <div className="page">
      <Link
        className="breadcrumb"
        to={`${base}/profiles`}
        onClick={(event) => {
          if (dirty) {
            event.preventDefault();
            guard(() => navigate(`${base}/profiles`));
          }
        }}
      >
        ← Agent profiles
      </Link>
      <PageIntro
        eyebrow="Agent profile"
        title={detail.name}
        actions={
          <>
            <button type="button" className="btn btn-small" onClick={exportProfile} disabled={action.busy}>
              Export
            </button>
            {canEdit ? (
              <>
                <button
                  type="button"
                  className="btn btn-small btn-primary"
                  disabled={action.busy || detail.lifecycle === "archived" || detail.currentRevision < 1}
                  title={detail.currentRevision < 1 ? "Publish a revision before planning a launch" : "Create a regression plan pinned to this profile revision"}
                  onClick={() => {
                    const params = new URLSearchParams({ newFromProfile: detail.id, profileRevision: String(detail.currentRevision) });
                    if (detail.linkedSuiteIds.length > 0) params.set("suiteIds", detail.linkedSuiteIds.join(","));
                    const target = `${base}/plans?${params.toString()}`;
                    if (dirty) setPending(() => () => navigate(target));
                    else navigate(target);
                  }}
                >
                  Create plan
                </button>
                <button type="button" className="btn btn-small" onClick={() => { setDuplicateId(`${detail.id}-copy`); setDuplicateName(`${detail.name} copy`); setDuplicateOpen(true); }}>
                  Duplicate
                </button>
                {detail.lifecycle === "archived" ? (
                  <button type="button" className="btn btn-small" onClick={() => doArchive(true)} disabled={action.busy}>
                    Unarchive
                  </button>
                ) : (
                  <button type="button" className="btn btn-small btn-danger" onClick={() => setConfirmArchive(true)} disabled={action.busy}>
                    Archive
                  </button>
                )}
              </>
            ) : null}
          </>
        }
      >
        <code>{detail.id}</code> · {detail.description || "No description"}
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      <div className="workflow-grid">
        <section className="panel stack">
          <div className="panel-head">
            <h2>Draft editor</h2>
            <div className="chip-row" style={{ margin: 0 }}>
              <StatusPill status={detail.lifecycle} />
              {detail.currentRevision > 0 ? <span className="version-badge">published r{detail.currentRevision}</span> : <span className="chip">unpublished</span>}
              {dirty ? <span className="chip chip-regressed">unsaved edits</span> : null}
              {detail.hasUnpublishedChanges ? <span className="chip">stored draft</span> : null}
            </div>
          </div>
          <JsonEditor
            label={mode === "managed" ? "Profile draft (managed schema)" : "Profile bundle draft (direct schema)"}
            value={editorText}
            onChange={(value) => {
              setEditorText(value);
              setValidation(null);
            }}
            rows={22}
            disabled={!canEdit || detail.lifecycle === "archived"}
            hint={
              mode === "managed"
                ? "Saving stores an editable draft; publishing creates an immutable revision. Restore copies a prior revision into the draft."
                : "Direct servers publish immutable bundle revisions. Restore creates a new published revision, not an editable draft."
            }
          />
          {!parsedEditor.ok ? <Notice tone="error">{parsedEditor.error}</Notice> : null}
          {validation ? (
            validation.ok ? (
              <Notice tone="success">Draft validation passed.</Notice>
            ) : (
              <Notice tone="error">
                <strong>Validation failed.</strong>
                <ul className="simple-list">
                  {validation.issues.map((issue, index) => (
                    <li key={index}>
                      <code>{issue.path}</code>: {issue.message}
                    </li>
                  ))}
                </ul>
              </Notice>
            )
          ) : null}
          {canEdit && detail.lifecycle !== "archived" ? (
            <>
              <div className="field-row">
                <label className="field field-grow">
                  <span>Publish note (optional)</span>
                  <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Describe what changed" />
                </label>
              </div>
              <div className="toolbar">
                <button type="button" className="btn" onClick={validate} disabled={action.busy || !parsedEditor.ok}>
                  Validate
                </button>
                <button type="button" className="btn" onClick={saveDraft} disabled={action.busy || !parsedEditor.ok || !dirty}>
                  Save draft
                </button>
                <button type="button" className="btn btn-primary" onClick={publish} disabled={action.busy || !parsedEditor.ok}>
                  Publish revision
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setConfirmDiscardDraft(true)}
                  disabled={action.busy || (!dirty && !detail.hasUnpublishedChanges)}
                >
                  Discard draft
                </button>
                {dirty ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setEditorText(savedText);
                      setValidation(null);
                    }}
                  >
                    Reset local edits
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </section>

        <aside className="stack">
          <section className="panel stack">
            <div className="panel-head">
              <h2>Profile details</h2>
            </div>
            <MetaGrid
              entries={[
                ["ID", <code key="id">{detail.id}</code>],
                ["Lifecycle", <StatusPill key="lc" status={detail.lifecycle} />],
                ["Runtime kind", detail.runtimeKind === "agno" ? "Agno" : "Nexus"],
                ["Current revision", detail.currentRevision > 0 ? `r${detail.currentRevision}` : "—"],
                ["Checksum", <code key="cs" className="small">{detail.latestChecksum ?? "—"}</code>],
                ["Updated", formatDate(detail.updatedAt)],
                [
                  "Last run",
                  detail.lastRunId ? (
                    mode === "managed" ? (
                      <Link key="run" to={`/runs/${encodeURIComponent(detail.lastRunId)}`}>{detail.lastRunId.slice(0, 8)}</Link>
                    ) : (
                      <code key="run">{detail.lastRunId.slice(0, 8)}</code>
                    )
                  ) : (
                    "—"
                  ),
                ],
                [
                  "Affected plans",
                  detail.affectedPlans && detail.affectedPlans.length > 0
                    ? detail.affectedPlans.map((planId) => (
                        <Link key={planId} to={`${base}/plans/${encodeURIComponent(planId)}`} style={{ marginRight: 6 }}>
                          {planId}
                        </Link>
                      ))
                    : "—",
                ],
              ]}
            />
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Linked suites</h2>
            </div>
            {detail.linkedSuiteIds.length === 0 ? <p className="muted small">No suites linked yet.</p> : null}
            <div className="chip-row">
              {detail.linkedSuiteIds.map((id) => (
                <span className="chip" key={id}>
                  {id}
                </span>
              ))}
            </div>
            {canEdit ? (
              <div className="field-row">
                <label className="field field-grow">
                  <span>Suite ID</span>
                  <input value={suiteId} onChange={(event) => setSuiteId(event.target.value)} placeholder="support-smoke" />
                </label>
                <button type="button" className="btn btn-small" onClick={() => attachSuite("attach")} disabled={action.busy || !suiteId.trim()}>
                  Link
                </button>
                <button type="button" className="btn btn-small" onClick={() => attachSuite("detach")} disabled={action.busy || !suiteId.trim()}>
                  Unlink
                </button>
              </div>
            ) : null}
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Preflight</h2>
            </div>
            <p className="muted small">
              Check required setup before running a revision through the agent server
              {mode === "direct" ? " (direct mode requires a connection ID)." : "."}
            </p>
            {mode === "direct" ? (
              <label className="field">
                <span>Connection ID</span>
                <input value={directConnectionId} onChange={(event) => setDirectConnectionId(event.target.value)} placeholder="agent-server connection id" />
              </label>
            ) : null}
            <button type="button" className="btn btn-small" onClick={runPreflight} disabled={action.busy || (mode === "direct" && !directConnectionId.trim())}>
              Run preflight
            </button>
            {preflight ? (
              <div className="stack">
                <Notice tone={preflight.ok ? "success" : "warning"}>
                  Preflight {preflight.ok ? "passed" : "found blockers"}.
                </Notice>
                {preflight.blockers.length > 0 ? (
                  <ul className="simple-list">
                    {preflight.blockers.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {preflight.warnings.length > 0 ? (
                  <ul className="simple-list">
                    {preflight.warnings.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {preflight.checks.length > 0 ? (
                  <ul className="simple-list">
                    {preflight.checks.map((check, index) => (
                      <li key={index}>
                        {check.name ? <strong>{check.name}: </strong> : null}
                        {check.ok === undefined ? "" : check.ok ? "ok" : "failed"}
                        {check.message ? ` — ${check.message}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Revisions</h2>
              <span className="muted small">{detail.revisions.length} published</span>
            </div>
            {detail.revisions.length === 0 ? <EmptyState title="No published revisions yet" /> : null}
            <div className="revision-list">
              {detail.revisions.map((revision) => (
                <div className="revision-row" key={revision.revision}>
                  <div>
                    <strong>r{revision.revision}</strong>{" "}
                    <span className="muted small">{formatDate(revision.publishedAt ?? revision.createdAt)}</span>
                    <div className="muted small">
                      <code>{revision.checksum || revision.contentHash || "no checksum"}</code>
                    </div>
                  </div>
                  <div className="chip-row" style={{ margin: 0 }}>
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      onClick={() => {
                        setDiffRevision(revision.revision);
                        setDiffOpen(true);
                      }}
                    >
                      Diff
                    </button>
                    {canEdit ? (
                      <button type="button" className="btn btn-small" onClick={() => restoreRevision(revision.revision)} disabled={action.busy}>
                        {mode === "managed" ? "Restore to draft" : "Restore as new revision"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {duplicateOpen ? (
        <Modal title="Duplicate profile" onClose={() => setDuplicateOpen(false)}>
          <div className="stack">
            <label className="field">
              <span>New profile ID</span>
              <input value={duplicateId} onChange={(event) => setDuplicateId(event.target.value)} />
            </label>
            <label className="field">
              <span>New name (optional)</span>
              <input value={duplicateName} onChange={(event) => setDuplicateName(event.target.value)} />
            </label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setDuplicateOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={doDuplicate} disabled={action.busy || !duplicateId.trim()}>
                Duplicate
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {diffOpen && revisionForDiff ? (
        <Modal title={`Diff r${revisionForDiff.revision} → current editor`} onClose={() => setDiffOpen(false)} wide>
          <div className="diff-view">
            {diffLines.map((line, index) => (
              <div key={index} className={`diff-line diff-${line.kind}`}>
                <span className="diff-mark">{line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}</span>
                <code>{line.text || " "}</code>
              </div>
            ))}
          </div>
        </Modal>
      ) : null}

      {confirmDiscardDraft ? (
        <ConfirmDialog
          title="Discard draft?"
          confirmLabel="Discard draft"
          danger
          busy={action.busy}
          onCancel={() => setConfirmDiscardDraft(false)}
          onConfirm={doDiscardDraft}
        >
          This discards local editor changes and the stored draft, returning to the latest published revision
          {detail.currentRevision > 0 ? ` (r${detail.currentRevision})` : ""}.
        </ConfirmDialog>
      ) : null}

      {confirmArchive ? (
        <ConfirmDialog
          title="Archive profile?"
          confirmLabel="Archive"
          danger
          busy={action.busy}
          onCancel={() => setConfirmArchive(false)}
          onConfirm={() => doArchive(false)}
        >
          Archived profiles stay in revision history and can be unarchived later.
        </ConfirmDialog>
      ) : null}

      {pending ? (
        <ConfirmDialog
          title="Discard unsaved edits?"
          confirmLabel="Discard and continue"
          danger
          busy={action.busy}
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const next = pending;
            setPending(null);
            setEditorText(savedText);
            setDirty(false);
            next();
          }}
        >
          You have unsaved changes in the draft editor. Continuing will discard them.
        </ConfirmDialog>
      ) : null}

      {/* Keep location referenced so back navigation remains reactive. */}
      <span hidden>{location.pathname}</span>
    </div>
  );
}
