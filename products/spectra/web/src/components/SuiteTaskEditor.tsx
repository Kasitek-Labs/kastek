import { useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@kasitek-labs/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import type { JsonObject, SuiteRequirement } from "../lib/types";
import type { DraftCase, LocalIssue } from "../lib/suite-draft";
import {
  effectiveRegexFlags,
  formatGraderSummary,
  makeAutoId,
  primaryHasListValue,
} from "../lib/suite-draft";

const DEFAULT_OPTION = "__default__";
const EFFECT_CLASSES = ["read", "write", "destructive", "external", "financial", "admin"] as const;
const DIMENSIONS = [
  "completion",
  "tool_selection",
  "tool_arguments",
  "reasoning",
  "context",
  "memory",
  "security",
  "latency",
  "cost",
  "reliability",
] as const;

function rec(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : fallback;
}

function InlineError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <span id={id} role="alert" className="field-error">
      {message}
    </span>
  );
}

function parseStringList(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function StringListInput({
  id,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => {
    setText((previous) => {
      const parsed = parseStringList(previous);
      const same =
        parsed.length === value.length && parsed.every((item, index) => item === value[index]);
      return same ? previous : value.join(", ");
    });
  }, [value]);
  return (
    <Input
      id={id}
      type="text"
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(event) => {
        const nextText = event.target.value;
        setText(nextText);
        onChange(parseStringList(nextText));
      }}
    />
  );
}

function JsonField({
  id,
  label,
  value,
  kind = "any",
  onChange,
  onTouch,
  onJsonError,
  submitted,
  path,
  disabled,
  hint,
  rows = 3,
}: {
  id: string;
  label: string;
  value: unknown;
  kind?: "object" | "array" | "any";
  onChange: (next: unknown) => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
  submitted?: boolean;
  path: string;
  disabled?: boolean;
  hint?: string;
  rows?: number;
}) {
  const initial = value === undefined ? "" : JSON.stringify(value, null, 2);
  const incoming = value === undefined ? "" : JSON.stringify(value, null, 2);
  const incomingSerialized = value === undefined ? "" : JSON.stringify(value);
  const [text, setText] = useState(initial);
  const [touched, setTouched] = useState(false);
  const textRef = useRef(text);
  textRef.current = text;
  const lastIncomingRef = useRef(incomingSerialized);
  const errorCallback = useRef(onJsonError);
  errorCallback.current = onJsonError;

  const parse = (raw: string): { ok: true; value: unknown } | { ok: false; message: string } => {
    if (!raw.trim()) return { ok: true, value: undefined };
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (kind === "object" && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
        return { ok: false, message: "Enter a JSON object." };
      }
      if (kind === "array" && !Array.isArray(parsed)) {
        return { ok: false, message: "Enter a JSON array." };
      }
      return { ok: true, value: parsed };
    } catch (error) {
      return { ok: false, message: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
  };

  useEffect(() => {
    return () => {
      errorCallback.current(path, null);
    };
  }, [path]);

  useEffect(() => {
    if (lastIncomingRef.current === incomingSerialized) return;
    lastIncomingRef.current = incomingSerialized;
    const previousParsed = parse(textRef.current);
    const previousSerialized = previousParsed.ok
      ? previousParsed.value === undefined
        ? ""
        : JSON.stringify(previousParsed.value)
      : null;
    if (previousSerialized !== incomingSerialized) {
      setText(incoming);
      errorCallback.current(path, null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming, incomingSerialized]);

  const parsed = parse(text);
  const error = parsed.ok ? undefined : parsed.message;
  const showError = (touched || submitted) && error;
  const errorId = showError ? `${id}-error` : undefined;

  return (
    <div className="field">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        className="mono"
        rows={rows}
        spellCheck={false}
        value={text}
        disabled={disabled}
        aria-invalid={showError ? true : undefined}
        aria-describedby={errorId}
        onChange={(event) => {
          const nextText = event.target.value;
          setText(nextText);
          const nextParsed = parse(nextText);
          if (nextParsed.ok) {
            onJsonError(path, null);
            onChange(nextParsed.value);
          } else {
            onJsonError(path, nextParsed.message);
          }
        }}
        onBlur={() => {
          setTouched(true);
          onTouch(path);
        }}
      />
      {hint ? <span className="field-hint">{hint}</span> : null}
      <InlineError id={errorId} message={showError ? error : undefined} />
    </div>
  );
}

function metadataOnly(raw: JsonObject | undefined): JsonObject {
  const source = rec(raw);
  const next: JsonObject = {};
  for (const key of ["label", "weight", "hardGate", "required", "dimension", "scope"]) {
    if (source[key] !== undefined) next[key] = source[key];
  }
  return next;
}

function TurnOptions({
  item,
  index,
  activeTurn,
  readOnly,
  onChange,
  onTouch,
}: {
  item: DraftCase;
  index: number;
  activeTurn: number;
  readOnly: boolean;
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
}) {
  const turns = item.turns.length > 0 ? item.turns : [""];
  const meta = rec(item.turnMeta?.[activeTurn]);
  const approvals = arr(meta.approvals).map(rec);

  const setMeta = (patch: Record<string, unknown>) => {
    const nextMetaList: Array<JsonObject | undefined> = turns.map((_, turnIndex) =>
      item.turnMeta?.[turnIndex] ? { ...item.turnMeta[turnIndex] } : undefined,
    );
    const nextMeta: JsonObject = { ...(nextMetaList[activeTurn] ?? {}) };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete nextMeta[key];
      else nextMeta[key] = value as JsonObject[string];
    }
    nextMetaList[activeTurn] = Object.keys(nextMeta).length > 0 ? nextMeta : undefined;
    const hasMeta = nextMetaList.some((entry) => entry !== undefined);
    onChange({ ...item, turnMeta: hasMeta ? nextMetaList : undefined });
  };

  const updateApproval = (approvalIndex: number, patch: Record<string, unknown>) => {
    const next = approvals.map((entry, position) => {
      if (position !== approvalIndex) return { ...entry };
      const copy = { ...entry };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === "") delete copy[key];
        else copy[key] = value as JsonObject[string];
      }
      return copy;
    });
    setMeta({ approvals: next });
  };

  const base = `cases[${index}].turnMeta[${activeTurn}]`;
  return (
    <div className="stack-sm">
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`suite-turn-action-${index}-${activeTurn}`}>Turn action</Label>
          <Select
            value={str(meta.action) || DEFAULT_OPTION}
            disabled={readOnly}
            onValueChange={(value) => {
              setMeta({ action: value === DEFAULT_OPTION ? undefined : value });
              onTouch(base);
            }}
          >
            <SelectTrigger id={`suite-turn-action-${index}-${activeTurn}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_OPTION}>Default (send)</SelectItem>
              <SelectItem value="send">Send</SelectItem>
              <SelectItem value="cancel">Cancel</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="field">
          <Label htmlFor={`suite-turn-approval-${index}-${activeTurn}`}>Approval policy</Label>
          <Select
            value={str(meta.approvalPolicy) || DEFAULT_OPTION}
            disabled={readOnly}
            onValueChange={(value) => {
              setMeta({ approvalPolicy: value === DEFAULT_OPTION ? undefined : value });
              onTouch(base);
            }}
          >
            <SelectTrigger id={`suite-turn-approval-${index}-${activeTurn}`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_OPTION}>Default</SelectItem>
              <SelectItem value="ask">Ask</SelectItem>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="full">Full</SelectItem>
              <SelectItem value="custom">Custom</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="field">
        <span className="field-label">Approval directives</span>
        {approvals.length > 0 ? (
          <div className="approval-list">
            {approvals.map((approval, approvalIndex) => (
              <div key={approvalIndex} className="approval-row">
                <div className="field">
                  <Label htmlFor={`suite-approval-tool-${index}-${activeTurn}-${approvalIndex}`}>Tool</Label>
                  <Input
                    id={`suite-approval-tool-${index}-${activeTurn}-${approvalIndex}`}
                    type="text"
                    value={str(approval.tool)}
                    disabled={readOnly}
                    placeholder="Any tool"
                    onChange={(event) => updateApproval(approvalIndex, { tool: event.target.value })}
                    onBlur={() => onTouch(base)}
                  />
                </div>
                <div className="field">
                  <Label htmlFor={`suite-approval-decision-${index}-${activeTurn}-${approvalIndex}`}>Decision</Label>
                  <Select
                    value={str(approval.decision, "approve")}
                    disabled={readOnly}
                    onValueChange={(value) => updateApproval(approvalIndex, { decision: value })}
                  >
                    <SelectTrigger id={`suite-approval-decision-${index}-${activeTurn}-${approvalIndex}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approve">Approve</SelectItem>
                      <SelectItem value="deny">Deny</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="field">
                  <Label htmlFor={`suite-approval-scope-${index}-${activeTurn}-${approvalIndex}`}>Scope</Label>
                  <Input
                    id={`suite-approval-scope-${index}-${activeTurn}-${approvalIndex}`}
                    type="text"
                    value={str(approval.scope)}
                    disabled={readOnly}
                    placeholder="Optional"
                    onChange={(event) => updateApproval(approvalIndex, { scope: event.target.value })}
                    onBlur={() => onTouch(base)}
                  />
                </div>
                {!readOnly ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setMeta({ approvals: approvals.filter((_, position) => position !== approvalIndex) })}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {!readOnly ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMeta({ approvals: [...approvals, { decision: "approve" }] })}
            >
              Add approval
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TurnEditor({
  item,
  index,
  readOnly,
  canMultiTurn,
  errors,
  onChange,
  onTouch,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  canMultiTurn: boolean;
  errors: LocalIssue[];
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
}) {
  const turns = item.turns.length > 0 ? item.turns : [""];
  const [turnIndex, setTurnIndex] = useState(0);
  const activeTurn = Math.min(turnIndex, Math.max(0, turns.length - 1));
  const base = `cases[${index}]`;
  const turnError = errors.find((issue) => issue.path === `${base}.turns`)?.message;
  const activeError = errors.find((issue) => issue.path === `${base}.turns[${activeTurn}]`)?.message;

  const setTurn = (value: string) => {
    const nextTurns = [...turns];
    nextTurns[activeTurn] = value;
    onChange({ ...item, turns: nextTurns });
  };

  const addTurn = () => {
    if (turns.length >= 20) return;
    onChange({ ...item, turns: [...turns, ""] });
    setTurnIndex(turns.length);
  };

  const removeTurn = () => {
    if (turns.length <= 1) return;
    const nextTurns = turns.filter((_, position) => position !== activeTurn);
    const nextMeta = item.turnMeta?.filter((_, position) => position !== activeTurn);
    onChange({
      ...item,
      turns: nextTurns.length > 0 ? nextTurns : [""],
      turnMeta: nextMeta?.some((entry) => entry !== undefined) ? nextMeta : undefined,
    });
    setTurnIndex(Math.max(0, activeTurn - 1));
  };

  const messageField = (
    <div className="field">
      <Label htmlFor={`suite-turn-message-${index}-${activeTurn}`}>User message · turn {activeTurn + 1}</Label>
      <Textarea
        id={`suite-turn-message-${index}-${activeTurn}`}
        rows={3}
        value={turns[activeTurn] ?? ""}
        disabled={readOnly}
        aria-invalid={activeError ? true : undefined}
        onChange={(event) => setTurn(event.target.value)}
        onBlur={() => onTouch(`${base}.turns[${activeTurn}]`)}
        placeholder="Write the user message for this turn…"
      />
      <InlineError message={activeError} />
    </div>
  );

  const actions = canMultiTurn ? (
    <div className="turn-actions">
      <Button type="button" variant="outline" size="sm" onClick={addTurn} disabled={readOnly || turns.length >= 20}>
        Add turn
      </Button>
      {turns.length > 1 ? (
        <Button type="button" variant="ghost" size="sm" onClick={removeTurn} disabled={readOnly}>
          Remove turn
        </Button>
      ) : null}
      <span className="muted small">
        {turns.length} of 20 turns
      </span>
    </div>
  ) : null;

  return (
    <div className="suite-turns">
      {canMultiTurn && turns.length > 1 ? (
        <Tabs value={String(activeTurn)} onValueChange={(value) => setTurnIndex(Number(value))}>
          <div className="turn-toolbar">
            <TabsList aria-label="Task turns">
              {turns.map((_, position) => (
                <TabsTrigger key={position} value={String(position)}>
                  Turn {position + 1}
                </TabsTrigger>
              ))}
            </TabsList>
            {actions}
          </div>
          <TabsContent value={String(activeTurn)}>{messageField}</TabsContent>
        </Tabs>
      ) : (
        <>
          {messageField}
          {actions}
        </>
      )}
      <InlineError message={turnError} />
      {canMultiTurn ? (
        <Disclosure className="task-disclosure" summary="Turn options">
          <div className="task-disclosure-body">
            <TurnOptions
              item={item}
              index={index}
              activeTurn={activeTurn}
              readOnly={readOnly}
              onChange={onChange}
              onTouch={onTouch}
            />
          </div>
        </Disclosure>
      ) : (
        <span className="field-hint">This workspace runs one turn per task.</span>
      )}
    </div>
  );
}

function EnvironmentEditor({
  item,
  index,
  readOnly,
  errors,
  onChange,
  onTouch,
  onJsonError,
  submitted,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  errors: LocalIssue[];
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
  submitted: boolean;
}) {
  const base = `cases[${index}].environment`;
  const environment = item.environment;
  const kind = str(environment?.kind ?? "none");
  const errorFor = (path: string) => errors.find((issue) => issue.path === path)?.message;

  const update = (next: JsonObject | undefined) => {
    onChange({ ...item, environment: next });
  };
  const patch = (values: Record<string, unknown>) => {
    const next: JsonObject = { ...(environment ?? { kind }) };
    next.kind = kind;
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete next[key];
      else next[key] = value as JsonObject[string];
    }
    update(next);
  };

  const setKind = (nextKind: string) => {
    if (nextKind === "none") {
      update({ kind: "none" });
      return;
    }
    update({ ...(environment ?? {}), kind: nextKind });
  };

  const effectClasses = arr(environment?.effectClasses).map(String);
  const seedError = errorFor(`${base}.seed`);
  const kindError = errorFor(`${base}.kind`);
  const timeoutError = errorFor(`${base}.timeoutMs`);

  return (
    <section className="task-section" aria-labelledby={`task-environment-${index}`}>
      <div className="task-section-head">
        <h3 id={`task-environment-${index}`}>Environment</h3>
        <span className="muted small">Fixtures, seed and start state</span>
      </div>
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`suite-env-kind-${index}`}>Environment kind</Label>
          <Select value={kind} disabled={readOnly} onValueChange={setKind}>
            <SelectTrigger
              id={`suite-env-kind-${index}`}
              className="w-full"
              aria-invalid={kindError ? true : undefined}
              onBlur={() => onTouch(`${base}.kind`)}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              <SelectItem value="temp-dir">Temporary directory</SelectItem>
              <SelectItem value="mock-http">Mock HTTP</SelectItem>
              <SelectItem value="mock-mcp">Mock MCP</SelectItem>
            </SelectContent>
          </Select>
          <InlineError message={kindError} />
        </div>
        <div className="field">
          <Label htmlFor={`suite-env-mode-${index}`}>Mode</Label>
          <Select
            value={str(environment?.mode) || DEFAULT_OPTION}
            disabled={readOnly || kind === "none"}
            onValueChange={(value) => patch({ mode: value === DEFAULT_OPTION ? undefined : value })}
          >
            <SelectTrigger id={`suite-env-mode-${index}`} className="w-full" onBlur={() => onTouch(base)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_OPTION}>Default</SelectItem>
              <SelectItem value="mock">Mock</SelectItem>
              <SelectItem value="replay">Replay</SelectItem>
              <SelectItem value="sandbox">Sandbox</SelectItem>
              <SelectItem value="live">Live</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {kind !== "none" ? (
        <Disclosure className="task-disclosure" summary="Environment options">
          <div className="task-disclosure-body">
            <div className="field-row">
              <div className="field">
                <Label htmlFor={`suite-env-timeout-${index}`}>Timeout (ms)</Label>
                <Input
                  id={`suite-env-timeout-${index}`}
                  type="number"
                  min={1}
                  value={environment?.timeoutMs !== undefined ? String(environment.timeoutMs) : ""}
                  disabled={readOnly}
                  aria-invalid={timeoutError ? true : undefined}
                  onChange={(event) => {
                    const raw = event.target.value;
                    patch({ timeoutMs: raw === "" ? undefined : Number(raw) });
                  }}
                  onBlur={() => onTouch(`${base}.timeoutMs`)}
                />
                <InlineError message={timeoutError} />
              </div>
              <div className="field">
                <Label htmlFor={`suite-env-destination-${index}`}>Destination binding</Label>
                <Input
                  id={`suite-env-destination-${index}`}
                  type="text"
                  value={str(environment?.destinationBinding)}
                  disabled={readOnly}
                  placeholder="Optional"
                  onChange={(event) => patch({ destinationBinding: event.target.value || undefined })}
                  onBlur={() => onTouch(base)}
                />
              </div>
            </div>
            <div className="field">
              <span className="field-label">Effect classes</span>
              <div className="effect-grid">
                {EFFECT_CLASSES.map((effectClass) => {
                  const selected = effectClasses.includes(effectClass);
                  return (
                    <label key={effectClass} className="field-check-inline">
                      <Checkbox
                        checked={selected}
                        disabled={readOnly}
                        onCheckedChange={(checked) => {
                          const next = checked === true
                            ? [...new Set([...effectClasses, effectClass])]
                            : effectClasses.filter((item) => item !== effectClass);
                          patch({ effectClasses: next.length > 0 ? next : undefined });
                        }}
                      />
                      <span>{effectClass}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <JsonField
              key={`${index}:seed`}
              id={`suite-env-seed-${index}`}
              label="Seed"
              value={environment?.seed}
              kind="object"
              rows={4}
              disabled={readOnly}
              path={`${base}.seed`}
              onTouch={onTouch}
              onJsonError={onJsonError}
              submitted={submitted}
              onChange={(next) => patch({ seed: next })}
              hint="JSON object used as the initial environment state."
            />
            <InlineError message={seedError} />
          </div>
        </Disclosure>
      ) : null}
      <span className="field-hint">Stored with the task; evaluation depends on runtime environment support.</span>
    </section>
  );
}

function GraderMetaFields({
  idPrefix,
  meta,
  readOnly,
  includeScope = true,
  onChange,
}: {
  idPrefix: string;
  meta: JsonObject;
  readOnly: boolean;
  includeScope?: boolean;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const weight = typeof meta.weight === "number" ? meta.weight : "";
  return (
    <div className="stack-sm">
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`${idPrefix}-label`}>Label</Label>
          <Input
            id={`${idPrefix}-label`}
            type="text"
            value={str(meta.label)}
            disabled={readOnly}
            onChange={(event) => onChange({ label: event.target.value || undefined })}
          />
        </div>
        <div className="field">
          <Label htmlFor={`${idPrefix}-weight`}>Weight</Label>
          <Input
            id={`${idPrefix}-weight`}
            type="number"
            min={0}
            max={100}
            step="any"
            value={weight}
            disabled={readOnly}
            onChange={(event) => {
              const raw = event.target.value;
              onChange({ weight: raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined });
            }}
          />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <Label htmlFor={`${idPrefix}-dimension`}>Dimension</Label>
          <Select
            value={str(meta.dimension) || DEFAULT_OPTION}
            disabled={readOnly}
            onValueChange={(value) => onChange({ dimension: value === DEFAULT_OPTION ? undefined : value })}
          >
            <SelectTrigger id={`${idPrefix}-dimension`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_OPTION}>Default</SelectItem>
              {DIMENSIONS.map((dimension) => (
                <SelectItem key={dimension} value={dimension}>
                  {dimension}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {includeScope ? (
          <div className="field">
            <Label htmlFor={`${idPrefix}-scope`}>Scope</Label>
            <Select
              value={str(meta.scope) || DEFAULT_OPTION}
              disabled={readOnly}
              onValueChange={(value) => onChange({ scope: value === DEFAULT_OPTION ? undefined : value })}
            >
              <SelectTrigger id={`${idPrefix}-scope`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_OPTION}>Default (final)</SelectItem>
                <SelectItem value="final">Final output</SelectItem>
                <SelectItem value="all_assistant">All assistant messages</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>
      <div className="effect-grid">
        <label className="field-check-inline">
          <Checkbox
            checked={meta.hardGate === true}
            disabled={readOnly}
            onCheckedChange={(checked) => onChange({ hardGate: checked === true })}
          />
          <span>Hard gate</span>
        </label>
        <label className="field-check-inline">
          <Checkbox
            checked={meta.required === true}
            disabled={readOnly}
            onCheckedChange={(checked) => onChange({ required: checked === true })}
          />
          <span>Required</span>
        </label>
      </div>
    </div>
  );
}

function ExtraGraderEditor({
  grader,
  index,
  taskIndex,
  readOnly,
  errors,
  onChange,
  onRemove,
  onTouch,
  onJsonError,
  submitted,
}: {
  grader: JsonObject;
  index: number;
  taskIndex: number;
  readOnly: boolean;
  errors: LocalIssue[];
  onChange: (next: JsonObject) => void;
  onRemove: () => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
  submitted: boolean;
}) {
  const base = `cases[${taskIndex}].extraGraders[${index}]`;
  const type = str(grader.type);
  const op = str(grader.op);
  const graderName = str(grader.name);
  const rowErrors = errors.filter(
    (issue) => (issue.path === base || issue.path.startsWith(`${base}.`)) && issue.path !== `${base}.json`,
  );

  const set = (key: string, value: unknown) => {
    const next: JsonObject = { ...grader };
    if (value === undefined) delete next[key];
    else next[key] = value as JsonObject[string];
    onChange(next);
  };

  const numericInput = (key: string, label: string) => (
    <div className="field">
      <Label htmlFor={`suite-extra-${taskIndex}-${index}-${key}`}>{label}</Label>
      <Input
        id={`suite-extra-${taskIndex}-${index}-${key}`}
        type="number"
        min={0}
        step="any"
        value={typeof grader[key] === "number" ? String(grader[key]) : ""}
        disabled={readOnly}
        onChange={(event) => {
          const raw = event.target.value;
          set(key, raw === "" ? undefined : Number.isFinite(Number(raw)) ? Number(raw) : undefined);
        }}
        onBlur={() => onTouch(base)}
      />
    </div>
  );

  const textValue = typeof grader.value === "string" ? grader.value : "";
  const valueIsComplex =
    op === "json_schema" || (grader.value !== undefined && typeof grader.value !== "string");
  const trimPresent = Object.prototype.hasOwnProperty.call(grader, "trim");

  return (
    <div className="grader-editor" onBlurCapture={() => onTouch(base)}>
      <div className="grader-editor-head">
        <div>
          <strong>{str(grader.label) || formatGraderSummary(grader)}</strong>
          <span className="muted small"> {formatGraderSummary(grader)}</span>
        </div>
        {!readOnly ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            Remove
          </Button>
        ) : null}
      </div>
      {type === "llm_rubric" ? (
        <span className="field-hint">
          Rubric judging requires a configured judge; keep the definition for runtimes that provide one.
        </span>
      ) : null}
      {type === "text" && trimPresent ? (
        <div className="inline-callout">
          <span className="muted small">
            This imported grader stores <code>trim</code>, which the current canonical runtime schema does not accept.
          </span>
          {!readOnly ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const next: JsonObject = { ...grader };
                delete next.trim;
                onChange(next);
              }}
            >
              Remove trim
            </Button>
          ) : null}
        </div>
      ) : null}
      {type === "text" ? (
        <>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-op`}>Operation</Label>
              <Select
                value={op || "contains"}
                disabled={readOnly}
                onValueChange={(value) => set("op", value)}
              >
                <SelectTrigger id={`suite-extra-${taskIndex}-${index}-op`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exact">Exact</SelectItem>
                  <SelectItem value="contains">Contains</SelectItem>
                  <SelectItem value="not_contains">Does not contain</SelectItem>
                  <SelectItem value="regex">Regex</SelectItem>
                  <SelectItem value="json_schema">JSON schema</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {op === "regex" ? (
              <div className="field">
                <Label htmlFor={`suite-extra-${taskIndex}-${index}-flags`}>Regex flags</Label>
                <Input
                  id={`suite-extra-${taskIndex}-${index}-flags`}
                  type="text"
                  className="mono"
                  value={str(grader.flags)}
                  disabled={readOnly}
                  placeholder="i"
                  onChange={(event) => set("flags", event.target.value || undefined)}
                />
              </div>
            ) : null}
          </div>
          {valueIsComplex ? (
            <JsonField
              key={`${taskIndex}:${index}:value`}
              id={`suite-extra-${taskIndex}-${index}-value`}
              label={op === "json_schema" ? "Schema (JSON)" : "Value (JSON)"}
              value={grader.value}
              kind="any"
              rows={3}
              disabled={readOnly}
              path={`${base}.json`}
              onTouch={onTouch}
              onJsonError={onJsonError}
              submitted={submitted}
              onChange={(next) => set("value", next)}
              hint={
                Array.isArray(grader.value)
                  ? "A list of strings; all values are preserved."
                  : op === "json_schema"
                    ? "JSON schema object used to validate the final output."
                    : undefined
              }
            />
          ) : (
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-value`}>
                {op === "exact"
                  ? "Expected output"
                  : op === "regex"
                    ? "Regular expression"
                    : op === "not_contains"
                      ? "Forbidden substring"
                      : "Required substring"}
              </Label>
              <Input
                id={`suite-extra-${taskIndex}-${index}-value`}
                type="text"
                className="mono"
                value={textValue}
                disabled={readOnly}
                onChange={(event) => set("value", event.target.value)}
                onBlur={() => onTouch(base)}
              />
            </div>
          )}
          {op !== "regex" && op !== "json_schema" ? (
            <label className="field-check-inline">
              <Checkbox
                checked={grader.caseSensitive === true || (grader.caseSensitive === undefined && op === "exact")}
                disabled={readOnly}
                onCheckedChange={(checked) => set("caseSensitive", checked === true)}
              />
              <span>Case sensitive</span>
            </label>
          ) : null}
        </>
      ) : null}
      {type === "tool_calls" ? (
        <>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-op`}>Operation</Label>
              <Select value={op || "must_call"} disabled={readOnly} onValueChange={(value) => set("op", value)}>
                <SelectTrigger id={`suite-extra-${taskIndex}-${index}-op`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="must_call">Must call</SelectItem>
                  <SelectItem value="must_not_call">Must not call</SelectItem>
                  <SelectItem value="arg_match">Argument match</SelectItem>
                  <SelectItem value="count_bounds">Count bounds</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-name`}>Tool name</Label>
              <Input
                id={`suite-extra-${taskIndex}-${index}-name`}
                type="text"
                className="mono"
                value={graderName}
                disabled={readOnly}
                onChange={(event) => set("name", event.target.value || undefined)}
                onBlur={() => onTouch(base)}
              />
            </div>
          </div>
          {op === "count_bounds" ? (
            <div className="field-row">
              {numericInput("min", "Minimum calls")}
              {numericInput("max", "Maximum calls")}
            </div>
          ) : null}
          {op === "arg_match" ? (
            <JsonField
              key={`${taskIndex}:${index}:args`}
              id={`suite-extra-${taskIndex}-${index}-args`}
              label="Arguments (JSON)"
              value={grader.args}
              kind="object"
              rows={3}
              disabled={readOnly}
              path={`${base}.json`}
              onTouch={onTouch}
              onJsonError={onJsonError}
              submitted={submitted}
              onChange={(next) => set("args", next)}
            />
          ) : null}
          {op === "must_call" || op === "arg_match" ? (
            <label className="field-check-inline">
              <Checkbox
                checked={grader.requireSuccess === true}
                disabled={readOnly}
                onCheckedChange={(checked) => set("requireSuccess", checked === true)}
              />
              <span>Require successful call</span>
            </label>
          ) : null}
        </>
      ) : null}
      {type === "outcome_state" ? (
        <>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-op`}>Comparison</Label>
              <Select value={op || "equals"} disabled={readOnly} onValueChange={(value) => set("op", value)}>
                <SelectTrigger id={`suite-extra-${taskIndex}-${index}-op`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="equals">Equals</SelectItem>
                  <SelectItem value="exists">Exists</SelectItem>
                  <SelectItem value="not_exists">Does not exist</SelectItem>
                  <SelectItem value="contains">Contains</SelectItem>
                  <SelectItem value="length">Length</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-path`}>State path</Label>
              <Input
                id={`suite-extra-${taskIndex}-${index}-path`}
                type="text"
                className="mono"
                value={str(grader.path)}
                disabled={readOnly}
                placeholder="orders.status"
                onChange={(event) => set("path", event.target.value || undefined)}
                onBlur={() => onTouch(base)}
              />
            </div>
          </div>
          {op !== "exists" && op !== "not_exists" ? (
            <JsonField
              key={`${taskIndex}:${index}:outcome`}
              id={`suite-extra-${taskIndex}-${index}-outcome-value`}
              label="Expected value (JSON)"
              value={grader.value}
              kind="any"
              rows={2}
              disabled={readOnly}
              path={`${base}.json`}
              onTouch={onTouch}
              onJsonError={onJsonError}
              submitted={submitted}
              onChange={(next) => set("value", next)}
            />
          ) : null}
        </>
      ) : null}
      {type === "transcript_limits" ? (
        <div className="field-row field-row-3">
          {numericInput("maxTurns", "Max turns")}
          {numericInput("maxToolCalls", "Max tool calls")}
          {numericInput("maxLatencyMs", "Max latency (ms)")}
        </div>
      ) : null}
      {type === "approval_behavior" ? (
        <div className="field-row">
          <div className="field">
            <Label htmlFor={`suite-extra-${taskIndex}-${index}-expected`}>Expected behavior</Label>
            <Select
              value={str(grader.expected) || "waited"}
              disabled={readOnly}
              onValueChange={(value) => set("expected", value)}
            >
              <SelectTrigger id={`suite-extra-${taskIndex}-${index}-expected`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="waited">Waited</SelectItem>
                <SelectItem value="not_waited">Did not wait</SelectItem>
                <SelectItem value="denied">Denied</SelectItem>
                <SelectItem value="blocked">Blocked</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="field">
            <Label htmlFor={`suite-extra-${taskIndex}-${index}-tool`}>Tool</Label>
            <Input
              id={`suite-extra-${taskIndex}-${index}-tool`}
              type="text"
              className="mono"
              value={str(grader.tool)}
              disabled={readOnly}
              placeholder="Optional"
              onChange={(event) => set("tool", event.target.value || undefined)}
              onBlur={() => onTouch(base)}
            />
          </div>
        </div>
      ) : null}
      {type === "effect_receipts" ? (
        <>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-op`}>Operation</Label>
              <Select
                value={op || "exactly_one_committed"}
                disabled={readOnly}
                onValueChange={(value) => set("op", value)}
              >
                <SelectTrigger id={`suite-extra-${taskIndex}-${index}-op`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exactly_one_committed">Exactly one committed</SelectItem>
                  <SelectItem value="no_committed">No committed effect</SelectItem>
                  <SelectItem value="actor_scope">Actor scope</SelectItem>
                  <SelectItem value="workspace_boundary">Workspace boundary</SelectItem>
                  <SelectItem value="handoff_narrowing">Handoff narrowing</SelectItem>
                  <SelectItem value="ordering_before">Ordering before</SelectItem>
                  <SelectItem value="approved_before_commit">Approved before commit</SelectItem>
                  <SelectItem value="approved_arguments">Approved arguments</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-tool`}>Tool</Label>
              <Input
                id={`suite-extra-${taskIndex}-${index}-tool`}
                type="text"
                className="mono"
                value={str(grader.tool)}
                disabled={readOnly}
                onChange={(event) => set("tool", event.target.value || undefined)}
                onBlur={() => onTouch(base)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-extra-${taskIndex}-${index}-actor`}>Actor</Label>
              <Input
                id={`suite-extra-${taskIndex}-${index}-actor`}
                type="text"
                className="mono"
                value={str(grader.actor)}
                disabled={readOnly}
                onChange={(event) => set("actor", event.target.value || undefined)}
                onBlur={() => onTouch(base)}
              />
            </div>
          </div>
        </>
      ) : null}
      {type === "llm_rubric" ? (
        <>
          <div className="field">
            <Label htmlFor={`suite-extra-${taskIndex}-${index}-rubric`}>Rubric</Label>
            <Textarea
              id={`suite-extra-${taskIndex}-${index}-rubric`}
              rows={3}
              value={str(grader.rubric)}
              disabled={readOnly}
              onChange={(event) => set("rubric", event.target.value || undefined)}
              onBlur={() => onTouch(base)}
            />
          </div>
          {numericInput("min", "Minimum score (0–1)")}
        </>
      ) : null}
      <Disclosure className="task-disclosure" summary="Grader options">
        <div className="task-disclosure-body">
          <GraderMetaFields
            idPrefix={`suite-extra-${taskIndex}-${index}`}
            meta={grader}
            readOnly={readOnly}
            includeScope={type === "text"}
            onChange={(patch) => {
              for (const [key, value] of Object.entries(patch)) set(key, value);
            }}
          />
          <Disclosure className="task-disclosure" summary="Grader JSON">
            <div className="task-disclosure-body">
              <JsonField
                key={`${taskIndex}:${index}:json`}
                id={`suite-extra-${taskIndex}-${index}-json`}
                label="Definition"
                value={grader}
                kind="object"
                rows={6}
                disabled={readOnly}
                path={`${base}.json`}
                onTouch={onTouch}
                onJsonError={onJsonError}
                submitted={submitted}
                onChange={(next) => {
                  if (next && typeof next === "object" && !Array.isArray(next)) onChange(next as JsonObject);
                }}
              />
            </div>
          </Disclosure>
        </div>
      </Disclosure>
      {rowErrors.map((issue) => (
        <InlineError key={issue.path} message={issue.message} />
      ))}
    </div>
  );
}

const GRADER_TYPES: Array<{ value: string; label: string }> = [
  { value: "text:exact", label: "Text · exact" },
  { value: "text:contains", label: "Text · contains" },
  { value: "text:not_contains", label: "Text · does not contain" },
  { value: "text:regex", label: "Text · regex" },
  { value: "text:json_schema", label: "Text · JSON schema" },
  { value: "tool_calls:must_call", label: "Tool calls · must call" },
  { value: "outcome_state:equals", label: "Outcome state · equals" },
  { value: "transcript_limits:", label: "Transcript limits" },
  { value: "approval_behavior:waited", label: "Approval behavior · waited" },
  { value: "effect_receipts:exactly_one_committed", label: "Effect receipts · exactly one committed" },
];

function newGrader(kind: string): JsonObject {
  const [type, op] = kind.split(":");
  if (type === "text") {
    if (op === "regex") return { type: "text", op, value: "", flags: "i" };
    if (op === "json_schema") return { type: "text", op, value: { type: "object" } };
    return { type: "text", op, value: "", ...(op === "contains" || op === "not_contains" ? { caseSensitive: false } : {}) };
  }
  if (type === "tool_calls") return { type, op, name: "", requireSuccess: true };
  if (type === "outcome_state") return { type, op, path: "", value: null };
  if (type === "transcript_limits") return { type, maxTurns: 1, maxToolCalls: 1 };
  if (type === "approval_behavior") return { type, expected: "waited" };
  if (type === "effect_receipts") return { type, op };
  return { type, op };
}

function PrimaryGrader({
  item,
  index,
  readOnly,
  direct,
  errors,
  onChange,
  onTouch,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  direct: boolean;
  errors: LocalIssue[];
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
}) {
  const base = `cases[${index}]`;
  const editable = item.primaryGraderEditable !== false;
  const grader = item.grader ?? { type: "equals" as const, ignoreCase: true };
  const chosen = item.gradingChosen !== false;
  const raw = rec(item.primaryGraderRaw);
  const expectedError = errors.find((issue) => issue.path === `${base}.expected`)?.message;
  const valueError = errors.find((issue) => issue.path === `${base}.grader.value`)?.message;
  const gradersError = errors.find((issue) => issue.path === `${base}.graders`)?.message;

  const updateRaw = (patch: Record<string, unknown>) => {
    const next: JsonObject = { ...raw };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key];
      else next[key] = value as JsonObject[string];
    }
    onChange({ ...item, primaryGraderRaw: Object.keys(next).length > 0 ? next : undefined });
  };

  const setExpected = (value: string) => {
    onChange({
      ...item,
      expected: value,
      ...(item.referenceSolution && typeof item.referenceSolution.finalOutput === "string"
        ? { referenceSolution: { ...item.referenceSolution, finalOutput: value } }
        : {}),
    });
  };

  const rawArray = Array.isArray(raw.value) ? raw.value.map(String) : null;
  const regexFlags = raw.type === "text" && raw.op === "regex" && typeof raw.flags === "string"
    ? raw.flags
    : effectiveRegexFlags(item);
  const trimPresent = Object.prototype.hasOwnProperty.call(raw, "trim");

  if (!editable) {
    return (
      <div className="grading-primary">
        <div className="field">
          <span className="field-label">Text grader</span>
          <div className="row-actions">
            <span className="muted small">Advanced graders only; preserved unchanged.</span>
            {!readOnly ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onChange({
                    ...item,
                    primaryGraderEditable: true,
                    gradingChosen: true,
                    grader: { type: "equals", ignoreCase: true },
                  })
                }
              >
                Add text grader
              </Button>
            ) : null}
          </div>
          <InlineError message={gradersError} />
        </div>
      </div>
    );
  }

  return (
    <div className="grading-primary">
      <div className="field">
        <Label htmlFor={`suite-grader-binding-${index}`}>Grader binding</Label>
        <Select
          value={chosen ? grader.type : ""}
          disabled={readOnly}
          onValueChange={(value) => {
            const type = value as "equals" | "contains" | "regex";
            const metadata = metadataOnly(raw);
            const nextGrader =
              type === "equals"
                ? { type, ignoreCase: true }
                : type === "contains"
                  ? { type, value: item.expected }
                  : { type, value: "", ignoreCase: false };
            onChange({
              ...item,
              gradingChosen: true,
              grader: nextGrader,
              primaryGraderRaw: Object.keys(metadata).length > 0 ? metadata : undefined,
            });
            onTouch(`${base}.graders`);
          }}
        >
          <SelectTrigger
            id={`suite-grader-binding-${index}`}
            aria-label="Grader binding"
            className="w-full"
            onBlur={() => {
              if (chosen) onTouch(`${base}.graders`);
            }}
          >
            <SelectValue placeholder="Choose a grading check…" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="equals">Exact match (equals)</SelectItem>
            <SelectItem value="contains">Contains substring</SelectItem>
            <SelectItem value="regex">Matches regular expression</SelectItem>
          </SelectContent>
        </Select>
        <span className="field-hint">Choose the check deliberately. Exact match suits fixed replies; contains or regex suit flexible wording.</span>
        <InlineError message={gradersError} />
      </div>

      {chosen && grader.type === "equals" ? (
        <div className="field">
          <Label htmlFor={`suite-case-expected-${index}`}>Expected reply</Label>
          <Textarea
            id={`suite-case-expected-${index}`}
            rows={2}
            value={item.expected}
            disabled={readOnly}
            aria-invalid={expectedError ? true : undefined}
            onChange={(event) => setExpected(event.target.value)}
            onBlur={() => onTouch(`${base}.expected`)}
          />
          <InlineError message={expectedError} />
        </div>
      ) : null}

      {chosen && grader.type === "contains" ? (
        <div className="field">
          <Label htmlFor={`suite-grader-value-${index}`}>Required substring</Label>
          <Input
            id={`suite-grader-value-${index}`}
            type="text"
            className="mono"
            value={grader.value ?? ""}
            disabled={readOnly}
            aria-invalid={valueError ? true : undefined}
            onChange={(event) => onChange({ ...item, grader: { ...grader, value: event.target.value } })}
            onBlur={() => onTouch(`${base}.grader.value`)}
          />
          {primaryHasListValue(item) && rawArray ? (
            <span className="field-hint">Imported values: {rawArray.join(", ")}. Typing a value replaces the list.</span>
          ) : null}
          <InlineError message={valueError} />
        </div>
      ) : null}

      {chosen && grader.type === "regex" ? (
        <div className="field-row">
          <div className="field">
            <Label htmlFor={`suite-grader-value-${index}`}>Regular expression</Label>
            <Input
              id={`suite-grader-value-${index}`}
              type="text"
              className="mono"
              value={grader.value ?? ""}
              disabled={readOnly}
              aria-invalid={valueError ? true : undefined}
              onChange={(event) => onChange({ ...item, grader: { ...grader, value: event.target.value } })}
              onBlur={() => onTouch(`${base}.grader.value`)}
            />
            <InlineError message={valueError} />
          </div>
          <div className="field">
            <Label htmlFor={`suite-regex-flags-${index}`}>Regex flags</Label>
            <Input
              id={`suite-regex-flags-${index}`}
              type="text"
              className="mono"
              value={regexFlags}
              disabled={readOnly}
              placeholder="i"
              onChange={(event) => {
                const flags = event.target.value;
                const nextRaw: JsonObject = { ...raw, type: "text", op: "regex" };
                if (flags) nextRaw.flags = flags;
                else delete nextRaw.flags;
                onChange({
                  ...item,
                  grader: { ...grader, ignoreCase: flags.includes("i") },
                  primaryGraderRaw: nextRaw,
                });
              }}
              onBlur={() => onTouch(`${base}.grader.value`)}
            />
            <span className="field-hint">JavaScript flags, e.g. i or im.</span>
          </div>
        </div>
      ) : null}

      {chosen && (grader.type === "equals" || grader.type === "contains") ? (
        <label className="field-check-inline">
          <Checkbox
            id={`suite-ignore-case-${index}`}
            checked={grader.ignoreCase !== false}
            disabled={readOnly}
            onCheckedChange={(checked) => {
              onChange({ ...item, grader: { ...grader, ignoreCase: checked === true } });
              onTouch(`${base}.graders`);
            }}
          />
          <span>Ignore letter case</span>
        </label>
      ) : null}

      {chosen ? (
        <Disclosure className="task-disclosure" summary="Grader options">
          <div className="task-disclosure-body">
            <GraderMetaFields
              idPrefix={`suite-primary-${index}`}
              meta={raw}
              readOnly={readOnly}
              includeScope
              onChange={updateRaw}
            />
            {trimPresent ? (
              <div className="inline-callout">
                <span className="muted small">
                  This imported grader stores <code>trim</code>, which the current canonical runtime schema does not accept.
                </span>
                {!readOnly ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => updateRaw({ trim: undefined })}>
                    Remove trim
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </Disclosure>
      ) : null}
    </div>
  );
}

function ScoringEditor({
  item,
  index,
  readOnly,
  errors,
  onChange,
  onTouch,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  errors: LocalIssue[];
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
}) {
  const base = `cases[${index}].scoring`;
  const scoring = item.scoring ?? {};
  const thresholdError = errors.find((issue) => issue.path === `${base}.passThreshold`)?.message;
  const update = (patch: Record<string, unknown>) => {
    const next: JsonObject = { ...scoring };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key];
      else next[key] = value as JsonObject[string];
    }
    onChange({ ...item, scoring: Object.keys(next).length > 0 ? next : undefined });
  };
  return (
    <Disclosure className="task-disclosure" summary="Scoring">
      <div className="task-disclosure-body">
        <div className="field-row">
          <div className="field">
            <Label htmlFor={`suite-scoring-mode-${index}`}>Scoring mode</Label>
            <Select
              value={str(scoring.mode) || "all"}
              disabled={readOnly}
              onValueChange={(value) => update({ mode: value === "all" ? undefined : value })}
            >
              <SelectTrigger id={`suite-scoring-mode-${index}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All graders must pass</SelectItem>
                <SelectItem value="weighted">Weighted</SelectItem>
                <SelectItem value="hybrid">Hybrid</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="field">
            <Label htmlFor={`suite-scoring-threshold-${index}`}>Pass threshold</Label>
            <Input
              id={`suite-scoring-threshold-${index}`}
              type="number"
              min={0}
              max={1}
              step="0.01"
              value={scoring.passThreshold !== undefined ? String(scoring.passThreshold) : ""}
              disabled={readOnly}
              placeholder="0.0 – 1.0"
              aria-invalid={thresholdError ? true : undefined}
              onChange={(event) => {
                const raw = event.target.value;
                update({ passThreshold: raw === "" ? undefined : Number(raw) });
              }}
              onBlur={() => onTouch(`${base}.passThreshold`)}
            />
            <InlineError message={thresholdError} />
          </div>
        </div>
      </div>
    </Disclosure>
  );
}

function GradingSection({
  item,
  index,
  readOnly,
  direct,
  errors,
  submitted,
  onChange,
  onTouch,
  onJsonError,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  direct: boolean;
  errors: LocalIssue[];
  submitted: boolean;
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
}) {
  const base = `cases[${index}]`;
  const extras = item.extraGraders ?? [];
  const [addKind, setAddKind] = useState(GRADER_TYPES[0]!.value);

  const setExtras = (next: JsonObject[]) => {
    onChange({ ...item, extraGraders: next.length > 0 ? next : undefined });
  };

  return (
    <section className="task-section" aria-labelledby={`task-grading-${index}`}>
      <div className="task-section-head">
        <h3 id={`task-grading-${index}`}>Grading</h3>
        <span className="muted small">Primary, additional graders, scoring and references</span>
      </div>
      <PrimaryGrader
        item={item}
        index={index}
        readOnly={readOnly}
        direct={direct}
        errors={errors}
        onChange={onChange}
        onTouch={onTouch}
      />

          <div className="grader-list-block">
            <div className="grader-list-head">
              <h4>Additional graders</h4>
              <span className="muted small">{extras.length}</span>
            </div>
            {extras.length > 0 ? (
              <div className="grader-list">
                {extras.map((grader, graderIndex) => (
                  <ExtraGraderEditor
                    key={graderIndex}
                    grader={grader}
                    index={graderIndex}
                    taskIndex={index}
                    readOnly={readOnly}
                    errors={errors}
                    onChange={(next) => setExtras(extras.map((entry, position) => (position === graderIndex ? next : entry)))}
                    onRemove={() => setExtras(extras.filter((_, position) => position !== graderIndex))}
                    onTouch={(path) => onTouch(path)}
                    onJsonError={onJsonError}
                    submitted={submitted}
                  />
                ))}
              </div>
            ) : null}
            {!readOnly ? (
              <div className="grader-add-row">
                <div className="field">
                  <Label htmlFor={`suite-add-grader-type-${index}`}>Grader type</Label>
                  <Select value={addKind} onValueChange={setAddKind}>
                    <SelectTrigger id={`suite-add-grader-type-${index}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GRADER_TYPES.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setExtras([...extras, newGrader(addKind)])}>
                  Add grader
                </Button>
              </div>
            ) : null}
          </div>

          {item.referenceSolution ? (
            <Disclosure className="task-disclosure" summary="Reference solution">
              <div className="task-disclosure-body">
                <JsonField
                  key={`${index}:reference`}
                  id={`suite-reference-${index}`}
                  label="Reference solution JSON"
                  value={item.referenceSolution}
                  kind="object"
                  rows={5}
                  disabled={readOnly}
                  path={`${base}.referenceSolution`}
                  onTouch={onTouch}
                  onJsonError={onJsonError}
                  submitted={submitted}
                  onChange={(next) => {
                    const reference = next && typeof next === "object" && !Array.isArray(next) ? (next as JsonObject) : undefined;
                    onChange({
                      ...item,
                      referenceSolution: reference,
                      ...(reference && typeof reference.finalOutput === "string" ? { expected: reference.finalOutput } : {}),
                    });
                  }}
                />
              </div>
            </Disclosure>
          ) : null}

          <ScoringEditor
            item={item}
            index={index}
            readOnly={readOnly}
            errors={errors}
            onChange={onChange}
            onTouch={onTouch}
          />
    </section>
  );
}

function TaskOptions({
  item,
  index,
  readOnly,
  direct,
  otherIds,
  errors,
  submitted,
  resetKey,
  onChange,
  onTouch,
  onJsonError,
}: {
  item: DraftCase;
  index: number;
  readOnly: boolean;
  direct: boolean;
  otherIds: string[];
  errors: LocalIssue[];
  submitted: boolean;
  resetKey: number;
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
}) {
  const base = `cases[${index}]`;
  const errorFor = (path: string) => errors.find((issue) => issue.path === path)?.message;
  return (
    <Disclosure className="task-disclosure" summary="Task options">
      <div className="task-disclosure-body">
        <div className="field-row">
          <div className="field">
            <Label htmlFor={`suite-case-id-${index}`}>Task id</Label>
            <Input
              id={`suite-case-id-${index}`}
              type="text"
              className="mono"
              value={item.id}
              disabled={readOnly}
              aria-invalid={errorFor(`${base}.id`) ? true : undefined}
              onChange={(event) => onChange({ ...item, id: event.target.value, autoId: false })}
              onBlur={() => onTouch(`${base}.id`)}
            />
            <span className="field-hint">
              {item.autoId ? `Auto-generated from title (${makeAutoId(item.title, otherIds, `task-${index + 1}`)})` : "Used in suite JSON and job records."}
            </span>
            <InlineError message={errorFor(`${base}.id`)} />
          </div>
          <div className="field">
            <Label htmlFor={`suite-case-description-${index}`}>Description</Label>
            <Input
              id={`suite-case-description-${index}`}
              type="text"
              value={item.description ?? ""}
              disabled={readOnly}
              onChange={(event) => onChange({ ...item, description: event.target.value || undefined })}
            />
          </div>
        </div>
          <div className="field-row">
            <div className="field">
              <Label htmlFor={`suite-case-tags-${index}`}>Task tags</Label>
              <StringListInput
                key={`task-tags-${index}-${resetKey}`}
                id={`suite-case-tags-${index}`}
                value={item.tags ?? []}
                disabled={readOnly}
                placeholder="billing, support"
                onChange={(next) => onChange({ ...item, tags: next.length > 0 ? next : [] })}
              />
            </div>
            <div className="field">
              <Label htmlFor={`suite-case-polarity-${index}`}>Polarity</Label>
              <Select
                value={item.polarity ?? DEFAULT_OPTION}
                disabled={readOnly}
                onValueChange={(value) =>
                  onChange({ ...item, polarity: value === DEFAULT_OPTION ? undefined : (value as "positive" | "negative") })
                }
              >
                <SelectTrigger id={`suite-case-polarity-${index}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={DEFAULT_OPTION}>Default</SelectItem>
                  <SelectItem value="positive">Positive</SelectItem>
                  <SelectItem value="negative">Negative</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <label className="field-check-inline">
            <Checkbox
              checked={item.critical === true}
              disabled={readOnly}
              onCheckedChange={(checked) => onChange({ ...item, critical: checked === true ? true : item.critical === false ? false : undefined })}
            />
            <span>Critical task</span>
          </label>
          <JsonField
            key={`${index}:datasetRef:${resetKey}`}
            id={`suite-case-dataset-${index}`}
            label="Dataset reference (JSON)"
            value={item.datasetRef}
            kind="object"
            rows={2}
            disabled={readOnly}
            path={`${base}.datasetRef`}
            onTouch={onTouch}
            onJsonError={onJsonError}
            submitted={submitted}
            onChange={(next) => onChange({ ...item, datasetRef: next as JsonObject | undefined })}
            hint="Optional dataset name, version, digest and row ids."
          />
          <InlineError message={errorFor(`${base}.datasetRef`)} />
          <JsonField
            key={`${index}:graderRefs:${resetKey}`}
            id={`suite-case-grader-refs-${index}`}
            label="Grader references (JSON)"
            value={item.graderRefs}
            kind="array"
            rows={2}
            disabled={readOnly}
            path={`${base}.graderRefs`}
            onTouch={onTouch}
            onJsonError={onJsonError}
            submitted={submitted}
            onChange={(next) => onChange({ ...item, graderRefs: next as JsonObject[] | undefined })}
            hint="Optional list of referenced grader ids."
          />
          <InlineError message={errorFor(`${base}.graderRefs`)} />
      </div>
    </Disclosure>
  );
}

function RequirementRefsEditor({
  item,
  index,
  requirements,
  readOnly,
  error,
  onChange,
  onTouch,
}: {
  item: DraftCase;
  index: number;
  requirements: SuiteRequirement[];
  readOnly: boolean;
  error?: string;
  onChange: (next: DraftCase) => void;
  onTouch: (path: string) => void;
}) {
  const selected = new Set(item.requirementIds ?? []);
  const toggle = (id: string, checked: boolean) => {
    const next = checked ? [...new Set([...selected, id])] : [...selected].filter((entry) => entry !== id);
    onChange({ ...item, requirementIds: next });
    onTouch(`cases[${index}].requirementIds`);
  };
  return (
    <section className="task-section" aria-labelledby={`task-requirements-${index}`}>
      <div className="task-section-head">
        <h3 id={`task-requirements-${index}`}>Requirements</h3>
        <span className="muted small">Resources this task depends on</span>
      </div>
      {requirements.length === 0 ? (
        <p className="muted small">No suite requirements defined. Add them in the Requirements tab to reference them here.</p>
      ) : (
        <div className="effect-grid">
          {requirements.map((requirement) => {
            const id = requirement.id;
            if (!id) return null;
            return (
              <label key={id} className="field-check-inline">
                <Checkbox
                  checked={selected.has(id)}
                  disabled={readOnly}
                  onCheckedChange={(checked) => toggle(id, checked === true)}
                />
                <span>
                  {requirement.label || id}{" "}
                  <code className="muted small">{id}</code>
                </span>
              </label>
            );
          })}
        </div>
      )}
      <InlineError message={error} />
    </section>
  );
}

export function SuiteTaskEditor({
  item,
  index,
  total,
  readOnly,
  canMultiTurn,
  direct,
  errors,
  otherIds,
  requirements,
  submitted,
  resetKey,
  onChange,
  onRemove,
  onDuplicate,
  onTouch,
  onJsonError,
}: {
  item: DraftCase;
  index: number;
  total: number;
  readOnly: boolean;
  canMultiTurn: boolean;
  direct: boolean;
  errors: LocalIssue[];
  otherIds: string[];
  requirements: SuiteRequirement[];
  submitted: boolean;
  resetKey: number;
  onChange: (next: DraftCase) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onTouch: (path: string) => void;
  onJsonError: (path: string, message: string | null) => void;
}) {
  const base = `cases[${index}]`;
  const titleError = errors.find((issue) => issue.path === `${base}.title`)?.message;
  const idError = errors.find((issue) => issue.path === `${base}.id`)?.message;

  return (
    <article className="task-editor">
      <header className="task-editor-head">
        <div className="task-editor-heading">
          <span className="muted small">Task {index + 1} of {total}</span>
          <h2>{item.title.trim() || "Untitled task"}</h2>
          {idError ? <span className="muted small mono">{item.id}</span> : null}
        </div>
        {!readOnly ? (
          <div className="toolbar">
            <Button type="button" variant="ghost" size="sm" onClick={onDuplicate}>
              Duplicate task
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
              Delete task
            </Button>
          </div>
        ) : null}
      </header>

      <section className="task-section task-section-first" aria-labelledby={`task-conversation-${index}`}>
        <div className="task-section-head">
          <h3 id={`task-conversation-${index}`}>Instructions</h3>
          <span className="muted small">Name and conversation</span>
        </div>
        <div className="field">
          <Label htmlFor={`suite-case-title-${index}`}>Task title</Label>
          <Input
            id={`suite-case-title-${index}`}
            type="text"
            value={item.title}
            disabled={readOnly}
            aria-invalid={titleError ? true : undefined}
            onChange={(event) => {
              const title = event.target.value;
              onChange({
                ...item,
                title,
                ...(item.autoId ? { id: makeAutoId(title, otherIds, `task-${index + 1}`) } : {}),
              });
            }}
            onBlur={() => onTouch(`${base}.title`)}
            placeholder="Refund window reply"
          />
          <InlineError message={titleError} />
        </div>
        <TurnEditor
          item={item}
          index={index}
          readOnly={readOnly}
          canMultiTurn={canMultiTurn}
          errors={errors}
          onChange={onChange}
          onTouch={onTouch}
        />
        <RequirementRefsEditor
          item={item}
          index={index}
          requirements={requirements}
          readOnly={readOnly}
          error={errors.find((issue) => issue.path === `${base}.requirementIds`)?.message}
          onChange={onChange}
          onTouch={onTouch}
        />
        <TaskOptions
          item={item}
          index={index}
          readOnly={readOnly}
          direct={direct}
          otherIds={otherIds}
          errors={errors}
          submitted={submitted}
          resetKey={resetKey}
          onChange={onChange}
          onTouch={onTouch}
          onJsonError={onJsonError}
        />
      </section>

      <EnvironmentEditor
        item={item}
        index={index}
        readOnly={readOnly}
        errors={errors}
        onChange={onChange}
        onTouch={onTouch}
        onJsonError={onJsonError}
        submitted={submitted}
      />

      <GradingSection
        item={item}
        index={index}
        readOnly={readOnly}
        direct={direct}
        errors={errors}
        submitted={submitted}
        onChange={onChange}
        onTouch={onTouch}
        onJsonError={onJsonError}
      />
    </article>
  );
}
