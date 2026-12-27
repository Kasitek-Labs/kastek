import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from "@kasitek-labs/ui/dialog";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@kasitek-labs/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../context";
import { MemoryExplorer } from "./MemoryExplorer";
import { ApiError, apiV1, errorMessage } from "../api";
export type MemoryTab = "records" | "stores" | "categories" | "bindings";
const MEMORY_TABS: Array<{
    id: MemoryTab;
    label: string;
}> = [
    { id: "records", label: "Explorer" },
    { id: "stores", label: "Stores" },
    { id: "categories", label: "Categories" },
    { id: "bindings", label: "Bindings" },
];
const MEMORY_MODES = ["exact", "lexical", "semantic", "hybrid"] as const;
type MemoryMode = (typeof MEMORY_MODES)[number];
const STORE_KINDS = ["in-memory", "sqlite", "postgres", "pgvector"] as const;
type StoreKind = (typeof STORE_KINDS)[number];
interface StoreView {
    id: string;
    name: string;
    kind: StoreKind;
    modes: MemoryMode[];
    durability?: string;
    secretRef?: string | null;
    status?: string;
    embedding?: Record<string, unknown> | null;
    createdAt?: string;
}
interface HealthBlocker {
    code?: string;
    message?: string;
    remedy?: string;
    path?: string;
}
interface StoreHealthView {
    status?: string;
    indexReady?: boolean;
    checks?: Array<{
        name?: string;
        status?: string;
        code?: string;
    }>;
    blockers?: HealthBlocker[];
    secretReference?: {
        configured?: boolean;
        available?: boolean;
        resolverStatus?: string;
    };
    embedding?: Record<string, unknown>;
}
interface CategoryView {
    id?: string;
    categoryId: string;
    version: number;
    schema?: Record<string, unknown>;
    subjects?: string[];
    keys?: Record<string, unknown>;
    retentionDays?: number;
    recall?: {
        maxEntries?: number;
        maxTokens?: number;
    };
    searchableFields?: Record<string, unknown>;
    digest?: string;
    status?: string;
    createdAt?: string;
}
interface BindingView {
    id: string;
    name: string;
    storeId: string;
    categories?: Array<{
        categoryId: string;
        version: number;
    }>;
    allowedModes?: MemoryMode[];
    defaultMode?: MemoryMode;
    outage?: "fail" | "omit";
    required?: boolean;
    allowRemoteQueryText?: boolean;
    limits?: Record<string, unknown>;
    status?: string;
    revision?: number;
}
interface BindingPreviewView {
    ready?: boolean;
    blockers?: HealthBlocker[];
    warnings?: HealthBlocker[];
    store?: StoreHealthView & {
        id?: string;
        name?: string;
        kind?: string;
        modes?: string[];
    };
    categories?: Array<{
        categoryId: string;
        version: number;
        digest?: string;
        subjects?: string[];
    }>;
    effective?: {
        modes?: MemoryMode[];
        defaultMode?: MemoryMode;
        outage?: string;
        required?: boolean;
        limits?: Record<string, unknown>;
        remoteQueryTextAllowed?: boolean;
    };
}
const FIXTURE_STORES: StoreView[] = [
    {
        id: "store_dispatch_pg",
        name: "Dispatch PostgreSQL",
        kind: "postgres",
        modes: ["exact", "lexical"],
        durability: "database",
        secretRef: "sec_dispatch_memory_db",
        status: "active",
    },
    {
        id: "store_local_memory",
        name: "Local in-memory test store",
        kind: "in-memory",
        modes: ["exact", "lexical"],
        durability: "none",
        secretRef: null,
        status: "active",
    },
];
const FIXTURE_CATEGORIES: CategoryView[] = [
    {
        id: "cat_appointment_v2",
        categoryId: "appointment-preferences",
        version: 2,
        subjects: ["customer"],
        retentionDays: 90,
        recall: { maxEntries: 4, maxTokens: 200 },
        digest: "2b7f5b7e6fd1c0d1a3c38b74e52f011f7e73c2f4a10be5a3f4c8f7a4a1b2c3d4",
        status: "published",
        createdAt: "2026-12-16T11:20:00.000Z",
    },
    {
        id: "cat_comm_v1",
        categoryId: "communication-preferences",
        version: 1,
        subjects: ["customer"],
        retentionDays: 120,
        recall: { maxEntries: 2, maxTokens: 120 },
        digest: "8c6e9f0e4e1b2d3a5b7c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c",
        status: "published",
        createdAt: "2026-12-15T09:10:00.000Z",
    },
];
const FIXTURE_BINDINGS: BindingView[] = [
    {
        id: "membind_dispatch",
        name: "Dispatch memory",
        storeId: "store_dispatch_pg",
        categories: [{ categoryId: "appointment-preferences", version: 2 }],
        allowedModes: ["exact", "lexical"],
        defaultMode: "lexical",
        outage: "fail",
        required: true,
        allowRemoteQueryText: false,
        limits: { maxEntries: 4, maxTokens: 200 },
        status: "active",
        revision: 1,
    },
];
const DEFAULT_SCHEMA = JSON.stringify({
    id: "slot-v1",
    type: "object",
    fields: {
        weekday: { type: "enum", values: ["monday", "tuesday", "wednesday", "thursday", "friday"] },
        period: { type: "enum", values: ["morning", "afternoon", "evening"] },
        timeZone: { type: "timeZone" },
    },
}, null, 2);
const DEFAULT_KEYS = JSON.stringify({ "preferred-slot": { schema: "slot-v1", cardinality: "single" } }, null, 2);
const DEFAULT_SEARCHABLE = JSON.stringify({ "preferred-slot": ["weekday", "period", "timeZone"] }, null, 2);
function objectOf(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}
function arrayOf<T = unknown>(value: unknown): T[] {
    return Array.isArray(value) ? (value as T[]) : [];
}
function textOf(value: unknown, fallback = ""): string {
    return typeof value === "string" ? value : fallback;
}
function numberOf(value: unknown, fallback = 0): number {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}
function normalizeStore(raw: Record<string, unknown>): StoreView {
    return {
        id: textOf(raw.id),
        name: textOf(raw.name, "Memory store"),
        kind: (STORE_KINDS.includes(raw.kind as StoreKind) ? raw.kind : "in-memory") as StoreKind,
        modes: arrayOf<string>(raw.modes).filter((mode): mode is MemoryMode => (MEMORY_MODES as readonly string[]).includes(mode)),
        durability: textOf(raw.durability),
        secretRef: typeof raw.secretRef === "string" ? raw.secretRef : null,
        status: textOf(raw.status, "active"),
        embedding: objectOf(raw.embedding),
        createdAt: textOf(raw.createdAt),
    };
}
function normalizeCategory(raw: Record<string, unknown>): CategoryView {
    const recall = objectOf(raw.recall);
    return {
        id: textOf(raw.id),
        categoryId: textOf(raw.categoryId),
        version: numberOf(raw.version, 1),
        schema: objectOf(raw.schema),
        subjects: arrayOf<string>(raw.subjects),
        keys: objectOf(raw.keys),
        retentionDays: numberOf(raw.retentionDays, 0),
        recall: {
            maxEntries: numberOf(recall.maxEntries, 0),
            maxTokens: numberOf(recall.maxTokens, 0),
        },
        searchableFields: objectOf(raw.searchableFields),
        digest: textOf(raw.digest),
        status: textOf(raw.status, "published"),
        createdAt: textOf(raw.createdAt),
    };
}
function normalizeBinding(raw: Record<string, unknown>): BindingView {
    return {
        id: textOf(raw.id),
        name: textOf(raw.name, "Memory binding"),
        storeId: textOf(raw.storeId),
        categories: arrayOf<Record<string, unknown>>(raw.categories).map((entry) => ({
            categoryId: textOf(entry.categoryId),
            version: numberOf(entry.version, 1),
        })),
        allowedModes: arrayOf<string>(raw.allowedModes).filter((mode): mode is MemoryMode => (MEMORY_MODES as readonly string[]).includes(mode)),
        defaultMode: (MEMORY_MODES as readonly string[]).includes(textOf(raw.defaultMode))
            ? (raw.defaultMode as MemoryMode)
            : "lexical",
        outage: raw.outage === "omit" ? "omit" : "fail",
        required: raw.required !== false,
        allowRemoteQueryText: raw.allowRemoteQueryText === true,
        limits: objectOf(raw.limits),
        status: textOf(raw.status, "active"),
        revision: numberOf(raw.revision, 1),
    };
}
function categoryToken(categoryId: string, version: number): string {
    return `${categoryId}@v${version}`;
}
function parseJsonObject(label: string, value: string): {
    ok: true;
    value: Record<string, unknown>;
} | {
    ok: false;
    error: string;
} {
    try {
        const parsed: unknown = JSON.parse(value);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { ok: false, error: `${label} must be a JSON object.` };
        }
        return { ok: true, value: parsed as Record<string, unknown> };
    }
    catch {
        return { ok: false, error: `${label} must be valid JSON.` };
    }
}
function statusTone(status: string | undefined): "success" | "warning" | "danger" | "neutral" {
    if (status === "ready" || status === "active" || status === "published" || status === "qualified")
        return "success";
    if (status === "misconfigured" || status === "disabled" || status === "archived")
        return "warning";
    if (status === "failed")
        return "danger";
    return "neutral";
}
function shortDigest(digest: string | undefined): string {
    if (!digest)
        return "—";
    return `${digest.slice(0, 12)}…`;
}
function formatTime(iso: string | undefined): string {
    if (!iso)
        return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return "—";
    return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function BlockerList({ title, blocks }: {
    title: string;
    blocks: HealthBlocker[];
}) {
    if (blocks.length === 0)
        return null;
    return (<Notice tone="error" style={{ marginTop: 10 }}><div>
        <strong>{title}</strong>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {blocks.map((block, index) => (<li key={`${block.code ?? "blocker"}-${index}`} style={{ marginBottom: 5 }}>
              <span className="font-mono text-xs">{block.code ?? "BLOCKED"}</span>
              {block.message ? ` — ${block.message}` : ""}
              {block.remedy ? <div className="text-xs text-muted-foreground">Remedy: {block.remedy}</div> : null}
            </li>))}
        </ul>
      </div></Notice>);
}
export function MemoryScreen({ tab }: {
    tab: MemoryTab;
}) {
    const { runtimeMode, fixtureMode, role, session, isAdmin, pushToast, navigate, allAgents, } = useAgentsUi();
    const [stores, setStores] = useState<StoreView[]>([]);
    const [categories, setCategories] = useState<CategoryView[]>([]);
    const [bindings, setBindings] = useState<BindingView[]>([]);
    const [versionsByCategory, setVersionsByCategory] = useState<Record<string, CategoryView[]>>({});
    const [healthByStore, setHealthByStore] = useState<Record<string, StoreHealthView>>({});
    const [loading, setLoading] = useState(true);
    const [loaded, setLoaded] = useState(false);
    const [accessError, setAccessError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [storeModalOpen, setStoreModalOpen] = useState(false);
    const [storeForm, setStoreForm] = useState({
        name: "",
        kind: "in-memory" as StoreKind,
        modes: ["exact", "lexical"] as MemoryMode[],
        secretRef: "",
    });
    const [storeFormError, setStoreFormError] = useState<string | null>(null);
    const [categoryModalOpen, setCategoryModalOpen] = useState(false);
    const [categoryForm, setCategoryForm] = useState({
        categoryId: "",
        version: "1",
        schema: DEFAULT_SCHEMA,
        subjects: "customer",
        keys: DEFAULT_KEYS,
        retentionDays: "90",
        maxEntries: "4",
        maxTokens: "200",
        searchableFields: DEFAULT_SEARCHABLE,
    });
    const [categoryFormError, setCategoryFormError] = useState<string | null>(null);
    const [bindingModalOpen, setBindingModalOpen] = useState(false);
    const [bindingForm, setBindingForm] = useState({
        name: "",
        storeId: "",
        categories: [] as string[],
        allowedModes: ["exact", "lexical"] as MemoryMode[],
        defaultMode: "lexical" as MemoryMode,
        outage: "fail" as "fail" | "omit",
        required: true,
        allowRemoteQueryText: false,
        maxEntries: "10",
        maxTokens: "512",
        minSimilarity: "",
    });
    const [bindingPreview, setBindingPreview] = useState<BindingPreviewView | null>(null);
    const [bindingPreviewError, setBindingPreviewError] = useState<string | null>(null);
    const [bindingFormError, setBindingFormError] = useState<string | null>(null);
    const [bindingPreviewKey, setBindingPreviewKey] = useState("");
    const grants = session?.grants ?? [];
    const hasGrant = (permission: string) => grants.some((grant) => grant === "*" || grant === "memory:*" || grant === permission);
    const canManage = runtimeMode === "fixture"
        ? role !== "member"
        : Boolean(isAdmin || session?.role === "admin" || hasGrant("memory:manage"));
    const hasRecordAccess = runtimeMode === "fixture"
        ? role !== "member"
        : Boolean(isAdmin || session?.role === "admin" || hasGrant("memory:read") || hasGrant("memory:write") || hasGrant("memory:forget"));
    const activeTab: MemoryTab = canManage ? tab : "records";
    const loadFixtureData = useCallback(() => {
        if (fixtureMode === "empty") {
            setStores([]);
            setCategories([]);
            setBindings([]);
            setVersionsByCategory({});
            setHealthByStore({});
            return;
        }
        setStores(FIXTURE_STORES);
        setCategories(FIXTURE_CATEGORIES);
        setBindings(FIXTURE_BINDINGS);
        setVersionsByCategory(Object.fromEntries(FIXTURE_CATEGORIES.map((category) => [category.categoryId, [category]])));
        setHealthByStore(Object.fromEntries(FIXTURE_STORES.map((store) => [
            store.id,
            {
                status: "ready",
                indexReady: true,
                checks: [{ name: "store", status: "ok" }],
                blockers: [],
                secretReference: { configured: Boolean(store.secretRef), available: true },
            },
        ])));
    }, [fixtureMode]);
    const loadLiveData = useCallback(async () => {
        setLoading(true);
        setAccessError(null);
        setActionError(null);
        if (!canManage) {
            if (!hasRecordAccess) {
                setAccessError("You need memory:read/record access, or memory:manage to view memory configuration. Contact a workspace owner if you should have access.");
                setLoading(false);
                return;
            }
            setStores([]);
            setCategories([]);
            setBindings([]);
            setVersionsByCategory({});
            setHealthByStore({});
            setLoaded(true);
            setLoading(false);
            return;
        }
        try {
            const storePayload = await apiV1<{
                stores?: Array<Record<string, unknown>>;
            }>("GET", "/v1/memory/stores");
            const [categoryPayload, bindingPayload] = await Promise.all([
                apiV1<{
                    categories?: Array<Record<string, unknown>>;
                }>("GET", "/v1/memory/categories"),
                apiV1<{
                    bindings?: Array<Record<string, unknown>>;
                }>("GET", "/v1/memory/bindings"),
            ]);
            setStores((storePayload.stores ?? []).map(normalizeStore));
            setCategories((categoryPayload.categories ?? []).map(normalizeCategory));
            setBindings((bindingPayload.bindings ?? []).map(normalizeBinding));
            setLoaded(true);
        }
        catch (error) {
            if (error instanceof ApiError && error.status === 403) {
                setAccessError("You need the memory:manage permission to view memory configuration. Contact a workspace owner if you should have access.");
            }
            else {
                setAccessError(errorMessage(error));
            }
        }
        finally {
            setLoading(false);
        }
    }, [canManage, hasRecordAccess]);
    const load = useCallback(async () => {
        if (runtimeMode === "fixture") {
            setAccessError(null);
            setActionError(null);
            loadFixtureData();
            setLoading(false);
            setLoaded(true);
            return;
        }
        await loadLiveData();
    }, [loadFixtureData, loadLiveData, runtimeMode]);
    useEffect(() => {
        void load();
    }, [load]);
    const testStoreHealth = async (store: StoreView) => {
        if (busy)
            return;
        setBusy(`test:${store.id}`);
        setActionError(null);
        try {
            if (runtimeMode === "fixture") {
                setHealthByStore((current) => ({
                    ...current,
                    [store.id]: {
                        status: "ready",
                        indexReady: true,
                        checks: [
                            { name: "store adapter", status: "ok" },
                            { name: "secret reference", status: store.secretRef ? "ok" : "not required" },
                        ],
                        blockers: [],
                        secretReference: { configured: Boolean(store.secretRef), available: true },
                    },
                }));
                pushToast(`Health test passed for “${store.name}”.`);
            }
            else {
                const response = await apiV1<{
                    health?: StoreHealthView;
                }>("POST", `/v1/memory/stores/${encodeURIComponent(store.id)}/test`, {});
                const health = objectOf(response.health) as StoreHealthView;
                setHealthByStore((current) => ({ ...current, [store.id]: health }));
                pushToast(health.status === "ready"
                    ? `Health test passed for “${store.name}”.`
                    : `Health test found issues for “${store.name}”.`, health.status === "ready" ? "success" : "danger");
            }
        }
        catch (error) {
            setActionError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const openStoreModal = () => {
        setStoreForm({ name: "", kind: "in-memory", modes: ["exact", "lexical"], secretRef: "" });
        setStoreFormError(null);
        setStoreModalOpen(true);
    };
    const submitStore = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy)
            return;
        const name = storeForm.name.trim();
        if (!name) {
            setStoreFormError("Enter a store name.");
            return;
        }
        if (storeForm.modes.length === 0) {
            setStoreFormError("Choose at least one retrieval mode.");
            return;
        }
        if (storeForm.kind !== "in-memory" && !storeForm.secretRef.trim()) {
            setStoreFormError("Add a logical secret reference ID so the server can resolve credentials. Never paste a credential value here.");
            return;
        }
        if (storeForm.kind !== "pgvector" && storeForm.modes.some((mode) => mode === "semantic" || mode === "hybrid")) {
            setStoreFormError("Semantic and hybrid modes require a pgvector store.");
            return;
        }
        setBusy("store-create");
        setStoreFormError(null);
        try {
            if (runtimeMode === "fixture") {
                const created: StoreView = {
                    id: `store_${Date.now()}`,
                    name,
                    kind: storeForm.kind,
                    modes: [...storeForm.modes],
                    durability: storeForm.kind === "in-memory" ? "none" : storeForm.kind === "sqlite" ? "file" : "database",
                    secretRef: storeForm.secretRef.trim() || null,
                    status: "active",
                };
                setStores((current) => [created, ...current]);
                pushToast(`Memory store “${name}” registered.`);
            }
            else {
                const payload = {
                    name,
                    kind: storeForm.kind,
                    modes: storeForm.modes,
                    ...(storeForm.secretRef.trim() ? { secretRef: storeForm.secretRef.trim() } : {}),
                };
                const response = await apiV1<{
                    store?: Record<string, unknown>;
                }>("POST", "/v1/memory/stores", payload);
                const created = normalizeStore(objectOf(response.store));
                setStores((current) => [created, ...current.filter((item) => item.id !== created.id)]);
                pushToast(`Memory store “${name}” registered.`);
            }
            setStoreModalOpen(false);
        }
        catch (error) {
            setStoreFormError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const openCategoryModal = () => {
        setCategoryForm({
            categoryId: "",
            version: "1",
            schema: DEFAULT_SCHEMA,
            subjects: "customer",
            keys: DEFAULT_KEYS,
            retentionDays: "90",
            maxEntries: "4",
            maxTokens: "200",
            searchableFields: DEFAULT_SEARCHABLE,
        });
        setCategoryFormError(null);
        setCategoryModalOpen(true);
    };
    const submitCategory = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy)
            return;
        const categoryId = categoryForm.categoryId.trim();
        const version = Number(categoryForm.version);
        if (!categoryId) {
            setCategoryFormError("Enter a category ID.");
            return;
        }
        if (!Number.isSafeInteger(version) || version < 1) {
            setCategoryFormError("Version must be a positive integer. Published versions are immutable.");
            return;
        }
        const subjects = categoryForm.subjects
            .split(",")
            .map((subject) => subject.trim())
            .filter(Boolean);
        if (subjects.length === 0) {
            setCategoryFormError("Add at least one subject type.");
            return;
        }
        const schema = parseJsonObject("Schema", categoryForm.schema);
        if (!schema.ok)
            return setCategoryFormError(schema.error);
        const keys = parseJsonObject("Keys", categoryForm.keys);
        if (!keys.ok)
            return setCategoryFormError(keys.error);
        const searchableFields = parseJsonObject("Searchable fields", categoryForm.searchableFields);
        if (!searchableFields.ok)
            return setCategoryFormError(searchableFields.error);
        const retentionDays = Number(categoryForm.retentionDays);
        const maxEntries = Number(categoryForm.maxEntries);
        const maxTokens = Number(categoryForm.maxTokens);
        if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
            setCategoryFormError("Retention days must be a positive number.");
            return;
        }
        if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
            setCategoryFormError("Recall max entries must be a positive integer.");
            return;
        }
        if (!Number.isSafeInteger(maxTokens) || maxTokens < 0) {
            setCategoryFormError("Recall max tokens must be a non-negative integer.");
            return;
        }
        setBusy("category-create");
        setCategoryFormError(null);
        try {
            const payload = {
                categoryId,
                version,
                schema: schema.value,
                subjects,
                keys: keys.value,
                retentionDays,
                recall: { maxEntries, maxTokens },
                searchableFields: searchableFields.value,
            };
            if (runtimeMode === "fixture") {
                const created: CategoryView = {
                    id: `cat_${categoryId}_${version}`,
                    categoryId,
                    version,
                    schema: schema.value,
                    subjects,
                    keys: keys.value,
                    retentionDays,
                    recall: { maxEntries, maxTokens },
                    searchableFields: searchableFields.value,
                    digest: "fixture-category-digest",
                    status: "published",
                    createdAt: new Date().toISOString(),
                };
                setCategories((current) => [created, ...current.filter((item) => !(item.categoryId === categoryId && item.version === version))]);
                setVersionsByCategory((current) => {
                    if (!(categoryId in current))
                        return current;
                    const next = { ...current };
                    delete next[categoryId];
                    return next;
                });
                pushToast(`Published category “${categoryId}” v${version}.`);
            }
            else {
                const response = await apiV1<{
                    category?: Record<string, unknown>;
                }>("POST", "/v1/memory/categories", payload);
                const created = normalizeCategory(objectOf(response.category));
                setCategories((current) => [created, ...current.filter((item) => item.categoryId !== created.categoryId)]);
                setVersionsByCategory((current) => {
                    if (!(created.categoryId in current))
                        return current;
                    const next = { ...current };
                    delete next[created.categoryId];
                    return next;
                });
                pushToast(`Published category “${categoryId}” v${version}.`);
            }
            setCategoryModalOpen(false);
        }
        catch (error) {
            setCategoryFormError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const showCategoryVersions = async (category: CategoryView) => {
        if (busy)
            return;
        if (versionsByCategory[category.categoryId]) {
            setVersionsByCategory((current) => {
                const next = { ...current };
                delete next[category.categoryId];
                return next;
            });
            return;
        }
        setBusy(`versions:${category.categoryId}`);
        setActionError(null);
        try {
            if (runtimeMode === "fixture") {
                const versions = FIXTURE_CATEGORIES.filter((item) => item.categoryId === category.categoryId);
                setVersionsByCategory((current) => ({
                    ...current,
                    [category.categoryId]: versions.length > 0 ? versions : [category],
                }));
            }
            else {
                const response = await apiV1<{
                    versions?: Array<Record<string, unknown>>;
                }>("GET", `/v1/memory/categories/${encodeURIComponent(category.categoryId)}/versions`);
                setVersionsByCategory((current) => ({
                    ...current,
                    [category.categoryId]: (response.versions ?? []).map(normalizeCategory),
                }));
            }
        }
        catch (error) {
            setActionError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const openBindingModal = () => {
        const firstStore = stores[0];
        const availableModes = firstStore?.modes.length ? firstStore.modes : (["exact", "lexical"] as MemoryMode[]);
        setBindingForm({
            name: "",
            storeId: firstStore?.id ?? "",
            categories: [],
            allowedModes: availableModes.filter((mode) => mode === "exact" || mode === "lexical"),
            defaultMode: availableModes.includes("lexical") ? "lexical" : availableModes[0] ?? "lexical",
            outage: "fail",
            required: true,
            allowRemoteQueryText: false,
            maxEntries: "10",
            maxTokens: "512",
            minSimilarity: "",
        });
        setBindingPreview(null);
        setBindingPreviewError(null);
        setBindingFormError(null);
        setBindingPreviewKey("");
        setBindingModalOpen(true);
    };
    const bindingPayload = useMemo(() => {
        const maxEntries = Number(bindingForm.maxEntries);
        const maxTokens = Number(bindingForm.maxTokens);
        const limits: Record<string, unknown> = {};
        if (Number.isFinite(maxEntries) && maxEntries > 0)
            limits.maxEntries = Math.trunc(maxEntries);
        if (Number.isFinite(maxTokens) && maxTokens >= 0)
            limits.maxTokens = Math.trunc(maxTokens);
        if (bindingForm.minSimilarity.trim() && Number.isFinite(Number(bindingForm.minSimilarity))) {
            limits.minSimilarity = Number(bindingForm.minSimilarity);
        }
        return {
            name: bindingForm.name.trim(),
            storeId: bindingForm.storeId,
            categories: bindingForm.categories.map((token) => {
                const separator = token.lastIndexOf("@v");
                return {
                    categoryId: token.slice(0, separator),
                    version: Number(token.slice(separator + 2)),
                };
            }),
            allowedModes: bindingForm.allowedModes,
            defaultMode: bindingForm.defaultMode,
            outage: bindingForm.outage,
            required: bindingForm.required,
            allowRemoteQueryText: bindingForm.allowRemoteQueryText,
            ...(Object.keys(limits).length > 0 ? { limits } : {}),
        };
    }, [bindingForm]);
    const invalidatePreview = () => {
        setBindingPreview(null);
        setBindingPreviewError(null);
        setBindingPreviewKey("");
    };
    const previewBinding = async () => {
        if (busy)
            return;
        const localBlocker = (code: string, message: string, remedy: string) => {
            setBindingPreview({ ready: false, blockers: [{ code, message, remedy }], warnings: [] });
            setBindingPreviewError(null);
            setBindingPreviewKey("");
        };
        if (!bindingForm.name.trim()) {
            localBlocker("MEMORY_BINDING_NAME_REQUIRED", "A binding name is required.", "Enter a descriptive binding name.");
            return;
        }
        if (!bindingForm.storeId) {
            localBlocker("MEMORY_STORE_NOT_FOUND", "Choose a memory store before previewing.", "Register a store or select an existing registered store.");
            return;
        }
        if (bindingForm.categories.length === 0) {
            localBlocker("MEMORY_CATEGORY_REQUIRED", "Choose at least one approved category version.", "Select a published category version under Approved category versions, or publish one first.");
            return;
        }
        if (bindingForm.allowedModes.length === 0) {
            localBlocker("MEMORY_MODE_REQUIRED", "Choose at least one allowed retrieval mode.", "Select a mode supported by the chosen store.");
            return;
        }
        if (!bindingForm.allowedModes.includes(bindingForm.defaultMode)) {
            localBlocker("MEMORY_DEFAULT_MODE_NOT_ALLOWED", "The default mode must also be one of the allowed modes.", "Select the default mode under allowed modes or choose another default mode.");
            return;
        }
        setBusy("binding-preview");
        setBindingPreviewError(null);
        setBindingFormError(null);
        try {
            const key = JSON.stringify(bindingPayload);
            if (runtimeMode === "fixture") {
                const store = stores.find((item) => item.id === bindingForm.storeId);
                const unsupportedModes = bindingForm.allowedModes.filter((mode) => !(store?.modes ?? []).includes(mode));
                const invalidCategories = bindingPayload.categories.filter((ref) => !categories.some((category) => category.categoryId === ref.categoryId && versionOfCategory(category) === ref.version));
                const blockers: HealthBlocker[] = [];
                const previewLimits = bindingPayload.limits ?? {};
                if (!store) {
                    blockers.push({ code: "MEMORY_STORE_NOT_FOUND", message: "The selected store is unavailable.", remedy: "Register or choose another store." });
                }
                if (unsupportedModes.length > 0) {
                    blockers.push({
                        code: "MEMORY_MODE_UNSUPPORTED",
                        message: `Store does not support mode(s): ${unsupportedModes.join(", ")}.`,
                        remedy: `Choose only registered store modes: ${(store?.modes ?? []).join(", ")}.`,
                    });
                }
                if (invalidCategories.length > 0 && bindingForm.categories.length > 0) {
                    blockers.push({
                        code: "MEMORY_CATEGORY_VERSION_MISSING",
                        message: "A selected category version is not published in this workspace.",
                        remedy: "Publish the requested immutable category version or update the binding reference.",
                    });
                }
                setBindingPreview({
                    ready: blockers.length === 0,
                    blockers,
                    warnings: [],
                    store: store
                        ? { id: store.id, name: store.name, kind: store.kind, modes: store.modes, status: "ready", blockers: [] }
                        : undefined,
                    categories: bindingPayload.categories.map((ref) => ({
                        categoryId: ref.categoryId,
                        version: ref.version,
                        subjects: ["customer"],
                    })),
                    effective: {
                        modes: bindingForm.allowedModes,
                        defaultMode: bindingForm.defaultMode,
                        outage: bindingForm.outage,
                        required: bindingForm.required,
                        limits: previewLimits,
                        remoteQueryTextAllowed: bindingForm.allowRemoteQueryText,
                    },
                });
            }
            else {
                const response = await apiV1<{
                    preview?: BindingPreviewView;
                }>("POST", "/v1/memory/bindings/preview", bindingPayload);
                setBindingPreview(objectOf(response.preview) as BindingPreviewView);
            }
            setBindingPreviewKey(key);
        }
        catch (error) {
            setBindingPreview(null);
            setBindingPreviewError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const publishBinding = async () => {
        if (busy)
            return;
        if (!bindingPreview?.ready) {
            setBindingFormError("Preview must pass before this binding can be published. Resolve the blockers and preview again.");
            return;
        }
        if (bindingPreviewKey !== JSON.stringify(bindingPayload)) {
            setBindingFormError("The form changed after preview. Preview again before publishing.");
            return;
        }
        setBusy("binding-create");
        setBindingFormError(null);
        try {
            if (runtimeMode === "fixture") {
                const created: BindingView = {
                    id: `membind_${Date.now()}`,
                    name: bindingForm.name.trim(),
                    storeId: bindingForm.storeId,
                    categories: bindingPayload.categories,
                    allowedModes: [...bindingForm.allowedModes],
                    defaultMode: bindingForm.defaultMode,
                    outage: bindingForm.outage,
                    required: bindingForm.required,
                    allowRemoteQueryText: bindingForm.allowRemoteQueryText,
                    ...(bindingPayload.limits ? { limits: bindingPayload.limits } : {}),
                    status: "active",
                    revision: 1,
                };
                setBindings((current) => [created, ...current]);
                pushToast(`Binding “${created.name}” published.`);
            }
            else {
                const response = await apiV1<{
                    binding?: Record<string, unknown>;
                }>("POST", "/v1/memory/bindings", bindingPayload);
                const created = normalizeBinding(objectOf(response.binding));
                setBindings((current) => [created, ...current.filter((item) => item.id !== created.id)]);
                pushToast(`Binding “${created.name}” published.`);
            }
            setBindingModalOpen(false);
        }
        catch (error) {
            setBindingFormError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const storeById = useMemo(() => new Map(stores.map((store) => [store.id, store])), [stores]);
    const agentsUsingBinding = useCallback((bindingId: string) => allAgents.filter((agent) => objectOf(agent.rawConfig).memoryBindingId === bindingId), [allAgents]);
    const selectedBindingStore = storeById.get(bindingForm.storeId);
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Memory</PageHeaderTitle>
        </PageHeaderContent>
        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "stores" && canManage ? (<Button type="button" onClick={openStoreModal}>
              <Icon name="Plus" size={15}/> Register store
            </Button>) : null}
          {activeTab === "categories" && canManage ? (<Button type="button" onClick={openCategoryModal}>
              <Icon name="Plus" size={15}/> Publish category
            </Button>) : null}
          {activeTab === "bindings" && canManage ? (<Button type="button" onClick={openBindingModal}>
              <Icon name="Plus" size={15}/> New binding
            </Button>) : null}
          <Button type="button" variant="outline" onClick={() => void load()} disabled={loading || busy !== null}>
            <Icon name="RefreshCw" size={15}/> Refresh
          </Button>
        </div>
      </PageHeader>

      <Tabs value={activeTab} onValueChange={(value) => navigate(`/memory/${value}`)}>
        <TabsList aria-label="Memory sections">
          {MEMORY_TABS.filter((item) => canManage || item.id === "records").map((item) => (<TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-4" style={{ minWidth: 0 }}>
        {actionError ? <Notice tone="error"><div>{actionError}</div></Notice> : null}

        {loading ? (<Loading label="Loading memory…"/>) : accessError ? (<EmptyState icon={<Icon name="ShieldCheck" size={28}/>} title="Memory configuration unavailable" description={accessError} actions={<Button type="button" variant="outline" onClick={() => void load()}>Retry</Button>}/>) : !loaded ? null : activeTab === "records" ? (<MemoryExplorer stores={stores} canExplore={hasRecordAccess} runtimeMode={runtimeMode} tenantId={session?.tenantId ?? (runtimeMode === "fixture" ? "fixture" : "anonymous")}/>) : activeTab === "stores" ? (<StoresPanel stores={stores} healthByStore={healthByStore} busy={busy} canManage={canManage} onTest={(store) => void testStoreHealth(store)} onRegister={openStoreModal}/>) : activeTab === "categories" ? (<CategoriesPanel categories={categories} versionsByCategory={versionsByCategory} busy={busy} canManage={canManage} onShowVersions={(category) => void showCategoryVersions(category)} onPublish={openCategoryModal}/>) : (<BindingsPanel bindings={bindings} storeById={storeById} agentsUsingBinding={agentsUsingBinding} canManage={canManage} onNew={openBindingModal}/>)}
      </div>

      <Dialog open={storeModalOpen} onOpenChange={next => {
            if (!next) {
                (() => setStoreModalOpen(false))();
            }
        }}><DialogContent><DialogHeader><DialogTitle>{"Register memory store"}</DialogTitle><DialogDescription>{"Use a logical secret reference, never a raw credential."}</DialogDescription></DialogHeader>
        <form id="memory-store-form" className="flex flex-col gap-4" onSubmit={(event) => void submitStore(event)}>
          {storeFormError ? (<Notice tone="error"><div>{storeFormError}</div></Notice>) : null}
          <Field label="Store name">
            <Input aria-label="Store name" value={storeForm.name} onChange={(event) => setStoreForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Dispatch PostgreSQL"/>
          </Field>
          <Field label="Adapter">
            <Select value={storeForm.kind} onValueChange={(value) => {
            const kind = value as StoreKind;
            setStoreForm((current) => ({
                ...current,
                kind,
                modes: kind === "pgvector"
                    ? current.modes
                    : current.modes.filter((mode) => mode === "exact" || mode === "lexical"),
            }));
        }}>
              <SelectTrigger id="memory-store-adapter" aria-label="Adapter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STORE_KINDS.map((kind) => (<SelectItem key={kind} value={kind}>{kind}</SelectItem>))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Secret reference">
            <Input aria-label="Secret reference" value={storeForm.secretRef} onChange={(event) => setStoreForm((current) => ({ ...current, secretRef: event.target.value }))} placeholder={storeForm.kind === "in-memory" ? "Not required for in-memory" : "sec_memory_db"} disabled={storeForm.kind === "in-memory"}/>
          </Field>
          <div>
            <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Retrieval modes</div>
            <div className="flex flex-wrap items-center gap-2">
              {MEMORY_MODES.map((mode) => {
            const disabled = (mode === "semantic" || mode === "hybrid") && storeForm.kind !== "pgvector";
            const id = `memory-mode-${mode}`;
            return (<div key={mode} className="flex items-center gap-2 text-sm" style={{ opacity: disabled ? 0.55 : 1 }}>
                    <Checkbox id={id} checked={storeForm.modes.includes(mode)} disabled={disabled} onCheckedChange={(checked) => setStoreForm((current) => ({
                    ...current,
                    modes: checked === true
                        ? [...current.modes, mode]
                        : current.modes.filter((entry) => entry !== mode),
                }))}/>
                    <Label htmlFor={id} className="font-mono text-xs font-normal">{mode}</Label>
                  </div>);
        })}
            </div>
            {storeForm.kind !== "pgvector" ? (<div className="text-xs text-muted-foreground">Requires pgvector.</div>) : null}
          </div>
        </form>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setStoreModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="memory-store-form" disabled={busy === "store-create"}>
              {busy === "store-create" ? "Registering…" : "Register store"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>

      <Dialog open={categoryModalOpen} onOpenChange={next => {
            if (!next) {
                (() => setCategoryModalOpen(false))();
            }
        }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Publish memory category"}</DialogTitle><DialogDescription>{"Published versions are immutable."}</DialogDescription></DialogHeader>
        <form id="memory-category-form" className="flex flex-col gap-4" onSubmit={(event) => void submitCategory(event)}>
          {categoryFormError ? (<Notice tone="error"><div>{categoryFormError}</div></Notice>) : null}
          <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Field label="Category ID">
              <Input aria-label="Category ID" value={categoryForm.categoryId} onChange={(event) => setCategoryForm((current) => ({ ...current, categoryId: event.target.value }))} placeholder="appointment-preferences"/>
            </Field>
            <Field label="Version">
              <Input aria-label="Version" type="number" min={1} value={categoryForm.version} onChange={(event) => setCategoryForm((current) => ({ ...current, version: event.target.value }))}/>
            </Field>
          </div>
          <Field label="Subjects" hint="Comma-separated, e.g. customer, team">
            <Input aria-label="Subjects" value={categoryForm.subjects} onChange={(event) => setCategoryForm((current) => ({ ...current, subjects: event.target.value }))}/>
          </Field>
          <Field label="Schema (JSON)">
            <Textarea aria-label="Schema JSON" style={{ fontFamily: "var(--kt-mono)", fontSize: 12, minHeight: 150 }} value={categoryForm.schema} onChange={(event) => setCategoryForm((current) => ({ ...current, schema: event.target.value }))} spellCheck={false}/>
          </Field>
          <Field label="Keys (JSON)">
            <Textarea aria-label="Keys JSON" style={{ fontFamily: "var(--kt-mono)", fontSize: 12, minHeight: 100 }} value={categoryForm.keys} onChange={(event) => setCategoryForm((current) => ({ ...current, keys: event.target.value }))} spellCheck={false}/>
          </Field>
          <Field label="Searchable fields (JSON) (optional)">
            <Textarea aria-label="Searchable fields JSON" style={{ fontFamily: "var(--kt-mono)", fontSize: 12, minHeight: 90 }} value={categoryForm.searchableFields} onChange={(event) => setCategoryForm((current) => ({ ...current, searchableFields: event.target.value }))} spellCheck={false}/>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
            <Field label="Retention days">
              <Input aria-label="Retention days" type="number" min={1} value={categoryForm.retentionDays} onChange={(event) => setCategoryForm((current) => ({ ...current, retentionDays: event.target.value }))}/>
            </Field>
            <Field label="Recall max entries">
              <Input aria-label="Recall max entries" type="number" min={1} value={categoryForm.maxEntries} onChange={(event) => setCategoryForm((current) => ({ ...current, maxEntries: event.target.value }))}/>
            </Field>
            <Field label="Recall max tokens">
              <Input aria-label="Recall max tokens" type="number" min={0} value={categoryForm.maxTokens} onChange={(event) => setCategoryForm((current) => ({ ...current, maxTokens: event.target.value }))}/>
            </Field>
          </div>
        </form>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setCategoryModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="memory-category-form" disabled={busy === "category-create"}>
              {busy === "category-create" ? "Publishing…" : "Publish immutable version"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>

      <Dialog open={bindingModalOpen} onOpenChange={next => {
            if (!next) {
                (() => setBindingModalOpen(false))();
            }
        }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New memory binding"}</DialogTitle><DialogDescription>{"Preview before publishing."}</DialogDescription></DialogHeader>
        <div className="flex flex-col gap-4">
          {bindingFormError ? (<Notice tone="error"><div>{bindingFormError}</div></Notice>) : null}
          {bindingPreviewError ? (<Notice tone="error"><div>{bindingPreviewError}</div></Notice>) : null}
          <Field label="Binding name">
            <Input aria-label="Binding name" value={bindingForm.name} onChange={(event) => {
            setBindingForm((current) => ({ ...current, name: event.target.value }));
            invalidatePreview();
        }} placeholder="e.g. Dispatch memory"/>
          </Field>
          <Field label="Store">
            <Select value={bindingForm.storeId || "__empty__"} onValueChange={(value) => {
            const storeId = value === "__empty__" ? "" : value;
            const store = storeById.get(storeId);
            const storeModes = store?.modes.length ? store.modes : (["exact", "lexical"] as MemoryMode[]);
            setBindingForm((current) => ({
                ...current,
                storeId,
                allowedModes: storeModes.filter((mode) => mode === "exact" || mode === "lexical"),
                defaultMode: storeModes.includes("lexical") ? "lexical" : storeModes[0] ?? "lexical",
            }));
            invalidatePreview();
        }}>
              <SelectTrigger id="memory-binding-store" aria-label="Memory store">
                <SelectValue placeholder="Choose a store…"/>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__empty__">Choose a store…</SelectItem>
                {stores.map((store) => (<SelectItem key={store.id} value={store.id}>
                    {store.name} · {store.kind}
                  </SelectItem>))}
              </SelectContent>
            </Select>
          </Field>
          <div>
            <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Approved category versions</div>
            {categories.length === 0 ? (<Notice tone="info"><div>Publish a category version under Categories before creating a binding.</div></Notice>) : (<div className="flex flex-col gap-4" style={{ gap: 6 }}>
                {categories.map((category) => {
                const token = categoryToken(category.categoryId, versionOfCategory(category));
                const id = `memory-category-${category.categoryId}-${versionOfCategory(category)}`;
                return (<div key={token} className="flex items-start gap-2 text-sm">
                      <Checkbox id={id} checked={bindingForm.categories.includes(token)} onCheckedChange={(checked) => {
                        setBindingForm((current) => ({
                            ...current,
                            categories: checked === true
                                ? [...current.categories, token]
                                : current.categories.filter((entry) => entry !== token),
                        }));
                        invalidatePreview();
                    }}/>
                      <Label htmlFor={id} className="font-normal">
                        {category.categoryId} <span className="font-mono text-xs">v{versionOfCategory(category)}</span>
                        <span className="text-muted-foreground"> · {category.subjects?.join(", ") || "subjects not set"}</span>
                      </Label>
                    </div>);
            })}
              </div>)}
          </div>
          <div>
            <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Allowed modes</div>
            <div className="flex flex-wrap items-center gap-2">
              {(selectedBindingStore?.modes.length ? selectedBindingStore.modes : (["exact", "lexical"] as MemoryMode[])).map((mode) => {
            const id = `memory-allowed-mode-${mode}`;
            return (<div key={mode} className="flex items-center gap-2 text-sm">
                    <Checkbox id={id} checked={bindingForm.allowedModes.includes(mode)} onCheckedChange={(checked) => {
                    setBindingForm((current) => ({
                        ...current,
                        allowedModes: checked === true
                            ? [...current.allowedModes, mode]
                            : current.allowedModes.filter((entry) => entry !== mode),
                    }));
                    invalidatePreview();
                }}/>
                    <Label htmlFor={id} className="font-mono text-xs font-normal">{mode}</Label>
                  </div>);
        })}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
            <Field label="Default mode">
              <Select value={bindingForm.defaultMode} onValueChange={(value) => {
            setBindingForm((current) => ({ ...current, defaultMode: value as MemoryMode }));
            invalidatePreview();
        }}>
                <SelectTrigger id="memory-default-mode" aria-label="Default mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEMORY_MODES.map((mode) => (<SelectItem key={mode} value={mode}>{mode}</SelectItem>))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Outage policy">
              <Select value={bindingForm.outage} onValueChange={(value) => {
            setBindingForm((current) => ({ ...current, outage: value as "fail" | "omit" }));
            invalidatePreview();
        }}>
                <SelectTrigger id="memory-outage-policy" aria-label="Outage policy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fail">Fail closed</SelectItem>
                  <SelectItem value="omit">Omit optional memory</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Max entries">
              <Input aria-label="Max entries" type="number" min={1} value={bindingForm.maxEntries} onChange={(event) => {
            setBindingForm((current) => ({ ...current, maxEntries: event.target.value }));
            invalidatePreview();
        }}/>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
            <Field label="Max tokens">
              <Input aria-label="Max tokens" type="number" min={0} value={bindingForm.maxTokens} onChange={(event) => {
            setBindingForm((current) => ({ ...current, maxTokens: event.target.value }));
            invalidatePreview();
        }}/>
            </Field>
            <Field label="Min similarity (optional)">
              <Input aria-label="Min similarity" type="number" step="0.05" min={-1} max={1} value={bindingForm.minSimilarity} onChange={(event) => {
            setBindingForm((current) => ({ ...current, minSimilarity: event.target.value }));
            invalidatePreview();
        }}/>
            </Field>
            <div className="flex flex-col gap-4" style={{ justifyContent: "end", gap: 4 }}>
              <div className="flex items-center gap-2 text-sm">
                <Checkbox id="memory-binding-required" checked={bindingForm.required} onCheckedChange={(checked) => {
            setBindingForm((current) => ({ ...current, required: checked === true }));
            invalidatePreview();
        }}/>
                <Label htmlFor="memory-binding-required" className="font-normal">Required for runs</Label>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Checkbox id="memory-binding-remote-query" checked={bindingForm.allowRemoteQueryText} onCheckedChange={(checked) => {
            setBindingForm((current) => ({ ...current, allowRemoteQueryText: checked === true }));
            invalidatePreview();
        }}/>
                <Label htmlFor="memory-binding-remote-query" className="font-normal">Allow remote query text</Label>
              </div>
            </div>
          </div>

          {bindingPreview ? (<Card className="bg-muted/40 p-4">
              <div className="flex items-center justify-between gap-2" style={{ marginBottom: 8 }}>
                <strong>Preview</strong>
                <StatusPill status={bindingPreview.ready ? "success" : "danger"} tone={bindingPreview.ready ? "success" : "danger"} label={bindingPreview.ready ? "Ready to publish" : "Blocked"}/>
              </div>
              <BlockerList title="Binding blockers" blocks={bindingPreview.blockers ?? []}/>
              <BlockerList title="Warnings" blocks={bindingPreview.warnings ?? []}/>
              {bindingPreview.store ? (<div className="text-xs text-muted-foreground" style={{ marginTop: 8 }}>
                  Store: {bindingPreview.store.name ?? bindingPreview.store.id} · {bindingPreview.store.kind ?? ""} ·{" "}
                  {bindingPreview.store.status ?? "unknown"}
                  {bindingPreview.store.blockers?.length
                    ? ` · ${bindingPreview.store.blockers.length} store blocker(s)`
                    : ""}
                </div>) : null}
              {bindingPreview.effective ? (<div className="text-xs text-muted-foreground" style={{ marginTop: 4 }}>
                  Effective: modes {(bindingPreview.effective.modes ?? []).join(", ") || "—"} · default{" "}
                  {bindingPreview.effective.defaultMode ?? "—"} · outage {bindingPreview.effective.outage ?? "—"} ·
                  remote query text {bindingPreview.effective.remoteQueryTextAllowed ? "allowed" : "denied"}
                </div>) : null}
            </Card>) : null}
        </div>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setBindingModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="outline" onClick={() => void previewBinding()} disabled={busy === "binding-preview" || busy === "binding-create"}>
              {busy === "binding-preview" ? "Previewing…" : "Preview binding"}
            </Button>
            <Button type="button" onClick={() => void publishBinding()} disabled={busy === "binding-create" ||
                !bindingPreview?.ready ||
                bindingPreviewKey !== JSON.stringify(bindingPayload)}>
              {busy === "binding-create" ? "Publishing…" : "Publish binding"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>
    </>);
}
function versionOfCategory(category: CategoryView): number {
    return category.version;
}
function StoresPanel({ stores, healthByStore, busy, canManage, onTest, onRegister, }: {
    stores: StoreView[];
    healthByStore: Record<string, StoreHealthView>;
    busy: string | null;
    canManage: boolean;
    onTest: (store: StoreView) => void;
    onRegister: () => void;
}) {
    if (stores.length === 0) {
        return (<EmptyState icon={<Icon name="Database" size={28}/>} title="No memory stores" description="Register a store to get started." actions={<>{canManage ? (<Button type="button" onClick={onRegister}>
              <Icon name="Plus" size={15}/> Register store
            </Button>) : undefined}</>}/>);
    }
    return (<div className="flex flex-col gap-4">
      {stores.map((store) => {
            const health = healthByStore[store.id];
            return (<Card key={store.id} className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2" style={{ gap: 10 }}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted text-xs font-semibold" aria-hidden="true">
                  <Icon name="Server" size={18}/>
                </span>
                <div>
                  <div className="text-base font-semibold leading-tight">{store.name}</div>
                  <div className="text-xs text-muted-foreground">
                    <span className="font-mono text-xs">{store.kind}</span> · {store.modes.join(", ")} ·{" "}
                    {store.durability ?? "durability unknown"}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={statusTone(store.status)} tone={statusTone(store.status)} label={store.status ?? "active"}/>
                <StatusPill status={"neutral"} tone={"neutral"} label={store.secretRef ? `secretRef ${store.secretRef}` : "no secret"}/>
                {canManage ? (<Button type="button" size="sm" variant="outline" onClick={() => onTest(store)} disabled={busy === `test:${store.id}`}>
                    {busy === `test:${store.id}` ? "Testing…" : "Test health"}
                  </Button>) : null}
              </div>
            </div>
            {health ? (<div style={{ marginTop: 12 }}>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={statusTone(health.status)} tone={statusTone(health.status)} label={<>Health: {health.status ?? "unknown"}</>}/>
                  {typeof health.indexReady === "boolean" ? (<StatusPill status={health.indexReady ? "success" : "warning"} tone={health.indexReady ? "success" : "warning"} label={<>
                      Index {health.indexReady ? "ready" : "not ready"}</>}/>) : null}
                  {health.secretReference ? (<span className="text-xs text-muted-foreground">
                      Secret ref {health.secretReference.configured ? "configured" : "not configured"}
                      {health.secretReference.available ? " · available" : " · unavailable"}
                    </span>) : null}
                </div>
                {health.checks && health.checks.length > 0 ? (<div className="text-xs text-muted-foreground" style={{ marginTop: 6 }}>
                    Checks: {health.checks.map((check) => `${check.name ?? "check"} ${check.status ?? "?"}`).join(" · ")}
                  </div>) : null}
                <BlockerList title="Store health blockers" blocks={health.blockers ?? []}/>
              </div>) : null}
          </Card>);
        })}
    </div>);
}
function CategoriesPanel({ categories, versionsByCategory, busy, canManage, onShowVersions, onPublish, }: {
    categories: CategoryView[];
    versionsByCategory: Record<string, CategoryView[]>;
    busy: string | null;
    canManage: boolean;
    onShowVersions: (category: CategoryView) => void;
    onPublish: () => void;
}) {
    if (categories.length === 0) {
        return (<EmptyState icon={<Icon name="Layers" size={28}/>} title="No memory categories" description="Publish a category version to get started." actions={<>{canManage ? (<Button type="button" onClick={onPublish}>
              <Icon name="Plus" size={15}/> Publish category
            </Button>) : undefined}</>}/>);
    }
    return (<div className="flex flex-col gap-4">
      {categories.map((category) => {
            const latestVersion = versionOfCategory(category);
            const versions = versionsByCategory[category.categoryId];
            const busyVersions = busy === `versions:${category.categoryId}`;
            return (<Card key={`${category.categoryId}-${latestVersion}`} className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-base font-semibold leading-tight">
                  <span className="font-mono text-xs">{category.categoryId}</span>{" "}
                  <StatusPill status={"accent"} tone={"accent"} label={<>v{latestVersion}</>}/>
                </div>
                <div className="text-xs text-muted-foreground">
                  Immutable · subjects {category.subjects?.join(", ") || "—"} · retention {category.retentionDays ?? "—"} days ·
                  recall {category.recall?.maxEntries ?? "—"} / {category.recall?.maxTokens ?? "—"} tokens
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={statusTone(category.status)} tone={statusTone(category.status)} label={category.status ?? "published"}/>
                <span className="text-xs text-muted-foreground font-mono text-xs" title={category.digest}>
                  digest {shortDigest(category.digest)}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => onShowVersions(category)} disabled={busyVersions}>
                  <Icon name="History" size={14}/> {versions ? "Hide versions" : "Versions"}
                </Button>
              </div>
            </div>
            {versions ? (<div style={{ marginTop: 12 }}>
                <div className="text-sm font-medium">Published versions (read-only)</div>
                <div className="flex flex-col gap-4" style={{ gap: 8, marginTop: 6 }}>
                  {versions.map((version) => (<div key={version.version} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 p-3" style={{ alignItems: "center" }}>
                      <div>
                        <strong className="font-mono text-xs">v{version.version}</strong>{" "}
                        <span className="text-xs text-muted-foreground">
                          {version.subjects?.join(", ") || "—"} · {formatTime(version.createdAt)}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground font-mono text-xs">{shortDigest(version.digest)}</span>
                    </div>))}
                </div>
              </div>) : null}
          </Card>);
        })}
    </div>);
}
function BindingsPanel({ bindings, storeById, agentsUsingBinding, canManage, onNew, }: {
    bindings: BindingView[];
    storeById: Map<string, StoreView>;
    agentsUsingBinding: (bindingId: string) => Array<{
        id: string;
        name: string;
    }>;
    canManage: boolean;
    onNew: () => void;
}) {
    if (bindings.length === 0) {
        return (<EmptyState icon={<Icon name="KeyRound" size={28}/>} title="No memory bindings" description="Connect a category to a store." actions={<>{canManage ? (<Button type="button" onClick={onNew}>
              <Icon name="Plus" size={15}/> New binding
            </Button>) : undefined}</>}/>);
    }
    return (<div className="flex flex-col gap-4">
      {bindings.map((binding) => {
            const store = storeById.get(binding.storeId);
            const agents = agentsUsingBinding(binding.id);
            return (<Card key={binding.id} className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-base font-semibold leading-tight">{binding.name}</div>
                <div className="text-xs text-muted-foreground">
                  <span className="font-mono text-xs">{binding.id}</span> · revision {binding.revision ?? 1} · store{" "}
                  {store?.name ?? binding.storeId}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={statusTone(binding.status)} tone={statusTone(binding.status)} label={binding.status ?? "active"}/>
                <StatusPill status={"neutral"} tone={"neutral"} label={<>{binding.allowedModes?.join(", ") || "no modes"} · default {binding.defaultMode ?? "—"}</>}/>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 12 }}>
              <div>
                <div className="text-sm font-medium">Dependencies</div>
                <div className="text-xs text-muted-foreground">
                  Store: {store ? `${store.name} (${store.kind})` : binding.storeId}
                </div>
                <div className="text-xs text-muted-foreground">
                  Categories:{" "}
                  {(binding.categories ?? []).map((ref) => `${ref.categoryId}@v${ref.version}`).join(", ") || "—"}
                </div>
              </div>
              <div>
                <div className="text-sm font-medium">Failure policy</div>
                <div className="text-xs text-muted-foreground">
                  {binding.outage === "omit" ? "Omit optional memory on outage" : "Fail closed on outage"}
                </div>
                <div className="text-xs text-muted-foreground">
                  Required: {binding.required !== false ? "yes" : "no"} · remote query text{" "}
                  {binding.allowRemoteQueryText ? "allowed" : "denied"}
                </div>
              </div>
              <div>
                <div className="text-sm font-medium">Agent assignments</div>
                <div className="text-xs text-muted-foreground">
                  {agents.length === 0
                    ? "No agents use this binding yet."
                    : `${agents.length} agent(s): ${agents.map((agent) => agent.name).join(", ")}`}
                </div>
                {binding.limits ? (<div className="text-xs text-muted-foreground" style={{ marginTop: 4 }}>
                    Limits: {Object.entries(binding.limits).map(([key, value]) => `${key}=${String(value)}`).join(", ")}
                  </div>) : null}
              </div>
            </div>
          </Card>);
        })}
    </div>);
}
