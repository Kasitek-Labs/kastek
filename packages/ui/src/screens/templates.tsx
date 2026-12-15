import * as React from "react";
import { CheckIcon, CopyIcon, PlusIcon, RotateCcwIcon, SearchXIcon, Trash2Icon } from "../shell/icons.js";
import { toast } from "sonner";

import { Button } from "../button.js";
import { useConfirmationDialog } from "../confirmation-provider.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Label } from "../label.js";
import { DetailSheet, EmptyState, Page, PageLayout, PageSearch, Pill } from "../page.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { Textarea } from "../textarea.js";
import { cn } from "../utils.js";

/**
 * Shared WhatsApp Templates screen (Plan 03 C9).
 * One template library for Lab/Demo and production: status tabs,
 * search + category/language/account filters, template cards with
 * message preview, create dialog (live preview + variable-placement
 * validation), and sync-from-provider where applicable. Adapters
 * supply templates/connections and mutations — marketing-store
 * fixtures in the Labs, real WhatsApp template APIs in production.
 * (Social content templates remain shared via Content Studio.)
 */

export type SharedTemplate = {
  id: string;
  name: string;
  body: string;
  header?: string | null;
  footer?: string | null;
  category: string;
  categoryLabel?: string;
  status: string;
  language: string;
  languageLabel?: string;
  accountLabel?: string;
  accountId?: string;
  variablesCount?: number;
  usageCount?: number;
  updatedAtLabel?: string;
  lastSyncedLabel?: string;
  buttons?: unknown;
};

export type TemplateFormValues = {
  name: string;
  category: string;
  language: string;
  header: string;
  body: string;
  footer: string;
  connectionId?: string;
};

export type TemplatesScreenProps = {
  templates: SharedTemplate[];
  connections?: { id: string; label: string }[];
  categoryOptions: { value: string; label: string; description?: string }[];
  languageOptions: { value: string; label: string }[];
  initialStatus?: string;
  onStatusChange?: (status: string) => void;
  initialValues?: Partial<TemplateFormValues>;
  createOpen?: boolean;
  defaultCreateOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onCreate: (values: TemplateFormValues) => Promise<void>;
  onSyncTemplates?: (connectionId: string) => Promise<void>;
  onApprove?: (template: SharedTemplate) => void | Promise<void>;
  onDuplicate?: (template: SharedTemplate) => void | Promise<void>;
  onDelete?: (template: SharedTemplate) => void | Promise<void>;
  onUseInCampaign?: (template: SharedTemplate) => void;
  templatesError?: string | null;
  connectionsError?: string | null;
  onRetry?: () => void;
  emptyAction?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
  /** Show header/footer fields in the create dialog (default true; Lab fixture model is body-only). */
  showHeaderFooter?: boolean;
};

function statusTone(status: string): "success" | "warning" | "danger" | "neutral" {
  const upper = status.toUpperCase();
  if (upper === "APPROVED") return "success";
  if (upper === "PENDING") return "warning";
  if (upper === "REJECTED") return "danger";
  return "neutral";
}

export function templateStatusLabel(status: string): string {
  const lower = status.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function hasLeadingOrTrailingVariable(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^{{\d+}}/.test(trimmed) || /{{\d+}}$/.test(trimmed);
}

function getVariablePlacementError(input: { header: string; body: string; footer: string }) {
  if (hasLeadingOrTrailingVariable(input.header)) return "Header variables cannot be at the start or end of the text.";
  if (hasLeadingOrTrailingVariable(input.body)) return "Body variables cannot be at the start or end of the template.";
  if (hasLeadingOrTrailingVariable(input.footer)) return "Footer variables cannot be at the start or end of the text.";
  return "";
}

function renderPreviewText(value: string) {
  if (!value.trim()) return "";
  return value.replace(/{{(\d+)}}/g, (_match, token: string) => `[${token}]`);
}

export function MessagePreview({ header, body, footer, buttons }: { header?: string | null; body?: string | null; footer?: string | null; buttons?: unknown }) {
  const savedButtons = Array.isArray(buttons)
    ? buttons
    : typeof buttons === "object" && buttons && "buttons" in buttons && Array.isArray((buttons as { buttons: unknown }).buttons)
      ? ((buttons as { buttons: unknown[] }).buttons)
      : [];
  return (
    <div className="mx-auto w-full max-w-sm rounded-xl border border-border bg-secondary/30 p-3">
      <div className="rounded-lg bg-background p-3 shadow-xs">
        {header ? <strong className="block text-sm">{renderPreviewText(header)}</strong> : null}
        <p className={cn("whitespace-pre-wrap text-sm", header && "mt-1")}>{renderPreviewText(body || "") || "Message preview"}</p>
        {footer ? <small className="mt-2 block text-xs text-muted-foreground">{renderPreviewText(footer)}</small> : null}
        {savedButtons.map((button, index) => (
          <div key={index} className="mt-2 rounded-md border py-1.5 text-center text-xs text-muted-foreground">
            {typeof button === "object" && button && "text" in button && typeof (button as { text: unknown }).text === "string"
              ? ((button as { text: string }).text)
              : "Button"}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TemplatesScreen({
  templates,
  connections,
  categoryOptions,
  languageOptions,
  initialStatus = "all",
  onStatusChange,
  initialValues,
  createOpen: createOpenProp,
  defaultCreateOpen = false,
  onCreateOpenChange,
  onCreate,
  onSyncTemplates,
  onApprove,
  onDuplicate,
  onDelete,
  onUseInCampaign,
  templatesError,
  connectionsError,
  onRetry,
  emptyAction,
  onNavigateItem,
  showHeaderFooter = true,
}: TemplatesScreenProps) {
  const { confirm } = useConfirmationDialog();
  const [status, setStatus] = React.useState(initialStatus);
  const [query, setQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("all");
  const [languageFilter, setLanguageFilter] = React.useState("all");
  const [accountFilter, setAccountFilter] = React.useState("all");
  const [selected, setSelected] = React.useState<SharedTemplate | null>(null);
  const [syncAccount, setSyncAccount] = React.useState(connections?.[0]?.id ?? "");
  const [syncing, setSyncing] = React.useState(false);
  const [syncError, setSyncError] = React.useState("");

  const [createOpenInternal, setCreateOpenInternal] = React.useState(defaultCreateOpen);
  const createOpen = createOpenProp ?? createOpenInternal;
  function setCreateOpen(open: boolean) {
    if (createOpenProp === undefined) setCreateOpenInternal(open);
    onCreateOpenChange?.(open);
  }

  React.useEffect(() => setStatus(initialStatus), [initialStatus]);
  React.useEffect(() => {
    if (connections?.length && !connections.some((c) => c.id === syncAccount)) setSyncAccount(connections[0]!.id);
  }, [connections, syncAccount]);

  const [name, setName] = React.useState(initialValues?.name ?? "");
  const [category, setCategory] = React.useState(initialValues?.category ?? categoryOptions[0]?.value ?? "MARKETING");
  const [language, setLanguage] = React.useState(initialValues?.language ?? languageOptions[0]?.value ?? "en_US");
  const [connectionId, setConnectionId] = React.useState(initialValues?.connectionId ?? connections?.[0]?.id ?? "");
  const [header, setHeader] = React.useState(initialValues?.header ?? "");
  const [body, setBody] = React.useState(initialValues?.body ?? "");
  const [footer, setFooter] = React.useState(initialValues?.footer ?? "");
  const [attempted, setAttempted] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!createOpen) return;
    if (initialValues?.name !== undefined) setName(initialValues.name);
    if (initialValues?.category) setCategory(initialValues.category);
    if (initialValues?.language) setLanguage(initialValues.language);
    if (initialValues?.header !== undefined) setHeader(initialValues.header);
    if (initialValues?.body !== undefined) setBody(initialValues.body);
    if (initialValues?.footer !== undefined) setFooter(initialValues.footer);
    if (initialValues?.connectionId) setConnectionId(initialValues.connectionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen]);

  const scoped = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return templates.filter((template) => {
      if (needle && !`${template.name} ${template.body}`.toLowerCase().includes(needle)) return false;
      if (categoryFilter !== "all" && template.category !== categoryFilter) return false;
      if (languageFilter !== "all" && template.language !== languageFilter) return false;
      if (accountFilter !== "all" && template.accountId !== accountFilter) return false;
      return true;
    });
  }, [accountFilter, categoryFilter, languageFilter, query, templates]);

  const filtered = scoped.filter((template) => status === "all" || template.status === status);

  const statusTabs = React.useMemo(() => {
    const present = [...new Set(templates.map((t) => t.status))];
    const preferred = ["APPROVED", "PENDING", "REJECTED", "DISABLED"];
    const ordered = [...preferred.filter((s) => present.includes(s)), ...present.filter((s) => !preferred.includes(s))];
    return [{ value: "all", label: "All templates" }, ...ordered.map((value) => ({ value, label: templateStatusLabel(value) }))];
  }, [templates]);

  const languages = React.useMemo(
    () => [...new Set(templates.map((t) => t.language))].map((value) => ({
      value,
      label: templates.find((t) => t.language === value)?.languageLabel ?? languageOptions.find((o) => o.value === value)?.label ?? value,
    })),
    [languageOptions, templates],
  );

  const variablePlacementError = getVariablePlacementError({ header, body, footer });
  const nameError = attempted && !name.trim() ? "Enter a template name" : "";
  const bodyError = attempted && !body.trim() ? "Enter a message" : "";
  const placementError = attempted ? variablePlacementError : "";

  function changeStatus(next: string) {
    setStatus(next);
    onStatusChange?.(next);
  }

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault();
    setAttempted(true);
    setError("");
    if (!name.trim() || !body.trim() || variablePlacementError) return;
    if (connections?.length && !connectionId) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        category,
        language,
        header,
        body,
        footer,
        connectionId: connectionId || undefined,
      });
      setName("");
      setHeader("");
      setBody("");
      setFooter("");
      setAttempted(false);
      setCreateOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Template submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function syncTemplates() {
    if (!onSyncTemplates || !syncAccount || syncing) return;
    setSyncing(true);
    setSyncError("");
    try {
      await onSyncTemplates(syncAccount);
    } catch (cause) {
      setSyncError(cause instanceof Error ? cause.message : "Template sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function removeTemplate(template: SharedTemplate) {
    if (!onDelete) return;
    const ok = await confirm({
      title: "Delete template?",
      description: `“${template.name}” will be removed from this workspace.`,
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!ok) return;
    await onDelete(template);
    setSelected(null);
  }

  const selectedLive = selected ? (templates.find((t) => t.id === selected.id) ?? selected) : null;
  const selectedCategory = categoryOptions.find((option) => option.value === category);

  return (
    <PageLayout>
      <Page
        title="Templates"
        description={`${templates.length} WhatsApp templates · ${templates.filter((t) => t.status.toUpperCase() === "APPROVED").length} approved`}
        onNavigateItem={onNavigateItem}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onSyncTemplates && connections && connections.length > 1 ? (
              <Select value={syncAccount} onValueChange={setSyncAccount}>
                <SelectTrigger aria-label="Sync account" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {connections.map((connection) => (
                    <SelectItem key={connection.id} value={connection.id}>
                      {connection.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {onSyncTemplates ? (
              <Button variant="outline" onClick={() => void syncTemplates()} disabled={!syncAccount || syncing}>
                <RotateCcwIcon className={cn("size-4", syncing && "animate-spin")} />
                {syncing ? "Syncing…" : "Sync templates"}
              </Button>
            ) : null}
            <Button onClick={() => setCreateOpen(true)} disabled={connections !== undefined && connections.length === 0}>
              <PlusIcon className="size-4" />
              New template
            </Button>
          </div>
        }
        toolbar={
          <>
            <nav className="lab-tabs" aria-label="Template status">
              {statusTabs.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  className={cn("lab-tab", status === tab.value && "is-active")}
                  aria-current={status === tab.value ? "page" : undefined}
                  aria-pressed={status === tab.value}
                  onClick={() => changeStatus(tab.value)}
                >
                  {tab.label}
                  <span className="lab-tab-count">
                    {tab.value === "all" ? scoped.length : scoped.filter((t) => t.status === tab.value).length}
                  </span>
                </button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <PageSearch value={query} onChange={setQuery} placeholder="Search templates…" ariaLabel="Search templates" />
              {categoryOptions.length > 1 ? (
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="lab-select" aria-label="Category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {categoryOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {languages.length > 1 ? (
                <Select value={languageFilter} onValueChange={setLanguageFilter}>
                  <SelectTrigger className="lab-select" aria-label="Language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All languages</SelectItem>
                    {languages.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {connections && connections.length > 1 ? (
                <Select value={accountFilter} onValueChange={setAccountFilter}>
                  <SelectTrigger className="lab-select" aria-label="Account">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All accounts</SelectItem>
                    {connections.map((connection) => (
                      <SelectItem key={connection.id} value={connection.id}>
                        {connection.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <span className="ml-auto text-[11px] text-muted-foreground">{filtered.length} shown</span>
            </div>
          </>
        }
      >
        {templatesError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>{templatesError}</span>
            {onRetry ? (
              <Button variant="outline" size="sm" onClick={onRetry}>Retry templates</Button>
            ) : null}
          </div>
        ) : null}
        {connectionsError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>{connectionsError}</span>
            {onRetry ? (
              <Button variant="outline" size="sm" onClick={onRetry}>Retry accounts</Button>
            ) : null}
          </div>
        ) : null}
        {syncError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>{syncError}</span>
            <Button variant="outline" size="sm" onClick={() => void syncTemplates()}>Retry sync</Button>
          </div>
        ) : null}

        {!templatesError && filtered.length === 0 ? (
          <EmptyState
            icon={SearchXIcon}
            title={templates.length ? "No matching templates" : "No templates yet"}
            description={templates.length ? "Try a different search or status." : undefined}
            action={
              templates.length ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setCategoryFilter("all");
                    setLanguageFilter("all");
                    setAccountFilter("all");
                    changeStatus("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : emptyAction ??
                (connections === undefined || connections.length > 0 ? (
                  <Button onClick={() => setCreateOpen(true)}>
                    <PlusIcon className="size-4" />
                    Create new template
                  </Button>
                ) : undefined)
            }
          />
        ) : (
          <div className="lab-card-grid">
            {filtered.map((template) => (
              <button key={template.id} type="button" className="lab-card text-left" onClick={() => setSelected(template)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{template.name}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {(template.categoryLabel ?? template.category).toLowerCase()} · {template.languageLabel ?? template.language}
                    </p>
                  </div>
                  <Pill tone={statusTone(template.status)}>{templateStatusLabel(template.status)}</Pill>
                </div>
                <p className="mt-4 line-clamp-3 text-xs leading-5 text-muted-foreground">{template.body}</p>
                <div className="mt-4 flex items-center justify-between border-t pt-3 text-[11px] text-muted-foreground">
                  <span>
                    {template.usageCount !== undefined
                      ? `Used ${template.usageCount} ${template.usageCount === 1 ? "time" : "times"}`
                      : template.accountLabel ?? ""}
                  </span>
                  <span>{template.updatedAtLabel ?? template.lastSyncedLabel ?? ""}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </Page>

      <Dialog open={createOpen} onOpenChange={(open) => { if (!submitting) setCreateOpen(open); }}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Create template</DialogTitle>
            <DialogDescription>Create a WhatsApp template for campaign messages.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCreate} noValidate className="space-y-4">
            <div className="grid gap-5 md:grid-cols-[1fr_280px]">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="template-name">Template name</Label>
                  <Input
                    id="template-name"
                    aria-label="Template name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? "template-name-error" : undefined}
                    placeholder="spring_renewal"
                  />
                  {nameError ? (
                    <span id="template-name-error" className="text-xs text-destructive">{nameError}</span>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Template category">
                    {categoryOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={category === option.value}
                        onClick={() => setCategory(option.value)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium",
                          category === option.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  {selectedCategory?.description ? (
                    <p className="text-xs text-muted-foreground">{selectedCategory.description}</p>
                  ) : null}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {connections && connections.length > 1 ? (
                    <div className="space-y-1.5">
                      <Label>Account</Label>
                      <Select value={connectionId} onValueChange={setConnectionId}>
                        <SelectTrigger className="w-full" aria-label="Connection">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {connections.map((connection) => (
                            <SelectItem key={connection.id} value={connection.id}>
                              {connection.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : connections && connections.length === 1 ? (
                    <div className="space-y-1.5">
                      <Label>Account</Label>
                      <p className="text-sm text-muted-foreground">{connections[0]!.label}</p>
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label>Language</Label>
                    <Select value={language} onValueChange={setLanguage}>
                      <SelectTrigger className="w-full" aria-label="Template language">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {languageOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {showHeaderFooter ? (
                <div className="space-y-1.5">
                  <Label htmlFor="template-header">Header <span className="text-muted-foreground">(optional)</span></Label>
                  <Input
                    id="template-header"
                    aria-label="Header (optional)"
                    value={header}
                    onChange={(event) => setHeader(event.target.value)}
                    aria-invalid={Boolean(placementError && hasLeadingOrTrailingVariable(header))}
                  />
                </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="template-body">Body</Label>
                  <Textarea
                    id="template-body"
                    aria-label="Body"
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    rows={6}
                    aria-invalid={Boolean(bodyError || (placementError && hasLeadingOrTrailingVariable(body)))}
                    aria-describedby={bodyError ? "template-body-error" : undefined}
                  />
                  {bodyError ? (
                    <span id="template-body-error" className="text-xs text-destructive">{bodyError}</span>
                  ) : null}
                </div>
                {showHeaderFooter ? (
                <div className="space-y-1.5">
                  <Label htmlFor="template-footer">Footer <span className="text-muted-foreground">(optional)</span></Label>
                  <Input
                    id="template-footer"
                    aria-label="Footer (optional)"
                    value={footer}
                    onChange={(event) => setFooter(event.target.value)}
                    aria-invalid={Boolean(placementError && hasLeadingOrTrailingVariable(footer))}
                  />
                </div>
                ) : null}
                {placementError ? (
                  <p className="text-xs text-destructive" role="alert">{placementError}</p>
                ) : null}
                {error ? (
                  <p className="text-xs text-destructive" role="alert">{error}</p>
                ) : null}
              </div>
              <aside className="space-y-2">
                <h3 className="text-sm font-semibold">Message preview</h3>
                <MessagePreview header={header} body={body} footer={footer} />
                <p className="text-center text-[11px] text-muted-foreground">Variables appear as [1], [2]…</p>
              </aside>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={submitting} onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || (connections !== undefined && !connectionId)}>
                {submitting ? "Submitting…" : "Submit template"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DetailSheet
        open={Boolean(selectedLive)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selectedLive?.name ?? "Template"}
        description={selectedLive ? `${selectedLive.categoryLabel ?? selectedLive.category} · ${selectedLive.languageLabel ?? selectedLive.language}` : undefined}
        footer={
          selectedLive ? (
            <div className="flex flex-wrap justify-end gap-2">
              {onDelete ? (
                <Button variant="ghost" className="text-destructive" onClick={() => void removeTemplate(selectedLive)}>
                  <Trash2Icon className="size-4" />
                  Delete
                </Button>
              ) : null}
              {onApprove && selectedLive.status.toUpperCase() === "PENDING" ? (
                <Button variant="outline" onClick={() => void onApprove(selectedLive)}>
                  <CheckIcon className="size-4" />
                  Approve
                </Button>
              ) : null}
              {onDuplicate ? (
                <Button variant="outline" onClick={() => void onDuplicate(selectedLive)}>
                  <CopyIcon className="size-4" />
                  Duplicate
                </Button>
              ) : null}
              {onUseInCampaign ? (
                <Button disabled={selectedLive.status.toUpperCase() !== "APPROVED"} onClick={() => onUseInCampaign(selectedLive)}>
                  Use in campaign
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selectedLive ? (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <Pill tone={statusTone(selectedLive.status)}>{templateStatusLabel(selectedLive.status)}</Pill>
              {selectedLive.updatedAtLabel ? (
                <span className="text-xs text-muted-foreground">{selectedLive.updatedAtLabel}</span>
              ) : null}
            </div>
            <MessagePreview header={selectedLive.header} body={selectedLive.body} footer={selectedLive.footer} buttons={selectedLive.buttons} />
            <dl className="space-y-2 text-sm">
              {[
                ["Category", selectedLive.categoryLabel ?? selectedLive.category],
                ["Language", selectedLive.languageLabel ?? selectedLive.language],
                ...(selectedLive.accountLabel ? [["Account", selectedLive.accountLabel] as [string, string]] : []),
                ...(selectedLive.variablesCount !== undefined ? [["Variables", String(selectedLive.variablesCount)] as [string, string]] : []),
                ...(selectedLive.usageCount !== undefined ? [["Used", `${selectedLive.usageCount} ${selectedLive.usageCount === 1 ? "time" : "times"}`] as [string, string]] : []),
                ...(selectedLive.lastSyncedLabel ? [["Last synced", selectedLive.lastSyncedLabel] as [string, string]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {(selectedLive.variablesCount ?? 0) > 0 ? (
              <p className="text-[11px] text-muted-foreground">[1], [2]… are sample markers.</p>
            ) : null}
          </div>
        ) : null}
      </DetailSheet>
    </PageLayout>
  );
}
