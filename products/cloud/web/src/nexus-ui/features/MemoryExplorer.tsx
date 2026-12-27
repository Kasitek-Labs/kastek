import { useCallback, useEffect, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from "@kasitek-labs/ui/dialog";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
interface ExplorerStore {
    id: string;
    name: string;
    kind: string;
}
interface RecordRow extends Record<string, unknown> {
    id: string;
    storeId?: string;
    subject?: {
        type?: string;
        id?: string;
    };
    categoryId?: string;
    categoryVersion?: number;
    key?: string;
    generation?: number;
    revision?: number;
    value?: unknown;
    source?: {
        type?: string;
        id?: string;
        occurredAt?: string;
    } | Record<string, unknown>;
    recordedAt?: string;
    validFrom?: string;
    validTo?: string;
    expiresAt?: string;
}
interface DeletionStatus {
    id: string;
    status?: string;
    attempts?: number;
    completedAt?: string;
    operationId?: string;
}
function currentVersion(record: RecordRow): string {
    return `g${Number(record.generation ?? 1)}.r${Number(record.revision ?? 1)}`;
}
function operationId(prefix: string): string {
    const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `${prefix}-${random}`;
}
function pretty(value: unknown): string {
    if (typeof value === "string")
        return value;
    try {
        return JSON.stringify(value, null, 2);
    }
    catch {
        return String(value);
    }
}
function displayDate(iso: unknown): string {
    if (typeof iso !== "string")
        return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return iso;
    return date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}
function safeParseJson(text: string): {
    ok: true;
    value: unknown;
} | {
    ok: false;
    error: string;
} {
    try {
        return { ok: true, value: JSON.parse(text) };
    }
    catch {
        return { ok: false, error: "Value must be valid JSON." };
    }
}
export function MemoryExplorer({ stores, canExplore, runtimeMode, tenantId, }: {
    stores: ExplorerStore[];
    canExplore: boolean;
    runtimeMode: "fixture" | "live";
    tenantId: string;
}) {
    const { pushToast, session, isAdmin } = useAgentsUi();
    const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
    const [subjectType, setSubjectType] = useState("customer");
    const [subjectId, setSubjectId] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [limit, setLimit] = useState("25");
    const [records, setRecords] = useState<RecordRow[]>([]);
    const [recallText, setRecallText] = useState("");
    const [recallItems, setRecallItems] = useState<RecordRow[]>([]);
    const [recallMeta, setRecallMeta] = useState<{
        estimatedTokens?: number;
        truncated?: boolean;
        formatted?: string;
    } | null>(null);
    const [pageInfo, setPageInfo] = useState<{
        nextCursor: string | null;
        truncated: boolean;
    }>({ nextCursor: null, truncated: false });
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [deletionStatus, setDeletionStatus] = useState<DeletionStatus | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [correctTarget, setCorrectTarget] = useState<RecordRow | null>(null);
    const [correctValue, setCorrectValue] = useState("");
    const [correctSourceType, setCorrectSourceType] = useState("conversation-event");
    const [correctSourceId, setCorrectSourceId] = useState("");
    const [correctOperationId, setCorrectOperationId] = useState("");
    const [correctError, setCorrectError] = useState<string | null>(null);
    const [correctConflict, setCorrectConflict] = useState(false);
    const [forgetTarget, setForgetTarget] = useState<RecordRow | null>(null);
    const [forgetOperationId, setForgetOperationId] = useState("");
    useEffect(() => {
        if (!storeId && stores[0]?.id)
            setStoreId(stores[0].id);
    }, [storeId, stores]);
    // A workspace/session change must never leave previously read memory facts on screen.
    useEffect(() => {
        setRecords([]);
        setRecallItems([]);
        setRecallMeta(null);
        setPageInfo({ nextCursor: null, truncated: false });
        setDeletionStatus(null);
        setError(null);
        setCorrectTarget(null);
        setForgetTarget(null);
    }, [tenantId, runtimeMode]);
    const grants = session?.grants ?? [];
    const hasGrant = (permission: string) => Boolean(isAdmin || session?.role === "admin" || grants.some((grant) => grant === "*" || grant === "memory:*" || grant === permission));
    const canWrite = hasGrant("memory:write");
    const canForget = hasGrant("memory:forget");
    const queryString = useCallback((cursor?: string | null) => {
        const query = new URLSearchParams({
            storeId: storeId.trim(),
            subjectType: subjectType.trim(),
            subjectId: subjectId.trim(),
            limit: String(Number(limit) || 25),
        });
        if (categoryId.trim())
            query.set("categoryId", categoryId.trim());
        if (cursor)
            query.set("cursor", cursor);
        return query.toString();
    }, [categoryId, limit, storeId, subjectId, subjectType]);
    const loadRecords = async (cursor?: string) => {
        if (!canExplore)
            return;
        const targetStore = storeId.trim();
        const targetSubjectType = subjectType.trim();
        const targetSubjectId = subjectId.trim();
        if (!targetStore || !targetSubjectType || !targetSubjectId) {
            setError("Store ID, subject type and subject ID are required to inspect memory.");
            setRecords([]);
            setRecallItems([]);
            return;
        }
        setBusy(cursor ? "more" : "list");
        setError(null);
        if (!cursor) {
            setRecords([]);
            setRecallItems([]);
        }
        try {
            const payload = await apiV1<{
                records?: RecordRow[];
                nextCursor?: string | null;
                truncated?: boolean;
            }>("GET", `/v1/memory/records?${queryString(cursor)}`);
            const nextRecords = payload.records ?? [];
            setRecords((current) => (cursor ? [...current, ...nextRecords] : nextRecords));
            setPageInfo({
                nextCursor: payload.nextCursor ?? null,
                truncated: payload.truncated === true,
            });
            if (!cursor)
                setRecallItems([]);
        }
        catch (loadError) {
            setRecords([]);
            setRecallItems([]);
            setPageInfo({ nextCursor: null, truncated: false });
            setError(errorMessage(loadError));
        }
        finally {
            setBusy(null);
        }
    };
    const runRecall = async () => {
        if (!canExplore)
            return;
        if (!storeId.trim() || !subjectType.trim() || !subjectId.trim()) {
            setError("Store ID, subject type and subject ID are required to recall memory.");
            return;
        }
        setBusy("recall");
        setError(null);
        try {
            const payload = await apiV1<{
                items?: RecordRow[];
                estimatedTokens?: number;
                truncated?: boolean;
                formatted?: string;
            }>("POST", "/v1/memory/recall", {
                storeId: storeId.trim(),
                subject: { type: subjectType.trim(), id: subjectId.trim() },
                text: recallText,
                limit: 20,
                maxTokens: 800,
                ...(categoryId.trim() ? { categories: [categoryId.trim()] } : {}),
            });
            setRecallItems(payload.items ?? []);
            setRecallMeta({
                estimatedTokens: payload.estimatedTokens,
                truncated: payload.truncated === true,
                formatted: payload.formatted,
            });
        }
        catch (recallError) {
            setRecallItems([]);
            setRecallMeta(null);
            setError(errorMessage(recallError));
        }
        finally {
            setBusy(null);
        }
    };
    const refreshDeletion = async (id: string) => {
        setBusy("deletion");
        try {
            const payload = await apiV1<{
                deletion?: DeletionStatus;
            }>("GET", `/v1/memory/deletions/${encodeURIComponent(id)}`);
            if (payload.deletion)
                setDeletionStatus(payload.deletion);
        }
        catch (deletionError) {
            setError(errorMessage(deletionError));
        }
        finally {
            setBusy(null);
        }
    };
    const openCorrect = (record: RecordRow) => {
        setCorrectTarget(record);
        setCorrectValue(pretty(record.value));
        const source = (record.source ?? {}) as Record<string, unknown>;
        setCorrectSourceType(typeof source.type === "string" ? source.type : "conversation-event");
        setCorrectSourceId(typeof source.id === "string" ? source.id : "");
        setCorrectOperationId(operationId("ui-correct"));
        setCorrectError(null);
        setCorrectConflict(false);
    };
    const submitCorrect = async () => {
        if (!correctTarget || busy)
            return;
        const parsed = safeParseJson(correctValue);
        if (!parsed.ok) {
            setCorrectError(parsed.error);
            return;
        }
        if (!correctSourceType.trim() || !correctSourceId.trim()) {
            setCorrectError("Source type and source ID are required to record provenance.");
            return;
        }
        setBusy("correct");
        setCorrectError(null);
        setCorrectConflict(false);
        try {
            await apiV1<{
                receipt?: Record<string, unknown>;
            }>("PATCH", `/v1/memory/records/${encodeURIComponent(correctTarget.id)}`, {
                value: parsed.value,
                source: { type: correctSourceType.trim(), id: correctSourceId.trim() },
            }, {
                headers: {
                    "If-Match": `"${currentVersion(correctTarget)}"`,
                    "Idempotency-Key": correctOperationId,
                },
            });
            setCorrectTarget(null);
            pushToast("Record corrected.");
            await loadRecords();
        }
        catch (correctFailure) {
            if (correctFailure && typeof correctFailure === "object" && "status" in correctFailure && (correctFailure as {
                status?: number;
            }).status === 412) {
                setCorrectConflict(true);
                setCorrectError("This record changed since you opened it. Nothing was overwritten — reload the latest revision before retrying.");
            }
            else if (correctFailure && typeof correctFailure === "object" && "status" in correctFailure && (correctFailure as {
                status?: number;
            }).status === 404) {
                setCorrectError("This record is no longer visible (expired or forgotten). Reload the list.");
            }
            else {
                setCorrectError(errorMessage(correctFailure));
            }
        }
        finally {
            setBusy(null);
        }
    };
    const openForget = (record: RecordRow) => {
        setForgetTarget(record);
        setForgetOperationId(operationId("ui-forget"));
    };
    const submitForget = async () => {
        if (!forgetTarget || busy)
            return;
        setBusy("forget");
        try {
            const payload = await apiV1<{
                receipt?: DeletionStatus;
            }>("DELETE", `/v1/memory/records/${encodeURIComponent(forgetTarget.id)}`, undefined, {
                headers: {
                    "If-Match": `"${currentVersion(forgetTarget)}"`,
                    "Idempotency-Key": forgetOperationId,
                },
            });
            const { id } = forgetTarget;
            setRecords((current) => current.filter((record) => record.id !== id));
            setRecallItems((current) => current.filter((item) => item.id !== id));
            setCorrectTarget((current) => (current?.id === id ? null : current));
            setForgetTarget(null);
            const receipt = payload.receipt;
            if (receipt) {
                setDeletionStatus({
                    id,
                    status: receipt.status ?? "pending",
                    attempts: receipt.attempts ?? 0,
                    completedAt: receipt.completedAt,
                    operationId: receipt.operationId,
                });
            }
            pushToast("Record forgotten.");
            if (receipt)
                await refreshDeletion(id);
        }
        catch (forgetFailure) {
            if (forgetFailure && typeof forgetFailure === "object" && "status" in forgetFailure && (forgetFailure as {
                status?: number;
            }).status === 412) {
                throw new Error("This record changed since you opened it. Nothing was deleted — reload the latest revision before retrying.");
            }
            else if (forgetFailure && typeof forgetFailure === "object" && "status" in forgetFailure && (forgetFailure as {
                status?: number;
            }).status === 404) {
                throw new Error("This record is no longer visible. Reload the list.");
            }
            throw new Error(errorMessage(forgetFailure));
        }
        finally {
            setBusy(null);
        }
    };
    const copyRecordId = async (id: string) => {
        try {
            await navigator.clipboard.writeText(id);
            setCopiedId(id);
            window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
        }
        catch {
            // Clipboard may be unavailable in hardened browsers.
        }
    };
    if (runtimeMode === "fixture") {
        return (<Notice tone="info"><div>Connect a live workspace to inspect memory.</div></Notice>);
    }
    if (!canExplore) {
        return (<EmptyState icon={<Icon name="ShieldCheck" size={28}/>} title="Record access is not enabled" description="Ask an owner for memory:read, memory:write or memory:forget."/>);
    }
    return (<div className="flex flex-col gap-4">
      {deletionStatus ? (<Notice tone="info"><div>
            <strong>Record {deletionStatus.id} is hidden.</strong> Cleanup status:{" "}
            <StatusPill status={deletionStatus.status === "complete" ? "success" : deletionStatus.status === "failed-retryable" ? "danger" : "warning"} tone={deletionStatus.status === "complete" ? "success" : deletionStatus.status === "failed-retryable" ? "danger" : "warning"} label={deletionStatus.status ?? "pending"}/>{" "}
            · attempts {deletionStatus.attempts ?? 0}
            {deletionStatus.completedAt ? ` · completed ${displayDate(deletionStatus.completedAt)}` : ""}
            <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 8 }}>
              <Button type="button" size="sm" variant="outline" onClick={() => void refreshDeletion(deletionStatus.id)} disabled={busy === "deletion"}>
                <Icon name="RefreshCw" size={14}/> {busy === "deletion" ? "Refreshing…" : "Refresh"}
              </Button>
            </div>
          </div></Notice>) : null}

      <Card className="p-4">
        <h2 className="text-base font-semibold leading-tight" style={{ marginBottom: 10 }}>Memory explorer</h2>
        <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
          <Field label="Memory store" hint={stores.length === 0 ? "Enter a store ID." : undefined}>
            {stores.length > 0 ? (<Select value={storeId || "__empty__"} onValueChange={(value) => setStoreId(value === "__empty__" ? "" : value)}>
                <SelectTrigger id="explorer-memory-store" aria-label="Explorer memory store">
                  <SelectValue placeholder="Choose a store…"/>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__empty__">Choose a store…</SelectItem>
                  {stores.map((store) => (<SelectItem key={store.id} value={store.id}>
                      {store.name} · {store.kind}
                    </SelectItem>))}
                </SelectContent>
              </Select>) : (<Input aria-label="Explorer memory store" value={storeId} onChange={(event) => setStoreId(event.target.value)} placeholder="memstore_..."/>)}
          </Field>
          <Field label="Category filter (optional)">
            <Input aria-label="Explorer category filter" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} placeholder="appointment-preferences"/>
          </Field>
          <Field label="Subject type">
            <Input aria-label="Explorer subject type" value={subjectType} onChange={(event) => setSubjectType(event.target.value)} placeholder="customer"/>
          </Field>
          <Field label="Subject ID">
            <Input aria-label="Explorer subject ID" value={subjectId} onChange={(event) => setSubjectId(event.target.value)} placeholder="c42"/>
          </Field>
          <Field label="Page size">
            <Input aria-label="Explorer page size" type="number" min={1} max={100} value={limit} onChange={(event) => setLimit(event.target.value)}/>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12 }}>
          <Button type="button" onClick={() => void loadRecords()} disabled={busy !== null}>
            <Icon name="Eye" size={15}/> {busy === "list" ? "Loading…" : "Inspect records"}
          </Button>
          <Button type="button" variant="outline" onClick={() => void loadRecords(pageInfo.nextCursor ?? undefined)} disabled={busy !== null || !pageInfo.nextCursor}>
            Load next page
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12, alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 260px" }}>
            <Field label="Recall probe">
              <Input aria-label="Explorer recall text" value={recallText} onChange={(event) => setRecallText(event.target.value)} placeholder="morning"/>
            </Field>
          </div>
          <Button type="button" variant="outline" onClick={() => void runRecall()} disabled={busy !== null}>
            <Icon name="Search" size={15}/> {busy === "recall" ? "Recalling…" : "Recall"}
          </Button>
        </div>
        {error ? (<Notice tone="error" style={{ marginTop: 10 }}><div>{error}</div></Notice>) : null}
      </Card>

      {recallMeta ? (<Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2" style={{ marginBottom: 8 }}>
            <h2 className="text-base font-semibold leading-tight">Recall result</h2>
            <StatusPill status={"neutral"} tone={"neutral"} label={<>{recallItems.length} item(s) · ~{recallMeta.estimatedTokens ?? 0} tokens
              {recallMeta.truncated ? " · truncated" : ""}</>}/>
          </div>
          {recallItems.length === 0 ? (<p className="text-muted-foreground">No permitted records matched this probe.</p>) : (<div className="flex flex-col gap-4" style={{ gap: 8 }}>
              {recallItems.map((item) => (<div key={`recall-${item.id}`} className="rounded-md border bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs">{item.id}</span>
                    <StatusPill status={"accent"} tone={"accent"} label={item.reasonCode ? String(item.reasonCode) : "match"}/>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {item.categoryId}@{item.categoryVersion} · {item.key} · g{item.generation}.r{item.revision}
                  </div>
                  <CodeBlock code={pretty(item.value)}/>
                </div>))}
            </div>)}
        </Card>) : null}

      <section className="flex flex-col gap-4">
        {records.length === 0 ? (<EmptyState icon={<Icon name="Database" size={28}/>} title={busy === "list" ? "Loading…" : "No memory records"} description={error ? "Lookup failed." : "Choose a store and subject."}/>) : (records.map((record) => (<Card key={record.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2" style={{ alignItems: "flex-start" }}>
                <div>
                  <div className="text-base font-semibold leading-tight">
                    <span className="font-mono text-xs">{record.categoryId}</span>{" "}
                    <StatusPill status={"neutral"} tone={"neutral"} label={<>v{record.categoryVersion}</>}/>{" "}
                    <span className="font-mono text-xs">{record.key}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <span className="font-mono text-xs">{record.id}</span> · version{" "}
                    <span className="font-mono text-xs">{currentVersion(record)}</span> · subject{" "}
                    {record.subject?.type}/{record.subject?.id}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={"success"} tone={"success"} label={<>active</>}/>
                  <Button type="button" size="sm" variant="outline" onClick={() => void copyRecordId(record.id)}>
                    <Icon name="Copy" size={14}/> {copiedId === record.id ? "Copied" : "Copy ID"}
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 0.8fr)", marginTop: 12 }}>
                <div>
                  <div className="text-sm font-medium">Value</div>
                  <CodeBlock code={pretty(record.value)}/>
                </div>
                <div>
                  <div className="text-sm font-medium">Provenance and retention</div>
                  <div className="text-xs text-muted-foreground">Source: {pretty(record.source)}</div>
                  <div className="text-xs text-muted-foreground">Recorded: {displayDate(record.recordedAt)}</div>
                  <div className="text-xs text-muted-foreground">Valid: {displayDate(record.validFrom)} → {record.validTo ? displayDate(record.validTo) : "open"}</div>
                  <div className="text-xs text-muted-foreground">Expires: {displayDate(record.expiresAt)}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12 }}>
                {canWrite ? (<Button type="button" size="sm" variant="outline" onClick={() => openCorrect(record)}>
                    <Icon name="Pencil" size={14}/> Correct
                  </Button>) : null}
                {canForget ? (<Button type="button" size="sm" variant="destructive" onClick={() => openForget(record)}>
                    <Icon name="Trash2" size={14}/> Forget
                  </Button>) : null}
              </div>
            </Card>)))}
      </section>

      <Dialog open={correctTarget !== null} onOpenChange={next => {
            if (!next) {
                (() => setCorrectTarget(null))();
            }
        }}><DialogContent><DialogHeader><DialogTitle>{"Correct memory record"}</DialogTitle><DialogDescription>{"Fails on concurrent edits."}</DialogDescription></DialogHeader>
        {correctTarget ? (<div className="flex flex-col gap-4">
            {correctError ? (<Notice tone="error"><div>{correctError}</div></Notice>) : null}
            <div className="text-xs text-muted-foreground">
              <span className="font-mono text-xs">{correctTarget.id}</span> · expected <span className="font-mono text-xs">{currentVersion(correctTarget)}</span>
            </div>
            <Field label="Value (JSON)">
              <Textarea aria-label="Corrected memory value" style={{ fontFamily: "var(--font-mono)", fontSize: 12, minHeight: 140 }} value={correctValue} onChange={(event) => setCorrectValue(event.target.value)} spellCheck={false}/>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <Field label="Source type">
                <Input aria-label="Correction source type" value={correctSourceType} onChange={(event) => setCorrectSourceType(event.target.value)}/>
              </Field>
              <Field label="Source ID">
                <Input aria-label="Correction source ID" value={correctSourceId} onChange={(event) => setCorrectSourceId(event.target.value)}/>
              </Field>
            </div>
          </div>) : null}
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setCorrectTarget(null)}>
              Cancel
            </Button>
            {correctConflict ? (<Button type="button" variant="outline" onClick={() => {
                    setCorrectTarget(null);
                    void loadRecords();
                }}>
                Reload latest
              </Button>) : null}
            <Button type="button" onClick={() => void submitCorrect()} disabled={busy === "correct" || correctConflict}>
              {busy === "correct" ? "Saving…" : "Save correction"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>

      <ConfirmDialog open={forgetTarget !== null} onOpenChange={(open) => {
            if (!open && !busy)
                setForgetTarget(null);
        }} title="Forget memory record" description="Hidden immediately from list, inspect and recall." confirmLabel="Forget record" busyLabel="Forgetting…" danger busy={busy === "forget"} onConfirm={submitForget}>
        {forgetTarget ? (<p>
            Forget <span className="font-mono text-xs">{forgetTarget.id}</span> at expected version{" "}
            <span className="font-mono text-xs">{currentVersion(forgetTarget)}</span>?
          </p>) : null}
      </ConfirmDialog>
    </div>);
}
