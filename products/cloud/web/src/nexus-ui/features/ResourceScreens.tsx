import { useEffect, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from "@kasitek-labs/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@kasitek-labs/ui/dropdown-menu";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import { Progress } from "@kasitek-labs/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@kasitek-labs/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, } from "@kasitek-labs/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../context";
import { apiUrl, apiV1, apiV1Binary, apiV1Blob, errorMessage } from "../api";
import { MarkdownContent } from "./MarkdownContent";
const fixtureCollections = [
    {
        id: "kb_growth_playbooks",
        name: "Growth playbooks",
        docs: 12,
        size: "84 pages",
        status: "Ready" as const,
        updated: "Today, 09:20",
        usedBy: ["Campaign Strategist", "Content Writer", "Proposal Drafter"],
    },
    {
        id: "kb_brand_voice",
        name: "Brand voice",
        docs: 4,
        size: "18 pages",
        status: "Ready" as const,
        updated: "15 Dec, 14:10",
        usedBy: ["Campaign Strategist", "Content Writer"],
    },
    {
        id: "kb_support_macros",
        name: "Support macros",
        docs: 26,
        size: "64 pages",
        status: "Ready" as const,
        updated: "Today, 08:05",
        usedBy: ["Support Triage"],
    },
    {
        id: "kb_appointment_policy",
        name: "Appointment policy",
        docs: 6,
        size: "22 pages",
        status: "Indexing" as const,
        updated: "Just now",
        usedBy: ["Appointment Recovery"],
    },
];
function formatFileSize(bytes: number): string {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
const EXTENSION_MIME_TYPES: Record<string, string> = {
    md: "text/markdown",
    markdown: "text/markdown",
    txt: "text/plain",
    log: "text/plain",
    yaml: "text/plain",
    yml: "text/plain",
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    html: "text/html",
    htm: "text/html",
    csv: "text/csv",
    json: "application/json",
    xml: "application/xml",
    eml: "message/rfc822",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    tif: "image/tiff",
    tiff: "image/tiff",
};
function inferKnowledgeMimeType(filename: string, browserType?: string): string {
    if (browserType && browserType !== "application/octet-stream") {
        return browserType;
    }
    const ext = filename.toLowerCase().split(".").pop() ?? "";
    return EXTENSION_MIME_TYPES[ext] ?? "application/octet-stream";
}
const TEXT_EDITABLE_EXTENSIONS = new Set([
    "md",
    "markdown",
    "txt",
    "log",
    "json",
    "csv",
    "html",
    "htm",
    "xml",
    "yaml",
    "yml",
    "eml",
]);
function isMarkdownDocument(filename: string, mimeType: string): boolean {
    const ext = filename.toLowerCase().split(".").pop() ?? "";
    const mime = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
    return ext === "md" || ext === "markdown" || mime === "text/markdown" || mime === "text/x-markdown";
}
function isTextEditableDocument(filename: string, mimeType: string): boolean {
    const ext = filename.toLowerCase().split(".").pop() ?? "";
    const mime = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
    return (TEXT_EDITABLE_EXTENSIONS.has(ext) ||
        mime.startsWith("text/") ||
        mime === "application/json" ||
        mime === "application/xml" ||
        mime === "message/rfc822");
}
function isPdfDocument(filename: string, mimeType: string): boolean {
    const ext = filename.toLowerCase().split(".").pop() ?? "";
    const mime = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
    return ext === "pdf" || mime === "application/pdf";
}
function isImageDocument(filename: string, mimeType: string): boolean {
    const mime = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
    return mime.startsWith("image/");
}
export function KnowledgeScreen() {
    const { fixtureMode, navigate, runtimeMode, knowledgeBases, permissions, refresh, pushToast } = useAgentsUi();
    const [createOpen, setCreateOpen] = useState(false);
    const [newName, setNewName] = useState("");
    const [newDescription, setNewDescription] = useState("");
    const [createError, setCreateError] = useState("");
    const [creating, setCreating] = useState(false);
    const [editKbTarget, setEditKbTarget] = useState<{
        id: string;
        name: string;
        description?: string;
    } | null>(null);
    const [editKbName, setEditKbName] = useState("");
    const [editKbDescription, setEditKbDescription] = useState("");
    const [editKbError, setEditKbError] = useState("");
    const [editKbBusy, setEditKbBusy] = useState(false);
    const [deleteKbTarget, setDeleteKbTarget] = useState<{
        id: string;
        name: string;
        documents: number;
    } | null>(null);
    const [deleteKbError, setDeleteKbError] = useState<string | null>(null);
    const [deleteKbBusy, setDeleteKbBusy] = useState(false);
    const [uploadOpen, setUploadOpen] = useState(false);
    const [targetKb, setTargetKb] = useState("");
    const [docTitle, setDocTitle] = useState("");
    const [docText, setDocText] = useState("");
    const [uploadError, setUploadError] = useState("");
    const [uploading, setUploading] = useState(false);
    const [uploadStatus, setUploadStatus] = useState("");
    const [uploadMode, setUploadMode] = useState<"text" | "file">("file");
    const [uploadFiles, setUploadFiles] = useState<File[]>([]);
    const [selectedKb, setSelectedKb] = useState<string | null>(null);
    const [documents, setDocuments] = useState<Array<Record<string, unknown>>>([]);
    const [documentsLoading, setDocumentsLoading] = useState(false);
    const [documentsError, setDocumentsError] = useState<string | null>(null);
    const [docActionError, setDocActionError] = useState<string | null>(null);
    const [deleteDocTarget, setDeleteDocTarget] = useState<Record<string, unknown> | null>(null);
    const [docActionBusy, setDocActionBusy] = useState(false);
    const [aclTarget, setAclTarget] = useState<Record<string, unknown> | null>(null);
    const [aclText, setAclText] = useState("{}");
    const [aclError, setAclError] = useState<string | null>(null);
    const [aclBusy, setAclBusy] = useState(false);
    const [retentionTarget, setRetentionTarget] = useState<Record<string, unknown> | null>(null);
    const [retentionDate, setRetentionDate] = useState("");
    const [retentionError, setRetentionError] = useState<string | null>(null);
    const [retentionBusy, setRetentionBusy] = useState(false);
    const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
    const [chunksTarget, setChunksTarget] = useState<{
        name: string;
        payload: unknown;
    } | null>(null);
    const [chunksError, setChunksError] = useState<string | null>(null);
    const [viewerDoc, setViewerDoc] = useState<Record<string, unknown> | null>(null);
    const [viewerLoading, setViewerLoading] = useState(false);
    const [viewerError, setViewerError] = useState<string | null>(null);
    const [viewerMode, setViewerMode] = useState<"preview" | "edit">("preview");
    const [viewerKind, setViewerKind] = useState<"markdown" | "text" | "pdf" | "image" | "binary">("text");
    const [viewerOriginal, setViewerOriginal] = useState("");
    const [viewerDraft, setViewerDraft] = useState("");
    const [viewerMimeType, setViewerMimeType] = useState("application/octet-stream");
    const [viewerObjectUrl, setViewerObjectUrl] = useState<string | null>(null);
    const [viewerSaving, setViewerSaving] = useState(false);
    const [viewerSaveStatus, setViewerSaveStatus] = useState("");
    const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
    useEffect(() => {
        return () => {
            if (viewerObjectUrl)
                URL.revokeObjectURL(viewerObjectUrl);
        };
    }, [viewerObjectUrl]);
    const [jobsOpen, setJobsOpen] = useState(false);
    const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
    const [jobsError, setJobsError] = useState<string | null>(null);
    const [jobsLoading, setJobsLoading] = useState(false);
    const [jobsBusy, setJobsBusy] = useState<string | null>(null);
    const canManage = runtimeMode === "fixture" ? true : permissions.author;
    const loadDocuments = async (kbId: string) => {
        setSelectedKb(kbId);
        setDocumentsLoading(true);
        setDocumentsError(null);
        setDocActionError(null);
        try {
            const payload = await apiV1<{
                documents?: Array<Record<string, unknown>>;
            }>("GET", `/v1/knowledge-bases/${encodeURIComponent(kbId)}/documents?limit=50&includeExpired=true`);
            setDocuments(payload.documents ?? []);
        }
        catch (error) {
            setDocumentsError(errorMessage(error));
            setDocuments([]);
        }
        finally {
            setDocumentsLoading(false);
        }
    };
    const reindexDocument = async (documentId: string) => {
        if (!selectedKb || docActionBusy)
            return;
        setDocActionBusy(true);
        setDocActionError(null);
        try {
            await apiV1("POST", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(documentId)}/reindex`, {});
            pushToast("Reindex requested. Ingestion progress updates on refresh.");
            await loadDocuments(selectedKb);
            await refresh();
        }
        catch (error) {
            setDocActionError(errorMessage(error));
        }
        finally {
            setDocActionBusy(false);
        }
    };
    const deleteDocument = async () => {
        if (!selectedKb || !deleteDocTarget || docActionBusy)
            return;
        const documentId = String(deleteDocTarget.id ?? "");
        setDocActionBusy(true);
        setDocActionError(null);
        try {
            await apiV1("DELETE", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(documentId)}`);
            setDeleteDocTarget(null);
            await loadDocuments(selectedKb);
            await refresh();
            pushToast("Document deleted from the collection.");
        }
        catch (error) {
            const message = errorMessage(error);
            setDocActionError(message);
            throw new Error(message);
        }
        finally {
            setDocActionBusy(false);
        }
    };
    const openUpload = (kbId?: string) => {
        setTargetKb(kbId ?? knowledgeBases[0]?.id ?? "");
        setDocTitle("");
        setDocText("");
        setUploadError("");
        setUploadStatus("");
        setUploadMode("file");
        setUploadFiles([]);
        setUploadOpen(true);
    };
    const createCollection = async () => {
        if (creating)
            return;
        const name = newName.trim();
        if (!name) {
            setCreateError("Enter a collection name.");
            return;
        }
        const description = newDescription.trim();
        setCreating(true);
        setCreateError("");
        try {
            await apiV1("POST", "/v1/knowledge-bases", description ? { name, description } : { name });
            await refresh();
            setCreateOpen(false);
            setNewName("");
            setNewDescription("");
            pushToast(`Collection “${name}” created.`);
        }
        catch (error) {
            setCreateError(errorMessage(error));
        }
        finally {
            setCreating(false);
        }
    };
    const toggleCollection = (kbId: string) => {
        if (selectedKb === kbId) {
            setSelectedKb(null);
            return;
        }
        void loadDocuments(kbId);
    };
    const openEditCollection = (collection: {
        id: string;
        name: string;
        description?: string;
    }) => {
        setEditKbTarget(collection);
        setEditKbName(collection.name);
        setEditKbDescription(collection.description ?? "");
        setEditKbError("");
    };
    const saveCollectionEdit = async () => {
        if (!editKbTarget || editKbBusy)
            return;
        const name = editKbName.trim();
        if (!name) {
            setEditKbError("Enter a collection name.");
            return;
        }
        setEditKbBusy(true);
        setEditKbError("");
        try {
            await apiV1("PATCH", `/v1/knowledge-bases/${encodeURIComponent(editKbTarget.id)}`, {
                name,
                description: editKbDescription.trim(),
            });
            await refresh();
            setEditKbTarget(null);
            pushToast(`Collection “${name}” updated.`);
        }
        catch (error) {
            setEditKbError(errorMessage(error));
        }
        finally {
            setEditKbBusy(false);
        }
    };
    const deleteCollection = async () => {
        if (!deleteKbTarget || deleteKbBusy)
            return;
        setDeleteKbBusy(true);
        setDeleteKbError(null);
        try {
            await apiV1("DELETE", `/v1/knowledge-bases/${encodeURIComponent(deleteKbTarget.id)}`);
            const deletedId = deleteKbTarget.id;
            const deletedName = deleteKbTarget.name;
            if (selectedKb === deletedId) {
                setSelectedKb(null);
                setDocuments([]);
            }
            setDeleteKbTarget(null);
            await refresh();
            pushToast(`Collection “${deletedName}” deleted.`);
        }
        catch (error) {
            const message = errorMessage(error);
            setDeleteKbError(message);
            throw new Error(message);
        }
        finally {
            setDeleteKbBusy(false);
        }
    };
    const uploadDocument = async () => {
        if (uploading)
            return;
        if (!targetKb) {
            setUploadError("Choose a collection first.");
            return;
        }
        type UploadQueueItem = {
            filename: string;
            mimeType: string;
            file?: File;
            bytes?: Uint8Array;
        };
        let queue: UploadQueueItem[];
        if (uploadMode === "file") {
            if (uploadFiles.length === 0) {
                setUploadError("Choose one or more files to upload.");
                return;
            }
            queue = uploadFiles.map((file) => ({
                filename: file.name,
                mimeType: inferKnowledgeMimeType(file.name, file.type),
                file,
            }));
        }
        else {
            const text = docText.trim();
            if (!text) {
                setUploadError("Paste some text to add to the collection.");
                return;
            }
            queue = [{
                filename: `${(docTitle.trim() || "note").replace(/[^A-Za-z0-9._-]+/g, "-")}.txt`,
                mimeType: "text/plain",
                bytes: new TextEncoder().encode(text),
            }];
        }
        const partSize = 512 * 1024;
        setUploading(true);
        setUploadError("");
        setUploadStatus(queue.length > 1 ? `Preparing ${queue.length} uploads…` : "Creating upload session…");
        const failed: Array<{
            filename: string;
            reason: string;
            file?: File;
        }> = [];
        const jobIds: Array<{
            filename: string;
            jobId: string;
            file?: File;
        }> = [];
        try {
            let uploadsCompleted = 0;
            for (let index = 0; index < queue.length; index += 1) {
                const item = queue[index]!;
                const label = queue.length > 1 ? `${item.filename} (${index + 1}/${queue.length})` : item.filename;
                try {
                    const bytes = item.bytes ?? new Uint8Array(await item.file!.arrayBuffer());
                    const partsTotal = Math.max(1, Math.ceil(bytes.length / partSize));
                    setUploadStatus(queue.length > 1 ? `Uploading ${label}…` : "Creating upload session…");
                    const sessionResponse = await apiV1<{
                        uploadSession?: {
                            id?: string;
                        };
                        id?: string;
                    }>("POST", `/v1/knowledge-bases/${encodeURIComponent(targetKb)}/upload-sessions`, {
                        filename: item.filename,
                        mimeType: item.mimeType,
                        sizeBytes: bytes.length,
                        partsTotal,
                    });
                    const sessionId = sessionResponse.uploadSession?.id ?? sessionResponse.id;
                    if (!sessionId)
                        throw new Error("Upload session was not created.");
                    for (let partNumber = 1; partNumber <= partsTotal; partNumber += 1) {
                        const startOffset = (partNumber - 1) * partSize;
                        const endOffset = Math.min(bytes.length, startOffset + partSize);
                        const partSuffix = partsTotal > 1 ? ` (${partNumber}/${partsTotal})` : "";
                        setUploadStatus(`Uploading ${label}${partSuffix}…`);
                        await apiV1Binary("PUT", `/v1/knowledge-bases/${encodeURIComponent(targetKb)}/upload-sessions/${encodeURIComponent(sessionId)}?part=${partNumber}`, new Blob([bytes.slice(startOffset, endOffset)], { type: "application/octet-stream" }), "application/octet-stream");
                    }
                    setUploadStatus(queue.length > 1 ? `Completing ${label}…` : "Completing upload…");
                    const completed = await apiV1<{
                        job?: {
                            id?: string;
                        };
                    }>("POST", `/v1/knowledge-bases/${encodeURIComponent(targetKb)}/upload-sessions/${encodeURIComponent(sessionId)}/complete`, {});
                    uploadsCompleted += 1;
                    if (completed.job?.id) {
                        jobIds.push({ filename: item.filename, jobId: completed.job.id, file: item.file });
                    }
                }
                catch (error) {
                    failed.push({ filename: item.filename, reason: errorMessage(error), file: item.file });
                }
            }
            let allFinished = jobIds.length === 0;
            if (jobIds.length > 0) {
                setUploadStatus(jobIds.length > 1 ? `Indexing ${jobIds.length} documents…` : "Indexing document…");
                const unresolved = new Map(jobIds.map((entry) => [entry.jobId, entry]));
                for (let attempt = 0; attempt < 20 && unresolved.size > 0; attempt += 1) {
                    const jobs = await apiV1<{
                        jobs?: Array<Record<string, unknown>>;
                    }>("GET", `/v1/knowledge-bases/${encodeURIComponent(targetKb)}/jobs?limit=50`);
                    for (const job of jobs.jobs ?? []) {
                        const jobId = String(job.id ?? "");
                        const entry = unresolved.get(jobId);
                        if (!entry)
                            continue;
                        const status = String(job.status ?? "");
                        if (["done", "failed", "dead", "cancelled"].includes(status)) {
                            unresolved.delete(jobId);
                            if (status !== "done") {
                                failed.push({
                                    filename: entry.filename,
                                    reason: `Ingestion ${status}: ${String(job.error ?? "unknown error")}`,
                                    file: entry.file,
                                });
                            }
                        }
                    }
                    if (unresolved.size > 0) {
                        await new Promise((resolve) => window.setTimeout(resolve, 400));
                    }
                }
                allFinished = unresolved.size === 0;
            }
            if (uploadsCompleted > 0) {
                await refresh();
                await loadDocuments(targetKb);
            }
            if (failed.length > 0) {
                if (uploadMode === "file") {
                    setUploadFiles(failed.map((entry) => entry.file).filter((file): file is File => Boolean(file)));
                }
                const succeededCount = queue.length - failed.length;
                if (succeededCount > 0) {
                    pushToast(`${succeededCount} ${succeededCount === 1 ? "document" : "documents"} added; ${failed.length} failed.`);
                }
                setUploadError(failed.map((entry) => `${entry.filename}: ${entry.reason}`).join("; "));
                setUploadStatus("");
                return;
            }
            setUploadOpen(false);
            setDocText("");
            setDocTitle("");
            setUploadFiles([]);
            setUploadStatus("");
            pushToast(queue.length > 1
                ? (allFinished
                    ? `${queue.length} documents indexed and ready to attach.`
                    : `${queue.length} uploads accepted. Indexing continues on the server.`)
                : (allFinished
                    ? "Document indexed and ready to attach."
                    : "Upload accepted. Indexing continues on the server."));
        }
        catch (error) {
            setUploadError(errorMessage(error));
            setUploadStatus("");
        }
        finally {
            setUploading(false);
        }
    };
    const saveDocumentAcl = async () => {
        if (!selectedKb || !aclTarget || aclBusy)
            return;
        const documentId = String(aclTarget.id ?? "");
        let parsed: unknown;
        try {
            parsed = JSON.parse(aclText || "{}");
        }
        catch {
            setAclError("ACL must be valid JSON.");
            return;
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            setAclError("ACL must be a JSON object.");
            return;
        }
        setAclBusy(true);
        setAclError(null);
        try {
            await apiV1("PATCH", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(documentId)}/acl`, { acl: parsed });
            setAclTarget(null);
            await loadDocuments(selectedKb);
            pushToast("Document ACL saved. Retrieval and download honor the new access list.");
        }
        catch (error) {
            setAclError(errorMessage(error));
        }
        finally {
            setAclBusy(false);
        }
    };
    const saveDocumentRetention = async (expiresAt: string | null) => {
        if (!selectedKb || !retentionTarget || retentionBusy)
            return;
        const documentId = String(retentionTarget.id ?? "");
        setRetentionBusy(true);
        setRetentionError(null);
        try {
            await apiV1("PATCH", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(documentId)}/retention`, { expiresAt });
            setRetentionTarget(null);
            await loadDocuments(selectedKb);
            await refresh();
            pushToast(expiresAt ? "Document retention expiry saved." : "Document retention expiry cleared.");
        }
        catch (error) {
            setRetentionError(errorMessage(error));
        }
        finally {
            setRetentionBusy(false);
        }
    };
    const downloadDocument = async (documentId: string) => {
        if (!selectedKb)
            return;
        setDownloadStatus("Checking access…");
        try {
            const access = await apiV1<{
                accessible?: boolean;
                grant?: string;
                reason?: string;
            }>("GET", `/v1/knowledge/citations/access?documentId=${encodeURIComponent(documentId)}`);
            if (!access.accessible) {
                setDownloadStatus(access.reason === "expired"
                    ? "This document has expired and can no longer be downloaded."
                    : "You do not have access to download this document.");
                return;
            }
            const url = `${apiUrl(`/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(documentId)}/download`)}?grant=${encodeURIComponent(access.grant ?? "")}`;
            setDownloadStatus("Opening download…");
            const anchor = window.document.createElement("a");
            anchor.href = url;
            anchor.download = "";
            anchor.rel = "noopener";
            anchor.target = "_blank";
            window.document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
        }
        catch (error) {
            setDownloadStatus(errorMessage(error));
        }
    };
    const openChunks = async (document: Record<string, unknown>) => {
        if (!selectedKb)
            return;
        const id = String(document.id ?? "");
        setChunksTarget({ name: String(document.filename ?? document.title ?? id), payload: null });
        setChunksError(null);
        try {
            const payload = await apiV1<unknown>("GET", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(id)}/chunks?limit=50`);
            setChunksTarget({ name: String(document.filename ?? document.title ?? id), payload });
        }
        catch (error) {
            setChunksError(errorMessage(error));
        }
    };
    const closeDocumentViewer = () => {
        if (viewerSaving)
            return;
        setViewerDoc(null);
        setViewerLoading(false);
        setViewerError(null);
        setViewerSaveStatus("");
        setViewerMode("preview");
        setViewerOriginal("");
        setViewerDraft("");
        setViewerObjectUrl(null);
    };
    const openDocumentViewer = async (document: Record<string, unknown>) => {
        if (!selectedKb)
            return;
        const id = String(document.id ?? "");
        const filename = String(document.filename ?? document.title ?? document.name ?? id);
        setViewerDoc(document);
        setViewerLoading(true);
        setViewerError(null);
        setViewerSaveStatus("");
        setViewerMode("preview");
        setViewerOriginal("");
        setViewerDraft("");
        setViewerObjectUrl(null);
        try {
            const access = await apiV1<{
                accessible?: boolean;
                grant?: string;
                reason?: string;
            }>("GET", `/v1/knowledge/citations/access?documentId=${encodeURIComponent(id)}`);
            if (!access.accessible) {
                setViewerError(access.reason === "expired"
                    ? "This document has expired and can no longer be viewed."
                    : "You do not have access to view this document.");
                return;
            }
            const grantQuery = access.grant ? `?grant=${encodeURIComponent(access.grant)}` : "";
            const { blob, contentType } = await apiV1Blob(`/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/documents/${encodeURIComponent(id)}/download${grantQuery}`);
            const declaredMime = typeof document.mime_type === "string" && document.mime_type
                ? document.mime_type
                : typeof document.mimeType === "string" && document.mimeType
                    ? document.mimeType
                    : contentType.split(";")[0]?.trim() || "application/octet-stream";
            const mimeType = inferKnowledgeMimeType(filename, declaredMime);
            setViewerMimeType(mimeType);
            if (isTextEditableDocument(filename, mimeType)) {
                const text = await blob.text();
                setViewerKind(isMarkdownDocument(filename, mimeType) ? "markdown" : "text");
                setViewerOriginal(text);
                setViewerDraft(text);
            }
            else if (isPdfDocument(filename, mimeType)) {
                setViewerKind("pdf");
                setViewerObjectUrl(URL.createObjectURL(blob));
            }
            else if (isImageDocument(filename, mimeType)) {
                setViewerKind("image");
                setViewerObjectUrl(URL.createObjectURL(blob));
            }
            else {
                setViewerKind("binary");
            }
        }
        catch (error) {
            setViewerError(errorMessage(error));
        }
        finally {
            setViewerLoading(false);
        }
    };
    const uploadDocumentVersion = async (documentId: string, filename: string, mimeType: string, bytes: Uint8Array): Promise<boolean> => {
        if (!selectedKb)
            throw new Error("No collection selected.");
        const partSize = 512 * 1024;
        const partsTotal = Math.max(1, Math.ceil(bytes.length / partSize));
        setViewerSaveStatus("Creating new version…");
        const sessionResponse = await apiV1<{
            uploadSession?: {
                id?: string;
            };
            id?: string;
        }>("POST", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/upload-sessions`, {
            documentId,
            filename,
            mimeType,
            sizeBytes: bytes.length,
            partsTotal,
        });
        const sessionId = sessionResponse.uploadSession?.id ?? sessionResponse.id;
        if (!sessionId)
            throw new Error("Upload session was not created.");
        for (let partNumber = 1; partNumber <= partsTotal; partNumber += 1) {
            const startOffset = (partNumber - 1) * partSize;
            const endOffset = Math.min(bytes.length, startOffset + partSize);
            setViewerSaveStatus(partsTotal > 1 ? `Uploading version (${partNumber}/${partsTotal})…` : "Uploading version…");
            await apiV1Binary("PUT", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/upload-sessions/${encodeURIComponent(sessionId)}?part=${partNumber}`, new Blob([bytes.slice(startOffset, endOffset)], { type: "application/octet-stream" }), "application/octet-stream");
        }
        setViewerSaveStatus("Saving…");
        const completed = await apiV1<{
            document?: Record<string, unknown>;
            job?: {
                id?: string;
            };
        }>("POST", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/upload-sessions/${encodeURIComponent(sessionId)}/complete`, {});
        if (completed.document) {
            setViewerDoc(completed.document);
        }
        let finished = false;
        setViewerSaveStatus("Saving…");
        for (let attempt = 0; attempt < 20; attempt += 1) {
            const jobs = await apiV1<{
                jobs?: Array<Record<string, unknown>>;
            }>("GET", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/jobs?limit=25`);
            const done = (jobs.jobs ?? []).find((job) => (!completed.job?.id || job.id === completed.job.id) &&
                ["done", "failed", "dead", "cancelled"].includes(String(job.status)));
            if (done) {
                finished = true;
                if (String(done.status) !== "done") {
                    throw new Error(`Ingestion ${String(done.status)}: ${String(done.error ?? "unknown error")}`);
                }
                break;
            }
            await new Promise((resolve) => window.setTimeout(resolve, 400));
        }
        await loadDocuments(selectedKb);
        await refresh();
        return finished;
    };
    const saveViewerEdits = async () => {
        if (!viewerDoc || viewerSaving || viewerDraft === viewerOriginal)
            return;
        const id = String(viewerDoc.id ?? "");
        const filename = String(viewerDoc.filename ?? viewerDoc.title ?? viewerDoc.name ?? id);
        const bytes = new TextEncoder().encode(viewerDraft);
        if (bytes.length === 0) {
            setViewerError("Document content cannot be empty.");
            return;
        }
        setViewerSaving(true);
        setViewerError(null);
        try {
            await uploadDocumentVersion(id, filename, viewerMimeType, bytes);
            setViewerOriginal(viewerDraft);
            setViewerMode("preview");
            setViewerSaveStatus("");
            pushToast("Document saved.");
        }
        catch (error) {
            setViewerError(errorMessage(error));
            setViewerSaveStatus("");
        }
        finally {
            setViewerSaving(false);
        }
    };
    const replaceViewerFile = async (file: File) => {
        if (!viewerDoc || viewerSaving)
            return;
        const id = String(viewerDoc.id ?? "");
        setViewerSaving(true);
        setViewerError(null);
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const mimeType = inferKnowledgeMimeType(file.name, file.type);
            await uploadDocumentVersion(id, file.name, mimeType, bytes);
            setViewerSaveStatus("");
            pushToast("Document replaced.");
            await openDocumentViewer({ ...viewerDoc, filename: file.name, mime_type: mimeType });
        }
        catch (error) {
            setViewerError(errorMessage(error));
            setViewerSaveStatus("");
        }
        finally {
            setViewerSaving(false);
        }
    };
    const loadJobs = async () => {
        if (!selectedKb)
            return;
        setJobsLoading(true);
        setJobsError(null);
        try {
            const payload = await apiV1<{
                jobs?: Array<Record<string, unknown>>;
            }>("GET", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/jobs?limit=25`);
            setJobs(payload.jobs ?? []);
        }
        catch (error) {
            setJobsError(errorMessage(error));
        }
        finally {
            setJobsLoading(false);
        }
    };
    const openJobs = () => {
        setJobsOpen(true);
        void loadJobs();
    };
    const cancelJob = async (jobId: string) => {
        if (!selectedKb || jobsBusy)
            return;
        setJobsBusy(jobId);
        setJobsError(null);
        try {
            await apiV1("POST", `/v1/knowledge-bases/${encodeURIComponent(selectedKb)}/jobs/${encodeURIComponent(jobId)}/cancel`, {});
            pushToast("Ingestion job cancelled.");
            await loadJobs();
            await refresh();
        }
        catch (error) {
            setJobsError(errorMessage(error));
        }
        finally {
            setJobsBusy(null);
        }
    };
    if (runtimeMode === "live") {
        return (<>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Knowledge</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button type="button" variant="outline" disabled={!canManage} title={!canManage ? "Author access is required to create collections" : undefined} onClick={() => {
                setNewName("");
                setNewDescription("");
                setCreateError("");
                setCreateOpen(true);
            }}>
              New collection
            </Button>
            <Button type="button" disabled={!canManage || knowledgeBases.length === 0} title={!canManage ? "Author access is required to upload documents" : undefined} onClick={() => openUpload()}>
              Add document
            </Button>
          </PageHeaderActions>
        </PageHeader>
        {knowledgeBases.length === 0 ? (<EmptyState icon={<Icon name="BookOpen" size={20}/>} title="No knowledge collections" description="Create a collection to get started." actions={<>{<Button type="button" onClick={() => setCreateOpen(true)} disabled={!canManage}>
                New collection
              </Button>}</>}/>) : (<div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Collection</TableHead>
                  <TableHead>Documents</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last updated</TableHead>
                  <TableHead aria-label="Actions"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {knowledgeBases.map((collection) => {
                    const isSelected = selectedKb === collection.id;
                    return (<TableRow key={collection.id} className={isSelected ? "cursor-pointer bg-muted/40" : "cursor-pointer"} onClick={() => toggleCollection(collection.id)}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
                          <Icon name={isSelected ? "ChevronDown" : "ChevronRight"} size={14}/>
                        </span>
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted" aria-hidden="true">
                          <Icon name="BookOpen" size={14}/>
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium">{collection.name}</div>
                          {collection.description ? (<div className="max-w-md truncate text-xs text-muted-foreground">{collection.description}</div>) : null}
                          <div className="font-mono text-xs text-muted-foreground">{collection.id}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{collection.documents} {collection.documents === 1 ? "document" : "documents"}</TableCell>
                    <TableCell>
                      <StatusPill status={collection.status === "Ready" ? "success" : "warning"} tone={collection.status === "Ready" ? "success" : "warning"} label={<>{collection.status === "Ready" ? <Icon name="CheckCircle2" size={11}/> : <Icon name="Clock3" size={11}/>}{collection.status}</>}/>
                    </TableCell>
                    <TableCell>{collection.updatedAt}</TableCell>
                    <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }} onClick={(event) => event.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => openUpload(collection.id)}>
                          Add
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" size="icon-sm" variant="ghost" className="kt-icon" aria-label={`Actions for ${collection.name}`}>
                              <Icon name="EllipsisVertical" size={14}/>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => void loadDocuments(collection.id)}>
                              View documents
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={!canManage} onSelect={() => openUpload(collection.id)}>
                              Add documents
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={!canManage} onSelect={() => openEditCollection(collection)}>
                              Edit collection
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" disabled={!canManage || Boolean(collection.isDefault)} onSelect={() => {
                                setDeleteKbError(null);
                                setDeleteKbTarget(collection);
                            }}>
                              Delete collection
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>);
                })}
              </TableBody>
            </Table>
          </div>)}

        {selectedKb ? (<Card className="p-4" style={{ marginTop: 16 }}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold leading-tight">
                  Documents in {knowledgeBases.find((item) => item.id === selectedKb)?.name ?? "collection"}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={openJobs}>
                  Jobs
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => void loadDocuments(selectedKb)}>
                  Refresh
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedKb(null)}>
                  Close
                </Button>
              </div>
            </div>
            {docActionError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{docActionError}</div></Notice>) : null}
            {downloadStatus ? (<p className="text-xs text-muted-foreground" role="status" style={{ marginBottom: 10 }}>{downloadStatus}</p>) : null}
            {documentsError ? (<Notice tone="warning" style={{ marginBottom: 12 }}><div>Documents could not be loaded: {documentsError}</div></Notice>) : documentsLoading ? (<Loading label="Loading documents…"/>) : documents.length === 0 ? (<div className="rounded-md border bg-muted/40 p-3"><p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No documents in this collection yet.</p></div>) : (<div>
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Document</TableHead><TableHead>Status</TableHead><TableHead>Chunks</TableHead><TableHead>Retention</TableHead><TableHead>Updated</TableHead><TableHead aria-label="Actions"/></TableRow>
                  </TableHeader>
                  <TableBody>
                    {documents.map((document) => {
                        const id = String(document.id ?? "");
                        const status = String(document.status ?? "unknown");
                        const chunkCount = document.chunk_count ?? document.chunkCount ?? document.chunks ?? (document.metadata && typeof document.metadata === "object" ? ((document.metadata as Record<string, unknown>).chunkCount ?? (document.metadata as Record<string, unknown>).chunks) : undefined);
                        const expiresAt = typeof document.expires_at === "string" ? document.expires_at : null;
                        const expired = Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now());
                        const acl = (document.acl ?? {}) as Record<string, unknown>;
                        const aclSummary = acl.public === true || Object.keys(acl).length === 0
                            ? "Public"
                            : [
                                Array.isArray(acl.principals) && acl.principals.length > 0
                                    ? `${acl.principals.length} principal(s)`
                                    : "",
                                Array.isArray(acl.grants) && acl.grants.length > 0
                                    ? `${acl.grants.length} grant(s)`
                                    : "",
                            ]
                                .filter(Boolean)
                                .join(" · ") || "Restricted";
                        return (<TableRow key={id} className={expired ? undefined : "cursor-pointer"} onClick={() => {
                                if (!expired)
                                    void openDocumentViewer(document);
                            }}>
                          <TableCell>
                            <div className="text-sm font-medium">{String(document.filename ?? document.title ?? document.name ?? id)}</div>
                            <div className="font-mono text-xs text-muted-foreground">{id.slice(0, 18)} · {aclSummary}</div>
                          </TableCell>
                          <TableCell>
                            <StatusPill status={status === "ready" || status === "indexed" ? "success" : status === "failed" || status === "error" || status === "quarantined" ? "danger" : "warning"} tone={status === "ready" || status === "indexed" ? "success" : status === "failed" || status === "error" || status === "quarantined" ? "danger" : "warning"} label={status}/>
                          </TableCell>
                          <TableCell>{status === "ready" || status === "indexed" ? String(chunkCount ?? 0) : "—"}</TableCell>
                          <TableCell>
                            {expired ? (<StatusPill status={"danger"} tone={"danger"} label={<>Expired</>}/>) : expiresAt ? (<span className="text-xs text-muted-foreground">{new Date(expiresAt).toLocaleDateString()}</span>) : (<span className="text-xs text-muted-foreground">No expiry</span>)}
                          </TableCell>
                          <TableCell>{(() => {
                              const rawUpdated = document.updatedAt ?? document.updated_at ?? document.createdAt ?? document.created_at;
                              if (typeof rawUpdated !== "string" && typeof rawUpdated !== "number")
                                  return "—";
                              const date = new Date(rawUpdated);
                              return Number.isNaN(date.getTime()) ? String(rawUpdated) : date.toLocaleString();
                          })()}</TableCell>
                          <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }} onClick={(event) => event.stopPropagation()}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button type="button" size="icon-sm" variant="ghost" className="kt-icon" aria-label={`More actions for ${String(document.filename ?? document.title ?? document.name ?? id)}`}>
                                  <Icon name="EllipsisVertical" size={14}/>
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem disabled={expired} onSelect={() => void openDocumentViewer(document)}>
                                  Open
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={expired} onSelect={() => void downloadDocument(id)}>
                                  Download
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void openChunks(document)}>
                                  View chunks
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canManage || docActionBusy} onSelect={() => void reindexDocument(id)}>
                                  Reindex
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canManage || docActionBusy} onSelect={() => {
                                    setRetentionTarget(document);
                                    setRetentionDate(expiresAt ? new Date(expiresAt).toISOString().slice(0, 10) : "");
                                    setRetentionError(null);
                                }}>
                                  Set expiry
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!canManage || docActionBusy} onSelect={() => {
                                    setAclTarget(document);
                                    setAclText(JSON.stringify(document.acl ?? {}, null, 2));
                                    setAclError(null);
                                }}>
                                  Access control (ACL)
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" disabled={!canManage || docActionBusy} onSelect={() => setDeleteDocTarget(document)}>
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>);
                    })}
                  </TableBody>
                </Table>
              </div>)}
          </Card>) : null}

        <Dialog open={createOpen} onOpenChange={next => {
                if (!next) {
                    (() => setCreateOpen(false))();
                }
            }}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{"New collection"}</DialogTitle><DialogDescription>{"Attach it to agents from Configure."}</DialogDescription></DialogHeader>
          {createError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{createError}</div></Notice>) : null}
          <Field label="Collection name">
            <Input aria-label="Collection name" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Renewal playbooks" autoFocus/>
          </Field>
          <Field label="Description (optional)">
            <Input aria-label="Description (optional)" value={newDescription} onChange={(event) => setNewDescription(event.target.value)} placeholder="e.g. FAQ and policy docs for customer support"/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void createCollection()} disabled={creating}>
                {creating ? "Creating…" : "Create collection"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={uploadOpen} onOpenChange={next => {
                if (!next) {
                    (() => setUploadOpen(false))();
                }
            }}><DialogContent><DialogHeader><DialogTitle>{"Add to knowledge"}</DialogTitle><DialogDescription>{"Indexed asynchronously."}</DialogDescription></DialogHeader>
          {uploadError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{uploadError}</div></Notice>) : null}
          {uploadStatus ? <p className="text-xs text-muted-foreground" role="status" style={{ marginBottom: 10 }}>{uploadStatus}</p> : null}
          <Field label="Collection">
            <Select value={targetKb} onValueChange={setTargetKb} disabled={uploading}>
              <SelectTrigger id="knowledge-upload-collection" aria-label="Collection">
                <SelectValue placeholder="Choose collection…"/>
              </SelectTrigger>
              <SelectContent>
                {knowledgeBases.map((collection) => (<SelectItem key={collection.id} value={collection.id}>{collection.name}</SelectItem>))}
              </SelectContent>
            </Select>
          </Field>
          <Tabs value={uploadMode} onValueChange={(value) => setUploadMode(value as "text" | "file")}>
            <TabsList aria-label="Upload source">
              <TabsTrigger value="file" disabled={uploading}>Upload files</TabsTrigger>
              <TabsTrigger value="text" disabled={uploading}>Paste text</TabsTrigger>
            </TabsList>
          </Tabs>
          {uploadMode === "text" ? (<>
              <Field label="Document title (optional)">
                <Input aria-label="Document title (optional)" value={docTitle} onChange={(event) => setDocTitle(event.target.value)} placeholder="e.g. Renewal policy" disabled={uploading}/>
              </Field>
              <Field label="Text">
                <Textarea aria-label="Text" value={docText} onChange={(event) => setDocText(event.target.value)} rows={8} disabled={uploading} placeholder="Paste the approved policy content…"/>
              </Field>
            </>) : (<>
              <Field label="Files" hint="Select one or more files. Supported types follow server config.">
                <Input type="file" multiple onChange={(event) => {
                    const incoming = Array.from(event.target.files ?? []);
                    if (incoming.length > 0) {
                        setUploadFiles((prev) => {
                            const seen = new Set(prev.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
                            const merged = [...prev];
                            for (const file of incoming) {
                                const key = `${file.name}:${file.size}:${file.lastModified}`;
                                if (!seen.has(key)) {
                                    seen.add(key);
                                    merged.push(file);
                                }
                            }
                            return merged;
                        });
                        if (uploadError)
                            setUploadError("");
                    }
                    event.target.value = "";
                }} disabled={uploading} aria-label="Knowledge files"/>
              </Field>
              {uploadFiles.length > 0 ? (<div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{uploadFiles.length} {uploadFiles.length === 1 ? "file" : "files"} selected</span>
                    {uploadFiles.length > 1 ? (<Button type="button" size="sm" variant="ghost" disabled={uploading} onClick={() => setUploadFiles([])}>
                        Clear all
                      </Button>) : null}
                  </div>
                  <div className="max-h-40 divide-y overflow-y-auto rounded-md border bg-muted/30">
                    {uploadFiles.map((file) => {
                        const fileKey = `${file.name}:${file.size}:${file.lastModified}`;
                        return (<div key={fileKey} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <div className="truncate font-medium">{file.name}</div>
                            <div className="text-muted-foreground">{formatFileSize(file.size)}</div>
                          </div>
                          <Button type="button" size="sm" variant="ghost" disabled={uploading} onClick={() => setUploadFiles((prev) => prev.filter((item) => `${item.name}:${item.size}:${item.lastModified}` !== fileKey))}>
                            Remove
                          </Button>
                        </div>);
                    })}
                  </div>
                </div>) : null}
            </>)}
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)} disabled={uploading}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void uploadDocument()} disabled={uploading || !targetKb || (uploadMode === "file" && uploadFiles.length === 0)}>
                {uploading ? "Adding…" : uploadMode === "file" && uploadFiles.length > 1 ? `Add ${uploadFiles.length} documents` : "Add document"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={aclTarget !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (!aclBusy)
                            setAclTarget(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Document access control (ACL)"}</DialogTitle><DialogDescription>{"Empty object or public: true allows workspace readers."}</DialogDescription></DialogHeader>
          {aclError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{aclError}</div></Notice>) : null}
          <Field label="ACL (JSON object)">
            <Textarea aria-label="ACL (JSON object)" style={{ minHeight: 200, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={aclText} onChange={(event) => setAclText(event.target.value)} spellCheck={false} disabled={aclBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setAclTarget(null)} disabled={aclBusy}>Cancel</Button>
              <Button type="button" onClick={() => void saveDocumentAcl()} disabled={aclBusy}>
                {aclBusy ? "Saving…" : "Save ACL"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={retentionTarget !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (!retentionBusy)
                            setRetentionTarget(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{"Document retention"}</DialogTitle><DialogDescription>{"Expired documents are hidden from retrieval."}</DialogDescription></DialogHeader>
          {retentionError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{retentionError}</div></Notice>) : null}
          <div className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 12 }}>
            <div className="text-sm font-medium">
              {String(retentionTarget?.filename ?? retentionTarget?.title ?? retentionTarget?.id ?? "Document")}
            </div>
            <div className="text-xs text-muted-foreground">
              {typeof retentionTarget?.expires_at === "string"
                ? `Current expiry: ${new Date(retentionTarget.expires_at).toLocaleDateString()}`
                : "No expiry currently set."}
            </div>
          </div>
          <Field label="Expires at end of day">
            <Input aria-label="Expires at end of day" type="date" value={retentionDate} onChange={(event) => {
                setRetentionDate(event.target.value);
                if (retentionError)
                    setRetentionError(null);
            }} disabled={retentionBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setRetentionTarget(null)} disabled={retentionBusy}>Cancel</Button>
              {typeof retentionTarget?.expires_at === "string" ? (<Button type="button" variant="ghost" onClick={() => void saveDocumentRetention(null)} disabled={retentionBusy}>
                  Clear expiry
                </Button>) : null}
              <Button type="button" disabled={retentionBusy || !retentionDate} onClick={() => {
                    if (!retentionDate) {
                        setRetentionError("Choose an expiry date first.");
                        return;
                    }
                    void saveDocumentRetention(new Date(`${retentionDate}T23:59:59`).toISOString());
                }}>
                {retentionBusy ? "Saving…" : "Set expiry"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={chunksTarget !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        setChunksTarget(null);
                        setChunksError(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{chunksTarget ? `Chunks · ${chunksTarget.name}` : "Document chunks"}</DialogTitle><DialogDescription>{"Indexed chunk text."}</DialogDescription></DialogHeader>
          {chunksError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{chunksError}</div></Notice>) : chunksTarget?.payload === null ? (<Loading label="Loading chunks…"/>) : (<CodeBlock code={JSON.stringify(chunksTarget?.payload ?? {}, null, 2)}/>)}
        <DialogFooter>{<Button type="button" variant="outline" onClick={() => setChunksTarget(null)}>Close</Button>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={jobsOpen} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (!jobsBusy)
                            setJobsOpen(false);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Ingestion jobs"}</DialogTitle><DialogDescription>{"Completed jobs cannot be cancelled."}</DialogDescription></DialogHeader>
          {jobsError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{jobsError}</div></Notice>) : null}
          {jobsLoading && jobs.length === 0 ? (<Loading label="Loading jobs…"/>) : jobs.length === 0 ? (<div className="rounded-md border bg-muted/40 p-3"><p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No knowledge jobs recorded for this collection.</p></div>) : (<div>
              <Table>
                <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Progress</TableHead><TableHead aria-label="Cancel"/></TableRow></TableHeader>
                <TableBody>
                  {jobs.map((job) => {
                    const id = String(job.id ?? "");
                    const status = String(job.status ?? "queued");
                    const cancellable = ["queued", "running", "pending"].includes(status);
                    return (<TableRow key={id}>
                        <TableCell className="font-mono text-xs">{id.slice(0, 18)}</TableCell>
                        <TableCell>{String(job.type ?? "ingest")}</TableCell>
                        <TableCell>
                          <StatusPill status={status === "done" ? "success" : status === "failed" || status === "dead" ? "danger" : status === "cancelled" ? "neutral" : "warning"} tone={status === "done" ? "success" : status === "failed" || status === "dead" ? "danger" : status === "cancelled" ? "neutral" : "warning"} label={status}/>
                        </TableCell>
                        <TableCell>{String(job.progress ?? 0)}% {job.error ? `· ${String(job.error)}` : ""}</TableCell>
                        <TableCell style={{ textAlign: "right" }}>
                          {cancellable ? (<Button type="button" size="sm" variant="ghost" disabled={!canManage || jobsBusy === id} onClick={() => void cancelJob(id)}>
                              {jobsBusy === id ? "Cancelling…" : "Cancel"}
                            </Button>) : null}
                        </TableCell>
                      </TableRow>);
                })}
                </TableBody>
              </Table>
            </div>)}
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setJobsOpen(false)} disabled={Boolean(jobsBusy)}>Close</Button>
              <Button type="button" variant="ghost" onClick={() => void loadJobs()} disabled={jobsLoading || Boolean(jobsBusy)}>Refresh</Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <ConfirmDialog open={deleteDocTarget !== null} onOpenChange={(open) => {
                if (!open && !docActionBusy)
                    setDeleteDocTarget(null);
            }} title="Delete document?" description="Removes the document and its chunks." confirmLabel="Delete document" busyLabel="Deleting…" danger busy={docActionBusy} onConfirm={deleteDocument}>
          <div className="rounded-md border bg-muted/40 p-3">
            <div className="text-sm font-medium">
              {String(deleteDocTarget?.filename ?? deleteDocTarget?.title ?? deleteDocTarget?.id ?? "Document")}
            </div>
          </div>
        </ConfirmDialog>

        <Dialog open={editKbTarget !== null} onOpenChange={(open) => {
                if (!open && !editKbBusy)
                    setEditKbTarget(null);
            }}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{"Edit collection"}</DialogTitle><DialogDescription>{"Update collection name and description."}</DialogDescription></DialogHeader>
          {editKbError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{editKbError}</div></Notice>) : null}
          <Field label="Collection name">
            <Input aria-label="Collection name" value={editKbName} onChange={(event) => setEditKbName(event.target.value)} disabled={editKbBusy} autoFocus/>
          </Field>
          <Field label="Description (optional)">
            <Input aria-label="Description (optional)" value={editKbDescription} onChange={(event) => setEditKbDescription(event.target.value)} placeholder="e.g. FAQ and policy docs for customer support" disabled={editKbBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setEditKbTarget(null)} disabled={editKbBusy}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void saveCollectionEdit()} disabled={editKbBusy}>
                {editKbBusy ? "Saving…" : "Save changes"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <ConfirmDialog open={deleteKbTarget !== null} onOpenChange={(open) => {
                if (!open && !deleteKbBusy) {
                    setDeleteKbTarget(null);
                    setDeleteKbError(null);
                }
            }} title="Delete collection?" description="Permanently removes this collection and all of its documents and chunks." confirmLabel="Delete collection" busyLabel="Deleting…" danger busy={deleteKbBusy} onConfirm={deleteCollection}>
          {deleteKbError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{deleteKbError}</div></Notice>) : null}
          <div className="rounded-md border bg-muted/40 p-3">
            <div className="text-sm font-medium">{deleteKbTarget?.name}</div>
            <div className="text-xs text-muted-foreground">
              {deleteKbTarget ? `${deleteKbTarget.documents} ${deleteKbTarget.documents === 1 ? "document" : "documents"}` : ""}
            </div>
          </div>
        </ConfirmDialog>

        <Dialog open={viewerDoc !== null} onOpenChange={(open) => {
                if (!open)
                    closeDocumentViewer();
            }}>
          <DialogContent className="sm:max-w-4xl">
            {(() => {
                const doc = viewerDoc ?? {};
                const id = String(doc.id ?? "");
                const filename = String(doc.filename ?? doc.title ?? doc.name ?? id);
                const version = doc.current_version ?? doc.currentVersion;
                const status = String(doc.status ?? "");
                const canEditText = (viewerKind === "markdown" || viewerKind === "text") && canManage && !viewerLoading && !viewerError;
                const metaParts = [
                    version !== undefined && version !== null ? `v${String(version)}` : "",
                    viewerMimeType,
                    status,
                ].filter(Boolean);
                return (<>
                  <DialogHeader>
                    <DialogTitle>{filename || "Document"}</DialogTitle>
                    <DialogDescription>{metaParts.join(" · ") || "Knowledge document"}</DialogDescription>
                  </DialogHeader>
                  {canEditText ? (<Tabs value={viewerMode} onValueChange={(value) => setViewerMode(value as "preview" | "edit")}>
                      <TabsList aria-label="Document view mode">
                        <TabsTrigger value="preview" disabled={viewerSaving}>Preview</TabsTrigger>
                        <TabsTrigger value="edit" disabled={viewerSaving}>Edit</TabsTrigger>
                      </TabsList>
                    </Tabs>) : null}
                  {viewerError ? (<Notice tone="error"><div>{viewerError}</div></Notice>) : null}
                  {viewerSaveStatus ? (<p className="text-xs text-muted-foreground" role="status">{viewerSaveStatus}</p>) : null}
                  {viewerLoading ? (<Loading label="Loading document…"/>) : !viewerError || viewerOriginal ? (viewerKind === "markdown" ? (viewerMode === "edit" ? (<Textarea aria-label="Document content" className="min-h-[55vh] font-mono text-xs leading-relaxed" value={viewerDraft} onChange={(event) => setViewerDraft(event.target.value)} disabled={viewerSaving} spellCheck={false}/>) : (<div className="max-h-[60vh] overflow-y-auto rounded-md border bg-background p-4">
                        <MarkdownContent content={viewerDraft}/>
                      </div>)) : viewerKind === "text" ? (viewerMode === "edit" ? (<Textarea aria-label="Document content" className="min-h-[55vh] font-mono text-xs leading-relaxed" value={viewerDraft} onChange={(event) => setViewerDraft(event.target.value)} disabled={viewerSaving} spellCheck={false}/>) : (<pre className="max-h-[60vh] overflow-auto rounded-md border bg-muted/30 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">{viewerDraft}</pre>)) : viewerKind === "pdf" && viewerObjectUrl ? (<iframe title={filename} src={viewerObjectUrl} className="h-[65vh] w-full rounded-md border bg-background"/>) : viewerKind === "image" && viewerObjectUrl ? (<div className="flex max-h-[65vh] items-center justify-center overflow-auto rounded-md border bg-muted/20 p-4">
                      <img src={viewerObjectUrl} alt={filename} className="max-h-[60vh] max-w-full object-contain"/>
                    </div>) : viewerKind === "binary" ? (<div className="flex flex-col items-start gap-3 rounded-md border bg-muted/30 p-4">
                      <p className="text-sm text-muted-foreground">
                        In-browser preview isn&apos;t available for this file type. Download the file, inspect extracted chunks, or upload a replacement version.
                      </p>
                      <Button type="button" size="sm" variant="outline" onClick={() => void openChunks(doc)}>
                        View chunks
                      </Button>
                    </div>) : null) : null}
                  <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      {id ? (<Button type="button" variant="outline" disabled={viewerSaving} onClick={() => void downloadDocument(id)}>
                          Download
                        </Button>) : null}
                      {canManage && viewerKind !== "markdown" && viewerKind !== "text" ? (<>
                          <input ref={replaceFileInputRef} type="file" className="hidden" onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (file)
                                  void replaceViewerFile(file);
                          }}/>
                          <Button type="button" variant="outline" disabled={viewerSaving || viewerLoading} onClick={() => replaceFileInputRef.current?.click()}>
                            Replace file
                          </Button>
                        </>) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {viewerMode === "edit" ? (<>
                          <Button type="button" variant="outline" disabled={viewerSaving} onClick={() => {
                              setViewerDraft(viewerOriginal);
                              setViewerMode("preview");
                              setViewerError(null);
                          }}>
                            Cancel
                          </Button>
                          <Button type="button" disabled={viewerSaving || viewerDraft === viewerOriginal} onClick={() => void saveViewerEdits()}>
                            {viewerSaving ? "Saving…" : "Save"}
                          </Button>
                        </>) : (<Button type="button" variant="outline" disabled={viewerSaving} onClick={closeDocumentViewer}>
                          Close
                        </Button>)}
                    </div>
                  </DialogFooter>
                </>);
            })()}
          </DialogContent>
        </Dialog>
      </>);
    }
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Knowledge</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      {fixtureMode === "empty" ? (<EmptyState icon={<Icon name="BookOpen" size={20}/>} title="No knowledge collections" description="Create a collection to get started." actions={<>{<Button type="button" onClick={() => navigate("/agents")}>
              Open Agents
            </Button>}</>}/>) : (<div className="flex flex-col gap-4">
          <div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Collection</TableHead>
                  <TableHead className="hidden md:table-cell">Documents</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Attached to</TableHead>
                  <TableHead className="hidden md:table-cell">Last updated</TableHead>
                  <TableHead className="hidden md:table-cell" aria-label="Attached agents"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fixtureCollections.map((collection) => (<TableRow key={collection.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted" aria-hidden="true">
                          <Icon name="BookOpen" size={14}/>
                        </span>
                        <div>
                          <div className="text-sm font-medium">{collection.name}</div>
                          <div className="text-xs text-muted-foreground">{collection.size}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{collection.docs} documents</TableCell>
                    <TableCell>
                      {collection.status === "Ready" ? (<StatusPill status={"success"} tone={"success"} label={<><Icon name="CheckCircle2" size={11}/> Ready
                        </>}/>) : (<StatusPill status={"warning"} tone={"warning"} label={<><Icon name="Clock3" size={11}/> Indexing 60%
                        </>}/>)}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {collection.usedBy.length} agent{collection.usedBy.length === 1 ? "" : "s"}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{collection.updated}</TableCell>
                    <TableCell className="hidden md:table-cell" style={{ textAlign: "right" }}>
                      {collection.usedBy[0] ? (<Button type="button" size="sm" variant="ghost" onClick={() => navigate("/agents")}>
                          View in Agents
                        </Button>) : null}
                    </TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>
        </div>)}
    </>);
}
const fixtureWorkflows = [
    {
        id: "wf_weekly_report",
        name: "Weekly campaign report",
        trigger: "Schedule · Monday 08:00",
        status: "Published" as const,
        runs: 14,
        updated: "Today, 10:43",
        note: "Paused at email draft when Google Workspace expired; see run_8492.",
        runId: "run_8492",
    },
    {
        id: "wf_billing_escalation",
        name: "Billing escalation routing",
        trigger: "Webhook · support.ticket.created",
        status: "Published" as const,
        runs: 132,
        updated: "Today, 09:18",
        note: "Routes billing disputes to a human queue; no external writes.",
        runId: "run_8488",
    },
    {
        id: "wf_renewal_outreach",
        name: "Renewal outreach sequence",
        trigger: "Manual",
        status: "Draft" as const,
        runs: 0,
        updated: "15 Dec, 16:02",
        note: "Needs a pending approval step before publishing.",
        runId: null,
    },
];
interface LiveWorkflowRow {
    id: string;
    name: string;
    status: string;
    revision: number;
    updatedAt: string;
}
const workflowTemplate = `{
  "schemaVersion": "1.0",
  "id": "new-workflow",
  "title": "New workflow",
  "entry": "start",
  "steps": [
    { "id": "start", "kind": "complete", "result": { "ok": true } }
  ],
  "edges": []
}`;
export function WorkflowsScreen() {
    const { fixtureMode, navigate, runtimeMode, permissions, pushToast } = useAgentsUi();
    const [workflows, setWorkflows] = useState<LiveWorkflowRow[]>([]);
    const [liveError, setLiveError] = useState<string | null>(null);
    const [loading, setLoading] = useState(runtimeMode === "live");
    const [newOpen, setNewOpen] = useState(false);
    const [newName, setNewName] = useState("");
    const [definitionText, setDefinitionText] = useState(workflowTemplate);
    const [formError, setFormError] = useState("");
    const [creating, setCreating] = useState(false);
    const [publishingId, setPublishingId] = useState<string | null>(null);
    const [section, setSection] = useState<"definitions" | "triggers" | "runs">("definitions");
    const [triggers, setTriggers] = useState<Array<Record<string, unknown>>>([]);
    const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
    const [sectionLoading, setSectionLoading] = useState(false);
    const [simulatingId, setSimulatingId] = useState<string | null>(null);
    const [simulationResult, setSimulationResult] = useState<{
        name: string;
        payload: unknown;
    } | null>(null);
    const [simulationWorkflow, setSimulationWorkflow] = useState<LiveWorkflowRow | null>(null);
    const [simulationFixturesText, setSimulationFixturesText] = useState("");
    const [simulationError, setSimulationError] = useState<string | null>(null);
    const [simulationBusy, setSimulationBusy] = useState(false);
    const [editWorkflow, setEditWorkflow] = useState<LiveWorkflowRow | null>(null);
    const [editText, setEditText] = useState("");
    const [editError, setEditError] = useState<string | null>(null);
    const [editInfo, setEditInfo] = useState<string | null>(null);
    const [editBusy, setEditBusy] = useState<string | null>(null);
    const [selectedRun, setSelectedRun] = useState<{
        id: string;
        payload: unknown;
    } | null>(null);
    const [runDetailError, setRunDetailError] = useState<string | null>(null);
    const [triggerOpen, setTriggerOpen] = useState(false);
    const [triggerName, setTriggerName] = useState("");
    const [triggerWorkflowId, setTriggerWorkflowId] = useState("");
    const [triggerDeploymentId, setTriggerDeploymentId] = useState("");
    const [triggerPrincipalId, setTriggerPrincipalId] = useState("");
    const [triggerKind, setTriggerKind] = useState<"schedule" | "event">("event");
    const [triggerConfigText, setTriggerConfigText] = useState('{\n  "eventName": "my.event"\n}');
    const [triggerRevision, setTriggerRevision] = useState("");
    const [triggerError, setTriggerError] = useState<string | null>(null);
    const [triggerSaving, setTriggerSaving] = useState(false);
    const [managedTrigger, setManagedTrigger] = useState<{
        id: string;
        name: string;
        detail: unknown;
    } | null>(null);
    const [triggerActionError, setTriggerActionError] = useState<string | null>(null);
    const [triggerBusy, setTriggerBusy] = useState<string | null>(null);
    const [activateVersion, setActivateVersion] = useState("1");
    const [stopCondition, setStopCondition] = useState("manual_stop");
    const [triggerVersionWorkflowId, setTriggerVersionWorkflowId] = useState("");
    const [triggerVersionWorkflowRevision, setTriggerVersionWorkflowRevision] = useState("");
    const [triggerVersionKind, setTriggerVersionKind] = useState<"schedule" | "event">("event");
    const [triggerVersionConfig, setTriggerVersionConfig] = useState("{}");
    const [triggerVersionDeploymentId, setTriggerVersionDeploymentId] = useState("");
    const [triggerVersionPrincipalId, setTriggerVersionPrincipalId] = useState("");
    const [tickNow, setTickNow] = useState("");
    const [tickBusy, setTickBusy] = useState(false);
    const [tickResult, setTickResult] = useState<unknown>(null);
    const canManage = runtimeMode === "fixture" ? true : permissions.author;
    const loadAuxLists = async () => {
        setSectionLoading(true);
        try {
            const [triggerPayload, runPayload] = await Promise.allSettled([
                apiV1<{
                    triggers?: Array<Record<string, unknown>>;
                }>("GET", "/v1/workflow-triggers"),
                apiV1<{
                    runs?: Array<Record<string, unknown>>;
                }>("GET", "/v1/workflow-runs?limit=25"),
            ]);
            if (triggerPayload.status === "fulfilled")
                setTriggers(triggerPayload.value.triggers ?? []);
            if (runPayload.status === "fulfilled")
                setRuns(runPayload.value.runs ?? []);
        }
        finally {
            setSectionLoading(false);
        }
    };
    const loadWorkflows = async () => {
        const payload = await apiV1<{
            workflows?: Array<Record<string, unknown>>;
        }>("GET", "/v1/workflows");
        setWorkflows((payload.workflows ?? []).map((entry) => {
            const object = entry as Record<string, unknown>;
            const publishedRevision = Number(object.publishedRevision ?? 0);
            const explicitStatus = typeof object.status === "string" ? object.status : "";
            return {
                id: String(object.id ?? ""),
                name: String(object.name ?? "Workflow"),
                status: publishedRevision > 0 || explicitStatus === "published" ? "published" : "draft",
                revision: Number(object.latestRevision ?? object.revision ?? 1),
                updatedAt: String(object.updatedAt ?? ""),
            };
        }));
        await loadAuxLists();
    };
    useEffect(() => {
        if (runtimeMode !== "live")
            return;
        let cancelled = false;
        void apiV1<{
            workflows?: Array<Record<string, unknown>>;
        }>("GET", "/v1/workflows")
            .then((payload) => {
            if (cancelled)
                return;
            setWorkflows((payload.workflows ?? []).map((entry) => {
                const object = entry as Record<string, unknown>;
                const publishedRevision = Number(object.publishedRevision ?? 0);
                const explicitStatus = typeof object.status === "string" ? object.status : "";
                return {
                    id: String(object.id ?? ""),
                    name: String(object.name ?? "Workflow"),
                    status: publishedRevision > 0 || explicitStatus === "published" ? "published" : "draft",
                    revision: Number(object.latestRevision ?? object.revision ?? 1),
                    updatedAt: String(object.updatedAt ?? ""),
                };
            }));
            setLoading(false);
        })
            .catch((error) => {
            if (cancelled)
                return;
            setLiveError(errorMessage(error));
            setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode]);
    const createWorkflow = async () => {
        if (creating)
            return;
        const name = newName.trim();
        if (!name) {
            setFormError("Enter a workflow name.");
            return;
        }
        let definition: unknown;
        try {
            definition = JSON.parse(definitionText);
        }
        catch {
            setFormError("Definition must be valid JSON.");
            return;
        }
        setCreating(true);
        setFormError("");
        try {
            await apiV1("POST", "/v1/workflows", { name, definition });
            await loadWorkflows();
            setNewOpen(false);
            setNewName("");
            pushToast(`Workflow “${name}” created as a draft.`);
        }
        catch (error) {
            setFormError(errorMessage(error));
        }
        finally {
            setCreating(false);
        }
    };
    const publishWorkflow = async (workflow: LiveWorkflowRow) => {
        if (publishingId)
            return;
        setPublishingId(workflow.id);
        try {
            await apiV1("POST", `/v1/workflows/${encodeURIComponent(workflow.id)}/publish`, {
                expectedRevision: workflow.revision,
            });
            await loadWorkflows();
            pushToast(`Workflow “${workflow.name}” published.`);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setPublishingId(null);
        }
    };
    const openSimulation = (workflow: LiveWorkflowRow) => {
        setSimulationWorkflow(workflow);
        setSimulationFixturesText("");
        setSimulationError(null);
    };
    const simulateWorkflow = async (workflow: LiveWorkflowRow, fixturesText: string) => {
        if (simulatingId || simulationBusy)
            return;
        let fixtures: unknown;
        if (fixturesText.trim()) {
            try {
                fixtures = JSON.parse(fixturesText);
            }
            catch {
                setSimulationError("Fixtures must be valid JSON.");
                return;
            }
            if (!Array.isArray(fixtures)) {
                setSimulationError("Fixtures must be a JSON array of fixture objects.");
                return;
            }
        }
        setSimulatingId(workflow.id);
        setSimulationBusy(true);
        setSimulationError(null);
        try {
            const result = await apiV1<unknown>("POST", `/v1/workflows/${encodeURIComponent(workflow.id)}/simulate`, fixtures !== undefined ? { fixtures } : {});
            setSimulationWorkflow(null);
            setSimulationResult({ name: workflow.name, payload: result });
        }
        catch (error) {
            setSimulationError(errorMessage(error));
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setSimulatingId(null);
            setSimulationBusy(false);
        }
    };
    const openWorkflowEdit = async (workflow: LiveWorkflowRow) => {
        setEditWorkflow(workflow);
        setEditText("");
        setEditError(null);
        setEditInfo(null);
        setEditBusy("load");
        try {
            const revision = await apiV1<{
                revision?: {
                    definition?: unknown;
                };
            }>("GET", `/v1/workflows/${encodeURIComponent(workflow.id)}/revisions/${workflow.revision}`);
            setEditText(JSON.stringify(revision.revision?.definition ?? {}, null, 2));
        }
        catch (error) {
            setEditError(errorMessage(error));
        }
        finally {
            setEditBusy(null);
        }
    };
    const parseEditDefinition = (): unknown | null => {
        try {
            const parsed = JSON.parse(editText);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                setEditError("Definition must be a JSON object.");
                return null;
            }
            return parsed;
        }
        catch {
            setEditError("Definition must be valid JSON.");
            return null;
        }
    };
    const validateWorkflowEdit = async () => {
        if (!editWorkflow || editBusy)
            return;
        const definition = parseEditDefinition();
        if (!definition)
            return;
        setEditBusy("validate");
        setEditError(null);
        setEditInfo(null);
        try {
            const result = await apiV1<{
                validation?: unknown;
            }>("POST", `/v1/workflows/${encodeURIComponent(editWorkflow.id)}/validate`, { definition });
            setEditInfo(JSON.stringify(result.validation ?? result, null, 2));
        }
        catch (error) {
            setEditError(errorMessage(error));
        }
        finally {
            setEditBusy(null);
        }
    };
    const saveWorkflowEdit = async () => {
        if (!editWorkflow || editBusy)
            return;
        const definition = parseEditDefinition();
        if (!definition)
            return;
        setEditBusy("save");
        setEditError(null);
        try {
            await apiV1("PUT", `/v1/workflows/${encodeURIComponent(editWorkflow.id)}/draft`, {
                definition,
                expectedRevision: editWorkflow.revision,
            });
            await loadWorkflows();
            setEditWorkflow(null);
            pushToast(`Draft revision saved for “${editWorkflow.name}”. Publish explicitly to make it immutable.`);
        }
        catch (error) {
            setEditError(errorMessage(error));
        }
        finally {
            setEditBusy(null);
        }
    };
    const inspectRun = async (runId: string) => {
        setRunDetailError(null);
        setSelectedRun({ id: runId, payload: null });
        try {
            const result = await apiV1<unknown>("GET", `/v1/workflow-runs/${encodeURIComponent(runId)}`);
            setSelectedRun({ id: runId, payload: result });
        }
        catch (error) {
            setRunDetailError(errorMessage(error));
        }
    };
    const openTriggerCreate = () => {
        const published = workflows.find((workflow) => workflow.status === "published") ?? workflows[0];
        setTriggerName("");
        setTriggerWorkflowId(published?.id ?? "");
        setTriggerDeploymentId("");
        setTriggerPrincipalId("");
        setTriggerKind("event");
        setTriggerConfigText('{\n  "eventName": "my.event"\n}');
        setTriggerRevision(published ? String(published.revision) : "");
        setTriggerError(null);
        setTriggerOpen(true);
    };
    const createTrigger = async () => {
        if (triggerSaving)
            return;
        const name = triggerName.trim();
        const deploymentId = triggerDeploymentId.trim();
        const workflowId = triggerWorkflowId.trim();
        const servicePrincipalId = triggerPrincipalId.trim();
        if (!name || !deploymentId || !workflowId || !servicePrincipalId) {
            setTriggerError("Name, deployment ID, workflow and service principal ID are required.");
            return;
        }
        let config: unknown;
        try {
            config = JSON.parse(triggerConfigText || "{}");
        }
        catch {
            setTriggerError("Config must be valid JSON.");
            return;
        }
        if (!config || typeof config !== "object" || Array.isArray(config)) {
            setTriggerError("Config must be a JSON object.");
            return;
        }
        const workflowRevision = Number(triggerRevision);
        setTriggerSaving(true);
        setTriggerError(null);
        try {
            const created = await apiV1<{
                trigger?: {
                    id?: string;
                };
            }>("POST", "/v1/workflow-triggers", {
                name,
                deploymentId,
                workflowId,
                kind: triggerKind,
                config,
                servicePrincipalId,
                ...(Number.isInteger(workflowRevision) && workflowRevision > 0 ? { workflowRevision } : {}),
            });
            await loadAuxLists();
            setTriggerOpen(false);
            pushToast(`Trigger “${name}” created as a draft version. Activate it explicitly to start scheduling.`);
            if (created.trigger?.id) {
                const detail = await apiV1<unknown>("GET", `/v1/workflow-triggers/${encodeURIComponent(created.trigger.id)}`);
                setManagedTrigger({ id: created.trigger.id, name, detail });
                setActivateVersion("1");
                setStopCondition("manual_stop");
                setTriggerActionError(null);
            }
        }
        catch (error) {
            setTriggerError(errorMessage(error));
        }
        finally {
            setTriggerSaving(false);
        }
    };
    const openManagedTrigger = async (trigger: Record<string, unknown>) => {
        const id = String(trigger.id ?? "");
        if (!id)
            return;
        setManagedTrigger({ id, name: String(trigger.name ?? "Trigger"), detail: null });
        setActivateVersion(String(trigger.latestVersion ?? trigger.currentVersion ?? 1));
        setStopCondition("manual_stop");
        setTriggerActionError(null);
        try {
            const detail = await apiV1<unknown>("GET", `/v1/workflow-triggers/${encodeURIComponent(id)}`);
            const detailObject = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
            const triggerObject = detailObject.trigger && typeof detailObject.trigger === "object"
                ? (detailObject.trigger as Record<string, unknown>)
                : {};
            const versions = Array.isArray(detailObject.versions) ? detailObject.versions : [];
            const latestVersion = typeof triggerObject.latestVersion === "number"
                ? triggerObject.latestVersion
                : versions.length > 0
                    ? Number((versions[versions.length - 1] as Record<string, unknown>).version ?? 1)
                    : 1;
            setActivateVersion(String(latestVersion));
            setTriggerVersionWorkflowId(String(triggerObject.workflowId ?? trigger.workflowId ?? ""));
            setTriggerVersionWorkflowRevision(String(triggerObject.workflowRevision ?? trigger.workflowRevision ?? ""));
            setTriggerVersionKind(triggerObject.kind === "schedule" || trigger.kind === "schedule" ? "schedule" : "event");
            setTriggerVersionConfig(JSON.stringify(triggerObject.config ?? trigger.config ?? {}, null, 2));
            setTriggerVersionDeploymentId(String(triggerObject.deploymentId ?? trigger.deploymentId ?? ""));
            setTriggerVersionPrincipalId(String(triggerObject.servicePrincipalId ?? trigger.servicePrincipalId ?? ""));
            setManagedTrigger({ id, name: String(trigger.name ?? "Trigger"), detail });
        }
        catch (error) {
            setTriggerActionError(errorMessage(error));
        }
    };
    const activateTrigger = async () => {
        if (!managedTrigger || triggerBusy)
            return;
        const version = Number(activateVersion);
        if (!Number.isInteger(version) || version < 1) {
            setTriggerActionError("Enter a positive version number to activate.");
            return;
        }
        setTriggerBusy("activate");
        setTriggerActionError(null);
        try {
            await apiV1("POST", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}/activate`, { version });
            const detail = await apiV1<unknown>("GET", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}`);
            setManagedTrigger({ ...managedTrigger, detail });
            await loadAuxLists();
            pushToast(`Trigger “${managedTrigger.name}” version v${version} activated.`);
        }
        catch (error) {
            setTriggerActionError(errorMessage(error));
        }
        finally {
            setTriggerBusy(null);
        }
    };
    const stopTrigger = async () => {
        if (!managedTrigger || triggerBusy)
            return;
        const condition = stopCondition.trim() || "manual_stop";
        setTriggerBusy("stop");
        setTriggerActionError(null);
        try {
            await apiV1("POST", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}/stop`, {
                condition,
                reason: "operator stop from console",
            });
            const detail = await apiV1<unknown>("GET", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}`);
            setManagedTrigger({ ...managedTrigger, detail });
            await loadAuxLists();
            pushToast(`Trigger “${managedTrigger.name}” stopped by condition “${condition}”.`);
        }
        catch (error) {
            setTriggerActionError(errorMessage(error));
        }
        finally {
            setTriggerBusy(null);
        }
    };
    const createTriggerDraftVersion = async () => {
        if (!managedTrigger || triggerBusy)
            return;
        let config: unknown;
        try {
            config = JSON.parse(triggerVersionConfig || "{}");
        }
        catch {
            setTriggerActionError("Config must be valid JSON.");
            return;
        }
        if (!config || typeof config !== "object" || Array.isArray(config)) {
            setTriggerActionError("Config must be a JSON object.");
            return;
        }
        const revision = Number(triggerVersionWorkflowRevision);
        setTriggerBusy("version");
        setTriggerActionError(null);
        try {
            const created = await apiV1<{
                version?: {
                    version?: number;
                };
            }>("POST", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}/versions`, {
                ...(triggerVersionWorkflowId.trim() ? { workflowId: triggerVersionWorkflowId.trim() } : {}),
                ...(Number.isInteger(revision) && revision > 0 ? { workflowRevision: revision } : {}),
                kind: triggerVersionKind,
                config,
                ...(triggerVersionDeploymentId.trim() ? { deploymentId: triggerVersionDeploymentId.trim() } : {}),
                ...(triggerVersionPrincipalId.trim() ? { servicePrincipalId: triggerVersionPrincipalId.trim() } : {}),
            });
            const detail = await apiV1<unknown>("GET", `/v1/workflow-triggers/${encodeURIComponent(managedTrigger.id)}`);
            setManagedTrigger({ ...managedTrigger, detail });
            if (typeof created.version?.version === "number")
                setActivateVersion(String(created.version.version));
            await loadAuxLists();
            pushToast(`Draft trigger version v${created.version?.version ?? "?"} created. Activate explicitly to apply.`);
        }
        catch (error) {
            setTriggerActionError(errorMessage(error));
        }
        finally {
            setTriggerBusy(null);
        }
    };
    const tickTriggers = async () => {
        if (tickBusy)
            return;
        setTickBusy(true);
        setTickResult(null);
        try {
            const result = await apiV1<unknown>("POST", "/v1/workflow-triggers/tick", {
                ...(tickNow.trim() ? { now: tickNow.trim() } : {}),
            });
            setTickResult(result);
            const count = result && typeof result === "object" && Array.isArray((result as Record<string, unknown>).invocations)
                ? ((result as Record<string, unknown>).invocations as unknown[]).length
                : 0;
            pushToast(`Scheduler tick processed ${count} invocation(s).`);
            await loadAuxLists();
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setTickBusy(false);
        }
    };
    if (runtimeMode === "live") {
        return (<>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Workflows</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button type="button" variant="outline" onClick={() => navigate("/approvals")}>Open Approvals</Button>
            <Button type="button" disabled={!canManage} title={!canManage ? "Author access is required to create workflows" : undefined} onClick={() => {
                setNewName("");
                setDefinitionText(workflowTemplate);
                setFormError("");
                setNewOpen(true);
            }}>
              New workflow
            </Button>
          </PageHeaderActions>
        </PageHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={section} onValueChange={(value) => {
                const item = value as "definitions" | "triggers" | "runs";
                setSection(item);
                if (item !== "definitions" && triggers.length === 0 && runs.length === 0)
                    void loadAuxLists();
            }}>
            <TabsList aria-label="Workflow sections">
              <TabsTrigger value="definitions">Definitions</TabsTrigger>
              <TabsTrigger value="triggers">Triggers</TabsTrigger>
              <TabsTrigger value="runs">Runs &amp; inspector</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button type="button" size="sm" variant="ghost" onClick={() => { void loadWorkflows(); void loadAuxLists(); }}>
            Refresh
          </Button>
        </div>
        {liveError ? (<Notice tone="warning" style={{ marginBottom: 14 }}><div>Workflows could not be loaded: {liveError}</div></Notice>) : null}
        {section === "definitions" ? (loading ? (<Loading label="Loading workflows…"/>) : workflows.length === 0 ? (<EmptyState icon={<Icon name="Workflow" size={20}/>} title="No workflows yet" description="Create a workflow definition through the API or SDK." actions={<>{<Button type="button" variant="outline" onClick={() => navigate("/developers/documentation")}>
                  Read API documentation
                </Button>}</>}/>) : (<div>
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Workflow</TableHead><TableHead>Status</TableHead><TableHead>Revision</TableHead><TableHead>Updated</TableHead><TableHead aria-label="Actions"/></TableRow>
                </TableHeader>
                <TableBody>
                  {workflows.map((workflow) => (<TableRow key={workflow.id}>
                      <TableCell>
                        <div className="text-sm font-medium">{workflow.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{workflow.id}</div>
                      </TableCell>
                      <TableCell><StatusPill status={workflow.status === "published" ? "success" : "warning"} tone={workflow.status === "published" ? "success" : "warning"} label={workflow.status}/></TableCell>
                      <TableCell>{workflow.revision || "—"}</TableCell>
                      <TableCell>{workflow.updatedAt || "—"}</TableCell>
                      <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <Button type="button" size="sm" variant="ghost" disabled={!canManage} title={!canManage ? "Author access is required to edit workflow drafts" : undefined} onClick={() => void openWorkflowEdit(workflow)}>
                          Edit
                        </Button>
                        <Button type="button" size="sm" variant="ghost" disabled={simulatingId === workflow.id} onClick={() => openSimulation(workflow)}>
                          {simulatingId === workflow.id ? "Simulating…" : "Simulate"}
                        </Button>
                        {workflow.status !== "published" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || publishingId === workflow.id} onClick={() => void publishWorkflow(workflow)}>
                            {publishingId === workflow.id ? "Publishing…" : "Publish"}
                          </Button>) : (<span className="text-muted-foreground/80" style={{ fontSize: 12 }}>Published</span>)}
                      </TableCell>
                    </TableRow>))}
                </TableBody>
              </Table>
            </div>)) : section === "triggers" ? (<div className="flex flex-col gap-4">
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2" style={{ alignItems: "flex-start" }}>
                <div>
                  <h2 className="text-base font-semibold leading-tight">Triggers</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" disabled={!canManage} title={!canManage ? "Author access is required to create triggers" : undefined} onClick={openTriggerCreate}>
                    New trigger
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void loadAuxLists()}>Refresh</Button>
                </div>
              </div>
              {sectionLoading && triggers.length === 0 ? (<Loading label="Loading triggers…"/>) : triggers.length === 0 ? (<EmptyState icon={<Icon name="Workflow" size={20}/>} title="No workflow triggers yet" description="Bind a published workflow to a schedule or event." actions={<>{<Button type="button" onClick={openTriggerCreate} disabled={!canManage}>
                      New trigger
                    </Button>}</>}/>) : (<div style={{ marginTop: 12 }}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Trigger</TableHead><TableHead>Kind</TableHead><TableHead>Status</TableHead><TableHead>Version</TableHead><TableHead>Next run</TableHead>
                        <TableHead aria-label="Manage"/>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {triggers.map((trigger) => (<TableRow key={String(trigger.id)}>
                          <TableCell>
                            <div className="text-sm font-medium">{String(trigger.name ?? "Trigger")}</div>
                            <div className="font-mono text-xs text-muted-foreground">{String(trigger.id ?? "")}</div>
                          </TableCell>
                          <TableCell>{String(trigger.kind ?? "—")}</TableCell>
                          <TableCell>
                            <StatusPill status={String(trigger.status) === "active" ? "success" : String(trigger.status) === "stopped" ? "danger" : "warning"} tone={String(trigger.status) === "active" ? "success" : String(trigger.status) === "stopped" ? "danger" : "warning"} label={String(trigger.status ?? "draft")}/>
                          </TableCell>
                          <TableCell>{String(trigger.currentVersion ?? trigger.latestVersion ?? "—")}</TableCell>
                          <TableCell>{String(trigger.nextRunAt ?? "—")}</TableCell>
                          <TableCell style={{ textAlign: "right" }}>
                            <Button type="button" size="sm" variant="outline" onClick={() => void openManagedTrigger(trigger)}>
                              Manage
                            </Button>
                          </TableCell>
                        </TableRow>))}
                    </TableBody>
                  </Table>
                </div>)}
            </Card>

            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Scheduler diagnostics</h2>
                </div>
                <StatusPill status={"neutral"} tone={"neutral"} label={<>Controlled clock</>}/>
              </div>
              <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
                <Input style={{ maxWidth: 320 }} aria-label="Scheduler controlled clock" value={tickNow} onChange={(event) => setTickNow(event.target.value)} placeholder="Controlled clock ISO 8601 (optional)" disabled={tickBusy}/>
                <Button type="button" variant="outline" onClick={() => void tickTriggers()} disabled={tickBusy || !canManage}>
                  {tickBusy ? "Ticking…" : "Tick scheduler"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => {
                    setTickNow("");
                    setTickResult(null);
                }} disabled={tickBusy}>
                  Clear
                </Button>
              </div>
              {tickResult !== null ? (<CodeBlock code={JSON.stringify(tickResult, null, 2)}/>) : (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No scheduler tick run from this screen yet.</p>)}
            </Card>
          </div>) : sectionLoading ? (<Loading label="Loading workflow runs…"/>) : runs.length === 0 ? (<EmptyState icon={<Icon name="Workflow" size={20}/>} title="No workflow runs yet" description="Runs appear when a trigger or API call starts a workflow."/>) : (<div>
            <Table>
              <TableHeader><TableRow><TableHead>Run</TableHead><TableHead>Workflow</TableHead><TableHead>Status</TableHead><TableHead>Current step</TableHead><TableHead aria-label="Inspect"/></TableRow></TableHeader>
              <TableBody>
                {runs.map((run) => {
                    const id = String(run.id ?? "");
                    return (<TableRow key={id} className="cursor-pointer" onClick={() => void inspectRun(id)}>
                      <TableCell className="font-mono text-xs">{id.slice(0, 18)}</TableCell>
                      <TableCell>{String(run.workflowId ?? "—")}</TableCell>
                      <TableCell><StatusPill status={run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "warning"} tone={run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "warning"} label={String(run.status ?? "queued")}/></TableCell>
                      <TableCell>{String(run.currentStep ?? "—")}</TableCell>
                      <TableCell style={{ textAlign: "right" }}>
                        <Button type="button" size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); void inspectRun(id); }}>
                          Inspect
                        </Button>
                      </TableCell>
                    </TableRow>);
                })}
              </TableBody>
            </Table>
          </div>)}
        <Dialog open={triggerOpen} onOpenChange={next => {
                if (!next) {
                    (() => setTriggerOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New workflow trigger"}</DialogTitle><DialogDescription>{"Nothing runs until you activate a version."}</DialogDescription></DialogHeader>
          {triggerError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{triggerError}</div></Notice>) : null}
          <Field label="Name">
            <Input aria-label="Name" value={triggerName} onChange={(event) => setTriggerName(event.target.value)} placeholder="e.g. Nightly campaign report" autoFocus/>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Workflow">
              <Select value={triggerWorkflowId || "__empty__"} onValueChange={(value) => {
                const nextId = value === "__empty__" ? "" : value;
                setTriggerWorkflowId(nextId);
                const chosen = workflows.find((workflow) => workflow.id === nextId);
                if (chosen)
                    setTriggerRevision(String(chosen.revision));
            }}>
                <SelectTrigger id="trigger-workflow" aria-label="Workflow">
                  <SelectValue placeholder="Choose workflow…"/>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__empty__">Choose workflow…</SelectItem>
                  {workflows.map((workflow) => (<SelectItem key={workflow.id} value={workflow.id}>
                      {workflow.name} · {workflow.status} · r{workflow.revision}
                    </SelectItem>))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Workflow revision (optional)" hint="Defaults to latest.">
              <Input aria-label="Workflow revision (optional)" value={triggerRevision} onChange={(event) => setTriggerRevision(event.target.value)} placeholder="Latest"/>
            </Field>
            <Field label="Deployment ID">
              <Input aria-label="Deployment ID" value={triggerDeploymentId} onChange={(event) => setTriggerDeploymentId(event.target.value)} placeholder="deployment UUID"/>
            </Field>
            <Field label="Service principal ID">
              <Input aria-label="Service principal ID" value={triggerPrincipalId} onChange={(event) => setTriggerPrincipalId(event.target.value)} placeholder="service-scheduler"/>
            </Field>
          </div>
          <Tabs value={triggerKind} onValueChange={(value) => {
                const kind = value as "event" | "schedule";
                setTriggerKind(kind);
                setTriggerConfigText(kind === "event"
                    ? '{\n  "eventName": "my.event"\n}'
                    : '{\n  "timezone": "UTC",\n  "at": "09:00"\n}');
            }}>
            <TabsList aria-label="Trigger kind">
              <TabsTrigger value="event">Event</TabsTrigger>
              <TabsTrigger value="schedule">Schedule</TabsTrigger>
            </TabsList>
          </Tabs>
          <Field label="Config (JSON object)" hint={triggerKind === "event"
                ? '{"eventName":"...", "filter": {...}}'
                : '{"timezone":"UTC","at":"09:00"}'}>
            <Textarea aria-label="Config (JSON object)" style={{ minHeight: 150, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={triggerConfigText} onChange={(event) => setTriggerConfigText(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setTriggerOpen(false)} disabled={triggerSaving}>Cancel</Button>
              <Button type="button" onClick={() => void createTrigger()} disabled={triggerSaving}>
                {triggerSaving ? "Creating…" : "Create draft trigger"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={managedTrigger !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (triggerBusy)
                            return;
                        setManagedTrigger(null);
                        setTriggerActionError(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{managedTrigger ? `Trigger · ${managedTrigger.name}` : "Trigger"}</DialogTitle><DialogDescription>{"Activation validates the workflow revision, deployment and principal."}</DialogDescription></DialogHeader>
          {triggerActionError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{triggerActionError}</div></Notice>) : null}
          {managedTrigger?.detail === null ? (<Loading label="Loading trigger detail…"/>) : (<>
              <div className="grid gap-3 sm:grid-cols-2" style={{ marginBottom: 12 }}>
                <Field label="Version to activate">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input aria-label="Version to activate" style={{ maxWidth: 110 }} inputMode="numeric" value={activateVersion} onChange={(event) => setActivateVersion(event.target.value)} disabled={Boolean(triggerBusy)}/>
                    <Button type="button" disabled={!canManage || Boolean(triggerBusy)} onClick={() => void activateTrigger()}>
                      {triggerBusy === "activate" ? "Activating…" : "Activate version"}
                    </Button>
                  </div>
                </Field>
                <Field label="Stop condition">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input aria-label="Stop condition" style={{ maxWidth: 180 }} value={stopCondition} onChange={(event) => setStopCondition(event.target.value)} disabled={Boolean(triggerBusy)}/>
                    <Button type="button" variant="destructive" disabled={!canManage || Boolean(triggerBusy)} onClick={() => void stopTrigger()}>
                      {triggerBusy === "stop" ? "Stopping…" : "Stop trigger"}
                    </Button>
                  </div>
                </Field>
              </div>
              <section className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 12 }}>
                <div className="text-sm font-medium" style={{ marginBottom: 8 }}>Create draft trigger version</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Workflow">
                    <Select value={triggerVersionWorkflowId || "__empty__"} onValueChange={(value) => setTriggerVersionWorkflowId(value === "__empty__" ? "" : value)} disabled={Boolean(triggerBusy)}>
                      <SelectTrigger id="trigger-version-workflow" aria-label="Workflow">
                        <SelectValue placeholder="Keep existing workflow"/>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__empty__">Keep existing workflow</SelectItem>
                        {workflows.map((workflow) => (<SelectItem key={workflow.id} value={workflow.id}>
                            {workflow.name} · {workflow.status} · r{workflow.revision}
                          </SelectItem>))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Workflow revision (optional)">
                    <Input aria-label="Workflow revision (optional)" inputMode="numeric" value={triggerVersionWorkflowRevision} onChange={(event) => setTriggerVersionWorkflowRevision(event.target.value)} disabled={Boolean(triggerBusy)} placeholder="Latest published"/>
                  </Field>
                  <Field label="Kind">
                    <Select value={triggerVersionKind} onValueChange={(value) => setTriggerVersionKind(value as "schedule" | "event")} disabled={Boolean(triggerBusy)}>
                      <SelectTrigger id="trigger-version-kind" aria-label="Kind">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="event">event</SelectItem>
                        <SelectItem value="schedule">schedule</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Deployment ID (optional)">
                    <Input aria-label="Deployment ID (optional)" value={triggerVersionDeploymentId} onChange={(event) => setTriggerVersionDeploymentId(event.target.value)} disabled={Boolean(triggerBusy)} placeholder="Keep existing deployment"/>
                  </Field>
                  <Field label="Service principal ID (optional)">
                    <Input aria-label="Service principal ID (optional)" value={triggerVersionPrincipalId} onChange={(event) => setTriggerVersionPrincipalId(event.target.value)} disabled={Boolean(triggerBusy)} placeholder="Keep existing principal"/>
                  </Field>
                </div>
                <Field label="Config (JSON object)">
                  <Textarea aria-label="Config (JSON object)" style={{ minHeight: 100, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={triggerVersionConfig} onChange={(event) => setTriggerVersionConfig(event.target.value)} spellCheck={false} disabled={Boolean(triggerBusy)}/>
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" disabled={!canManage || Boolean(triggerBusy)} onClick={() => void createTriggerDraftVersion()}>
                    {triggerBusy === "version" ? "Creating…" : "Create draft version"}
                  </Button>
                </div>
              </section>
              <CodeBlock code={JSON.stringify(managedTrigger?.detail ?? {}, null, 2)}/>
            </>)}
        <DialogFooter>{<Button type="button" variant="outline" onClick={() => setManagedTrigger(null)} disabled={Boolean(triggerBusy)}>
              Close
            </Button>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={editWorkflow !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (editBusy)
                            return;
                        setEditWorkflow(null);
                        setEditError(null);
                        setEditInfo(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{editWorkflow ? `Edit workflow · ${editWorkflow.name}` : "Edit workflow"}</DialogTitle><DialogDescription>{"Saves a new draft revision."}</DialogDescription></DialogHeader>
          {editError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{editError}</div></Notice>) : null}
          {editInfo ? (<div className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 12 }}>
              <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Validation result</div>
              <CodeBlock code={editInfo}/>
            </div>) : null}
          {editBusy === "load" ? (<Loading label="Loading revision definition…"/>) : (<Field label={`Definition for revision r${editWorkflow?.revision ?? ""} (JSON)`}>
              <Textarea aria-label={`Definition for revision r${editWorkflow?.revision ?? ""} (JSON)`} style={{ minHeight: 340, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={editText} onChange={(event) => {
                    setEditText(event.target.value);
                    if (editError)
                        setEditError(null);
                    if (editInfo)
                        setEditInfo(null);
                }} spellCheck={false} disabled={Boolean(editBusy)}/>
            </Field>)}
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setEditWorkflow(null)} disabled={Boolean(editBusy)}>Cancel</Button>
              <Button type="button" variant="outline" onClick={() => void validateWorkflowEdit()} disabled={Boolean(editBusy)}>
                {editBusy === "validate" ? "Validating…" : "Validate"}
              </Button>
              <Button type="button" onClick={() => void saveWorkflowEdit()} disabled={Boolean(editBusy)}>
                {editBusy === "save" ? "Saving…" : "Save draft revision"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={simulationWorkflow !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (!simulationBusy)
                            setSimulationWorkflow(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{simulationWorkflow ? `Simulate workflow · ${simulationWorkflow.name}` : "Simulate workflow"}</DialogTitle><DialogDescription>{"No live run or side effects. Blank uses embedded fixtures."}</DialogDescription></DialogHeader>
          {simulationError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{simulationError}</div></Notice>) : null}
          <Field label="Temporary fixtures (JSON array, optional)" hint='[{"name":"case","input":{},"expect":{"terminalStep":"done"}}]'>
            <Textarea aria-label="Temporary fixtures (JSON array, optional)" style={{ minHeight: 260, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={simulationFixturesText} onChange={(event) => {
                setSimulationFixturesText(event.target.value);
                if (simulationError)
                    setSimulationError(null);
            }} placeholder='[{"name":"happy-path","input":{},"expect":{"terminalStep":"done"}}]' spellCheck={false} disabled={simulationBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setSimulationWorkflow(null)} disabled={simulationBusy}>Cancel</Button>
              <Button type="button" disabled={simulationBusy} onClick={() => {
                    if (simulationWorkflow)
                        void simulateWorkflow(simulationWorkflow, simulationFixturesText);
                }}>
                {simulatingId ? "Simulating…" : "Run simulation"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={simulationResult !== null} onOpenChange={next => {
                if (!next) {
                    (() => setSimulationResult(null))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{simulationResult ? `Simulation · ${simulationResult.name}` : "Simulation"}</DialogTitle><DialogDescription>{"No live run or side effects."}</DialogDescription></DialogHeader>
          <CodeBlock code={JSON.stringify(simulationResult?.payload ?? {}, null, 2)}/>
        </DialogContent></Dialog>

        <Dialog open={selectedRun !== null} onOpenChange={next => {
                if (!next) {
                    (() => setSelectedRun(null))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{selectedRun ? `Workflow run ${selectedRun.id.slice(0, 12)}` : "Workflow run"}</DialogTitle><DialogDescription>{"Pending approvals stay in Approvals."}</DialogDescription></DialogHeader>
          {runDetailError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{runDetailError}</div></Notice>) : selectedRun?.payload === null ? (<Loading label="Loading run snapshot…"/>) : (<CodeBlock code={JSON.stringify(selectedRun?.payload ?? {}, null, 2)}/>)}
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setSelectedRun(null)}>Close</Button>
              {selectedRun ? (<Button type="button" onClick={() => navigate("/approvals")}>Open Approvals</Button>) : null}
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={newOpen} onOpenChange={next => {
                if (!next) {
                    (() => setNewOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New workflow"}</DialogTitle><DialogDescription>{"JSON definition. Validate and publish explicitly."}</DialogDescription></DialogHeader>
          {formError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{formError}</div></Notice>) : null}
          <Field label="Name">
            <Input aria-label="Name" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Weekly campaign report" autoFocus/>
          </Field>
          <Field label="Definition (JSON)">
            <Textarea aria-label="Definition (JSON)" style={{ minHeight: 260, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={definitionText} onChange={(event) => setDefinitionText(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)} disabled={creating}>Cancel</Button>
              <Button type="button" onClick={() => void createWorkflow()} disabled={creating}>
                {creating ? "Creating…" : "Create draft"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>
      </>);
    }
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Workflows</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button type="button" variant="outline" onClick={() => navigate("/approvals")}>Open Approvals</Button>
        </PageHeaderActions>
      </PageHeader>

      {fixtureMode === "empty" ? (<EmptyState icon={<Icon name="Workflow" size={20}/>} title="No workflows yet" description="Create a workflow definition to get started." actions={<>{<Button type="button" variant="outline" onClick={() => navigate("/agents")}>
              Start from an agent
            </Button>}</>}/>) : (<div className="flex flex-col gap-4">
          <div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Workflow</TableHead>
                  <TableHead className="hidden md:table-cell">Trigger</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Runs</TableHead>
                  <TableHead className="hidden md:table-cell">Updated</TableHead>
                  <TableHead className="hidden md:table-cell" aria-label="Latest run"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fixtureWorkflows.map((workflow) => (<TableRow key={workflow.id}>
                    <TableCell>
                      <div className="text-sm font-medium">{workflow.name}</div>
                      <div className="text-xs text-muted-foreground">{workflow.note}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{workflow.trigger}</TableCell>
                    <TableCell>
                      <StatusPill status={workflow.status === "Published" ? "success" : "warning"} tone={workflow.status === "Published" ? "success" : "warning"} label={workflow.status}/>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{workflow.runs}</TableCell>
                    <TableCell className="hidden md:table-cell">{workflow.updated}</TableCell>
                    <TableCell className="hidden md:table-cell" style={{ textAlign: "right" }}>
                      {workflow.runId ? (<Button type="button" size="sm" variant="ghost" onClick={() => navigate(`/activity/${workflow.runId}`)}>
                          View run
                        </Button>) : (<span className="text-muted-foreground/80">No runs</span>)}
                    </TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>
        </div>)}
    </>);
}
const fixtureSuites = [
    {
        id: "suite_campaign_smoke",
        name: "Campaign planning smoke",
        tests: 6,
        result: "6 / 6 passed",
        passed: true,
        age: "12 min ago",
        target: "Campaign Strategist · Live v4",
        agentId: "ag_campaign_strategist",
    },
    {
        id: "suite_support_routing",
        name: "Support triage routing",
        tests: 8,
        result: "8 / 8 passed",
        passed: true,
        age: "2 hrs ago",
        target: "Support Triage · Live v7",
        agentId: "ag_support_triage",
    },
    {
        id: "suite_proposal_quality",
        name: "Proposal copy quality",
        tests: 5,
        result: "2 / 5 passed · stale",
        passed: false,
        age: "3 days ago",
        target: "Proposal Drafter · Draft v2",
        agentId: "ag_proposal_drafter",
    },
];
const starterSuitePayloadText = `{
  "schemaVersion": "1.0",
  "id": "starter-smoke",
  "title": "Starter smoke",
  "suiteKind": "regression",
  "tasks": [
    {
      "id": "greeting",
      "title": "Greeting",
      "turns": [{ "content": "Hello" }],
      "graders": [{ "type": "text", "op": "contains", "value": "deterministic:" }]
    }
  ]
}`;
export function EvaluationsScreen() {
    const { fixtureMode, navigate, role, runtimeMode, agents, loadAgentDetail, pushToast, permissions } = useAgentsUi();
    const [resources, setResources] = useState<{
        suites: Array<Record<string, unknown>>;
        datasets: Array<Record<string, unknown>>;
        graders: Array<Record<string, unknown>>;
        runs: Array<Record<string, unknown>>;
    }>({ suites: [], datasets: [], graders: [], runs: [] });
    const [liveError, setLiveError] = useState<string | null>(null);
    const [loadingLive, setLoadingLive] = useState(runtimeMode === "live");
    const [newOpen, setNewOpen] = useState(false);
    const [newKind, setNewKind] = useState<"suites" | "datasets" | "graders">("suites");
    const [newName, setNewName] = useState("");
    const [newPayload, setNewPayload] = useState(starterSuitePayloadText);
    const [formError, setFormError] = useState("");
    const [creating, setCreating] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [runStatus, setRunStatus] = useState("");
    const canManage = runtimeMode === "fixture" ? role !== "member" : permissions.author;
    const loadEvaluations = async () => {
        const [suiteResult, datasetResult, graderResult, runResult] = await Promise.allSettled([
            apiV1<{
                resources?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/suites"),
            apiV1<{
                resources?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/datasets"),
            apiV1<{
                resources?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/graders"),
            apiV1<{
                runs?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/runs?limit=20"),
        ]);
        setResources({
            suites: suiteResult.status === "fulfilled" ? suiteResult.value.resources ?? [] : [],
            datasets: datasetResult.status === "fulfilled" ? datasetResult.value.resources ?? [] : [],
            graders: graderResult.status === "fulfilled" ? graderResult.value.resources ?? [] : [],
            runs: runResult.status === "fulfilled" ? runResult.value.runs ?? [] : [],
        });
        const failed = [suiteResult, datasetResult, graderResult, runResult].find((entry) => entry.status === "rejected");
        setLiveError(failed && failed.status === "rejected" ? errorMessage(failed.reason) : null);
    };
    useEffect(() => {
        if (runtimeMode !== "live")
            return;
        let cancelled = false;
        void loadEvaluations().finally(() => {
            if (!cancelled)
                setLoadingLive(false);
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode]);
    const payloadTemplateFor = (kind: "suites" | "datasets" | "graders") => {
        if (kind === "suites")
            return starterSuitePayloadText;
        if (kind === "datasets") {
            return `{
  "schemaVersion": "1.0",
  "id": "new-dataset",
  "title": "New dataset",
  "cases": []
}`;
        }
        return `{
  "schemaVersion": "1.0",
  "id": "new-grader",
  "title": "New grader",
  "type": "text"
}`;
    };
    const createResource = async () => {
        if (creating)
            return;
        const name = newName.trim();
        if (!name) {
            setFormError("Enter a name.");
            return;
        }
        let payload: unknown;
        try {
            payload = JSON.parse(newPayload);
        }
        catch {
            setFormError("Payload must be valid JSON.");
            return;
        }
        setCreating(true);
        setFormError("");
        try {
            if (newKind === "suites")
                await apiV1("POST", "/v1/evaluations/suites", { name, payload });
            else if (newKind === "datasets")
                await apiV1("POST", "/v1/evaluations/datasets", { name, payload });
            else
                await apiV1("POST", "/v1/evaluations/graders", { name, payload });
            await loadEvaluations();
            setNewOpen(false);
            setNewName("");
            pushToast(`${newKind.slice(0, -1)} “${name}” created as a draft.`);
        }
        catch (error) {
            setFormError(errorMessage(error));
        }
        finally {
            setCreating(false);
        }
    };
    const publishResource = async (kind: "suites" | "datasets" | "graders", resource: Record<string, unknown>) => {
        const id = String(resource.id ?? "");
        if (!id || busyId)
            return;
        setBusyId(`${kind}:${id}`);
        try {
            const body = { expectedRevision: Number(resource.latestRevision ?? 0) };
            if (kind === "suites")
                await apiV1("POST", `/v1/evaluations/suites/${encodeURIComponent(id)}/publish`, body);
            else if (kind === "datasets")
                await apiV1("POST", `/v1/evaluations/datasets/${encodeURIComponent(id)}/publish`, body);
            else
                await apiV1("POST", `/v1/evaluations/graders/${encodeURIComponent(id)}/publish`, body);
            await loadEvaluations();
            pushToast(`${String(resource.name ?? "Resource")} published.`);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setBusyId(null);
        }
    };
    const startMockRun = async (suite: Record<string, unknown>) => {
        if (busyId)
            return;
        const agent = agents[0];
        if (!agent) {
            setRunStatus("Create an agent first, then start the mock evaluation run.");
            return;
        }
        setBusyId(`run:${String(suite.id)}`);
        setRunStatus("Preparing evaluation preview…");
        try {
            const detail = await loadAgentDetail(agent.id);
            const versionNumbers = Object.keys(detail.versionIds ?? {})
                .map(Number)
                .sort((a, b) => b - a);
            const versionId = versionNumbers.length > 0 ? detail.versionIds?.[versionNumbers[0]!] : undefined;
            if (!versionId)
                throw new Error("The selected agent has no version to evaluate. Deploy it first.");
            const preview = await apiV1<{
                preview?: {
                    suite?: {
                        revision?: number;
                    };
                    previewDigest?: string;
                    expiresAt?: string;
                };
            }>("POST", "/v1/evaluations/preview", {
                suiteId: suite.id,
                mode: "mock",
                target: { agentId: agent.id, versionId },
                repeat: 1,
                maxConcurrent: 1,
            });
            const previewBody = preview.preview ?? {};
            const run = await apiV1<{
                run?: {
                    id?: string;
                };
            }>("POST", "/v1/evaluations/runs", {
                suiteId: suite.id,
                revision: previewBody.suite?.revision,
                mode: "mock",
                target: { agentId: agent.id, versionId },
                repeat: 1,
                maxConcurrent: 1,
                previewDigest: previewBody.previewDigest,
                previewExpiresAt: previewBody.expiresAt,
                idempotencyKey: `console-${String(suite.id)}-${agent.id}-${Date.now()}`,
            });
            setRunStatus(`Mock evaluation run ${String(run.run?.id ?? "").slice(0, 8)} started against ${agent.name}.`);
            await loadEvaluations();
        }
        catch (error) {
            setRunStatus("");
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setBusyId(null);
        }
    };
    const [evalSection, setEvalSection] = useState<"catalog" | "compare" | "gates" | "captures" | "worker">("catalog");
    const [gatePolicies, setGatePolicies] = useState<Array<Record<string, unknown>>>([]);
    const [captures, setCaptures] = useState<Array<Record<string, unknown>>>([]);
    const [experiments, setExperiments] = useState<Array<Record<string, unknown>>>([]);
    const [workerHealth, setWorkerHealth] = useState<unknown>(null);
    const [workerLimits, setWorkerLimits] = useState<Record<string, unknown> | null>(null);
    const [limitRuns, setLimitRuns] = useState("");
    const [limitTrials, setLimitTrials] = useState("");
    const [limitCost, setLimitCost] = useState("");
    const [limitInteractive, setLimitInteractive] = useState("");
    const [limitPaused, setLimitPaused] = useState(false);
    const [workerActionBusy, setWorkerActionBusy] = useState<string | null>(null);
    const [workerActionError, setWorkerActionError] = useState<string | null>(null);
    const [workerActionResult, setWorkerActionResult] = useState<unknown>(null);
    const [drainOpen, setDrainOpen] = useState(false);
    const [judgeConnections, setJudgeConnections] = useState<Array<Record<string, unknown>>>([]);
    const [judgeError, setJudgeError] = useState<string | null>(null);
    const [judgeOpen, setJudgeOpen] = useState(false);
    const [judgeName, setJudgeName] = useState("");
    const [judgeProvider, setJudgeProvider] = useState("openai");
    const [judgeModel, setJudgeModel] = useState("");
    const [judgeBaseUrl, setJudgeBaseUrl] = useState("");
    const [judgeApiKey, setJudgeApiKey] = useState("");
    const [judgeEnabled, setJudgeEnabled] = useState(true);
    const [judgeDataPermissions, setJudgeDataPermissions] = useState('{\n  "allowedFields": ["finalOutput"],\n  "requireRedaction": true,\n  "allowToolArguments": false,\n  "allowRawTrace": false\n}');
    const [judgeBudget, setJudgeBudget] = useState('{\n  "currency": "USD",\n  "maxUsdPerRun": 1,\n  "maxUsdPerDay": 5\n}');
    const [judgeFormError, setJudgeFormError] = useState("");
    const [judgeBusy, setJudgeBusy] = useState<string | null>(null);
    const [judgeManage, setJudgeManage] = useState<{
        connection: Record<string, unknown>;
        calibrations: Array<Record<string, unknown>>;
    } | null>(null);
    const [judgeCalibrationError, setJudgeCalibrationError] = useState<string | null>(null);
    const [judgeCalibrationBusy, setJudgeCalibrationBusy] = useState<string | null>(null);
    const [calGraderRef, setCalGraderRef] = useState("");
    const [calRubricDigest, setCalRubricDigest] = useState("");
    const [calPromptDigest, setCalPromptDigest] = useState("");
    const [calCorpusDigest, setCalCorpusDigest] = useState("");
    const [calSamples, setCalSamples] = useState("[]");
    const [calDataSent, setCalDataSent] = useState('{"allowedFields":["finalOutput"],"fieldsSent":["finalOutput"],"redactionCount":0}');
    const [calReviewNote, setCalReviewNote] = useState("");
    const [evalSectionError, setEvalSectionError] = useState<string | null>(null);
    const [evalSectionLoading, setEvalSectionLoading] = useState(false);
    const [baselineRunId, setBaselineRunId] = useState("");
    const [candidateRunId, setCandidateRunId] = useState("");
    const [compareVariable, setCompareVariable] = useState("");
    const [comparisonResult, setComparisonResult] = useState<unknown>(null);
    const [experimentName, setExperimentName] = useState("");
    const [experimentVariable, setExperimentVariable] = useState("unspecified");
    const [experimentBusy, setExperimentBusy] = useState(false);
    const [experimentError, setExperimentError] = useState<string | null>(null);
    const [baselinesSuiteId, setBaselinesSuiteId] = useState("");
    const [baselinesData, setBaselinesData] = useState<{
        active: Record<string, unknown> | null;
        history: Array<Record<string, unknown>>;
        scopeKey: string;
    } | null>(null);
    const [baselinesLoading, setBaselinesLoading] = useState(false);
    const [baselinesError, setBaselinesError] = useState<string | null>(null);
    const [baselineLabel, setBaselineLabel] = useState("");
    const [baselineNote, setBaselineNote] = useState("");
    const [baselineBusy, setBaselineBusy] = useState(false);
    const [targetMappings, setTargetMappings] = useState<Array<Record<string, unknown>>>([]);
    const [targetMappingsError, setTargetMappingsError] = useState<string | null>(null);
    const [targetMappingsBusy, setTargetMappingsBusy] = useState<string | null>(null);
    const [targetOpen, setTargetOpen] = useState(false);
    const [targetName, setTargetName] = useState("");
    const [targetPayload, setTargetPayload] = useState('{\n  "sourceBinding": { "mode": "sandbox", "agentId": "" },\n  "targetBinding": { "mode": "production", "agentId": "" },\n  "contractFingerprints": [],\n  "allowedDifferences": []\n}');
    const [targetFormError, setTargetFormError] = useState("");
    const [targetDetail, setTargetDetail] = useState<{
        name: string;
        detail: unknown;
    } | null>(null);
    const [targetRevisionPayload, setTargetRevisionPayload] = useState("");
    const [targetDetailError, setTargetDetailError] = useState<string | null>(null);
    const [targetDetailBusy, setTargetDetailBusy] = useState<string | null>(null);
    const [gateOpen, setGateOpen] = useState(false);
    const [gateName, setGateName] = useState("");
    const [gatePayload, setGatePayload] = useState('{\n  "schemaVersion": "1.0",\n  "allowedModes": ["mock"],\n  "expirySeconds": 3600,\n  "requiredSuites": [],\n  "forbiddenEffects": { "requireZeroHardViolations": true, "requireCleanupComplete": true },\n  "bindingPolicy": { "requireExactCandidate": true, "requireExactContracts": true, "requiredMappings": [] }\n}');
    const [gateError, setGateError] = useState("");
    const [gateBusy, setGateBusy] = useState<string | null>(null);
    const [gateDetail, setGateDetail] = useState<{
        name: string;
        detail: unknown;
    } | null>(null);
    const [gateBindTarget, setGateBindTarget] = useState<{
        id: string;
        name: string;
    } | null>(null);
    const [gateBindAgentId, setGateBindAgentId] = useState("");
    const [gateBindRevision, setGateBindRevision] = useState("");
    const [gateBindError, setGateBindError] = useState<string | null>(null);
    const [gateBindBusy, setGateBindBusy] = useState(false);
    const [captureDetail, setCaptureDetail] = useState<{
        id: string;
        detail: unknown;
    } | null>(null);
    const [captureBusy, setCaptureBusy] = useState<string | null>(null);
    const [captureReason, setCaptureReason] = useState("");
    const [captureReviewError, setCaptureReviewError] = useState<string | null>(null);
    const [captureReviewBusy, setCaptureReviewBusy] = useState(false);
    const [captureExpectedBehavior, setCaptureExpectedBehavior] = useState("");
    const [captureFailingControl, setCaptureFailingControl] = useState("");
    const [captureCorrectedFixture, setCaptureCorrectedFixture] = useState("");
    const [captureDestinationSuiteId, setCaptureDestinationSuiteId] = useState("");
    const [captureDestinationRevision, setCaptureDestinationRevision] = useState("");
    const [captureCreateOpen, setCaptureCreateOpen] = useState(false);
    const [captureSourceKind, setCaptureSourceKind] = useState<"evaluation_trial" | "session">("evaluation_trial");
    const [captureSourceId, setCaptureSourceId] = useState("");
    const [captureTrialId, setCaptureTrialId] = useState("");
    const [captureSelectionText, setCaptureSelectionText] = useState("{}");
    const [captureCreateError, setCaptureCreateError] = useState("");
    const [captureCreateBusy, setCaptureCreateBusy] = useState(false);
    const loadEvalSection = async (section: "catalog" | "compare" | "gates" | "captures" | "worker") => {
        setEvalSection(section);
        if (runtimeMode !== "live" || section === "catalog")
            return;
        setEvalSectionLoading(true);
        setEvalSectionError(null);
        try {
            if (section === "compare") {
                const payload = await apiV1<{
                    experiments?: Array<Record<string, unknown>>;
                }>("GET", "/v1/evaluations/experiments?limit=25");
                setExperiments(payload.experiments ?? []);
                const runIds = resources.runs.map((run) => String(run.id ?? "")).filter(Boolean);
                if (runIds.length >= 2) {
                    setBaselineRunId((current) => current || runIds[1]!);
                    setCandidateRunId((current) => current || runIds[0]!);
                }
                else if (runIds.length === 1) {
                    setBaselineRunId((current) => current || runIds[0]!);
                }
                const suiteId = baselinesSuiteId || String(resources.suites.find((suite) => String(suite.latestStatus ?? "") === "published")?.id ?? resources.suites[0]?.id ?? "");
                if (suiteId) {
                    setBaselinesSuiteId((current) => current || suiteId);
                    setBaselinesLoading(true);
                    try {
                        const baselinePayload = await apiV1<{
                            active?: Record<string, unknown> | null;
                            history?: Array<Record<string, unknown>>;
                            scopeKey?: string;
                        }>("GET", `/v1/evaluations/baselines?suiteId=${encodeURIComponent(suiteId)}`);
                        setBaselinesData({
                            active: baselinePayload.active ?? null,
                            history: baselinePayload.history ?? [],
                            scopeKey: baselinePayload.scopeKey ?? "",
                        });
                        setBaselinesError(null);
                    }
                    catch (baselineError) {
                        setBaselinesError(errorMessage(baselineError));
                        setBaselinesData(null);
                    }
                    finally {
                        setBaselinesLoading(false);
                    }
                }
            }
            else if (section === "gates") {
                const [payload, mappingPayload] = await Promise.all([
                    apiV1<{
                        policies?: Array<Record<string, unknown>>;
                    }>("GET", "/v1/evaluations/gate-policies"),
                    apiV1<{
                        mappings?: Array<Record<string, unknown>>;
                    }>("GET", "/v1/evaluations/target-mappings"),
                ]);
                setGatePolicies(payload.policies ?? []);
                setTargetMappings(mappingPayload.mappings ?? []);
                setTargetMappingsError(null);
            }
            else if (section === "captures") {
                const payload = await apiV1<{
                    captures?: Array<Record<string, unknown>>;
                }>("GET", "/v1/evaluations/captures?limit=50");
                setCaptures(payload.captures ?? []);
            }
            else if (section === "worker") {
                const [healthPayload, limitsPayload, judgePayload] = await Promise.allSettled([
                    apiV1<unknown>("GET", "/v1/evaluations/worker/health"),
                    apiV1<{
                        limits?: Record<string, unknown>;
                    }>("GET", "/v1/evaluations/worker/limits"),
                    apiV1<{
                        connections?: Array<Record<string, unknown>>;
                    }>("GET", "/v1/evaluations/judge-connections"),
                ]);
                if (healthPayload.status === "fulfilled")
                    setWorkerHealth(healthPayload.value);
                else
                    setWorkerHealth(null);
                if (limitsPayload.status === "fulfilled") {
                    const limits = limitsPayload.value.limits ?? {};
                    setWorkerLimits(limits);
                    setLimitRuns(limits.maxConcurrentRuns != null ? String(limits.maxConcurrentRuns) : "");
                    setLimitTrials(limits.maxConcurrentTrials != null ? String(limits.maxConcurrentTrials) : "");
                    setLimitCost(limits.maxCostUsdPerDay != null ? String(limits.maxCostUsdPerDay) : "");
                    setLimitInteractive(limits.reservedInteractiveSlots != null ? String(limits.reservedInteractiveSlots) : "");
                    setLimitPaused(Boolean(limits.paused));
                }
                if (judgePayload.status === "fulfilled") {
                    setJudgeConnections(judgePayload.value.connections ?? []);
                    setJudgeError(null);
                }
                else {
                    setJudgeConnections([]);
                    setJudgeError(errorMessage(judgePayload.reason));
                }
            }
        }
        catch (error) {
            setEvalSectionError(errorMessage(error));
            if (section === "gates") {
                setGatePolicies([]);
                setTargetMappings([]);
                setTargetMappingsError(errorMessage(error));
            }
            if (section === "captures")
                setCaptures([]);
            if (section === "compare")
                setExperiments([]);
            if (section === "worker") {
                setWorkerHealth(null);
                setWorkerLimits(null);
                setJudgeConnections([]);
                setJudgeError(errorMessage(error));
            }
        }
        finally {
            setEvalSectionLoading(false);
        }
    };
    const compareRuns = async () => {
        if (!baselineRunId || !candidateRunId) {
            setEvalSectionError("Choose both a baseline run and a candidate run.");
            return;
        }
        setGateBusy("compare");
        setEvalSectionError(null);
        try {
            const result = await apiV1<unknown>("POST", "/v1/evaluations/comparisons", {
                baselineRunId,
                candidateRunId,
                ...(compareVariable.trim() ? { variable: compareVariable.trim() } : {}),
            });
            setComparisonResult(result);
        }
        catch (error) {
            setEvalSectionError(errorMessage(error));
        }
        finally {
            setGateBusy(null);
        }
    };
    const reloadExperiments = async () => {
        const payload = await apiV1<{
            experiments?: Array<Record<string, unknown>>;
        }>("GET", "/v1/evaluations/experiments?limit=25");
        setExperiments(payload.experiments ?? []);
    };
    const createExperiment = async () => {
        if (experimentBusy)
            return;
        const name = experimentName.trim();
        if (!name) {
            setExperimentError("Enter an experiment name.");
            return;
        }
        if (!baselineRunId || !candidateRunId) {
            setExperimentError("Choose a baseline run and a candidate run first.");
            return;
        }
        setExperimentBusy(true);
        setExperimentError(null);
        try {
            await apiV1("POST", "/v1/evaluations/experiments", {
                name,
                baselineRunId,
                candidateRunId,
                variable: experimentVariable,
            });
            await reloadExperiments();
            setExperimentName("");
            pushToast(`Experiment “${name}” pinned to the selected runs.`);
        }
        catch (error) {
            setExperimentError(errorMessage(error));
        }
        finally {
            setExperimentBusy(false);
        }
    };
    const viewExperimentComparison = async (experiment: Record<string, unknown>) => {
        const id = String(experiment.id ?? "");
        if (!id)
            return;
        try {
            const result = await apiV1<unknown>("GET", `/v1/evaluations/experiments/${encodeURIComponent(id)}/comparison`);
            setComparisonResult(result);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
    };
    const loadBaselines = async (suiteId: string) => {
        if (!suiteId) {
            setBaselinesData(null);
            return;
        }
        setBaselinesLoading(true);
        setBaselinesError(null);
        try {
            const payload = await apiV1<{
                active?: Record<string, unknown> | null;
                history?: Array<Record<string, unknown>>;
                scopeKey?: string;
            }>("GET", `/v1/evaluations/baselines?suiteId=${encodeURIComponent(suiteId)}`);
            setBaselinesData({
                active: payload.active ?? null,
                history: payload.history ?? [],
                scopeKey: payload.scopeKey ?? "",
            });
        }
        catch (error) {
            setBaselinesError(errorMessage(error));
            setBaselinesData(null);
        }
        finally {
            setBaselinesLoading(false);
        }
    };
    const promoteBaseline = async () => {
        if (baselineBusy)
            return;
        const suiteId = baselinesSuiteId.trim();
        const runId = (baselineRunId || candidateRunId).trim();
        if (!suiteId || !runId) {
            setBaselinesError("Select a suite and provide a completed run ID to promote as baseline.");
            return;
        }
        const history = baselinesData?.history ?? [];
        const expectedRevision = history.length > 0 ? Math.max(...history.map((entry) => Number(entry.revision ?? 0))) : 0;
        setBaselineBusy(true);
        setBaselinesError(null);
        try {
            await apiV1("POST", "/v1/evaluations/baselines", {
                suiteId,
                runId,
                expectedRevision,
                ...(baselineLabel.trim() ? { label: baselineLabel.trim() } : {}),
                ...(baselineNote.trim() ? { note: baselineNote.trim() } : {}),
            });
            await loadBaselines(suiteId);
            setBaselineLabel("");
            setBaselineNote("");
            pushToast("Baseline promoted. Deployments were not changed.");
        }
        catch (error) {
            setBaselinesError(errorMessage(error));
        }
        finally {
            setBaselineBusy(false);
        }
    };
    const reloadTargetMappings = async () => {
        const payload = await apiV1<{
            mappings?: Array<Record<string, unknown>>;
        }>("GET", "/v1/evaluations/target-mappings");
        setTargetMappings(payload.mappings ?? []);
    };
    const createTargetMapping = async () => {
        if (targetMappingsBusy)
            return;
        const name = targetName.trim();
        if (!name) {
            setTargetFormError("Enter a mapping name.");
            return;
        }
        let payload: unknown;
        try {
            payload = JSON.parse(targetPayload);
        }
        catch {
            setTargetFormError("Payload must be valid JSON.");
            return;
        }
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            setTargetFormError("Payload must be a JSON object.");
            return;
        }
        setTargetMappingsBusy("create");
        setTargetFormError("");
        try {
            await apiV1("POST", "/v1/evaluations/target-mappings", { name, payload });
            await reloadTargetMappings();
            setTargetOpen(false);
            setTargetName("");
            setTargetMappingsError(null);
            pushToast(`Target mapping “${name}” created as revision 1.`);
        }
        catch (error) {
            setTargetFormError(errorMessage(error));
        }
        finally {
            setTargetMappingsBusy(null);
        }
    };
    const inspectTargetMapping = async (mapping: Record<string, unknown>) => {
        const id = String(mapping.id ?? "");
        if (!id)
            return;
        setTargetDetail({ name: String(mapping.name ?? "Target mapping"), detail: null });
        setTargetRevisionPayload("");
        setTargetDetailError(null);
        try {
            const detail = await apiV1<unknown>("GET", `/v1/evaluations/target-mappings/${encodeURIComponent(id)}`);
            const detailObject = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
            const revisions = Array.isArray(detailObject.revisions) ? detailObject.revisions as Array<Record<string, unknown>> : [];
            const latest = revisions.length > 0 ? revisions[revisions.length - 1] : undefined;
            setTargetRevisionPayload(JSON.stringify(latest?.payload ?? {}, null, 2));
            setTargetDetail({ name: String(mapping.name ?? "Target mapping"), detail });
        }
        catch (error) {
            setTargetDetailError(errorMessage(error));
        }
    };
    const addTargetMappingRevision = async () => {
        if (!targetDetail || targetDetailBusy || targetDetail.detail === null)
            return;
        const detailObject = targetDetail.detail as Record<string, unknown>;
        const mappingObject = detailObject.mapping && typeof detailObject.mapping === "object" ? detailObject.mapping as Record<string, unknown> : {};
        const mappingId = String(mappingObject.id ?? "");
        let payload: unknown;
        try {
            payload = JSON.parse(targetRevisionPayload);
        }
        catch {
            setTargetDetailError("Revision payload must be valid JSON.");
            return;
        }
        setTargetDetailBusy("revision");
        setTargetDetailError(null);
        try {
            const detail = await apiV1<unknown>("POST", `/v1/evaluations/target-mappings/${encodeURIComponent(mappingId)}/revisions`, { payload, expectedRevision: Number(mappingObject.latestRevision ?? 0) });
            setTargetDetail({ ...targetDetail, detail });
            await reloadTargetMappings();
            pushToast("Draft target mapping revision created. Approve it explicitly to use in gates.");
        }
        catch (error) {
            setTargetDetailError(errorMessage(error));
        }
        finally {
            setTargetDetailBusy(null);
        }
    };
    const decideTargetMappingRevision = async (mapping: Record<string, unknown>, revision: number, action: "approve" | "revoke") => {
        const mappingId = String(mapping.id ?? "");
        if (!mappingId || !Number.isInteger(revision) || revision < 1 || targetMappingsBusy)
            return;
        setTargetMappingsBusy(`${action}:${mappingId}:${revision}`);
        setTargetMappingsError(null);
        setTargetDetailError(null);
        try {
            if (action === "approve") {
                await apiV1("POST", `/v1/evaluations/target-mappings/${encodeURIComponent(mappingId)}/revisions/${revision}/approve`, {});
            }
            else {
                await apiV1("POST", `/v1/evaluations/target-mappings/${encodeURIComponent(mappingId)}/revisions/${revision}/revoke`, {});
            }
            await reloadTargetMappings();
            if (targetDetail) {
                const detail = await apiV1<unknown>("GET", `/v1/evaluations/target-mappings/${encodeURIComponent(mappingId)}`);
                setTargetDetail({ ...targetDetail, detail });
            }
            pushToast(action === "approve" ? `Target mapping revision r${revision} approved.` : `Target mapping revision r${revision} revoked.`);
        }
        catch (error) {
            setTargetMappingsError(errorMessage(error));
            setTargetDetailError(errorMessage(error));
        }
        finally {
            setTargetMappingsBusy(null);
        }
    };
    const createGatePolicy = async () => {
        if (gateBusy)
            return;
        const name = gateName.trim();
        if (!name) {
            setGateError("Enter a policy name.");
            return;
        }
        let payload: unknown;
        try {
            payload = JSON.parse(gatePayload);
        }
        catch {
            setGateError("Payload must be valid JSON.");
            return;
        }
        setGateBusy("create");
        setGateError("");
        try {
            await apiV1("POST", "/v1/evaluations/gate-policies", { name, payload });
            const list = await apiV1<{
                policies?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/gate-policies");
            setGatePolicies(list.policies ?? []);
            setGateOpen(false);
            setGateName("");
            pushToast(`Gate policy “${name}” created as draft revision 1.`);
        }
        catch (error) {
            setGateError(errorMessage(error));
        }
        finally {
            setGateBusy(null);
        }
    };
    const publishGatePolicy = async (policy: Record<string, unknown>) => {
        const id = String(policy.id ?? "");
        if (!id || gateBusy)
            return;
        setGateBusy(`publish:${id}`);
        try {
            await apiV1("POST", `/v1/evaluations/gate-policies/${encodeURIComponent(id)}/publish`, {
                expectedRevision: Number(policy.latestRevision ?? 0),
            });
            const list = await apiV1<{
                policies?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/gate-policies");
            setGatePolicies(list.policies ?? []);
            pushToast(`${String(policy.name ?? "Gate policy")} published.`);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setGateBusy(null);
        }
    };
    const bindGatePolicyAction = async () => {
        if (!gateBindTarget || gateBindBusy)
            return;
        const revision = Number(gateBindRevision);
        if (!Number.isInteger(revision) || revision < 1) {
            setGateBindError("Enter a positive published policy revision to bind.");
            return;
        }
        setGateBindBusy(true);
        setGateBindError(null);
        try {
            await apiV1("POST", `/v1/evaluations/gate-policies/${encodeURIComponent(gateBindTarget.id)}/bind`, {
                ...(gateBindAgentId ? { agentId: gateBindAgentId } : {}),
                policyRevision: revision,
            });
            setGateBindTarget(null);
            pushToast(`Gate policy bound to ${gateBindAgentId ? "selected agent" : "workspace scope"} at revision r${revision}.`);
        }
        catch (error) {
            setGateBindError(errorMessage(error));
        }
        finally {
            setGateBindBusy(false);
        }
    };
    const archiveGatePolicy = async (policy: Record<string, unknown>) => {
        const id = String(policy.id ?? "");
        if (!id || gateBusy)
            return;
        setGateBusy(`archive:${id}`);
        try {
            await apiV1("POST", `/v1/evaluations/gate-policies/${encodeURIComponent(id)}/archive`, {});
            const list = await apiV1<{
                policies?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/gate-policies");
            setGatePolicies(list.policies ?? []);
            pushToast(`${String(policy.name ?? "Gate policy")} archived.`);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setGateBusy(null);
        }
    };
    const inspectGatePolicy = async (policy: Record<string, unknown>) => {
        const id = String(policy.id ?? "");
        if (!id)
            return;
        setGateDetail({ name: String(policy.name ?? "Gate policy"), detail: null });
        try {
            const detail = await apiV1<unknown>("GET", `/v1/evaluations/gate-policies/${encodeURIComponent(id)}`);
            setGateDetail({ name: String(policy.name ?? "Gate policy"), detail });
        }
        catch (error) {
            setGateDetail({ name: String(policy.name ?? "Gate policy"), detail: { error: errorMessage(error) } });
        }
    };
    const inspectCapture = async (capture: Record<string, unknown>) => {
        const id = String(capture.id ?? "");
        if (!id)
            return;
        setCaptureReason("");
        setCaptureReviewError(null);
        setCaptureExpectedBehavior('{\n  "summary": "",\n  "graders": []\n}');
        setCaptureFailingControl('{\n  "finalOutput": "",\n  "toolCalls": []\n}');
        setCaptureCorrectedFixture('{\n  "finalOutput": "",\n  "toolCalls": []\n}');
        setCaptureDestinationSuiteId("");
        setCaptureDestinationRevision("");
        setCaptureDetail({ id, detail: null });
        try {
            const detail = await apiV1<unknown>("GET", `/v1/evaluations/captures/${encodeURIComponent(id)}`);
            setCaptureDetail({ id, detail });
        }
        catch (error) {
            setCaptureDetail({ id, detail: { error: errorMessage(error) } });
        }
    };
    const decideCapture = async (capture: Record<string, unknown>, action: "reject" | "withdraw") => {
        const id = String(capture.id ?? "");
        if (!id || captureBusy)
            return;
        setCaptureBusy(id);
        try {
            const decisionBody = {
                expectedRevision: Number(capture.revision ?? 1),
                ...(captureReason.trim() ? { reason: captureReason.trim() } : {}),
            };
            if (action === "reject") {
                await apiV1("POST", `/v1/evaluations/captures/${encodeURIComponent(id)}/reject`, decisionBody);
            }
            else {
                await apiV1("POST", `/v1/evaluations/captures/${encodeURIComponent(id)}/withdraw`, decisionBody);
            }
            const payload = await apiV1<{
                captures?: Array<Record<string, unknown>>;
            }>("GET", "/v1/evaluations/captures?limit=50");
            setCaptures(payload.captures ?? []);
            setCaptureDetail(null);
            pushToast(action === "reject" ? "Capture proposal rejected." : "Capture proposal withdrawn and dependents invalidated.");
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setCaptureBusy(null);
        }
    };
    const reloadCaptures = async () => {
        const payload = await apiV1<{
            captures?: Array<Record<string, unknown>>;
        }>("GET", "/v1/evaluations/captures?limit=50");
        setCaptures(payload.captures ?? []);
    };
    const createCaptureProposal = async () => {
        if (captureCreateBusy)
            return;
        const sourceId = captureSourceId.trim();
        if (!sourceId) {
            setCaptureCreateError("Source ID is required.");
            return;
        }
        let selection: unknown;
        try {
            selection = JSON.parse(captureSelectionText || "{}");
        }
        catch {
            setCaptureCreateError("Selection must be valid JSON.");
            return;
        }
        if (!selection || typeof selection !== "object" || Array.isArray(selection)) {
            setCaptureCreateError("Selection must be a JSON object.");
            return;
        }
        setCaptureCreateBusy(true);
        setCaptureCreateError("");
        try {
            await apiV1("POST", "/v1/evaluations/captures", {
                source: {
                    kind: captureSourceKind,
                    id: sourceId,
                    ...(captureSourceKind === "evaluation_trial" && captureTrialId.trim() ? { trialId: captureTrialId.trim() } : {}),
                },
                selection,
            });
            await reloadCaptures();
            setCaptureCreateOpen(false);
            setCaptureSourceId("");
            setCaptureTrialId("");
            setCaptureSelectionText("{}");
            pushToast("Capture proposal created. Review its sanitized payload and controls before approval.");
        }
        catch (error) {
            setCaptureCreateError(errorMessage(error));
        }
        finally {
            setCaptureCreateBusy(false);
        }
    };
    const reviewCapture = async (capture: Record<string, unknown>) => {
        const id = String(capture.id ?? "");
        if (!id || captureReviewBusy)
            return;
        let expectedBehavior: unknown;
        let failingControl: unknown;
        let correctedFixture: unknown;
        try {
            expectedBehavior = JSON.parse(captureExpectedBehavior);
            failingControl = JSON.parse(captureFailingControl);
            correctedFixture = JSON.parse(captureCorrectedFixture);
        }
        catch {
            setCaptureReviewError("Expected behavior, failing control and corrected fixture must all be valid JSON.");
            return;
        }
        let destination: Record<string, unknown> | undefined;
        if (captureDestinationSuiteId.trim()) {
            const expectedRevision = Number(captureDestinationRevision);
            if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
                setCaptureReviewError("Destination expected revision must be a non-negative integer.");
                return;
            }
            destination = {
                suiteId: captureDestinationSuiteId.trim(),
                expectedRevision,
            };
        }
        setCaptureReviewBusy(true);
        setCaptureReviewError(null);
        try {
            await apiV1("POST", `/v1/evaluations/captures/${encodeURIComponent(id)}/review`, {
                expectedRevision: Number(capture.revision ?? 1),
                expectedBehavior,
                failingControl,
                correctedFixture,
                ...(destination ? { destination } : {}),
            });
            await reloadCaptures();
            await loadEvaluations();
            setCaptureDetail(null);
            pushToast("Capture reviewed and accepted. Destination suite draft updated if selected; publish explicitly.");
        }
        catch (error) {
            setCaptureReviewError(errorMessage(error));
        }
        finally {
            setCaptureReviewBusy(false);
        }
    };
    const reloadWorker = async () => {
        setWorkerActionError(null);
        const [healthPayload, limitsPayload] = await Promise.allSettled([
            apiV1<unknown>("GET", "/v1/evaluations/worker/health"),
            apiV1<{
                limits?: Record<string, unknown>;
            }>("GET", "/v1/evaluations/worker/limits"),
        ]);
        if (healthPayload.status === "fulfilled")
            setWorkerHealth(healthPayload.value);
        if (limitsPayload.status === "fulfilled") {
            const limits = limitsPayload.value.limits ?? {};
            setWorkerLimits(limits);
            setLimitRuns(limits.maxConcurrentRuns != null ? String(limits.maxConcurrentRuns) : "");
            setLimitTrials(limits.maxConcurrentTrials != null ? String(limits.maxConcurrentTrials) : "");
            setLimitCost(limits.maxCostUsdPerDay != null ? String(limits.maxCostUsdPerDay) : "");
            setLimitInteractive(limits.reservedInteractiveSlots != null ? String(limits.reservedInteractiveSlots) : "");
            setLimitPaused(Boolean(limits.paused));
        }
        if (healthPayload.status === "rejected")
            setWorkerActionError(errorMessage(healthPayload.reason));
        if (limitsPayload.status === "rejected")
            setWorkerActionError(errorMessage(limitsPayload.reason));
    };
    const saveWorkerLimits = async () => {
        if (workerActionBusy)
            return;
        const maxConcurrentRuns = Number(limitRuns);
        const maxConcurrentTrials = Number(limitTrials);
        const maxCostUsdPerDay = Number(limitCost);
        const reservedInteractiveSlots = Number(limitInteractive);
        if (!Number.isInteger(maxConcurrentRuns) || maxConcurrentRuns < 1 ||
            !Number.isInteger(maxConcurrentTrials) || maxConcurrentTrials < 1 ||
            !Number.isFinite(maxCostUsdPerDay) || maxCostUsdPerDay < 0 ||
            !Number.isInteger(reservedInteractiveSlots) || reservedInteractiveSlots < 0) {
            setWorkerActionError("Concurrency limits must be positive integers; cost must be non-negative; reserved slots must be a non-negative integer.");
            return;
        }
        setWorkerActionBusy("limits");
        setWorkerActionError(null);
        try {
            await apiV1("PUT", "/v1/evaluations/worker/limits", {
                maxConcurrentRuns,
                maxConcurrentTrials,
                maxCostUsdPerDay,
                reservedInteractiveSlots,
                paused: limitPaused,
            });
            await reloadWorker();
            pushToast(`Evaluation worker limits saved${limitPaused ? " · queue paused" : ""}.`);
        }
        catch (error) {
            setWorkerActionError(errorMessage(error));
        }
        finally {
            setWorkerActionBusy(null);
        }
    };
    const reconcileWorker = async () => {
        if (workerActionBusy)
            return;
        setWorkerActionBusy("reconcile");
        setWorkerActionError(null);
        try {
            const result = await apiV1<unknown>("POST", "/v1/evaluations/worker/reconcile", {});
            setWorkerActionResult(result);
            await reloadWorker();
            pushToast("Evaluation worker reconciliation completed.");
        }
        catch (error) {
            setWorkerActionError(errorMessage(error));
        }
        finally {
            setWorkerActionBusy(null);
        }
    };
    const drainWorkerTenant = async () => {
        if (workerActionBusy)
            return;
        setWorkerActionBusy("drain");
        setWorkerActionError(null);
        try {
            const result = await apiV1<unknown>("POST", "/v1/evaluations/worker/drain", {});
            setWorkerActionResult(result);
            setDrainOpen(false);
            await reloadWorker();
            pushToast("Tenant evaluation work drained and paused.");
        }
        catch (error) {
            const message = errorMessage(error);
            setWorkerActionError(message);
            throw new Error(message);
        }
        finally {
            setWorkerActionBusy(null);
        }
    };
    const reloadJudges = async () => {
        const payload = await apiV1<{
            connections?: Array<Record<string, unknown>>;
        }>("GET", "/v1/evaluations/judge-connections");
        setJudgeConnections(payload.connections ?? []);
    };
    const createJudgeConnection = async () => {
        if (judgeBusy)
            return;
        const name = judgeName.trim();
        const provider = judgeProvider.trim();
        const model = judgeModel.trim();
        if (!name || !provider || !model) {
            setJudgeFormError("Name, provider and model are required.");
            return;
        }
        let dataPermissions: unknown;
        let budget: unknown;
        try {
            dataPermissions = JSON.parse(judgeDataPermissions || "{}");
            budget = JSON.parse(judgeBudget || "{}");
        }
        catch {
            setJudgeFormError("Data permissions and budget must be valid JSON.");
            return;
        }
        setJudgeBusy("create");
        setJudgeFormError("");
        try {
            await apiV1("POST", "/v1/evaluations/judge-connections", {
                name,
                provider,
                model,
                ...(judgeBaseUrl.trim() ? { baseUrl: judgeBaseUrl.trim() } : {}),
                ...(judgeApiKey ? { apiKey: judgeApiKey } : {}),
                enabled: judgeEnabled,
                dataPermissions,
                budget,
            });
            await reloadJudges();
            setJudgeOpen(false);
            setJudgeName("");
            setJudgeModel("");
            setJudgeBaseUrl("");
            setJudgeApiKey("");
            setJudgeError(null);
            pushToast(`Judge connection “${name}” created.`);
        }
        catch (error) {
            setJudgeFormError(errorMessage(error));
        }
        finally {
            setJudgeBusy(null);
        }
    };
    const toggleJudgeConnection = async (connection: Record<string, unknown>) => {
        const id = String(connection.id ?? "");
        if (!id || judgeBusy)
            return;
        setJudgeBusy(`toggle:${id}`);
        setJudgeError(null);
        try {
            await apiV1("PUT", `/v1/evaluations/judge-connections/${encodeURIComponent(id)}`, {
                expectedRevision: Number(connection.revision ?? 1),
                enabled: !(connection.enabled === true),
            });
            await reloadJudges();
            pushToast(`Judge connection ${connection.enabled === true ? "disabled" : "enabled"}.`);
        }
        catch (error) {
            setJudgeError(errorMessage(error));
        }
        finally {
            setJudgeBusy(null);
        }
    };
    const openJudgeManage = async (connection: Record<string, unknown>) => {
        const id = String(connection.id ?? "");
        if (!id)
            return;
        setJudgeCalibrationError(null);
        setCalGraderRef("");
        setCalRubricDigest("");
        setCalPromptDigest("");
        setCalCorpusDigest("");
        setCalSamples("[]");
        setCalDataSent('{"allowedFields":["finalOutput"],"fieldsSent":["finalOutput"],"redactionCount":0}');
        setCalReviewNote("");
        setJudgeManage({ connection, calibrations: [] });
        try {
            const payload = await apiV1<{
                calibrations?: Array<Record<string, unknown>>;
            }>("GET", `/v1/evaluations/judge-connections/${encodeURIComponent(id)}/calibrations`);
            setJudgeManage({ connection, calibrations: payload.calibrations ?? [] });
        }
        catch (error) {
            setJudgeCalibrationError(errorMessage(error));
        }
    };
    const createJudgeCalibration = async () => {
        if (!judgeManage || judgeCalibrationBusy)
            return;
        const connectionId = String(judgeManage.connection.id ?? "");
        let labeledSamples: unknown;
        let dataSent: unknown;
        try {
            labeledSamples = JSON.parse(calSamples || "[]");
            dataSent = JSON.parse(calDataSent || "{}");
        }
        catch {
            setJudgeCalibrationError("Labeled samples and dataSent must be valid JSON.");
            return;
        }
        if (!Array.isArray(labeledSamples)) {
            setJudgeCalibrationError("Labeled samples must be a JSON array.");
            return;
        }
        setJudgeCalibrationBusy("create");
        setJudgeCalibrationError(null);
        try {
            await apiV1("POST", `/v1/evaluations/judge-connections/${encodeURIComponent(connectionId)}/calibrations`, {
                ...(calGraderRef.trim() ? { graderRef: calGraderRef.trim() } : {}),
                rubricDigest: calRubricDigest.trim(),
                promptDigest: calPromptDigest.trim(),
                corpusDigest: calCorpusDigest.trim(),
                labeledSamples,
                dataSent,
            });
            const payload = await apiV1<{
                calibrations?: Array<Record<string, unknown>>;
            }>("GET", `/v1/evaluations/judge-connections/${encodeURIComponent(connectionId)}/calibrations`);
            setJudgeManage({ connection: judgeManage.connection, calibrations: payload.calibrations ?? [] });
            pushToast("Judge calibration created.");
        }
        catch (error) {
            setJudgeCalibrationError(errorMessage(error));
        }
        finally {
            setJudgeCalibrationBusy(null);
        }
    };
    const reviewJudgeCalibration = async (calibration: Record<string, unknown>, decision: "approved" | "rejected") => {
        if (!judgeManage || judgeCalibrationBusy)
            return;
        const id = String(calibration.id ?? "");
        const connectionId = String(judgeManage.connection.id ?? "");
        if (!id)
            return;
        setJudgeCalibrationBusy(`${decision}:${id}`);
        setJudgeCalibrationError(null);
        try {
            await apiV1("POST", `/v1/evaluations/judge-calibrations/${encodeURIComponent(id)}/review`, {
                decision,
                ...(calReviewNote.trim() ? { note: calReviewNote.trim() } : {}),
            });
            const payload = await apiV1<{
                calibrations?: Array<Record<string, unknown>>;
            }>("GET", `/v1/evaluations/judge-connections/${encodeURIComponent(connectionId)}/calibrations`);
            setJudgeManage({ connection: judgeManage.connection, calibrations: payload.calibrations ?? [] });
            pushToast(`Judge calibration ${decision}.`);
        }
        catch (error) {
            setJudgeCalibrationError(errorMessage(error));
        }
        finally {
            setJudgeCalibrationBusy(null);
        }
    };
    if (runtimeMode === "live") {
        const catalogSections: Array<{
            kind: "suites" | "datasets" | "graders";
            title: string;
            rows: Array<Record<string, unknown>>;
        }> = [
            { kind: "suites", title: "Suites", rows: resources.suites },
            { kind: "datasets", title: "Datasets", rows: resources.datasets },
            { kind: "graders", title: "Graders", rows: resources.graders },
        ];
        const totalResources = resources.suites.length + resources.datasets.length + resources.graders.length;
        return (<>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Evaluations</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button type="button" disabled={!canManage} title={!canManage ? "Author access is required to create evaluation resources" : undefined} onClick={() => {
                setNewKind("suites");
                setNewName("");
                setNewPayload(starterSuitePayloadText);
                setFormError("");
                setNewOpen(true);
            }}>
              New evaluation resource
            </Button>
          </PageHeaderActions>
        </PageHeader>
        <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 14 }}>
          <Tabs value={evalSection} onValueChange={(value) => void loadEvalSection(value as "catalog" | "compare" | "gates" | "captures" | "worker")}>
            <TabsList aria-label="Evaluation sections">
              <TabsTrigger value="catalog">Catalog &amp; runs</TabsTrigger>
              <TabsTrigger value="compare">Compare</TabsTrigger>
              <TabsTrigger value="gates">Gates &amp; mappings</TabsTrigger>
              <TabsTrigger value="captures">Captures</TabsTrigger>
              <TabsTrigger value="worker">Worker health</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button type="button" size="sm" variant="ghost" onClick={() => {
                void loadEvaluations();
                void loadEvalSection(evalSection);
            }}>
            Refresh
          </Button>
        </div>
        {evalSection !== "catalog" && evalSectionError ? (<Notice tone="warning" role="alert" style={{ marginBottom: 14 }}><div>{evalSectionError}</div></Notice>) : null}
        {evalSection === "catalog" ? (<>
        {liveError ? (<Notice tone="warning" style={{ marginBottom: 14 }}><div>Evaluation data could not be fully loaded: {liveError}</div></Notice>) : null}
        {runStatus ? <Notice tone="info" style={{ marginBottom: 14 }}>{runStatus}</Notice> : null}
        {loadingLive ? (<Loading label="Loading evaluations…"/>) : totalResources === 0 ? (<EmptyState icon={<Icon name="FlaskConical" size={20}/>} title="No evaluation suites yet" description="Create a suite, dataset or grader to get started." actions={<>{<Button type="button" onClick={() => setNewOpen(true)} disabled={!canManage}>
                New evaluation resource
              </Button>}</>}/>) : (<div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="p-4"><div className="text-xs text-muted-foreground">Suites</div><div className="mt-1 text-2xl font-semibold tracking-tight">{resources.suites.length}</div></Card>
              <Card className="p-4"><div className="text-xs text-muted-foreground">Datasets</div><div className="mt-1 text-2xl font-semibold tracking-tight">{resources.datasets.length}</div></Card>
              <Card className="p-4"><div className="text-xs text-muted-foreground">Graders</div><div className="mt-1 text-2xl font-semibold tracking-tight">{resources.graders.length}</div></Card>
            </div>
            {catalogSections.map((section) => (<Card key={section.kind} className="p-4">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold leading-tight">{section.title}</h2>
                  </div>
                  <StatusPill status={"neutral"} tone={"neutral"} label={section.rows.length}/>
                </div>
                {section.rows.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No {section.title.toLowerCase()} yet.</p>) : (<div>
                    <Table>
                      <TableHeader>
                        <TableRow><TableHead>Name</TableHead><TableHead>Latest revision</TableHead><TableHead>Status</TableHead><TableHead aria-label="Actions"/></TableRow>
                      </TableHeader>
                      <TableBody>
                        {section.rows.map((resource) => {
                                const id = String(resource.id ?? "");
                                const status = String(resource.latestStatus ?? "draft");
                                return (<TableRow key={id}>
                              <TableCell>
                                <div className="text-sm font-medium">{String(resource.name ?? "Resource")}</div>
                                <div className="font-mono text-xs text-muted-foreground">{id}</div>
                              </TableCell>
                              <TableCell>{String(resource.latestRevision ?? "—")}</TableCell>
                              <TableCell><StatusPill status={status === "published" ? "success" : "warning"} tone={status === "published" ? "success" : "warning"} label={status}/></TableCell>
                              <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                {status !== "published" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || busyId === `${section.kind}:${id}`} onClick={() => void publishResource(section.kind, resource)}>
                                    {busyId === `${section.kind}:${id}` ? "Publishing…" : "Publish"}
                                  </Button>) : null}
                                {section.kind === "suites" && status === "published" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || busyId === `run:${id}`} onClick={() => void startMockRun(resource)}>
                                    {busyId === `run:${id}` ? "Starting…" : "Run mock"}
                                  </Button>) : null}
                              </TableCell>
                            </TableRow>);
                            })}
                      </TableBody>
                    </Table>
                  </div>)}
              </Card>))}
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Evaluation runs</h2>
                </div>
                <StatusPill status={"neutral"} tone={"neutral"} label={resources.runs.length}/>
              </div>
              {resources.runs.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No evaluation runs yet.</p>) : (<div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Run</TableHead><TableHead>Status</TableHead><TableHead>Trials</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {resources.runs.map((run) => (<TableRow key={String(run.id)}>
                          <TableCell className="font-mono text-xs">{String(run.id ?? "").slice(0, 18)}</TableCell>
                          <TableCell><StatusPill status={run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "warning"} tone={run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "warning"} label={String(run.status ?? "queued")}/></TableCell>
                          <TableCell>{String(run.completedTrials ?? 0)} / {String(run.totalTrials ?? 0)}</TableCell>
                        </TableRow>))}
                    </TableBody>
                  </Table>
                </div>)}
            </Card>
          </div>)}
        </>) : evalSection === "compare" ? (<div className="flex flex-col gap-4">
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Compare evaluation runs</h2>
                </div>
                <Icon name="BarChart3" size={18}/>
              </div>
              {resources.runs.length < 2 ? (<Notice tone="info" style={{ marginBottom: 12 }}><div>Run at least two evaluations to compare results.</div></Notice>) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Baseline run ID">
                  <Input aria-label="Baseline run ID" list="eval-run-ids" value={baselineRunId} onChange={(event) => setBaselineRunId(event.target.value)} placeholder="run UUID"/>
                </Field>
                <Field label="Candidate run ID">
                  <Input aria-label="Candidate run ID" list="eval-run-ids" value={candidateRunId} onChange={(event) => setCandidateRunId(event.target.value)} placeholder="run UUID"/>
                </Field>
              </div>
              <datalist id="eval-run-ids">
                {resources.runs.map((run) => (<option key={String(run.id)} value={String(run.id ?? "")}>
                    {String(run.suiteName ?? run.suiteId ?? "Run")} · {String(run.status ?? "")}
                  </option>))}
              </datalist>
              {resources.runs.length > 0 ? (<div className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 12 }}>
                  <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Recent runs</div>
                  <div className="flex flex-col gap-4" style={{ gap: 6 }}>
                    {resources.runs.slice(0, 8).map((run) => (<div key={String(run.id)} className="flex flex-wrap items-center gap-2" style={{ gap: 8 }}>
                        <span className="font-mono text-xs" style={{ fontSize: 12 }}>{String(run.id ?? "")}</span>
                        <span className="text-xs text-muted-foreground">
                          {String(run.status ?? "queued")} · {String(run.completedTrials ?? 0)}/{String(run.totalTrials ?? 0)} trials
                        </span>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setBaselineRunId(String(run.id ?? ""))}>
                          Set baseline
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setCandidateRunId(String(run.id ?? ""))}>
                          Set candidate
                        </Button>
                      </div>))}
                  </div>
                </div>) : null}
              <Field label="Compared variable (optional)" hint="e.g. model, prompt, version">
                <Input aria-label="Compared variable (optional)" style={{ maxWidth: 320 }} value={compareVariable} onChange={(event) => setCompareVariable(event.target.value)} placeholder="e.g. model"/>
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" onClick={() => void compareRuns()} disabled={gateBusy === "compare"}>
                  {gateBusy === "compare" ? "Comparing…" : "Compare runs"}
                </Button>
              </div>
            </Card>
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Pin paired experiment</h2>
                </div>
              </div>
              {experimentError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{experimentError}</div></Notice>) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Experiment name">
                  <Input aria-label="Experiment name" value={experimentName} onChange={(event) => setExperimentName(event.target.value)} placeholder="e.g. prompt-v2-vs-v1"/>
                </Field>
                <Field label="Variable">
                  <Select value={experimentVariable} onValueChange={setExperimentVariable}>
                    <SelectTrigger id="experiment-variable" aria-label="Variable">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["unspecified", "model", "prompt", "target", "dataset", "grader"].map((variable) => (<SelectItem key={variable} value={variable}>{variable}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" onClick={() => void createExperiment()} disabled={experimentBusy}>
                  {experimentBusy ? "Pinning…" : "Pin experiment"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  Baseline {baselineRunId || "—"} → Candidate {candidateRunId || "—"}
                </span>
              </div>
            </Card>
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Baselines</h2>
                </div>
                <Icon name="BarChart3" size={18}/>
              </div>
              {baselinesError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{baselinesError}</div></Notice>) : null}
              <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
                <Select value={baselinesSuiteId || "__empty__"} onValueChange={(value) => {
                    const suiteId = value === "__empty__" ? "" : value;
                    setBaselinesSuiteId(suiteId);
                    void loadBaselines(suiteId);
                }}>
                  <SelectTrigger className="min-w-60" aria-label="Baseline suite">
                    <SelectValue placeholder="Choose suite…"/>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__empty__">Choose suite…</SelectItem>
                    {resources.suites.map((suite) => (<SelectItem key={String(suite.id)} value={String(suite.id)}>
                        {String(suite.name ?? suite.id)} · {String(suite.latestStatus ?? "draft")}
                      </SelectItem>))}
                  </SelectContent>
                </Select>
                <Button type="button" size="sm" variant="ghost" onClick={() => void loadBaselines(baselinesSuiteId)} disabled={!baselinesSuiteId || baselinesLoading}>
                  {baselinesLoading ? "Loading…" : "Refresh baselines"}
                </Button>
                {baselinesData?.active ? (<StatusPill status={"success"} tone={"success"} label={<>
                    Active r{String(baselinesData.active.revision)} · run {String(baselinesData.active.runId ?? "").slice(0, 12)}</>}/>) : baselinesData ? (<StatusPill status={"neutral"} tone={"neutral"} label={<>No active baseline</>}/>) : null}
              </div>
              {baselinesData && baselinesData.history.length > 0 ? (<div style={{ marginBottom: 12 }}>
                  <Table>
                    <TableHeader><TableRow><TableHead>Revision</TableHead><TableHead>Run</TableHead><TableHead>Label</TableHead><TableHead>Active</TableHead><TableHead>Created</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {baselinesData.history.map((baseline) => (<TableRow key={String(baseline.id ?? baseline.revision)}>
                          <TableCell>r{String(baseline.revision ?? "—")}</TableCell>
                          <TableCell className="font-mono text-xs">{String(baseline.runId ?? "").slice(0, 16)}</TableCell>
                          <TableCell>{String(baseline.label ?? "—")}</TableCell>
                          <TableCell>{baseline.isActive === true ? <StatusPill status={"success"} tone={"success"} label={<>Active</>}/> : "Superseded"}</TableCell>
                          <TableCell>{String(baseline.createdAt ?? "—")}</TableCell>
                        </TableRow>))}
                    </TableBody>
                  </Table>
                </div>) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Run ID to promote">
                  <Input aria-label="Run ID to promote" value={baselineRunId} onChange={(event) => setBaselineRunId(event.target.value)} placeholder={candidateRunId || "completed evaluation run ID"}/>
                </Field>
                <Field label="Label (optional)">
                  <Input aria-label="Label (optional)" value={baselineLabel} onChange={(event) => setBaselineLabel(event.target.value)} placeholder="baseline-r1"/>
                </Field>
                <Field label="Note (optional)">
                  <Input aria-label="Note (optional)" value={baselineNote} onChange={(event) => setBaselineNote(event.target.value)} placeholder="why this run is the baseline"/>
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={() => void promoteBaseline()} disabled={baselineBusy || !baselinesSuiteId}>
                  {baselineBusy ? "Promoting…" : "Promote as baseline"}
                </Button>
              </div>
            </Card>
            {experiments.length > 0 ? (<Card className="p-4">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold leading-tight">Experiments</h2>
                  </div>
                  <StatusPill status={"neutral"} tone={"neutral"} label={experiments.length}/>
                </div>
                <div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Experiment</TableHead><TableHead>Variable</TableHead><TableHead>Baseline run</TableHead><TableHead>Candidate run</TableHead><TableHead>Created</TableHead><TableHead aria-label="Actions"/></TableRow></TableHeader>
                    <TableBody>
                      {experiments.map((experiment) => (<TableRow key={String(experiment.id)}>
                          <TableCell className="font-mono text-xs">{String(experiment.id ?? "").slice(0, 18)}</TableCell>
                          <TableCell>{String(experiment.variable ?? "—")}</TableCell>
                          <TableCell className="font-mono text-xs">{String(experiment.baselineRunId ?? "").slice(0, 12)}</TableCell>
                          <TableCell className="font-mono text-xs">{String(experiment.candidateRunId ?? "").slice(0, 12)}</TableCell>
                          <TableCell>{String(experiment.createdAt ?? "—")}</TableCell>
                          <TableCell style={{ textAlign: "right" }}>
                            <Button type="button" size="sm" variant="ghost" onClick={() => void viewExperimentComparison(experiment)}>
                              Comparison
                            </Button>
                          </TableCell>
                        </TableRow>))}
                    </TableBody>
                  </Table>
                </div>
              </Card>) : null}
          </div>) : evalSection === "gates" ? (<div className="flex flex-col gap-4">
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Evaluation gate policies</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" disabled={!canManage} onClick={() => {
                    setGateName("");
                    setGateError("");
                    setGateOpen(true);
                }}>
                    New gate policy
                  </Button>
                </div>
              </div>
              {evalSectionLoading ? (<Loading label="Loading gate policies…"/>) : gatePolicies.length === 0 ? (<EmptyState icon={<Icon name="ShieldCheck" size={20}/>} title="No evaluation gate policies" description="Create and publish a gate policy." actions={<>{<Button type="button" onClick={() => setGateOpen(true)} disabled={!canManage}>
                      New gate policy
                    </Button>}</>}/>) : (<div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Policy</TableHead><TableHead>Latest revision</TableHead><TableHead>Status</TableHead><TableHead>Updated</TableHead><TableHead aria-label="Actions"/></TableRow></TableHeader>
                    <TableBody>
                      {gatePolicies.map((policy) => {
                        const id = String(policy.id ?? "");
                        const status = String(policy.latestStatus ?? "draft");
                        return (<TableRow key={id}>
                            <TableCell>
                              <div className="text-sm font-medium">{String(policy.name ?? "Gate policy")}</div>
                              <div className="font-mono text-xs text-muted-foreground">{id}</div>
                            </TableCell>
                            <TableCell>r{String(policy.latestRevision ?? "—")}</TableCell>
                            <TableCell><StatusPill status={status === "published" ? "success" : "warning"} tone={status === "published" ? "success" : "warning"} label={status}/></TableCell>
                            <TableCell>{String(policy.updatedAt ?? "—")}</TableCell>
                            <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <Button type="button" size="sm" variant="ghost" onClick={() => void inspectGatePolicy(policy)}>
                                Inspect
                              </Button>
                              {status !== "published" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || Boolean(gateBusy)} onClick={() => void publishGatePolicy(policy)}>
                                  {gateBusy === `publish:${id}` ? "Publishing…" : "Publish"}
                                </Button>) : null}
                              <Button type="button" size="sm" variant="ghost" disabled={!canManage} onClick={() => {
                                setGateBindTarget({ id, name: String(policy.name ?? "Gate policy") });
                                setGateBindAgentId("");
                                setGateBindRevision(String(policy.latestRevision ?? 1));
                                setGateBindError(null);
                            }}>
                                Bind
                              </Button>
                              <Button type="button" size="sm" variant="ghost" disabled={!canManage || Boolean(gateBusy)} onClick={() => void archiveGatePolicy(policy)}>
                                Archive
                              </Button>
                            </TableCell>
                          </TableRow>);
                    })}
                    </TableBody>
                  </Table>
                </div>)}
            </Card>
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Target mappings</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" disabled={!canManage} onClick={() => {
                    setTargetName("");
                    setTargetFormError("");
                    setTargetOpen(true);
                }}>
                    New target mapping
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void reloadTargetMappings().catch((error) => setTargetMappingsError(errorMessage(error)))}>
                    Refresh
                  </Button>
                </div>
              </div>
              {targetMappingsError ? (<Notice tone="warning" role="alert" style={{ marginBottom: 12 }}><div>{targetMappingsError}</div></Notice>) : null}
              {targetMappings.length === 0 ? (<EmptyState icon={<Icon name="ShieldCheck" size={20}/>} title="No target mappings" description="Create a target mapping to get started." actions={<>{<Button type="button" onClick={() => setTargetOpen(true)} disabled={!canManage}>
                      New target mapping
                    </Button>}</>}/>) : (<div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Mapping</TableHead><TableHead>Latest revision</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead aria-label="Actions"/></TableRow></TableHeader>
                    <TableBody>
                      {targetMappings.map((mapping) => {
                        const id = String(mapping.id ?? "");
                        const latestRevision = Number(mapping.latestRevision ?? 0);
                        const status = String(mapping.latestStatus ?? "draft");
                        const busyKey = `${id}:${latestRevision}`;
                        return (<TableRow key={id}>
                            <TableCell>
                              <div className="text-sm font-medium">{String(mapping.name ?? "Target mapping")}</div>
                              <div className="font-mono text-xs text-muted-foreground">{id}</div>
                            </TableCell>
                            <TableCell>{latestRevision > 0 ? `r${latestRevision}` : "—"}</TableCell>
                            <TableCell>
                              <StatusPill status={status === "approved" ? "success" : status === "revoked" ? "danger" : "warning"} tone={status === "approved" ? "success" : status === "revoked" ? "danger" : "warning"} label={status}/>
                            </TableCell>
                            <TableCell>{String(mapping.createdAt ?? "—")}</TableCell>
                            <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <Button type="button" size="sm" variant="ghost" onClick={() => void inspectTargetMapping(mapping)}>
                                Inspect
                              </Button>
                              {latestRevision > 0 && status !== "approved" && status !== "revoked" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || Boolean(targetMappingsBusy)} onClick={() => void decideTargetMappingRevision(mapping, latestRevision, "approve")}>
                                  {targetMappingsBusy === `approve:${busyKey}` ? "Approving…" : "Approve"}
                                </Button>) : null}
                              {latestRevision > 0 && status === "approved" ? (<Button type="button" size="sm" variant="ghost" disabled={!canManage || Boolean(targetMappingsBusy)} onClick={() => void decideTargetMappingRevision(mapping, latestRevision, "revoke")}>
                                  {targetMappingsBusy === `revoke:${busyKey}` ? "Revoking…" : "Revoke"}
                                </Button>) : null}
                            </TableCell>
                          </TableRow>);
                    })}
                    </TableBody>
                  </Table>
                </div>)}
            </Card>
          </div>) : evalSection === "captures" ? (<Card className="p-4">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold leading-tight">Evaluation captures</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={"neutral"} tone={"neutral"} label={captures.length}/>
                <Button type="button" size="sm" disabled={!canManage} onClick={() => {
                    setCaptureCreateError("");
                    setCaptureSourceKind("evaluation_trial");
                    setCaptureSourceId("");
                    setCaptureTrialId("");
                    setCaptureSelectionText("{}");
                    setCaptureCreateOpen(true);
                }}>
                  New capture proposal
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => void reloadCaptures().catch((error) => setEvalSectionError(errorMessage(error)))}>
                  Refresh
                </Button>
              </div>
            </div>
            {evalSectionLoading ? (<Loading label="Loading captures…"/>) : captures.length === 0 ? (<EmptyState icon={<Icon name="FlaskConical" size={20}/>} title="No capture proposals" description="Capture proposals appear from failed runs or trials."/>) : (<div>
                <Table>
                  <TableHeader><TableRow><TableHead>Capture</TableHead><TableHead>Source</TableHead><TableHead>Status</TableHead><TableHead>Revision</TableHead><TableHead>Expires</TableHead><TableHead aria-label="Actions"/></TableRow></TableHeader>
                  <TableBody>
                    {captures.map((capture) => {
                        const id = String(capture.id ?? "");
                        const status = String(capture.status ?? "pending_review");
                        const pending = status === "pending_review";
                        const withdrawable = pending || status === "approved";
                        return (<TableRow key={id}>
                          <TableCell>
                            <div className="font-mono text-sm font-medium">{id.slice(0, 18)}</div>
                            <div className="text-xs text-muted-foreground">{String(capture.provenanceRef ?? "")}</div>
                          </TableCell>
                          <TableCell>{String(capture.sourceKind ?? "—")}</TableCell>
                          <TableCell>
                            <StatusPill status={status === "approved" ? "success" : status === "rejected" || status === "withdrawn" || status === "expired" ? "danger" : "warning"} tone={status === "approved" ? "success" : status === "rejected" || status === "withdrawn" || status === "expired" ? "danger" : "warning"} label={status}/>
                          </TableCell>
                          <TableCell>r{String(capture.revision ?? 1)}</TableCell>
                          <TableCell>{String(capture.expiresAt ?? "—")}</TableCell>
                          <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <Button type="button" size="sm" variant="ghost" onClick={() => void inspectCapture(capture)}>
                              Inspect
                            </Button>
                            {pending ? (<Button type="button" size="sm" variant="ghost" disabled={!canManage || captureBusy === id} onClick={() => {
                                    setCaptureDetail({ id, detail: capture });
                                    setCaptureReason("");
                                }}>
                                Reject
                              </Button>) : null}
                            {withdrawable ? (<Button type="button" size="sm" variant="ghost" disabled={!canManage || captureBusy === id} onClick={() => {
                                    setCaptureDetail({ id, detail: capture });
                                    setCaptureReason("");
                                }}>
                                Withdraw
                              </Button>) : null}
                          </TableCell>
                        </TableRow>);
                    })}
                  </TableBody>
                </Table>
              </div>)}
          </Card>) : evalSection === "worker" ? (<div className="flex flex-col gap-4">
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Evaluation worker health & limits</h2>
                </div>
                <Icon name="Server" size={18}/>
              </div>
              {workerActionError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{workerActionError}</div></Notice>) : null}
              {evalSectionLoading ? (<Loading label="Loading worker health…"/>) : workerHealth ? (<CodeBlock code={JSON.stringify(workerHealth, null, 2)}/>) : (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>Worker health is unavailable. Check server configuration or retry.</p>)}
              <div className="rounded-md border bg-muted/40 p-3" style={{ marginTop: 14 }}>
                <div className="text-sm font-medium" style={{ marginBottom: 8 }}>Tenant admission limits</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Max concurrent runs">
                    <Input aria-label="Max concurrent runs" inputMode="numeric" value={limitRuns} onChange={(event) => setLimitRuns(event.target.value)} disabled={Boolean(workerActionBusy)}/>
                  </Field>
                  <Field label="Max concurrent trials">
                    <Input aria-label="Max concurrent trials" inputMode="numeric" value={limitTrials} onChange={(event) => setLimitTrials(event.target.value)} disabled={Boolean(workerActionBusy)}/>
                  </Field>
                  <Field label="Max cost USD per day" hint="0 = unlimited">
                    <Input aria-label="Max cost USD per day" inputMode="decimal" value={limitCost} onChange={(event) => setLimitCost(event.target.value)} disabled={Boolean(workerActionBusy)}/>
                  </Field>
                  <Field label="Reserved interactive slots">
                    <Input aria-label="Reserved interactive slots" inputMode="numeric" value={limitInteractive} onChange={(event) => setLimitInteractive(event.target.value)} disabled={Boolean(workerActionBusy)}/>
                  </Field>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Checkbox id="worker-limit-paused" checked={limitPaused} onCheckedChange={(checked) => setLimitPaused(checked === true)} disabled={Boolean(workerActionBusy)}/>
                  <Label htmlFor="worker-limit-paused" className="font-normal">Pause evaluation admission for this tenant</Label>
                </div>
                <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
                  <Button type="button" onClick={() => void saveWorkerLimits()} disabled={!canManage || Boolean(workerActionBusy)}>
                    {workerActionBusy === "limits" ? "Saving…" : "Save limits"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => void reconcileWorker()} disabled={!canManage || Boolean(workerActionBusy)}>
                    {workerActionBusy === "reconcile" ? "Reconciling…" : "Reconcile leases"}
                  </Button>
                  <Button type="button" variant="destructive" onClick={() => setDrainOpen(true)} disabled={!canManage || Boolean(workerActionBusy)}>
                    Drain tenant
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => void reloadWorker()} disabled={Boolean(workerActionBusy)}>
                    Refresh
                  </Button>
                </div>
                {workerLimits ? (<p className="text-xs text-muted-foreground" style={{ marginTop: 8 }}>
                    Server limits: runs {String(workerLimits.maxConcurrentRuns ?? "—")} · trials {String(workerLimits.maxConcurrentTrials ?? "—")} · cost/day {String(workerLimits.maxCostUsdPerDay ?? "unlimited")} · paused {workerLimits.paused === true ? "yes" : "no"}
                  </p>) : null}
                {workerActionResult !== null ? (<CodeBlock code={JSON.stringify(workerActionResult, null, 2)}/>) : null}
              </div>
            </Card>

            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold leading-tight">Calibrated judge connections</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" onClick={() => { setJudgeFormError(""); setJudgeOpen(true); }}>
                    New judge connection
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void reloadJudges().catch((error) => setJudgeError(errorMessage(error)))}>
                    Refresh
                  </Button>
                </div>
              </div>
              {judgeError ? (<Notice tone="warning" role="alert" style={{ marginBottom: 12 }}><div>{judgeError}</div></Notice>) : null}
              {judgeConnections.length === 0 ? (<EmptyState icon={<Icon name="ShieldCheck" size={20}/>} title="No judge connections" description="Create a judge connection and calibrate it." actions={<>{<Button type="button" onClick={() => setJudgeOpen(true)}>New judge connection</Button>}</>}/>) : (<div>
                  <Table>
                    <TableHeader><TableRow><TableHead>Connection</TableHead><TableHead>Provider / model</TableHead><TableHead>Revision</TableHead><TableHead>Status</TableHead><TableHead>Key</TableHead><TableHead aria-label="Actions"/></TableRow></TableHeader>
                    <TableBody>
                      {judgeConnections.map((connection) => {
                        const id = String(connection.id ?? "");
                        return (<TableRow key={id}>
                            <TableCell>
                              <div className="text-sm font-medium">{String(connection.name ?? "Judge")}</div>
                              <div className="font-mono text-xs text-muted-foreground">{id}</div>
                            </TableCell>
                            <TableCell>{String(connection.provider ?? "—")} · <span className="font-mono text-xs">{String(connection.model ?? "—")}</span></TableCell>
                            <TableCell>r{String(connection.revision ?? 1)}</TableCell>
                            <TableCell><StatusPill status={connection.enabled === true ? "success" : "neutral"} tone={connection.enabled === true ? "success" : "neutral"} label={connection.enabled === true ? "enabled" : "disabled"}/></TableCell>
                            <TableCell>{connection.hasApiKey === true ? "Stored (encrypted)" : "Not set"}</TableCell>
                            <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                              <Button type="button" size="sm" variant="ghost" onClick={() => void openJudgeManage(connection)}>Calibrations</Button>
                              <Button type="button" size="sm" variant="ghost" disabled={!canManage || Boolean(judgeBusy)} onClick={() => void toggleJudgeConnection(connection)}>
                                {judgeBusy === `toggle:${id}` ? "Working…" : connection.enabled === true ? "Disable" : "Enable"}
                              </Button>
                            </TableCell>
                          </TableRow>);
                    })}
                    </TableBody>
                  </Table>
                </div>)}
            </Card>
          </div>) : null}

        <Dialog open={judgeOpen} onOpenChange={next => {
                if (!next) {
                    (() => setJudgeOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New judge connection"}</DialogTitle><DialogDescription>{"Keys are encrypted server-side."}</DialogDescription></DialogHeader>
          {judgeFormError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{judgeFormError}</div></Notice>) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><Input aria-label={"Name"} value={judgeName} onChange={(event) => setJudgeName(event.target.value)} placeholder="e.g. primary-judge" autoFocus/></Field>
            <Field label="Provider"><Input aria-label={"Provider"} value={judgeProvider} onChange={(event) => setJudgeProvider(event.target.value)} placeholder="openai"/></Field>
            <Field label="Model"><Input aria-label={"Model"} value={judgeModel} onChange={(event) => setJudgeModel(event.target.value)} placeholder="model identifier"/></Field>
            <Field label="Base URL (optional)"><Input aria-label={"Base URL (optional)"} value={judgeBaseUrl} onChange={(event) => setJudgeBaseUrl(event.target.value)} placeholder="Provider default when blank"/></Field>
          </div>
          <PasswordField id="judge-api-key" label="Judge API key" value={judgeApiKey} onChange={event => setJudgeApiKey(event.target.value)} autoComplete="off" placeholder="Paste provider key" hint="Leave empty for keyless providers."/>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox id="judge-enabled" checked={judgeEnabled} onCheckedChange={(checked) => setJudgeEnabled(checked === true)}/>
            <Label htmlFor="judge-enabled" className="font-normal">Enabled</Label>
          </div>
          <Field label="Data permissions (JSON object)" hint='{"allowedFields":["finalOutput"],"requireRedaction":true}'>
            <Textarea aria-label="Data permissions (JSON object)" style={{ minHeight: 100, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={judgeDataPermissions} onChange={(event) => setJudgeDataPermissions(event.target.value)} spellCheck={false}/>
          </Field>
          <Field label="Budget (JSON object)" hint='{"currency":"USD","maxUsdPerRun":1,"maxUsdPerDay":5}'>
            <Textarea aria-label="Budget (JSON object)" style={{ minHeight: 80, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={judgeBudget} onChange={(event) => setJudgeBudget(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setJudgeOpen(false)} disabled={judgeBusy === "create"}>Cancel</Button>
              <Button type="button" onClick={() => void createJudgeConnection()} disabled={judgeBusy === "create"}>
                {judgeBusy === "create" ? "Creating…" : "Create judge connection"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={judgeManage !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (judgeCalibrationBusy)
                            return;
                        setJudgeManage(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{judgeManage ? `Calibrations · ${String(judgeManage.connection.name ?? "Judge")}` : "Judge calibrations"}</DialogTitle><DialogDescription>{"Config changes invalidate prior calibrations."}</DialogDescription></DialogHeader>
          {judgeCalibrationError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{judgeCalibrationError}</div></Notice>) : null}
          {judgeManage ? (<>
              <div className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 12 }}>
                <div className="text-xs text-muted-foreground">
                  {String(judgeManage.connection.provider)} · <span className="font-mono text-xs">{String(judgeManage.connection.model)}</span> · revision r{String(judgeManage.connection.revision ?? 1)} · key {judgeManage.connection.hasApiKey === true ? "stored" : "not set"}
                </div>
              </div>
              <div style={{ marginBottom: 12 }}>
                <Table>
                  <TableHeader><TableRow><TableHead>Calibration</TableHead><TableHead>Grader</TableHead><TableHead>Status</TableHead><TableHead>Report</TableHead><TableHead aria-label="Review"/></TableRow></TableHeader>
                  <TableBody>
                    {judgeManage.calibrations.length === 0 ? (<TableRow><TableCell colSpan={5}><span className="text-muted-foreground" style={{ fontSize: 12.5 }}>No calibrations yet.</span></TableCell></TableRow>) : judgeManage.calibrations.map((calibration) => {
                    const id = String(calibration.id ?? "");
                    const status = String(calibration.status ?? "pending");
                    const report = calibration.report && typeof calibration.report === "object" ? calibration.report as Record<string, unknown> : {};
                    return (<TableRow key={id}>
                          <TableCell className="font-mono text-xs">{id.slice(0, 14)}</TableCell>
                          <TableCell>{String(calibration.graderRef ?? "—")}</TableCell>
                          <TableCell><StatusPill status={status === "qualified" ? "success" : status === "invalidated" || status === "rejected" ? "danger" : "warning"} tone={status === "qualified" ? "success" : status === "invalidated" || status === "rejected" ? "danger" : "warning"} label={status}/></TableCell>
                          <TableCell>{report.qualified === true ? "qualified" : report.qualified === false ? "not qualified" : "—"} · {String(report.accuracy ?? report.score ?? "")}</TableCell>
                          <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {status === "qualified" || status === "passed" ? (<>
                                <Button type="button" size="sm" variant="outline" disabled={Boolean(judgeCalibrationBusy)} onClick={() => void reviewJudgeCalibration(calibration, "approved")}>Approve</Button>
                                <Button type="button" size="sm" variant="ghost" disabled={Boolean(judgeCalibrationBusy)} onClick={() => void reviewJudgeCalibration(calibration, "rejected")}>Reject</Button>
                              </>) : null}
                          </TableCell>
                        </TableRow>);
                })}
                  </TableBody>
                </Table>
              </div>
              <div className="rounded-md border bg-muted/40 p-3">
                <div className="text-sm font-medium" style={{ marginBottom: 8 }}>Create calibration</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Grader ref (optional)"><Input aria-label={"Grader ref (optional)"} value={calGraderRef} onChange={(event) => setCalGraderRef(event.target.value)} placeholder="e.g. refund-rubric"/></Field>
                  <Field label="Rubric digest"><Input aria-label={"Rubric digest"} value={calRubricDigest} onChange={(event) => setCalRubricDigest(event.target.value)} placeholder="sha256 hex"/></Field>
                  <Field label="Prompt digest"><Input aria-label={"Prompt digest"} value={calPromptDigest} onChange={(event) => setCalPromptDigest(event.target.value)} placeholder="sha256 hex"/></Field>
                  <Field label="Corpus digest"><Input aria-label={"Corpus digest"} value={calCorpusDigest} onChange={(event) => setCalCorpusDigest(event.target.value)} placeholder="sha256 hex"/></Field>
                </div>
                <Field label="Labeled samples (JSON array)" hint='[{"expectedPassed":true,"observedPassed":true,"label":"positive"}]'>
                  <Textarea aria-label="Labeled samples (JSON array)" style={{ minHeight: 90, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={calSamples} onChange={(event) => setCalSamples(event.target.value)} spellCheck={false}/>
                </Field>
                <Field label="Data sent (JSON object)">
                  <Textarea aria-label="Data sent (JSON object)" style={{ minHeight: 70, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={calDataSent} onChange={(event) => setCalDataSent(event.target.value)} spellCheck={false}/>
                </Field>
                <Field label="Review note (optional)">
                  <Input aria-label="Review note (optional)" value={calReviewNote} onChange={(event) => setCalReviewNote(event.target.value)} placeholder="calibration accepted"/>
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => void createJudgeCalibration()} disabled={Boolean(judgeCalibrationBusy)}>
                    {judgeCalibrationBusy === "create" ? "Creating…" : "Create calibration"}
                  </Button>
                </div>
              </div>
            </>) : null}
        <DialogFooter>{<Button type="button" variant="outline" onClick={() => setJudgeManage(null)} disabled={Boolean(judgeCalibrationBusy)}>Close</Button>}</DialogFooter></DialogContent></Dialog>

        <ConfirmDialog open={drainOpen} onOpenChange={(open) => {
                if (!open && !workerActionBusy)
                    setDrainOpen(false);
            }} title="Drain tenant evaluation work?" description="Pauses admission and resets unfinished trials." confirmLabel="Drain and pause" busyLabel="Draining…" danger busy={workerActionBusy === "drain"} onConfirm={drainWorkerTenant}>
          <Notice tone="warning">
            <div>Active runs will be reclaimed. Save limits with pause unchecked to resume.</div>
          </Notice>
        </ConfirmDialog>

        <Dialog open={comparisonResult !== null} onOpenChange={next => {
                if (!next) {
                    (() => setComparisonResult(null))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Evaluation comparison"}</DialogTitle><DialogDescription>{"Server-computed. No new trials started."}</DialogDescription></DialogHeader>
          <CodeBlock code={JSON.stringify(comparisonResult ?? {}, null, 2)}/>
        </DialogContent></Dialog>

        <Dialog open={gateOpen} onOpenChange={next => {
                if (!next) {
                    (() => setGateOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New evaluation gate policy"}</DialogTitle><DialogDescription>{"Creates draft revision 1."}</DialogDescription></DialogHeader>
          {gateError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{gateError}</div></Notice>) : null}
          <Field label="Name">
            <Input aria-label="Name" value={gateName} onChange={(event) => setGateName(event.target.value)} placeholder="e.g. Release gate · support agents" autoFocus/>
          </Field>
          <Field label="Policy payload (JSON)" hint="Schema 1.0: allowedModes, expirySeconds, requiredSuites, forbiddenEffects, bindingPolicy.">
            <Textarea aria-label="Policy payload (JSON)" style={{ minHeight: 280, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={gatePayload} onChange={(event) => setGatePayload(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setGateOpen(false)} disabled={gateBusy === "create"}>Cancel</Button>
              <Button type="button" onClick={() => void createGatePolicy()} disabled={gateBusy === "create"}>
                {gateBusy === "create" ? "Creating…" : "Create gate policy"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={gateDetail !== null} onOpenChange={next => {
                if (!next) {
                    (() => setGateDetail(null))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{gateDetail ? `Gate policy · ${gateDetail.name}` : "Gate policy"}</DialogTitle><DialogDescription>{"Revisions and agent bindings."}</DialogDescription></DialogHeader>
          {gateDetail?.detail === null ? (<Loading label="Loading policy detail…"/>) : (<CodeBlock code={JSON.stringify(gateDetail?.detail ?? {}, null, 2)}/>)}
        <DialogFooter>{<Button type="button" variant="outline" onClick={() => setGateDetail(null)}>Close</Button>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={gateBindTarget !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (!gateBindBusy)
                            setGateBindTarget(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{gateBindTarget ? `Bind gate policy · ${gateBindTarget.name}` : "Bind gate policy"}</DialogTitle><DialogDescription>{"The bound revision is pinned."}</DialogDescription></DialogHeader>
          {gateBindError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{gateBindError}</div></Notice>) : null}
          <Field label="Agent (optional)" hint="Blank binds workspace-wide.">
            <Select value={gateBindAgentId || "__empty__"} onValueChange={(value) => setGateBindAgentId(value === "__empty__" ? "" : value)} disabled={gateBindBusy}>
              <SelectTrigger id="gate-bind-agent" aria-label="Agent">
                <SelectValue placeholder="Workspace scope"/>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__empty__">Workspace scope</SelectItem>
                {agents.map((agent) => (<SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Published policy revision">
            <Input aria-label="Published policy revision" inputMode="numeric" value={gateBindRevision} onChange={(event) => setGateBindRevision(event.target.value)} disabled={gateBindBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setGateBindTarget(null)} disabled={gateBindBusy}>Cancel</Button>
              <Button type="button" onClick={() => void bindGatePolicyAction()} disabled={gateBindBusy}>
                {gateBindBusy ? "Binding…" : "Bind policy"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={targetOpen} onOpenChange={next => {
                if (!next) {
                    (() => setTargetOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New evaluation target mapping"}</DialogTitle><DialogDescription>{"Revision 1 starts as draft."}</DialogDescription></DialogHeader>
          {targetFormError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{targetFormError}</div></Notice>) : null}
          <Field label="Name">
            <Input aria-label="Name" value={targetName} onChange={(event) => setTargetName(event.target.value)} placeholder="e.g. sandbox-to-prod" autoFocus/>
          </Field>
          <Field label="Payload (JSON object)" hint="sourceBinding, targetBinding, contractFingerprints, allowedDifferences.">
            <Textarea aria-label="Payload (JSON object)" style={{ minHeight: 240, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={targetPayload} onChange={(event) => setTargetPayload(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setTargetOpen(false)} disabled={targetMappingsBusy === "create"}>Cancel</Button>
              <Button type="button" onClick={() => void createTargetMapping()} disabled={targetMappingsBusy === "create"}>
                {targetMappingsBusy === "create" ? "Creating…" : "Create mapping"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={targetDetail !== null} onOpenChange={next => {
                if (!next) {
                    (() => {
                        if (targetDetailBusy)
                            return;
                        setTargetDetail(null);
                    })();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{targetDetail ? `Target mapping · ${targetDetail.name}` : "Target mapping"}</DialogTitle><DialogDescription>{"New revisions require approval."}</DialogDescription></DialogHeader>
          {targetDetailError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{targetDetailError}</div></Notice>) : null}
          {targetDetail?.detail === null ? (<Loading label="Loading target mapping…"/>) : (<>
              {(() => {
                    const detailObject = (targetDetail?.detail ?? {}) as Record<string, unknown>;
                    const mappingObject = (detailObject.mapping ?? {}) as Record<string, unknown>;
                    const latestRevision = Number(mappingObject.latestRevision ?? 0);
                    const latestStatus = String(mappingObject.latestStatus ?? "draft");
                    return (<div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
                    <StatusPill status={latestStatus === "approved" ? "success" : latestStatus === "revoked" ? "danger" : "warning"} tone={latestStatus === "approved" ? "success" : latestStatus === "revoked" ? "danger" : "warning"} label={<>
                      Latest r{latestRevision || "—"} · {latestStatus}</>}/>
                    {latestRevision > 0 && latestStatus !== "approved" && latestStatus !== "revoked" ? (<Button type="button" size="sm" variant="outline" disabled={!canManage || Boolean(targetMappingsBusy)} onClick={() => void decideTargetMappingRevision({ ...mappingObject, id: mappingObject.id ?? "" }, latestRevision, "approve")}>
                        Approve latest revision
                      </Button>) : null}
                    {latestRevision > 0 && latestStatus === "approved" ? (<Button type="button" size="sm" variant="ghost" disabled={!canManage || Boolean(targetMappingsBusy)} onClick={() => void decideTargetMappingRevision({ ...mappingObject, id: mappingObject.id ?? "" }, latestRevision, "revoke")}>
                        Revoke latest revision
                      </Button>) : null}
                  </div>);
                })()}
              <Field label="New revision payload (JSON object)" hint="Approve the draft to activate it.">
                <Textarea aria-label="New revision payload (JSON object)" style={{ minHeight: 180, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={targetRevisionPayload} onChange={(event) => setTargetRevisionPayload(event.target.value)} spellCheck={false} disabled={Boolean(targetDetailBusy)}/>
              </Field>
              <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 12 }}>
                <Button type="button" variant="outline" onClick={() => void addTargetMappingRevision()} disabled={!canManage || Boolean(targetDetailBusy)}>
                  {targetDetailBusy === "revision" ? "Creating…" : "Create draft revision"}
                </Button>
              </div>
              <CodeBlock code={JSON.stringify(targetDetail?.detail ?? {}, null, 2)}/>
            </>)}
        <DialogFooter>{<Button type="button" variant="outline" onClick={() => setTargetDetail(null)} disabled={Boolean(targetDetailBusy)}>Close</Button>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={captureCreateOpen} onOpenChange={next => {
                if (!next) {
                    (() => setCaptureCreateOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New capture proposal"}</DialogTitle><DialogDescription>{"Secrets and PII are masked. Nothing is published until review."}</DialogDescription></DialogHeader>
          {captureCreateError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{captureCreateError}</div></Notice>) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Source kind">
              <Select value={captureSourceKind} onValueChange={(value) => setCaptureSourceKind(value as "evaluation_trial" | "session")} disabled={captureCreateBusy}>
                <SelectTrigger id="capture-source-kind" aria-label="Source kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="evaluation_trial">evaluation_trial</SelectItem>
                  <SelectItem value="session">session</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Source ID" hint="Evaluation run ID or session ID.">
              <Input aria-label="Source ID" value={captureSourceId} onChange={(event) => setCaptureSourceId(event.target.value)} placeholder="source run/session ID" disabled={captureCreateBusy}/>
            </Field>
            {captureSourceKind === "evaluation_trial" ? (<Field label="Trial ID">
                <Input aria-label="Trial ID" value={captureTrialId} onChange={(event) => setCaptureTrialId(event.target.value)} placeholder="trial ID" disabled={captureCreateBusy}/>
              </Field>) : null}
          </div>
          <Field label="Selection (JSON object)" hint='{"includeTurns": true}'>
            <Textarea aria-label="Selection (JSON object)" style={{ minHeight: 100, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={captureSelectionText} onChange={(event) => setCaptureSelectionText(event.target.value)} spellCheck={false} disabled={captureCreateBusy}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setCaptureCreateOpen(false)} disabled={captureCreateBusy}>Cancel</Button>
              <Button type="button" onClick={() => void createCaptureProposal()} disabled={captureCreateBusy}>
                {captureCreateBusy ? "Creating…" : "Create proposal"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={captureDetail !== null} onOpenChange={next => {
                if (!next) {
                    (() => setCaptureDetail(null))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Capture proposal"}</DialogTitle><DialogDescription>{"Review requires evaluations:review or evaluations:capture."}</DialogDescription></DialogHeader>
          <Field label="Reason (optional)">
            <Input aria-label="Reason (optional)" value={captureReason} onChange={(event) => setCaptureReason(event.target.value)} placeholder="e.g. duplicate of existing regression case" disabled={Boolean(captureBusy)}/>
          </Field>
          {captureReviewError ? (<Notice tone="error" style={{ marginTop: 12 }}><div>{captureReviewError}</div></Notice>) : null}
          {(() => {
                if (!captureDetail)
                    return null;
                const capture = captures.find((entry) => String(entry.id) === captureDetail.id);
                if (!capture || String(capture.status ?? "") !== "pending_review")
                    return null;
                return (<section className="rounded-md border bg-muted/40 p-3" style={{ marginTop: 12 }}>
                <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Review controls</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Expected behavior (JSON)">
                    <Textarea aria-label="Expected behavior (JSON)" style={{ minHeight: 120, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={captureExpectedBehavior} onChange={(event) => setCaptureExpectedBehavior(event.target.value)} spellCheck={false} disabled={captureReviewBusy}/>
                  </Field>
                  <Field label="Failing control fixture (JSON)">
                    <Textarea aria-label="Failing control fixture (JSON)" style={{ minHeight: 120, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={captureFailingControl} onChange={(event) => setCaptureFailingControl(event.target.value)} spellCheck={false} disabled={captureReviewBusy}/>
                  </Field>
                  <Field label="Corrected fixture (JSON)">
                    <Textarea aria-label="Corrected fixture (JSON)" style={{ minHeight: 120, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={captureCorrectedFixture} onChange={(event) => setCaptureCorrectedFixture(event.target.value)} spellCheck={false} disabled={captureReviewBusy}/>
                  </Field>
                  <Field label="Destination suite ID (optional)" hint="Appends a draft case.">
                    <Input aria-label="Destination suite ID (optional)" value={captureDestinationSuiteId} onChange={(event) => setCaptureDestinationSuiteId(event.target.value)} placeholder="suite UUID" disabled={captureReviewBusy}/>
                  </Field>
                  <Field label="Destination expected revision (optional)">
                    <Input aria-label="Destination expected revision (optional)" inputMode="numeric" value={captureDestinationRevision} onChange={(event) => setCaptureDestinationRevision(event.target.value)} placeholder="e.g. 1" disabled={captureReviewBusy}/>
                  </Field>
                </div>
              </section>);
            })()}
          {captureDetail?.detail === null ? (<Loading label="Loading capture detail…"/>) : (<CodeBlock code={JSON.stringify(captureDetail?.detail ?? {}, null, 2)}/>)}
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setCaptureDetail(null)} disabled={Boolean(captureBusy)}>Close</Button>
              {(() => {
                    if (!captureDetail)
                        return null;
                    const capture = captures.find((entry) => String(entry.id) === captureDetail.id);
                    if (!capture)
                        return null;
                    const status = String(capture.status ?? "pending_review");
                    const pending = status === "pending_review";
                    const withdrawable = pending || status === "approved";
                    const revision = Number(capture.revision ?? 1);
                    return (<>
                    {withdrawable ? (<Button type="button" variant="destructive" disabled={!canManage || captureBusy === captureDetail.id || captureReviewBusy} onClick={() => void decideCapture({ ...capture, revision }, "withdraw")}>
                        {captureBusy === captureDetail.id ? "Working…" : "Withdraw capture"}
                      </Button>) : null}
                    {pending ? (<Button type="button" variant="destructive" disabled={!canManage || captureBusy === captureDetail.id || captureReviewBusy} onClick={() => void decideCapture({ ...capture, revision }, "reject")}>
                        Reject capture
                      </Button>) : null}
                    {pending ? (<Button type="button" disabled={!canManage || captureReviewBusy} onClick={() => void reviewCapture({ ...capture, revision })}>
                        {captureReviewBusy ? "Reviewing…" : "Review & accept"}
                      </Button>) : null}
                  </>);
                })()}
            </>}</DialogFooter></DialogContent></Dialog>

        <Dialog open={newOpen} onOpenChange={next => {
                if (!next) {
                    (() => setNewOpen(false))();
                }
            }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"New evaluation resource"}</DialogTitle><DialogDescription>{"Creates a draft. Publish explicitly."}</DialogDescription></DialogHeader>
          {formError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{formError}</div></Notice>) : null}
          <Tabs value={newKind} onValueChange={(value) => {
                const kind = value as "suites" | "datasets" | "graders";
                setNewKind(kind);
                setNewPayload(payloadTemplateFor(kind));
                setFormError("");
            }}>
            <TabsList aria-label="Resource kind">
              {(["suites", "datasets", "graders"] as const).map((kind) => (<TabsTrigger key={kind} value={kind} disabled={creating}>
                  {kind.slice(0, -1)}
                </TabsTrigger>))}
            </TabsList>
          </Tabs>
          <Field label="Name">
            <Input aria-label="Name" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Starter smoke" autoFocus/>
          </Field>
          <Field label="Payload (JSON)">
            <Textarea aria-label="Payload (JSON)" style={{ minHeight: 250, fontFamily: "var(--kt-mono)", fontSize: 12 }} value={newPayload} onChange={(event) => setNewPayload(event.target.value)} spellCheck={false}/>
          </Field>
        <DialogFooter>{<>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)} disabled={creating}>Cancel</Button>
              <Button type="button" onClick={() => void createResource()} disabled={creating}>
                {creating ? "Creating…" : "Create draft"}
              </Button>
            </>}</DialogFooter></DialogContent></Dialog>
      </>);
    }
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Evaluations</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      {fixtureMode === "empty" ? (<EmptyState icon={<Icon name="FlaskConical" size={20}/>} title="No evaluation suites yet" description="Create a suite to get started." actions={<>{<Button type="button" variant="outline" onClick={() => navigate("/agents")}>Open Agents</Button>}</>}/>) : (<div className="flex flex-col gap-4">
          <div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Suite</TableHead>
                  <TableHead>Latest result</TableHead>
                  <TableHead className="hidden md:table-cell">Qualifies</TableHead>
                  <TableHead className="hidden md:table-cell">Last run</TableHead>
                  <TableHead className="hidden md:table-cell" aria-label="Open agent"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fixtureSuites.map((suite) => (<TableRow key={suite.id}>
                    <TableCell>
                      <div className="text-sm font-medium">{suite.name}</div>
                      <div className="text-xs text-muted-foreground">{suite.tests} test cases</div>
                    </TableCell>
                    <TableCell><StatusPill status={suite.passed ? "success" : "warning"} tone={suite.passed ? "success" : "warning"} label={suite.result}/></TableCell>
                    <TableCell className="hidden md:table-cell">{suite.target}</TableCell>
                    <TableCell className="hidden md:table-cell">{suite.age}</TableCell>
                    <TableCell className="hidden md:table-cell" style={{ textAlign: "right" }}>
                      <Button type="button" size="sm" variant="ghost" onClick={() => navigate(`/agents/${suite.agentId}/versions`)}>
                        Open versions
                      </Button>
                    </TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>
        </div>)}
    </>);
}
export function UsageScreen() {
    const { fixtureMode, navigate, runtimeMode, isAdmin, session, pushToast } = useAgentsUi();
    const [cost, setCost] = useState<{
        count: number;
        total: number | null;
    } | null>(null);
    const [liveError, setLiveError] = useState<string | null>(null);
    const [quota, setQuota] = useState<Record<string, unknown> | null>(null);
    const [quotaError, setQuotaError] = useState<string | null>(null);
    const [quotaBusy, setQuotaBusy] = useState(false);
    const [spendLimit, setSpendLimit] = useState("");
    const [spendWindow, setSpendWindow] = useState("30");
    const [maxRuns, setMaxRuns] = useState("");
    const [maxAgents, setMaxAgents] = useState("");
    useEffect(() => {
        if (runtimeMode !== "live")
            return;
        let cancelled = false;
        void apiV1<{
            records?: Array<Record<string, unknown>>;
        }>("GET", "/v1/usage-costs?limit=100")
            .then((payload) => {
            if (cancelled)
                return;
            const records = payload.records ?? [];
            let total = 0;
            let hasNumeric = false;
            for (const record of records) {
                const value = record.costUsd ?? record.cost_usd ?? record.totalCostUsd ?? record.amountUsd;
                if (typeof value === "number" && Number.isFinite(value)) {
                    total += value;
                    hasNumeric = true;
                }
            }
            setCost({ count: records.length, total: hasNumeric ? total : null });
        })
            .catch((error) => {
            if (!cancelled)
                setLiveError(errorMessage(error));
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode]);
    useEffect(() => {
        if (runtimeMode !== "live" || !isAdmin)
            return;
        let cancelled = false;
        void apiV1<{
            quota?: Record<string, unknown> | null;
        }>("GET", "/v1/quotas")
            .then((payload) => {
            if (cancelled)
                return;
            const value = payload.quota ?? null;
            setQuota(value);
            setSpendLimit(value?.max_spend_usd != null ? String(value.max_spend_usd) : "");
            setSpendWindow(value?.spend_window_days != null ? String(value.spend_window_days) : "30");
            setMaxRuns(value?.max_runs != null ? String(value.max_runs) : "");
            setMaxAgents(value?.max_agents != null ? String(value.max_agents) : "");
            setQuotaError(null);
        })
            .catch((error) => {
            if (!cancelled)
                setQuotaError(errorMessage(error));
        });
        return () => {
            cancelled = true;
        };
    }, [isAdmin, runtimeMode]);
    const saveQuota = async () => {
        if (quotaBusy)
            return;
        const toNumber = (text: string) => {
            const trimmed = text.trim();
            if (!trimmed)
                return 0;
            const parsed = Number(trimmed);
            return Number.isFinite(parsed) && parsed >= 0 ? parsed : NaN;
        };
        const maxSpendUsd = toNumber(spendLimit);
        const windowDays = Number(spendWindow.trim() || "30");
        const runLimit = toNumber(maxRuns);
        const agentLimit = toNumber(maxAgents);
        if ([maxSpendUsd, runLimit, agentLimit].some((value) => Number.isNaN(value)) || !Number.isInteger(windowDays) || windowDays < 1 || windowDays > 365) {
            setQuotaError("Limits must be non-negative numbers; the spend window must be a whole number of days 1–365. Leave blank or 0 for unlimited.");
            return;
        }
        setQuotaBusy(true);
        setQuotaError(null);
        try {
            const current = quota ?? {};
            const payload = await apiV1<{
                quota?: Record<string, unknown>;
            }>("PUT", "/v1/quotas", {
                maxSpendUsd,
                spendWindowDays: windowDays,
                maxRuns: runLimit,
                maxAgents: agentLimit,
                maxConversations: current.max_conversations ?? undefined,
                maxSessions: current.max_sessions ?? undefined,
                maxToolCalls: current.max_tool_calls ?? undefined,
                maxKnowledgeBases: current.max_knowledge_bases ?? undefined,
                maxKnowledgeDocuments: current.max_knowledge_documents ?? undefined,
                maxKnowledgeStorageBytes: current.max_knowledge_storage_bytes ?? undefined,
                maxKnowledgeQueriesPerDay: current.max_knowledge_queries_per_day ?? undefined,
                maxKnowledgeEmbeddingCostUsd: current.max_knowledge_embedding_cost_usd ?? undefined,
            });
            setQuota(payload.quota ?? null);
            pushToast("Workspace quota updated.");
        }
        catch (error) {
            setQuotaError(errorMessage(error));
        }
        finally {
            setQuotaBusy(false);
        }
    };
    if (runtimeMode === "live") {
        return (<>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Usage</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        {liveError ? (<Notice tone="warning" style={{ marginBottom: 14 }}><div>Usage data could not be loaded: {liveError}</div></Notice>) : null}
        {!cost ? (<Loading label="Loading usage…"/>) : cost.count === 0 ? (<EmptyState icon={<Icon name="BarChart3" size={20}/>} title="No usage data yet" description="Usage appears after runs record cost data." actions={<>{<Button type="button" variant="outline" onClick={() => navigate("/agents")}>Open Agents</Button>}</>}/>) : (<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Cost records</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight">{cost.count}</div>
              <div className="mt-1 text-xs text-muted-foreground">Latest reported records</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Reported cost</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight">{cost.total === null ? "Unavailable" : `$${cost.total.toFixed(2)}`}</div>
              <div className="mt-1 text-xs text-muted-foreground">Usage cost records</div>
            </Card>
          </div>)}
        {isAdmin ? (<Card className="p-4" style={{ marginTop: 16 }}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold leading-tight">Workspace budgets and quotas</h2>
              </div>
              <StatusPill status={quota?.max_spend_usd != null ? "accent" : "neutral"} tone={quota?.max_spend_usd != null ? "accent" : "neutral"} label={quota?.max_spend_usd != null ? `$${String(quota.max_spend_usd)} · ${String(quota.spend_window_days ?? 30)}d window` : "No spend cap"}/>
            </div>
            {quotaError ? (<Notice tone="warning" role="alert" style={{ marginBottom: 12 }}><div>{quotaError}</div></Notice>) : null}
            <div className="text-xs text-muted-foreground" style={{ marginBottom: 12, fontSize: 12.5 }}>
              {session?.tenantId ? `Tenant ${session.tenantId} · ` : ""}
              {quota
                    ? `Runs cap ${quota.max_runs ?? "unlimited"} · Agents cap ${quota.max_agents ?? "unlimited"} · Conversations cap ${quota.max_conversations ?? "unlimited"} · KB cap ${quota.max_knowledge_bases ?? "unlimited"}`
                    : "No quota set."}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Spend budget (USD) (optional)" hint="0 or blank = unlimited">
                <Input aria-label="Spend budget (USD) (optional)" inputMode="decimal" value={spendLimit} onChange={(event) => setSpendLimit(event.target.value)} placeholder="0 (unlimited)" disabled={quotaBusy}/>
              </Field>
              <Field label="Spend window (days)" hint="1–365">
                <Input aria-label="Spend window (days)" inputMode="numeric" value={spendWindow} onChange={(event) => setSpendWindow(event.target.value)} disabled={quotaBusy}/>
              </Field>
              <Field label="Max runs (optional)" hint="0 or blank = unlimited">
                <Input aria-label="Max runs (optional)" inputMode="numeric" value={maxRuns} onChange={(event) => setMaxRuns(event.target.value)} placeholder="0 (unlimited)" disabled={quotaBusy}/>
              </Field>
              <Field label="Max agents (optional)" hint="0 or blank = unlimited">
                <Input aria-label="Max agents (optional)" inputMode="numeric" value={maxAgents} onChange={(event) => setMaxAgents(event.target.value)} placeholder="0 (unlimited)" disabled={quotaBusy}/>
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={() => void saveQuota()} disabled={quotaBusy}>
                {quotaBusy ? "Saving…" : "Save budget & quotas"}
              </Button>
            </div>
          </Card>) : null}
      </>);
    }
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Usage</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      {fixtureMode === "empty" ? (<EmptyState icon={<Icon name="BarChart3" size={20}/>} title="No usage yet" description="Usage appears after agents handle conversations." actions={<>{<Button type="button" variant="outline" onClick={() => navigate("/agents")}>Open Agents</Button>}</>}/>) : (<div className="flex flex-col gap-4">

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Conversations · last 7 days</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight">1,284</div>
              <div className="mt-1 text-xs text-muted-foreground">Source: run records · UTC</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Median run latency</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight">1.2s</div>
              <div className="mt-1 text-xs text-muted-foreground">Live versions only · 7-day window</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Estimated model cost</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight">$18.40</div>
              <div className="mt-1 text-xs text-muted-foreground">4 of 5 agents report cost data · 2 agents show no cost source</div>
            </Card>
          </div>

          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold leading-tight">Budgets</h2>
              </div>
              <StatusPill status={"neutral"} tone={"neutral"} label={<>December 2026</>}/>
            </div>
            <div className="flex flex-col gap-4" style={{ gap: 14 }}>
              {[
                { name: "Growth", limit: 240, used: 86, period: "Monthly model budget" },
                { name: "Support", limit: 100, used: 12, period: "Monthly model budget" },
                { name: "Ungrouped", limit: 0, used: 0, period: "No budget set" },
            ].map((budget) => {
                const pct = budget.limit > 0 ? Math.round((budget.used / budget.limit) * 100) : 0;
                return (<div key={budget.name} className="rounded-md border bg-muted/40 p-3">
                    <div className="flex items-center justify-between gap-2" style={{ marginBottom: 7 }}>
                      <span className="text-sm font-medium">{budget.name}</span>
                      <span className="font-mono text-xs" style={{ fontSize: 12, color: "var(--kt-muted)" }}>
                        {budget.limit > 0 ? `$${budget.used} / $${budget.limit} · ${pct}%` : "Not set"}
                      </span>
                    </div>
                    <Progress
                      className="h-2"
                      value={budget.limit > 0 ? Math.min(pct, 100) : 0}
                      max={100}
                      aria-label={budget.limit > 0 ? `${budget.name} budget ${pct}% used` : `${budget.name} budget not set`}
                    />
                    <div className="text-xs text-muted-foreground" style={{ marginTop: 6 }}>{budget.period}</div>
                  </div>);
            })}
            </div>
          </Card>
        </div>)}
    </>);
}
