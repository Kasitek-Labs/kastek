import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@kasitek-labs/ui/button";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";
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

const ANY_FILTER = "__spectra_any__";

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
        Track regressions, owners and resolved waivers.
      </PageIntro>
      <CapabilityBanner />
      <ActionFeedback error={action.error} notice={action.notice} />

      {mode === "managed" ? (
        <section className="panel stack">
          <div className="panel-head">
            <h2>Sync from a run</h2>
          </div>
          <form className="field-row" onSubmit={sync}>
            <Label className="field field-grow">
              <span>Run ID</span>
              <Input value={runId} onChange={(event) => setRunId(event.target.value)} placeholder="run id" />
            </Label>
            <Button variant="default" type="submit" style={{ alignSelf: "end" }} disabled={action.busy || !runId.trim() || !canEdit}>
              Sync regressions
            </Button>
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
            <Input type="search" aria-label="Search regressions" placeholder="Search case, run, title…" value={q} onChange={(event) => setQ(event.target.value)} />
          </div>
          <div className="field" style={{ minWidth: 170 }}>
            <Label htmlFor="triage-status-filter">Status</Label>
            <Select
              value={status || ANY_FILTER}
              onValueChange={(value) => setStatus(value === ANY_FILTER ? "" : value)}
            >
              <SelectTrigger id="triage-status-filter" aria-label="Regression status filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_FILTER}>Any</SelectItem>
                <SelectItem value="open">open</SelectItem>
                <SelectItem value="confirmed">confirmed</SelectItem>
                <SelectItem value="resolved">resolved</SelectItem>
                <SelectItem value="waived">waived</SelectItem>
                <SelectItem value="reopened">reopened</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" type="button" onClick={query.reload}>
            Refresh
          </Button>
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
          <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Regression</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Run</TableHead>
                  <TableHead>Waiver / resolution</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Link to={`${base}/triage/${encodeURIComponent(item.id)}`}>
                        <strong>{listTitle(item)}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{item.id}</code> · {item.explanation || item.caseId || ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusPill status={item.status} />
                    </TableCell>
                    <TableCell>{item.ownerId || <span className="muted">unassigned</span>}</TableCell>
                    <TableCell>
                      {item.runId ? <code className="small">{item.runId.slice(0, 10)}</code> : <span className="muted">—</span>}
                    </TableCell>
                    <TableCell>
                      {item.waiver ? <span className="chip">waived separately</span> : null}
                      {item.resolution ? <span className="chip chip-improved">resolved</span> : null}
                      {!item.waiver && !item.resolution ? <span className="muted">—</span> : null}
                    </TableCell>
                    <TableCell>{formatDate(item.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
          <Button variant="outline" size="sm" type="button" onClick={() => navigate(`${base}/triage`)}>
            Back to queue
          </Button>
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
                <CodeBlock code={regression.expected || "—"} copyable={false} />
              </div>
              <div>
                <small>Baseline actual</small>
                <CodeBlock code={regression.baselineActual ?? "—"} copyable={false} />
              </div>
              <div>
                <small>Candidate actual</small>
                <CodeBlock code={regression.candidateActual ?? "—"} copyable={false} />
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
              <Table className="data-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Reason / note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...(regression.history ?? [])].reverse().map((entry, index) => (
                      <TableRow key={index}>
                        <TableCell>{formatDate(String(entry.at ?? entry.createdAt ?? ""))}</TableCell>
                        <TableCell>{String(entry.action ?? "—")}</TableCell>
                        <TableCell>{String(entry.actorId ?? entry.actor ?? "—")}</TableCell>
                        <TableCell>
                          {String(entry.reason ?? entry.note ?? "")}
                          {entry.from || entry.to ? (
                            <span className="muted small">
                              {" "}
                              ({String(entry.from ?? "?")} → {String(entry.to ?? "?")})
                            </span>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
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
                <div className="field">
                  <Label htmlFor="regression-transition-action">Action</Label>
                  <Select
                    value={actionName}
                    onValueChange={(value) => setActionName(value as TransitionAction)}
                  >
                    <SelectTrigger id="regression-transition-action" aria-label="Action">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TRANSITIONS.map((item) => (
                        <SelectItem key={item.action} value={item.action}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {actionName === "assign" ? (
                  <Label className="field">
                    <span>Assignee / owner ID</span>
                    <Input value={assignee} onChange={(event) => setAssignee(event.target.value)} placeholder="account id or email" />
                  </Label>
                ) : null}
                <Label className="field">
                  <span>{reasonRequired ? "Reason (required)" : "Reason (optional)"}</span>
                  <Textarea
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    required={reasonRequired}
                    placeholder={actionName === "waive" ? "Why is this regression accepted?" : actionName === "resolve" ? "What fixed it?" : ""}
                  />
                  {reasonRequired ? <small>Resolve and waive always require a recorded reason.</small> : null}
                </Label>
                <Label className="field">
                  <span>Note (optional)</span>
                  <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
                </Label>
                {mode === "direct" ? (
                  <Notice tone="info">
                    Direct triage maps transitions to the self-hosted server's triage actions: assign is stored as an owner note, and resolve
                    requires a note on the direct server.
                  </Notice>
                ) : null}
                <Button variant="default" type="submit" disabled={action.busy || !canSubmit}>
                  {action.busy ? "Recording…" : "Apply transition"}
                </Button>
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
