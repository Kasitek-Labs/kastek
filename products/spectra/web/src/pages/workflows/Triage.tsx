import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "../../lib/useQuery";
import { useWorkflow } from "../../state/workflow";
import type { WorkflowRegression } from "../../lib/types";
import { EmptyState, ErrorBanner, formatDate, Loading, Notice, StatusPill } from "../../components/ui";
import { ActionFeedback, CapabilityBanner, JsonPreview, MetaGrid, PageIntro, useAction } from "../../components/workflow";

const TRANSITIONS = [
  { action: "assign", label: "Assign owner" },
  { action: "confirm", label: "Confirm regression" },
  { action: "note", label: "Add note" },
  { action: "resolve", label: "Resolve (reason required)" },
  { action: "waive", label: "Waive (reason required)" },
  { action: "reopen", label: "Reopen" },
] as const;

type TransitionAction = (typeof TRANSITIONS)[number]["action"];

function listTitle(item: WorkflowRegression): string {
  return item.title || item.caseId || item.id;
}

export function TriagePage() {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [runId, setRunId] = useState("");
  const query = useQuery(["regressions", sourceKey, epoch, status], (signal) =>
    client.listRegressions({ ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) }, signal),
  );
  const action = useAction();
  const items = useMemo(() => query.data ?? [], [query.data]);

  const sync = async (event: FormEvent) => {
    event.preventDefault();
    if (!runId.trim()) return;
    const result = await action.run(() => client.syncRegressions(runId.trim()), "Regressions synced from run.");
    if (result) {
      query.reload();
      setRunId("");
    }
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items) map[item.status] = (map[item.status] ?? 0) + 1;
    return map;
  }, [items]);

  return (
    <div className="page">
      <PageIntro eyebrow="Trust" title="Regressions & triage">
        Track regressions from compare and plan runs, assign owners, resolve with a recorded reason, or waive without rewriting the underlying result.
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      {mode === "managed" ? (
        <section className="panel stack">
          <div className="panel-head">
            <h2>Sync from a run</h2>
          </div>
          <form className="field-row" onSubmit={sync}>
            <label className="field field-grow">
              <span>Run ID</span>
              <input value={runId} onChange={(event) => setRunId(event.target.value)} placeholder="run id" />
            </label>
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !canEdit}>
              Sync regressions
            </button>
          </form>
          <p className="muted small">Sync creates or updates regression records for the run's comparison without modifying the run verdict or trial results.</p>
        </section>
      ) : (
        <Notice tone="info">
          Direct self-hosted servers do not expose a hosted regression sync endpoint. Compare and plan workflows create regression records
          on the direct server; open them below to triage. Hosted sync is available in managed workspaces.
        </Notice>
      )}

      <section className="panel stack">
        <div className="toolbar">
          <div className="inline-filter">
            <input type="search" aria-label="Search regressions" placeholder="Search case, run, title…" value={q} onChange={(event) => setQ(event.target.value)} />
          </div>
          <label className="field" style={{ minWidth: 170 }}>
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Regression status filter">
              <option value="">Any</option>
              <option value="open">open</option>
              <option value="confirmed">confirmed</option>
              <option value="resolved">resolved</option>
              <option value="waived">waived</option>
              <option value="reopened">reopened</option>
            </select>
          </label>
          <button type="button" className="btn btn-small" onClick={query.reload}>
            Refresh
          </button>
          <span className="muted small">
            {items.length} item(s)
            {Object.entries(counts).length > 0 ? ` · ${Object.entries(counts).map(([key, value]) => `${key} ${value}`).join(", ")}` : ""}
          </span>
        </div>
        <ErrorBanner error={query.error} onRetry={query.reload} />
        {query.loading && items.length === 0 ? <Loading label="Loading regressions…" /> : null}
        {!query.loading && items.length === 0 ? (
          <EmptyState title="No regressions in this view">Try clearing filters, or sync regressions from a failing compare/plan run in managed mode.</EmptyState>
        ) : null}
        {items.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Regression</th>
                  <th>Status</th>
                  <th>Owner</th>
                  <th>Run</th>
                  <th>Waiver / resolution</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link to={`${base}/triage/${encodeURIComponent(item.id)}`}>
                        <strong>{listTitle(item)}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{item.id}</code> · {item.explanation || item.caseId || ""}
                      </div>
                    </td>
                    <td>
                      <StatusPill status={item.status} />
                    </td>
                    <td>{item.ownerId || <span className="muted">unassigned</span>}</td>
                    <td>
                      {item.runId ? <code className="small">{item.runId.slice(0, 10)}</code> : <span className="muted">—</span>}
                    </td>
                    <td>
                      {item.waiver ? <span className="chip">waived separately</span> : null}
                      {item.resolution ? <span className="chip chip-improved">resolved</span> : null}
                      {!item.waiver && !item.resolution ? <span className="muted">—</span> : null}
                    </td>
                    <td>{formatDate(item.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function RegressionDetailPage() {
  const { regressionId = "" } = useParams();
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const base = mode === "direct" ? "/direct" : "";
  const query = useQuery(["regression", sourceKey, epoch, regressionId], (signal) => client.getRegression(regressionId, signal));
  const action = useAction();
  const navigate = useNavigate();
  const [actionName, setActionName] = useState<TransitionAction>("confirm");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");

  const regression = query.data;

  if (query.loading && !regression) {
    return (
      <div className="page">
        <Loading label="Loading regression…" />
      </div>
    );
  }
  if (query.error) {
    return (
      <div className="page">
        <Link className="breadcrumb" to={`${base}/triage`}>← Regressions & triage</Link>
        <ErrorBanner error={query.error} onRetry={query.reload} />
      </div>
    );
  }
  if (!regression) {
    return (
      <div className="page">
        <EmptyState title="Regression not found" />
      </div>
    );
  }

  const reasonRequired = actionName === "resolve" || actionName === "waive";
  const canSubmit =
    canEdit &&
    (!reasonRequired || Boolean(reason.trim())) &&
    (actionName !== "assign" || Boolean(assignee.trim())) &&
    (actionName !== "note" || Boolean(note.trim() || reason.trim()));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await action.run(
      () =>
        client.transitionRegression(regression.id, {
          action: actionName,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(assignee.trim() ? { assigneeId: assignee.trim(), ownerId: assignee.trim() } : {}),
        }),
      `Transition "${actionName}" recorded.`,
    );
    if (result) {
      setReason("");
      setNote("");
      setAssignee("");
      query.reload();
    }
  };

  return (
    <div className="page">
      <Link className="breadcrumb" to={`${base}/triage`}>
        ← Regressions & triage
      </Link>
      <PageIntro
        eyebrow="Regression triage"
        title={listTitle(regression)}
        actions={
          <button type="button" className="btn btn-small" onClick={() => navigate(`${base}/triage`)}>
            Back to queue
          </button>
        }
      >
        <code>{regression.id}</code>
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      <div className="workflow-grid">
        <div className="stack">
          <section className="panel stack">
            <div className="panel-head">
              <h2>Regression details</h2>
              <StatusPill status={regression.status} />
            </div>
            <MetaGrid
              entries={[
                ["Regression ID", <code key="id">{regression.id}</code>],
                ["Status", <StatusPill key="s" status={regression.status} />],
                ["Owner", regression.ownerId ?? "unassigned"],
                ["Suite", regression.suiteId ?? "—"],
                ["Case", regression.caseId ?? "—"],
                [
                  "Run",
                  regression.runId ? (
                    mode === "managed" ? (
                      <Link key="run" to={`/runs/${encodeURIComponent(regression.runId)}`}>{regression.runId}</Link>
                    ) : (
                      <code key="run">{regression.runId}</code>
                    )
                  ) : (
                    "—"
                  ),
                ],
                ["Baseline run", regression.baselineRunId ?? "—"],
                ["Created", formatDate(regression.createdAt)],
                ["Updated", formatDate(regression.updatedAt)],
              ]}
            />
            {regression.explanation ? <p>{regression.explanation}</p> : null}
            <div className="actual-grid">
              <div>
                <small>Expected</small>
                <pre className="code-block">{regression.expected || "—"}</pre>
              </div>
              <div>
                <small>Baseline actual</small>
                <pre className="code-block">{regression.baselineActual ?? "—"}</pre>
              </div>
              <div>
                <small>Candidate actual</small>
                <pre className="code-block">{regression.candidateActual ?? "—"}</pre>
              </div>
            </div>
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Waiver</h2>
            </div>
            {regression.waiver ? (
              <>
                <Notice tone="warning">
                  This regression has a recorded waiver. Waiving records acceptance and history without rewriting the failing trial result or
                  changing the run verdict.
                </Notice>
                <JsonPreview value={regression.waiver} />
              </>
            ) : (
              <p className="muted small">No waiver recorded. A waiver is stored separately from the trial result and resolution history.</p>
            )}
          </section>

          <section className="panel stack">
            <div className="panel-head">
              <h2>Resolution</h2>
            </div>
            {regression.resolution ? (
              <JsonPreview value={regression.resolution} />
            ) : (
              <p className="muted small">No resolution recorded. Resolving requires a reason and is stored in the transition history.</p>
            )}
          </section>

          {regression.notes && regression.notes.length > 0 ? (
            <section className="panel stack">
              <div className="panel-head">
                <h2>Notes</h2>
              </div>
              <ul className="simple-list">
                {regression.notes.map((entry, index) => (
                  <li key={index}>
                    {typeof entry.note === "string" ? entry.note : JSON.stringify(entry)}
                    {entry.createdAt ? <span className="muted small"> · {formatDate(String(entry.createdAt))}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="panel stack">
            <div className="panel-head">
              <h2>History</h2>
            </div>
            {regression.history && regression.history.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Action</th>
                      <th>Actor</th>
                      <th>Reason / note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(regression.history ?? [])].reverse().map((entry, index) => (
                      <tr key={index}>
                        <td>{formatDate(String(entry.at ?? entry.createdAt ?? ""))}</td>
                        <td>{String(entry.action ?? "—")}</td>
                        <td>{String(entry.actorId ?? entry.actor ?? "—")}</td>
                        <td>
                          {String(entry.reason ?? entry.note ?? "")}
                          {entry.from || entry.to ? (
                            <span className="muted small">
                              {" "}
                              ({String(entry.from ?? "?")} → {String(entry.to ?? "?")})
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No triage history recorded yet.</p>
            )}
          </section>
        </div>

        <aside className="stack">
          <section className="panel stack">
            <div className="panel-head">
              <h2>Record a transition</h2>
            </div>
            {canEdit ? (
              <form className="stack" onSubmit={submit}>
                <label className="field">
                  <span>Action</span>
                  <select value={actionName} onChange={(event) => setActionName(event.target.value as TransitionAction)}>
                    {TRANSITIONS.map((item) => (
                      <option key={item.action} value={item.action}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                {actionName === "assign" ? (
                  <label className="field">
                    <span>Assignee / owner ID</span>
                    <input value={assignee} onChange={(event) => setAssignee(event.target.value)} placeholder="account id or email" />
                  </label>
                ) : null}
                <label className="field">
                  <span>{reasonRequired ? "Reason (required)" : "Reason (optional)"}</span>
                  <textarea
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    required={reasonRequired}
                    placeholder={actionName === "waive" ? "Why is this regression accepted?" : actionName === "resolve" ? "What fixed it?" : ""}
                  />
                  {reasonRequired ? <small>Resolve and waive always require a recorded reason.</small> : null}
                </label>
                <label className="field">
                  <span>Note (optional)</span>
                  <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
                </label>
                {mode === "direct" ? (
                  <Notice tone="info">
                    Direct triage maps transitions to the self-hosted server's triage actions: assign is stored as an owner note, and resolve
                    requires a note on the direct server.
                  </Notice>
                ) : null}
                <button type="submit" className="btn btn-primary" disabled={action.busy || !canSubmit}>
                  {action.busy ? "Recording…" : "Apply transition"}
                </button>
              </form>
            ) : (
              <p className="muted small">Your role can read triage history but cannot change regression state.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
