"use client";

import * as React from "react";
import { PiPlus } from "react-icons/pi";
import {
  CHANNEL_PLATFORMS,
  getChannelLabel,
  type ChannelPlatform,
  type ContentItem,
  type ContentTemplateSummary,
} from "@kasitek-labs/contracts/content";
import { Button } from "../button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Textarea } from "../textarea.js";
import { useDesignPilotKit } from "../pilot-kit.js";
import { cn } from "../utils.js";
import {
  ContentButton,
  ContentCheckbox,
  ContentLabel,
  ContentSearchField,
} from "./content-controls.js";
import type { ContentStudioTemplatesAdapter } from "./content-types.js";

export type ContentTemplateLibraryProps = {
  templatesAdapter: ContentStudioTemplatesAdapter;
  initialTemplateId?: string | null;
  initialCreateDraft?: {
    name?: string;
    category?: string | null;
    content?: string;
    channels?: ChannelPlatform[];
  } | null;
  onInstantiated?: (item: ContentItem) => void;
  className?: string;
};

export function ContentTemplateLibrary({
  templatesAdapter,
  initialTemplateId = null,
  initialCreateDraft = null,
  onInstantiated,
  className,
}: ContentTemplateLibraryProps) {
  const kit = useDesignPilotKit();
  const [templates, setTemplates] = React.useState<ContentTemplateSummary[]>([]);
  const [selected, setSelected] = React.useState<ContentTemplateSummary | null>(null);
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [archived, setArchived] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [renderedText, setRenderedText] = React.useState<string | null>(null);
  const [creatingOpen, setCreatingOpen] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");
  const [draftCategory, setDraftCategory] = React.useState("");
  const [draftContent, setDraftContent] = React.useState("");
  const [draftChannels, setDraftChannels] = React.useState<ChannelPlatform[]>(["instagram"]);
  const appliedInitialTemplateRef = React.useRef<string | null>(null);
  const appliedInitialCreateRef = React.useRef<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await templatesAdapter.list({
        search: search || undefined,
        category: category || undefined,
        archived,
      });
      setTemplates(result.items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load templates.");
    } finally {
      setLoading(false);
    }
  }, [archived, category, search, templatesAdapter]);

  React.useEffect(() => {
    const timer = setTimeout(() => void load(), 180);
    return () => clearTimeout(timer);
  }, [load]);

  const handleSelect = React.useCallback((template: ContentTemplateSummary) => {
    setSelected(template);
    setValues(
      Object.fromEntries(
        template.fields.map((field) => [field.key, field.defaultValue ?? ""]),
      ),
    );
    setRenderedText(null);
    setError("");
  }, []);

  React.useEffect(() => {
    if (!initialCreateDraft) return;
    const token = JSON.stringify(initialCreateDraft);
    if (appliedInitialCreateRef.current === token) return;
    appliedInitialCreateRef.current = token;
    if (initialCreateDraft.name !== undefined) setDraftName(initialCreateDraft.name);
    if (initialCreateDraft.category != null) setDraftCategory(initialCreateDraft.category);
    if (initialCreateDraft.content !== undefined) setDraftContent(initialCreateDraft.content);
    if (initialCreateDraft.channels?.length) setDraftChannels(initialCreateDraft.channels);
    setCreatingOpen(true);
  }, [initialCreateDraft]);

  React.useEffect(() => {
    if (!initialTemplateId || loading) return;
    if (appliedInitialTemplateRef.current === initialTemplateId) return;
    const match = templates.find((item) => item.id === initialTemplateId);
    if (match) {
      appliedInitialTemplateRef.current = initialTemplateId;
      handleSelect(match);
      return;
    }
    if (templatesAdapter.get) {
      appliedInitialTemplateRef.current = initialTemplateId;
      void templatesAdapter
        .get(initialTemplateId)
        .then((fetched) => handleSelect(fetched))
        .catch(() => {
          // Template not found or inaccessible; ignore silently.
        });
    }
  }, [handleSelect, initialTemplateId, loading, templates, templatesAdapter]);

  async function handlePreview() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      if (templatesAdapter.render) {
        const result = await templatesAdapter.render(selected.id, values);
        setRenderedText(result.content);
        if (!result.ready && result.errors.length) {
          setError(result.errors.join(" "));
        }
      } else {
        const interpolated = selected.content.replace(
          /\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g,
          (_, key: string) => values[key] || `{{${key}}}`,
        );
        setRenderedText(interpolated);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Preview failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleInstantiate() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const created = await templatesAdapter.instantiate(selected.id, values);
      onInstantiated?.(created);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to create draft.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTemplate(event: React.FormEvent) {
    event.preventDefault();
    if (!templatesAdapter.create || !draftName.trim()) return;
    setBusy(true);
    setError("");
    try {
      const variableKeys = [
        ...new Set(
          [...draftContent.matchAll(/\{\{([A-Za-z][A-Za-z0-9_]{0,63})\}\}/g)].map(
            (match) => match[1]!,
          ),
        ),
      ];
      const created = await templatesAdapter.create({
        name: draftName.trim(),
        category: draftCategory.trim() || null,
        contentType: "social_post",
        content: draftContent,
        channels: draftChannels,
        variants: [],
        fields: variableKeys.map((key) => ({ key, label: key, required: true })),
        media: [],
      });
      setCreatingOpen(false);
      setDraftName("");
      setDraftCategory("");
      setDraftContent("");
      await load();
      handleSelect(created);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to save template.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]", className)}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <ContentSearchField
            ariaLabel="Search templates"
            placeholder="Search templates..."
            wrapperClassName="relative min-w-48 flex-1"
            value={search}
            onChange={setSearch}
          />
          <Input
            aria-label="Filter category"
            placeholder="Category"
            className="w-36"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          />
          <ContentCheckbox
            label="Archived"
            labelClassName="flex items-center gap-1.5 text-sm text-muted-foreground"
            checked={archived}
            onChange={setArchived}
          />
          {templatesAdapter.create ? (
            <Button type="button" onClick={() => setCreatingOpen(true)}>
              <PiPlus className="size-4" />
              New template
            </Button>
          ) : null}
        </div>

        {error && !selected ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => (
            <ContentButton
              key={template.id}
              type="button"
              variant="ghost"
              onClick={() => handleSelect(template)}
              className={cn(
                "h-auto w-full flex-col items-stretch justify-start whitespace-normal rounded-xl border p-4 text-left font-normal transition-colors hover:border-primary/60",
                selected?.id === template.id ? "border-primary bg-primary/5" : "border-border bg-card",
                kit && "bg-transparent",
              )}
              legacyClassName={cn(
                "rounded-xl border p-4 text-left transition-colors hover:border-primary/60",
                selected?.id === template.id ? "border-primary bg-primary/5" : "border-border bg-card",
              )}
            >
              <div className="line-clamp-4 min-h-20 whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                {template.content || "No caption"}
              </div>
              <h3 className="mt-3 truncate text-sm font-semibold text-foreground">{template.name}</h3>
              {template.category ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{template.category}</p>
              ) : null}
              <p className="mt-2 truncate text-[11px] text-muted-foreground">
                {template.channels.map(getChannelLabel).join(" · ")}
              </p>
            </ContentButton>
          ))}
        </div>

        {!loading && templates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            No templates yet.
          </div>
        ) : null}
      </div>

      {selected ? (
        <aside className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">{selected.name}</h3>
            {selected.description ? (
              <p className="text-xs text-muted-foreground">{selected.description}</p>
            ) : null}
          </div>
          {selected.fields.map((field) => (
            <ContentLabel key={field.key} className="block space-y-1 text-xs font-medium">
              <span>
                {field.label}
                {field.required ? " *" : ""}
              </span>
              <Input
                value={values[field.key] ?? ""}
                onChange={(event) => {
                  setValues((current) => ({ ...current, [field.key]: event.target.value }));
                  setRenderedText(null);
                }}
              />
            </ContentLabel>
          ))}
          <div className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground">
            {renderedText ?? selected.content}
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void handlePreview()}>
              Preview
            </Button>
            <Button type="button" disabled={busy} onClick={() => void handleInstantiate()}>
              {busy ? "Working..." : "Create draft"}
            </Button>
            {templatesAdapter.archive ? (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const updated = await templatesAdapter.archive!(
                      selected.id,
                      !selected.archivedAt,
                    );
                    setSelected(updated);
                    await load();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {selected.archivedAt ? "Restore template" : "Archive template"}
              </Button>
            ) : null}
          </div>
        </aside>
      ) : null}

      <Dialog open={creatingOpen} onOpenChange={setCreatingOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New template</DialogTitle>
            <DialogDescription>Save a reusable content structure.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTemplate} className="space-y-4">
            <ContentLabel className="block space-y-1 text-sm">
              <span>Name</span>
              <Input
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                required
              />
            </ContentLabel>
            <ContentLabel className="block space-y-1 text-sm">
              <span>Category</span>
              <Input
                value={draftCategory}
                onChange={(event) => setDraftCategory(event.target.value)}
                placeholder="Product launch"
              />
            </ContentLabel>
            <ContentLabel className="block space-y-1 text-sm">
              <span>Template copy</span>
              <Textarea
                rows={4}
                value={draftContent}
                onChange={(event) => setDraftContent(event.target.value)}
                placeholder="Use {{offer}} for variables"
              />
            </ContentLabel>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Platforms</legend>
              <div className="flex flex-wrap gap-2">
                {CHANNEL_PLATFORMS.map((platform) => {
                  const checked = draftChannels.includes(platform);
                  return (
                    <ContentCheckbox
                      key={platform}
                      label={getChannelLabel(platform)}
                      labelClassName="flex items-center gap-1.5 text-xs"
                      checked={checked}
                      onChange={(next) =>
                        setDraftChannels((current) =>
                          next
                            ? [...current, platform]
                            : current.filter((item) => item !== platform),
                        )
                      }
                    />
                  );
                })}
              </div>
            </fieldset>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreatingOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !draftName.trim()}>
                {busy ? "Saving..." : "Save template"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
