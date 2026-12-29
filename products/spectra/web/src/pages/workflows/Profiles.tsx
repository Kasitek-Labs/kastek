import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeDiff } from "@kasitek-labs/ui/code";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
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
import {
  buildManageOnServerUrl,
  buildRunEvaluationHref,
  canInstallProfileRevision,
  supportedInstallationActions,
  type ProfileInstallation,
} from "../../lib/profile-install";
import { ProfileInstallDialog } from "../../components/ProfileInstallDialog";

const ANY_FILTER = "__spectra_any__";

function pretty(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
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
              <Button variant="outline" type="button" onClick={() => setImportOpen(true)}>
                Import
              </Button>
              <Button variant="default" type="button" onClick={() => setCreateOpen(true)}>
                New profile
              </Button>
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
            <Input
              type="search"
              aria-label="Search profiles"
              placeholder="Search profiles, suites…"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </div>
          <div className="field-check">
            <Checkbox
              id="profiles-include-archived"
              checked={includeArchived}
              onCheckedChange={(checked) => setIncludeArchived(checked === true)}
            />
            <Label htmlFor="profiles-include-archived">Include archived</Label>
          </div>
          <div className="field" style={{ minWidth: 160 }}>
            <Label htmlFor="profiles-lifecycle-filter">Lifecycle</Label>
            <Select
              value={lifecycle || ANY_FILTER}
              onValueChange={(value) => setLifecycle(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="profiles-lifecycle-filter" aria-label="Lifecycle filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="published">Published</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="field" style={{ minWidth: 180 }}>
            <Label htmlFor="profiles-suite-filter">Suite</Label>
            <Select
              value={suiteFilter || ANY_FILTER}
              onValueChange={(value) => setSuiteFilter(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="profiles-suite-filter" aria-label="Suite filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any suite</SelectItem>
                {suites.map((suite) => (
                  <SelectItem key={suite.id} value={suite.id}>
                    {suite.name} ({suite.id})
                  </SelectItem>
                ))}
                {suiteFilter && !suites.some((suite) => suite.id === suiteFilter) ? (
                  <SelectItem value={suiteFilter}>{suiteFilter}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>
          <div className="field" style={{ minWidth: 180 }}>
            <Label htmlFor="profiles-plan-filter">Plan</Label>
            <Select
              value={planFilter || ANY_FILTER}
              onValueChange={(value) => setPlanFilter(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="profiles-plan-filter" aria-label="Plan filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any plan</SelectItem>
                {plans.map((plan) => (
                  <SelectItem key={plan.id} value={plan.id}>
                    {plan.name} ({plan.id})
                  </SelectItem>
                ))}
                {planFilter && !plans.some((plan) => plan.id === planFilter) ? (
                  <SelectItem value={planFilter}>{planFilter}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>
          <div className="field" style={{ minWidth: 160 }}>
            <Label htmlFor="profiles-baseline-filter">Baseline</Label>
            <Select
              value={baselineFilter || ANY_FILTER}
              onValueChange={(value) => setBaselineFilter(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="profiles-baseline-filter" aria-label="Baseline filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any baseline</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="stale">Stale</SelectItem>
                <SelectItem value="none">Missing</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" type="button" onClick={query.reload}>
            Refresh
          </Button>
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
          <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Profile</TableHead>
                  <TableHead>Lifecycle</TableHead>
                  <TableHead>Revision</TableHead>
                  <TableHead>Suites</TableHead>
                  <TableHead>Plans</TableHead>
                  <TableHead>Baseline</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {profiles.map((profile) => (
                  <TableRow key={profile.id}>
                    <TableCell>
                      <Link to={`${base}/profiles/${encodeURIComponent(profile.id)}`}>
                        <strong>{profile.name}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{profile.id}</code> {profile.description ? `· ${profile.description}` : ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusPill status={profile.lifecycle} />
                      {profile.hasUnpublishedChanges ? <span className="chip" style={{ marginLeft: 6 }}>draft changes</span> : null}
                    </TableCell>
                    <TableCell>
                      {profile.currentRevision > 0 ? <span className="version-badge">r{profile.currentRevision}</span> : <span className="muted">—</span>}
                    </TableCell>
                    <TableCell>{profile.linkedSuiteIds.length > 0 ? profile.linkedSuiteIds.join(", ") : <span className="muted">—</span>}</TableCell>
                    <TableCell>{profile.affectedPlans && profile.affectedPlans.length > 0 ? profile.affectedPlans.join(", ") : <span className="muted">—</span>}</TableCell>
                    <TableCell>{profile.baselineStatus ? <StatusPill status={profile.baselineStatus} /> : <span className="muted">—</span>}</TableCell>
                    <TableCell>{formatDate(profile.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
        ) : null}
      </div>

      {createOpen ? (
        <Modal title="New agent profile" onClose={() => setCreateOpen(false)} wide>
          <form className="stack" onSubmit={createProfile}>
            <Label className="field">
              <span>Profile ID (optional)</span>
              <Input value={createId} onChange={(event) => setCreateId(event.target.value)} placeholder="support-agent" disabled={!canEdit} />
            </Label>
            <JsonEditor
              label={mode === "managed" ? "Profile draft (managed schema)" : "Profile bundle (direct server schema)"}
              value={createText}
              onChange={setCreateText}
              rows={16}
              disabled={!canEdit}
              hint={mode === "managed" ? "Requires name, instructions, and model; optional runtimeKind (nexus or agno) and credentialSlots declarations (never secret values). Publishing creates revision 1." : "Direct profile bundles use id, title, version, source, and agent."}
            />
            {mode === "managed" ? (
              <div className="field-check">
                <Checkbox
                  id="profile-create-publish"
                  checked={createPublish}
                  onCheckedChange={(checked) => setCreatePublish(checked === true)}
                />
                <Label htmlFor="profile-create-publish">Publish immediately</Label>
              </div>
            ) : null}
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="outline" type="button" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="submit" disabled={action.busy || !parseJsonObject(createText).ok}>
                {action.busy ? "Creating…" : "Create profile"}
              </Button>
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
              <Button variant="outline" type="button" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button variant="outline" type="button" onClick={previewImport} disabled={action.busy || !parseJsonObject(importText).ok}>
                Preview / validate
              </Button>
              <Button variant="default"
                type="button"
                onClick={commitImport}
                disabled={action.busy || !importPreview || !parseJsonObject(importText).ok}
              >
                Import profile
              </Button>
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
  const installEnabled = Boolean(detail && client.capabilities.profileInstall && detail.runtimeKind !== "agno");
  const installationsQuery = useQuery(
    ["profile-installations", sourceKey, epoch, profileId],
    (signal) => client.listProfileInstallations({ profileId }, signal),
    installEnabled,
  );
  const installations = installationsQuery.data ?? [];
  const installDestinationsQuery = useQuery(
    ["profile-install-destinations", sourceKey, epoch],
    (signal) => client.profileInstallDestinations(signal),
    installEnabled,
  );
  const installDestinations = installDestinationsQuery.data ?? [];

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
  const [installDialog, setInstallDialog] = useState<{
    mode: "install" | "upgrade" | "rebind";
    revision: number;
    installation?: ProfileInstallation;
  } | null>(null);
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
            <Button asChild variant="outline" size="sm">
              <Link to={`${base}/chat?profile=${encodeURIComponent(detail.id)}`}>Chat</Link>
            </Button>
            <Button variant="outline" size="sm" type="button" onClick={exportProfile} disabled={action.busy}>
              Export
            </Button>
            {canEdit ? (
              <>
                <Button variant="default" size="sm"
                  type="button"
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
                </Button>
                <Button variant="outline" size="sm" type="button" onClick={() => { setDuplicateId(`${detail.id}-copy`); setDuplicateName(`${detail.name} copy`); setDuplicateOpen(true); }}>
                  Duplicate
                </Button>
                {detail.lifecycle === "archived" ? (
                  <Button variant="outline" size="sm" type="button" onClick={() => doArchive(true)} disabled={action.busy}>
                    Unarchive
                  </Button>
                ) : (
                  <Button variant="destructive" size="sm" type="button" onClick={() => setConfirmArchive(true)} disabled={action.busy}>
                    Archive
                  </Button>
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
                <Label className="field field-grow">
                  <span>Publish note (optional)</span>
                  <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Describe what changed" />
                </Label>
              </div>
              <div className="toolbar">
                <Button variant="outline" type="button" onClick={validate} disabled={action.busy || !parsedEditor.ok}>
                  Validate
                </Button>
                <Button variant="outline" type="button" onClick={saveDraft} disabled={action.busy || !parsedEditor.ok || !dirty}>
                  Save draft
                </Button>
                <Button variant="default" type="button" onClick={publish} disabled={action.busy || !parsedEditor.ok}>
                  Publish revision
                </Button>
                <Button variant="destructive"
                  type="button"
                  onClick={() => setConfirmDiscardDraft(true)}
                  disabled={action.busy || (!dirty && !detail.hasUnpublishedChanges)}
                >
                  Discard draft
                </Button>
                {dirty ? (
                  <Button variant="ghost"
                    type="button"
                    onClick={() => {
                      setEditorText(savedText);
                      setValidation(null);
                    }}
                  >
                    Reset local edits
                  </Button>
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
                <Label className="field field-grow">
                  <span>Suite ID</span>
                  <Input value={suiteId} onChange={(event) => setSuiteId(event.target.value)} placeholder="support-smoke" />
                </Label>
                <Button variant="outline" size="sm" type="button" onClick={() => attachSuite("attach")} disabled={action.busy || !suiteId.trim()}>
                  Link
                </Button>
                <Button variant="outline" size="sm" type="button" onClick={() => attachSuite("detach")} disabled={action.busy || !suiteId.trim()}>
                  Unlink
                </Button>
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
              <Label className="field">
                <span>Connection ID</span>
                <Input value={directConnectionId} onChange={(event) => setDirectConnectionId(event.target.value)} placeholder="agent-server connection id" />
              </Label>
            ) : null}
            <Button variant="outline" size="sm" type="button" onClick={runPreflight} disabled={action.busy || (mode === "direct" && !directConnectionId.trim())}>
              Run preflight
            </Button>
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
                    <Button variant="ghost" size="sm"
                      type="button"
                      onClick={() => {
                        setDiffRevision(revision.revision);
                        setDiffOpen(true);
                      }}
                    >
                      Diff
                    </Button>
                    {canInstallProfileRevision({
                      profileInstall: client.capabilities.profileInstall,
                      mode,
                      runtimeKind: detail.runtimeKind,
                      lifecycle: detail.lifecycle,
                      revision: revision.revision,
                      canEdit,
                    }) ? (
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => setInstallDialog({ mode: "install", revision: revision.revision })}
                        disabled={action.busy}
                      >
                        Install on server
                      </Button>
                    ) : null}
                    {canEdit ? (
                      <Button variant="outline" size="sm" type="button" onClick={() => restoreRevision(revision.revision)} disabled={action.busy}>
                        {mode === "managed" ? "Restore to draft" : "Restore as new revision"}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {installEnabled ? (
            <section className="panel stack">
              <div className="panel-head">
                <h2>Server installations</h2>
                <div className="chip-row" style={{ margin: 0 }}>
                  {installations.length > 0 ? <span className="muted small">{installations.length}</span> : null}
                  <Button variant="outline" size="sm" type="button" onClick={installationsQuery.reload}>
                    Refresh
                  </Button>
                </div>
              </div>
              <ErrorBanner error={installationsQuery.error} onRetry={installationsQuery.reload} />
              {installationsQuery.loading && !installationsQuery.data ? <Loading label="Loading installations…" /> : null}
              {!installationsQuery.loading && installations.length === 0 && !installationsQuery.error ? (
                <p className="muted small">No server installations yet.</p>
              ) : null}
              {installations.length > 0 ? (
                <div className="revision-list">
                  {installations.map((installation) => {
                    const actions = supportedInstallationActions(installation);
                    const destination = installDestinations.find((entry) => entry.connectionId === installation.connectionId) ?? null;
                    const manageUrl = buildManageOnServerUrl(installation, destination);
                    const runHref = buildRunEvaluationHref(detail.id, installation.profileRevision, base, installation);
                    return (
                      <div className="revision-row" key={installation.id} data-testid={`profile-installation-${installation.id}`}>
                        <div style={{ minWidth: 0 }}>
                          <strong>{destination?.label ?? installation.destinationLabel ?? installation.connectionId}</strong>{" "}
                          <StatusPill status={installation.status} />
                          <div className="muted small">
                            revision <code>r{installation.profileRevision}</code> · tenant <code>{installation.references.tenantId ?? installation.tenantId ?? "—"}</code>
                          </div>
                          <div className="muted small">
                            agent <code>{installation.references.agentId || installation.agentId || "—"}</code>
                            {installation.references.versionId ? (
                              <> · version <code>{installation.references.versionId}</code></>
                            ) : installation.version !== undefined ? (
                              <> · version v{installation.version}</>
                            ) : null}
                            {installation.references.deploymentId ? (
                              <> · deployment <code>{installation.references.deploymentId}</code></>
                            ) : null}
                          </div>
                          <div className="muted small">
                            <code>{installation.connectionId}</code>
                            {installation.references.baseUrl || destination?.baseUrl ? <> · <code>{installation.references.baseUrl ?? destination?.baseUrl}</code></> : null}
                            {" · "}skipped {installation.skippedToolConfigIds.length > 0 ? installation.skippedToolConfigIds.join(", ") : "none"} · {formatDate(installation.updatedAt ?? installation.createdAt)}
                          </div>
                        </div>
                        <div className="chip-row" style={{ margin: 0 }}>
                          {actions.includes("upgrade") ? (
                            <Button
                              variant="outline"
                              size="sm"
                              type="button"
                              onClick={() => setInstallDialog({
                                mode: "upgrade",
                                revision: detail.currentRevision || installation.profileRevision,
                                installation,
                              })}
                              disabled={action.busy}
                            >
                              Upgrade
                            </Button>
                          ) : null}
                          {actions.includes("rebind") ? (
                            <Button
                              variant="outline"
                              size="sm"
                              type="button"
                              onClick={() => setInstallDialog({
                                mode: "rebind",
                                revision: installation.profileRevision,
                                installation,
                              })}
                              disabled={action.busy}
                            >
                              Rebind
                            </Button>
                          ) : null}
                          <Button asChild variant="ghost" size="sm">
                            <Link to={runHref}>Run evaluation</Link>
                          </Button>
                          <Button asChild variant="ghost" size="sm">
                            <Link to={`${base}/chat?profile=${encodeURIComponent(detail.id)}&installation=${encodeURIComponent(installation.id)}`}>
                              Chat
                            </Link>
                          </Button>
                          {installation.capabilities.manageOnServer && manageUrl ? (
                            <Button asChild variant="outline" size="sm">
                              <a href={manageUrl} target="_blank" rel="noopener noreferrer">
                                Manage on server
                              </a>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>

      {installDialog ? (
        <ProfileInstallDialog
          key={`${installDialog.mode}:${installDialog.revision}:${installDialog.installation?.id ?? ""}`}
          profileId={detail.id}
          profileName={detail.name}
          revision={installDialog.revision}
          revisions={detail.revisions.map((revision) => revision.revision)}
          mode={installDialog.mode}
          installation={installDialog.installation}
          onClose={() => setInstallDialog(null)}
          onChanged={() => installationsQuery.reload()}
        />
      ) : null}

      {duplicateOpen ? (
        <Modal title="Duplicate profile" onClose={() => setDuplicateOpen(false)}>
          <div className="stack">
            <Label className="field">
              <span>New profile ID</span>
              <Input value={duplicateId} onChange={(event) => setDuplicateId(event.target.value)} />
            </Label>
            <Label className="field">
              <span>New name (optional)</span>
              <Input value={duplicateName} onChange={(event) => setDuplicateName(event.target.value)} />
            </Label>
            <ActionFeedback error={action.error} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="outline" type="button" onClick={() => setDuplicateOpen(false)}>
                Cancel
              </Button>
              <Button variant="default" type="button" onClick={doDuplicate} disabled={action.busy || !duplicateId.trim()}>
                Duplicate
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {diffOpen && revisionForDiff ? (
        <Modal title={`Diff r${revisionForDiff.revision} → current editor`} onClose={() => setDiffOpen(false)} wide>
          <CodeDiff
            before={pretty(revisionForDiff.draft)}
            after={editorText}
            language="json"
            title="Profile draft diff"
            beforeLabel={`r${revisionForDiff.revision}`}
            afterLabel="Current editor"
            copyable={false}
          />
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
