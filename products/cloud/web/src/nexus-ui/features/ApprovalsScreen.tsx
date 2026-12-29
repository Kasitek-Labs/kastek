import { useEffect, useMemo, useState } from "react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { cn as cx } from "@kasitek-labs/ui/utils";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import type { ApprovalFixture } from "../types";

type ApprovalFilter = "pending" | "all" | "resolved";

function InteractionFields({
  fields,
  values,
  onChange,
}: {
  fields: NonNullable<ApprovalFixture["fields"]>;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
}) {
  return (
    <>
      {fields.map((field) => {
        const fieldId = `approval-field-${field.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        return (
          <Field
            key={field.name}
            label={
              <>
                {field.name}
                {field.required ? <span className="field-optional">Required</span> : null}
              </>
            }
            htmlFor={fieldId}
          >
            {field.options && field.options.length > 0 ? (
              <Select
                value={values[field.name] || "__choose__"}
                onValueChange={(value) => onChange(field.name, value === "__choose__" ? "" : value)}
              >
                <SelectTrigger id={fieldId} className="select-input" aria-label={field.name} style={{ width: "100%" }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__choose__">Choose…</SelectItem>
                  {field.options.map((option) => (
                    <SelectItem key={option} value={option}>{option}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id={fieldId}
                className="text-input"
                aria-label={field.name}
                value={values[field.name] ?? ""}
                onChange={(event) => onChange(field.name, event.target.value)}
                placeholder={`Enter ${field.name}`}
              />
            )}
          </Field>
        );
      })}
    </>
  );
}

function approvalStatusBadge(status: ApprovalFixture["status"]) {
  if (status === "approved") return <StatusPill status="approved" tone="success" label="Approved" />;
  if (status === "rejected") return <StatusPill status="rejected" tone="danger" label="Rejected" />;
  return <StatusPill status="pending" tone="warning" label="Pending" />;
}

export function ApprovalsScreen() {
  const {
    approvals,
    allAgents,
    role,
    decideApproval,
    navigate,
    pushToast,
    fixtureMode,
    runtimeMode,
    permissions,
    refresh,
  } = useAgentsUi();
  const [filter, setFilter] = useState<ApprovalFilter>("pending");
  const [decisionTarget, setDecisionTarget] = useState<{
    approval: ApprovalFixture;
    decision: "approved" | "rejected";
  } | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [interactionValues, setInteractionValues] = useState<Record<string, string>>({});
  const canDecide = runtimeMode === "fixture" ? role !== "member" : permissions.approve;

  const pending = useMemo(() => approvals.filter((approval) => approval.status === "pending"), [approvals]);
  const resolved = useMemo(() => approvals.filter((approval) => approval.status !== "pending"), [approvals]);
  const filtered = useMemo(() => {
    if (filter === "pending") return pending;
    if (filter === "resolved") return resolved;
    return approvals;
  }, [approvals, filter, pending, resolved]);

  const agentFor = (approval: ApprovalFixture) => allAgents.find((agent) => agent.id === approval.agentId);

  return (
    <>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Approvals</PageHeaderTitle>
        </PageHeaderContent>
        {pending.length > 0 ? (
          <PageHeaderActions>
            <StatusPill status="pending" tone="warning" label={<><Icon name="Clock3" size={12} /> {pending.length} pending</>} />
          </PageHeaderActions>
        ) : null}
      </PageHeader>

      {runtimeMode === "live" ? <ApprovalPolicyCard /> : null}

      <div className="filters-bar">
        <div className="subtabs" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 0 }} aria-label="Filter approvals">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cx("pill-filter", filter === "pending" && "active")}
            style={{ width: "auto", minWidth: "max-content", flexShrink: 0, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px" }}
            onClick={() => setFilter("pending")}
          >
            Pending <span className="faint">{pending.length}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cx("pill-filter", filter === "resolved" && "active")}
            style={{ width: "auto", minWidth: "max-content", flexShrink: 0, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px" }}
            onClick={() => setFilter("resolved")}
          >
            Resolved <span className="faint">{resolved.length}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cx("pill-filter", filter === "all" && "active")}
            style={{ width: "auto", minWidth: "max-content", flexShrink: 0, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px" }}
            onClick={() => setFilter("all")}
          >
            All <span className="faint">{approvals.length}</span>
          </Button>
        </div>
      </div>

      {fixtureMode === "empty" || approvals.length === 0 ? (
        <EmptyState
          icon={<Icon name="ShieldCheck" size={20} />}
          title="No pending approvals"
          description="Requests appear here when an agent needs approval."
          actions={
            <Button type="button" onClick={() => navigate("/agents")}>
              Open Agents
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Icon name="CheckCircle2" size={20} />}
          title={filter === "pending" ? "Nothing waiting" : "No resolved approvals"}
          description={filter === "pending" ? "All caught up." : "Decisions will appear here."}
          actions={
            <Button type="button" variant="outline" onClick={() => setFilter("all")}>
              View all approvals
            </Button>
          }
        />
      ) : (
        <div className="stack">
          {filtered.map((approval) => {
            const agent = agentFor(approval);
            const isPending = approval.status === "pending";
            return (
              <Card key={approval.id} className="card card-pad">
                <div className="row-between wrap" style={{ alignItems: "flex-start", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Badge variant="secondary">
                        {approval.kind === "workflow" ? "Workflow step" : "Human input"}
                      </Badge>
                      {approvalStatusBadge(approval.status)}
                    </div>
                    <h2 className="card-title" style={{ marginTop: 8, fontSize: 15 }}>
                      {approval.title}
                    </h2>
                  </div>
                  {agent ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/agents/${agent.id}/chat`)}
                    >
                      Open {agent.name}
                    </Button>
                  ) : null}
                </div>

                <p style={{ fontSize: 13, color: "var(--kt-muted)", marginTop: 9 }}>{approval.summary}</p>

                <div className="muted-box" style={{ marginTop: 12 }}>
                  <div className="field-label" style={{ marginBottom: 4 }}>Impact</div>
                  <p style={{ fontSize: 12.5, color: "var(--kt-muted)" }}>{approval.impact}</p>
                </div>

                <DescriptionList className="meta-grid" style={{ margin: "12px 0 0" }}>
                  <DescriptionListItem className="meta-item" term="Agent">{approval.agentName}</DescriptionListItem>
                  <DescriptionListItem className="meta-item" term="Requested by">{approval.requester}</DescriptionListItem>
                  <DescriptionListItem className="meta-item" term="Requested">{approval.requestedAt}</DescriptionListItem>
                </DescriptionList>

                {isPending ? (
                  (() => {
                    const eligible =
                      canDecide &&
                      approval.eligible !== false &&
                      !approval.selfApprovalBlocked &&
                      (approval.kind !== "interaction" || (approval.fields?.length ?? 0) >= 0);
                    const reason = !canDecide
                      ? "View-only role: ask an operator or owner to decide."
                      : approval.selfApprovalBlocked
                        ? "You requested this action; another eligible approver must decide."
                        : approval.eligible === false
                          ? "Your principal is not an eligible responder for this request."
                          : approval.kind === "interaction"
                            ? "You will review and submit the response once; repeat submissions are ignored."
                            : "You will review the impact once more before confirming.";
                    return (
                      <div className="row wrap" style={{ marginTop: 14, alignItems: "center" }}>
                        <Button
                          type="button"
                          disabled={!eligible}
                          title={!eligible ? reason : undefined}
                          onClick={() => {
                            setDecisionError(null);
                            setDecisionTarget({ approval, decision: "approved" });
                            const defaults: Record<string, string> = {};
                            for (const field of approval.fields ?? []) {
                              defaults[field.name] = field.options?.[0] ?? "";
                            }
                            setInteractionValues(defaults);
                          }}
                        >
                          {approval.kind === "interaction" ? (
                            <>
                              <Icon name="CheckCircle2" size={15} /> Respond
                            </>
                          ) : (
                            <>
                              <Icon name="CheckCircle2" size={15} /> Approve
                            </>
                          )}
                        </Button>
                        {approval.kind === "workflow" ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!eligible}
                            title={!eligible ? reason : undefined}
                            onClick={() => {
                              setDecisionError(null);
                              setDecisionTarget({ approval, decision: "rejected" });
                            }}
                          >
                            <Icon name="CircleX" size={15} /> Reject
                          </Button>
                        ) : null}
                        <span className="field-hint">{reason}</span>
                      </div>
                    );
                  })()
                ) : (
                  <Notice tone="info" style={{ marginTop: 14 }}>
                    {approval.status === "approved" ? "Approved." : "Rejected."}
                  </Notice>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={decisionTarget !== null}
        onOpenChange={(next) => {
          if (next) return;
          if (decisionBusy) return;
          setDecisionTarget(null);
          setDecisionError(null);
        }}
      >
        <DialogContent showCloseButton={!decisionBusy}>
          <DialogHeader>
            <DialogTitle>
              {decisionTarget
                ? decisionTarget.approval.kind === "interaction"
                  ? "Submit human input?"
                  : decisionTarget.decision === "approved"
                    ? "Approve this request?"
                    : "Reject this request?"
                : "Decision"}
            </DialogTitle>
            <DialogDescription>Final and recorded in the audit log.</DialogDescription>
          </DialogHeader>
          {decisionTarget ? (
            <>
              {decisionError ? (
                <Notice tone="error" style={{ marginBottom: 12 }}>
                  {decisionError}
                </Notice>
              ) : null}
              {decisionTarget.approval.kind === "interaction" && (decisionTarget.approval.fields?.length ?? 0) > 0 ? (
                <p className="field-hint" style={{ marginBottom: 10 }}>
                  Waiting for these fields.
                </p>
              ) : null}
              {decisionTarget.approval.kind === "interaction" && (decisionTarget.approval.fields?.length ?? 0) > 0 ? (
                <InteractionFields
                  fields={decisionTarget.approval.fields ?? []}
                  values={interactionValues}
                  onChange={(name, value) => setInteractionValues((current) => ({ ...current, [name]: value }))}
                />
              ) : null}
              <div className="muted-box" style={{ marginBottom: 12 }}>
                <div className="cell-title">{decisionTarget.approval.title}</div>
                <div className="cell-sub">
                  {decisionTarget.approval.agentName} · requested by {decisionTarget.approval.requester}
                </div>
              </div>
              <p style={{ fontSize: 13, color: "var(--kt-muted)", marginBottom: 10 }}>
                {decisionTarget.approval.impact}
              </p>
              <Notice tone={decisionTarget.decision === "rejected" ? "error" : "warning"}>
                {decisionTarget.approval.kind === "interaction"
                  ? "Submitted once."
                  : decisionTarget.decision === "approved"
                    ? "Continues this step only."
                    : "Stops this request."}
              </Notice>
            </>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDecisionTarget(null)}
              disabled={decisionBusy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={decisionTarget?.decision === "approved" ? "default" : "destructive"}
              disabled={decisionBusy}
              onClick={() => {
                if (!decisionTarget || decisionBusy) return;
                const { approval, decision } = decisionTarget;
                if (approval.kind === "interaction") {
                  const missing = (approval.fields ?? []).filter(
                    (field) => field.required && !(interactionValues[field.name] ?? "").trim(),
                  );
                  if (missing.length > 0) {
                    setDecisionError(`Fill required field${missing.length === 1 ? "" : "s"}: ${missing.map((field) => field.name).join(", ")}`);
                    return;
                  }
                }
                const response =
                  approval.kind === "interaction"
                    ? Object.fromEntries(
                        Object.entries(interactionValues).filter(([, value]) => value.trim() !== ""),
                      )
                    : undefined;
                setDecisionBusy(true);
                setDecisionError(null);
                void decideApproval(approval.id, decision, response).then(async (result) => {
                  setDecisionBusy(false);
                  if (result.ok) {
                    setDecisionTarget(null);
                    pushToast(
                      approval.kind === "interaction"
                        ? `Response committed for “${approval.title}”.`
                        : decision === "approved"
                          ? `“${approval.title}” approved. The waiting step can continue.`
                          : `“${approval.title}” rejected. No external action will run.`,
                    );
                    return;
                  }
                  if (result.code && /STALE|CONFLICT|GONE|EXPIRED|ALREADY|NOT_FOUND/.test(result.code)) {
                    setDecisionTarget(null);
                    pushToast(result.message, "danger");
                    await refresh();
                    return;
                  }
                  setDecisionError(result.message);
                });
              }}
            >
              {decisionBusy
                ? "Submitting…"
                : decisionTarget?.approval.kind === "interaction"
                  ? "Submit response"
                  : decisionTarget?.decision === "approved"
                    ? "Approve request"
                    : "Reject request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}


function ApprovalPolicyCard() {
  const { session, isAdmin, pushToast, allAgents } = useAgentsUi();
  const [policies, setPolicies] = useState<Array<Record<string, unknown>>>([]);
  const [mode, setMode] = useState("ask");
  const [rulesText, setRulesText] = useState("[]");
  const [locked, setLocked] = useState(false);
  const [agentScopeId, setAgentScopeId] = useState("");
  const [agentMode, setAgentMode] = useState("ask");
  const [agentRulesText, setAgentRulesText] = useState("[]");
  const [agentLocked, setAgentLocked] = useState(false);
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const applyPolicy = (policy: Record<string, unknown> | undefined) => {
    setMode(typeof policy?.mode === "string" ? policy.mode : "ask");
    setRulesText(JSON.stringify(Array.isArray(policy?.rules) ? policy.rules : [], null, 2));
    setLocked(Boolean(policy?.locked));
  };

  const load = async () => {
    setLoading(true);
    try {
      const payload = await apiV1<{ policies?: Array<Record<string, unknown>> }>("GET", "/v1/approval-policies");
      const rows = payload.policies ?? [];
      setPolicies(rows);
      const org = rows.find((row) => row.scope_type === "org" || row.scopeType === "org");
      applyPolicy(org);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (saving || !session) return;
    let parsedRules: unknown;
    try {
      parsedRules = JSON.parse(rulesText || "[]");
    } catch {
      setError("Rules must be valid JSON.");
      return;
    }
    if (!Array.isArray(parsedRules)) {
      setError("Rules must be a JSON array.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiV1("PUT", "/v1/approval-policies", {
        scopeType: "org",
        scopeId: session.tenantId,
        mode,
        rules: parsedRules,
        locked,
        autoReview: null,
        escalation: null,
      });
      await load();
      pushToast(`Organization approval policy saved (${mode}).`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const selectAgentScope = (agentId: string) => {
    setAgentScopeId(agentId);
    setAgentError(null);
    const row = policies.find(
      (policy) => (policy.scope_type ?? policy.scopeType) === "agent" && String(policy.scope_id ?? policy.scopeId ?? "") === agentId,
    );
    setAgentMode(typeof row?.mode === "string" ? row.mode : "ask");
    setAgentRulesText(JSON.stringify(Array.isArray(row?.rules) ? row.rules : [], null, 2));
    setAgentLocked(Boolean(row?.locked));
  };

  const saveAgentPolicy = async () => {
    if (agentSaving || !session) return;
    if (!agentScopeId) {
      setAgentError("Choose an agent first.");
      return;
    }
    let parsedRules: unknown;
    try {
      parsedRules = JSON.parse(agentRulesText || "[]");
    } catch {
      setAgentError("Rules must be valid JSON.");
      return;
    }
    if (!Array.isArray(parsedRules)) {
      setAgentError("Rules must be a JSON array.");
      return;
    }
    setAgentSaving(true);
    setAgentError(null);
    try {
      await apiV1("PUT", "/v1/approval-policies", {
        scopeType: "agent",
        scopeId: agentScopeId,
        mode: agentMode,
        rules: parsedRules,
        locked: agentLocked,
        autoReview: null,
        escalation: null,
      });
      await load();
      pushToast(`Agent approval policy saved (${agentMode}) for the selected agent.`);
    } catch (cause) {
      setAgentError(errorMessage(cause));
    } finally {
      setAgentSaving(false);
    }
  };

  const orgPolicy = policies.find((row) => row.scope_type === "org" || row.scopeType === "org");
  const agentPolicies = policies.filter((row) => (row.scope_type ?? row.scopeType) === "agent");
  const modeLabel: Record<string, string> = {
    ask: "Ask before every tool call",
    auto: "Auto-approve low-risk reads; ask for writes",
    full: "Auto-approve all tool calls",
    custom: "Custom rules",
  };

  return (
    <Card className="card card-pad" style={{ padding: 16, marginBottom: 16, minWidth: 0 }}>
      <div className="row-between wrap" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div className="row wrap" style={{ gap: 8 }}>
            <h2 className="card-title" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>Approval policy</h2>
            <StatusPill
              status={orgPolicy ? "configured" : "default"}
              tone={orgPolicy ? "success" : "neutral"}
              label={orgPolicy ? modeLabel[String(orgPolicy.mode)] ?? String(orgPolicy.mode) : "Server default"}
            />
            {orgPolicy?.locked === true ? <StatusPill status="locked" tone="warning" label="Locked for agents" /> : null}
          </div>
        </div>
        <div className="row wrap">
          <Button type="button" size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Hide policy" : isAdmin ? "Edit org policy" : "View org policy"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
            Refresh
          </Button>
        </div>
      </div>
      {error ? (
        <Notice tone="warning" style={{ marginTop: 10 }}>{error}</Notice>
      ) : null}
      {expanded ? (
        <>
          <div className="section-grid" style={{ marginTop: 12 }}>
            <Field label="Mode" htmlFor="approval-org-mode">
              <Select value={mode} onValueChange={setMode} disabled={!isAdmin || saving}>
                <SelectTrigger id="approval-org-mode" className="select-input" aria-label="Mode" style={{ width: "100%" }}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ask">ask · ask before every tool call</SelectItem>
                  <SelectItem value="auto">auto · auto-approve low-risk reads, ask for writes</SelectItem>
                  <SelectItem value="full">full · auto-approve all tool calls</SelectItem>
                  <SelectItem value="custom">custom · evaluate rules below</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="field">
              <span className="field-label">Lock organization policy</span>
              <label className="row" style={{ gap: 8, paddingTop: 8, fontSize: 13 }} htmlFor="approval-lock-org">
                <Checkbox
                  id="approval-lock-org"
                  checked={locked}
                  disabled={!isAdmin || saving}
                  onCheckedChange={(checked) => setLocked(checked === true)}
                />
                Lock against agent and session overrides
              </label>
            </div>
          </div>
          <Field
            label="Rules (JSON array)"
            htmlFor="approval-org-rules"
            hint='[{"id":"deny-destructive","match":{"risk":"destructive"},"action":"deny"}]'
          >
            <Textarea
              id="approval-org-rules"
              className="textarea-input"
              style={{ minHeight: 150, fontFamily: "var(--kt-mono)", fontSize: 12 }}
              value={rulesText}
              disabled={!isAdmin || saving}
              onChange={(event) => setRulesText(event.target.value)}
              spellCheck={false}
            />
          </Field>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <Button type="button" onClick={() => void save()} disabled={!isAdmin || saving}>
              {saving ? "Saving…" : "Save organization policy"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={!isAdmin || saving}
              onClick={() => applyPolicy(orgPolicy)}
            >
              Reset to saved
            </Button>
          </div>
          <div className="muted-box" style={{ marginTop: 14 }}>
            <div className="cell-title" style={{ marginBottom: 8 }}>Agent-scoped policy override</div>
            {agentError ? (
              <Notice tone="error" style={{ marginBottom: 10 }}>{agentError}</Notice>
            ) : null}
            <div className="section-grid">
              <Field label="Agent" htmlFor="approval-agent-scope">
                <Select
                  value={agentScopeId || "__none__"}
                  onValueChange={(value) => selectAgentScope(value === "__none__" ? "" : value)}
                  disabled={!isAdmin || agentSaving}
                >
                  <SelectTrigger id="approval-agent-scope" className="select-input" aria-label="Agent" style={{ width: "100%" }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Choose agent…</SelectItem>
                    {allAgents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Mode" htmlFor="approval-agent-mode">
                <Select value={agentMode} onValueChange={setAgentMode} disabled={!isAdmin || agentSaving}>
                  <SelectTrigger id="approval-agent-mode" className="select-input" aria-label="Mode" style={{ width: "100%" }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ask">ask</SelectItem>
                    <SelectItem value="auto">auto</SelectItem>
                    <SelectItem value="full">full</SelectItem>
                    <SelectItem value="custom">custom</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <label className="checkbox-row" htmlFor="approval-agent-lock">
              <Checkbox
                id="approval-agent-lock"
                checked={agentLocked}
                disabled={!isAdmin || agentSaving}
                onCheckedChange={(checked) => setAgentLocked(checked === true)}
              />
              <span>Lock this agent policy against session overrides</span>
            </label>
            <Field label="Agent rules (JSON array)" htmlFor="approval-agent-rules">
              <Textarea
                id="approval-agent-rules"
                className="textarea-input"
                style={{ minHeight: 100, fontFamily: "var(--kt-mono)", fontSize: 12 }}
                value={agentRulesText}
                disabled={!isAdmin || agentSaving}
                onChange={(event) => setAgentRulesText(event.target.value)}
                spellCheck={false}
              />
            </Field>
            <div className="row wrap">
              <Button type="button" variant="outline" onClick={() => void saveAgentPolicy()} disabled={!isAdmin || agentSaving || !agentScopeId}>
                {agentSaving ? "Saving…" : "Save agent policy"}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <div className="row wrap" style={{ marginTop: 8 }}>
          <span className="field-hint">
            {orgPolicy
              ? `${Array.isArray(orgPolicy.rules) ? orgPolicy.rules.length : 0} rules · ${agentPolicies.length} agent overrides`
              : "Using server default."}
          </span>
        </div>
      )}
      {agentPolicies.length > 0 && expanded ? (
        <div className="muted-box" style={{ marginTop: 12 }}>
          <div className="field-label" style={{ marginBottom: 6 }}>Agent-scoped overrides</div>
          <ul className="plain-list">
            {agentPolicies.slice(0, 8).map((policy) => (
              <li key={String(policy.id)} style={{ fontSize: 12.5 }}>
                <span className="mono">{String(policy.scope_id ?? policy.scopeId ?? "")}</span> · {String(policy.mode ?? "ask")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
