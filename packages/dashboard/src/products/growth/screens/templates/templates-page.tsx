import {useMarketingStore} from "@/shared/marketing/marketing-store";
import * as React from "react";
import { Check, Copy, Megaphone, Plus, SearchX, Trash2 } from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
} from "@/shared/components/lab-page";
import { formatDate } from "@/shared/lib/format";
import {

  type GrowthTemplate,
  type TemplateStatus,
} from "../../data/growth-data";

type TemplateFilter = "ALL" | TemplateStatus;

const filters: { value: TemplateFilter; label: string }[] = [
  { value: "ALL", label: "All templates" },
  { value: "APPROVED", label: "Approved" },
  { value: "PENDING", label: "Pending" },
  { value: "REJECTED", label: "Rejected" },
];

const statusTone: Record<TemplateStatus, "success" | "warning" | "danger"> = {
  APPROVED: "success",
  PENDING: "warning",
  REJECTED: "danger",
};

export function TemplatesPage({ campaignsHref = "/growth/campaigns" }: { campaignsHref?: string } = {}) {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const {templates,mutate} = useMarketingStore();
  const setTemplates=(change:(current:GrowthTemplate[])=>GrowthTemplate[])=>mutate("Updated WhatsApp templates",d=>{d.templates=change(d.templates)});
  const [filter, setFilter] = React.useState<TemplateFilter>("ALL");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<GrowthTemplate | null>(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState<"MARKETING" | "UTILITY">("MARKETING");
  const [language, setLanguage] = React.useState("en");
  const [body, setBody] = React.useState("");
  const [error, setError] = React.useState("");

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return templates.filter((template) => {
      if (filter !== "ALL" && template.status !== filter) return false;
      if (!needle) return true;
      return [template.name, template.body, template.category, template.language]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [filter, query, templates]);

  function countFor(value: TemplateFilter) {
    return value === "ALL"
      ? templates.length
      : templates.filter((template) => template.status === value).length;
  }

  function createTemplate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !body.trim()) {
      setError("Template name and body are required.");
      return;
    }
    const template: GrowthTemplate = {
      id: `template_${Date.now()}`,
      name: name.trim(),
      category,
      language,
      status: "PENDING",
      body: body.trim(),
      updatedAt: new Date().toISOString(),
      usageCount: 0,
    };
    if(!setTemplates((current) => [template, ...current]))return;
    setNewOpen(false);
    setName("");
    setBody("");
    setError("");
    toast.success("Template submitted for review.");
  }

  function duplicateTemplate(template: GrowthTemplate) {
    const copy: GrowthTemplate = {
      ...template,
      id: `template_${Date.now()}`,
      name: `${template.name} copy`,
      status: "PENDING",
      updatedAt: new Date().toISOString(),
      usageCount: 0,
    };
    if(!setTemplates((current) => [copy, ...current]))return;
    toast.success("Template duplicated.");
  }

  function approveTemplate(template: GrowthTemplate) {
    if(!setTemplates((current) =>
      current.map((item) =>
        item.id === template.id ? { ...item, status: "APPROVED" } : item,
      ),
    ))return;
    setSelected((current) => (current ? { ...current, status: "APPROVED" } : current));
    toast.success("Template approved.");
  }

  async function deleteTemplate(template: GrowthTemplate) {
    const confirmed = await confirm({
      title: "Delete template?",
      description: `“${template.name}” will be removed from the demo workspace.`,
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    if(!setTemplates((current) => current.filter((item) => item.id !== template.id)))return;
    setSelected(null);
    toast.success("Template deleted.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Templates"
        description={`${templates.length} WhatsApp templates · ${countFor("APPROVED")} approved`}
        actions={
          <Button onClick={() => setNewOpen(true)}>
            <Plus className="size-4" />
            New template
          </Button>
        }
        toolbar={
          <>
            <nav className="lab-tabs" aria-label="Template views">
              {filters.map((item) => (
                <Button
                  key={item.value}
                  type="button"
                  variant="ghost"
                  className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${filter === item.value ? " is-active" : ""}`}
                  aria-current={filter === item.value ? "page" : undefined}
                  onClick={() => setFilter(item.value)}
                >
                  {item.label}
                  <span className="lab-tab-count">{countFor(item.value)}</span>
                </Button>
              ))}
            </nav>
            <div className="lab-toolbar">
              <LabSearch
                value={query}
                onChange={setQuery}
                placeholder="Search templates…"
                ariaLabel="Search templates"
              />
              <span className="ml-auto text-[11px] text-muted-foreground">
                {filtered.length} shown
              </span>
            </div>
          </>
        }
      >
        {filtered.length ? (
          <div className="lab-card-grid">
            {filtered.map((template) => (
              <Button
                key={template.id}
                type="button"
                variant="ghost"
                className="lab-card block h-auto min-h-0 w-full whitespace-normal text-left font-normal text-foreground"
                onClick={() => setSelected(template)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{template.name}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {template.category.toLowerCase()} · {template.language}
                    </p>
                  </div>
                  <LabPill tone={statusTone[template.status]}>
                    {template.status.charAt(0) + template.status.slice(1).toLowerCase()}
                  </LabPill>
                </div>
                <p className="mt-4 line-clamp-3 text-xs leading-5 text-muted-foreground">
                  {template.body}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-[var(--lab-line)] pt-3 text-[11px] text-muted-foreground">
                  <span>
                    Used {template.usageCount} {template.usageCount === 1 ? "time" : "times"}
                  </span>
                  <span>{formatDate(template.updatedAt)}</span>
                </div>
              </Button>
            ))}
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
            title="No matching templates"
            description="Try a different search or status."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setFilter("ALL");
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}
      </LabPage>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New template</DialogTitle>
            <DialogDescription>Create a WhatsApp template for campaign messages.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createTemplate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="template-name">Template name</Label>
              <Input
                id="template-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Spring renewal"
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={category}
                  onValueChange={(value) => setCategory(value as "MARKETING" | "UTILITY")}
                >
                  <SelectTrigger className="w-full" aria-label="Template category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MARKETING">Marketing</SelectItem>
                    <SelectItem value="UTILITY">Utility</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Language</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger className="w-full" aria-label="Template language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="af">Afrikaans</SelectItem>
                    <SelectItem value="zu">Zulu</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-body">Body</Label>
              <Textarea
                id="template-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Hi {{1}}, spring is here. Renew your package before the end of March."
                className="min-h-32"
              />
              <p className="text-[10px] text-muted-foreground">
                Use {"{{1}}"} for the contact name.
              </p>
            </div>
            {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Submit template</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Template"}
        description={
          selected ? `${selected.category.toLowerCase()} · ${selected.language}` : undefined
        }
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => void deleteTemplate(selected)}
              >
                <Trash2 className="size-4" />
                Delete
              </Button>
              <div className="flex flex-wrap gap-2">
                {selected.status !== "APPROVED" ? (
                  <Button variant="outline" onClick={() => approveTemplate(selected)}>
                    <Check className="size-4" />
                    Approve
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => duplicateTemplate(selected)}>
                  <Copy className="size-4" />
                  Duplicate
                </Button>
                <Button disabled={selected?.status!=="APPROVED"}
                  onClick={() => {
                    setSelected(null);
                    navigate(campaignsHref+"?new=1&template="+encodeURIComponent(selected!.id));
                  }}
                >
                  <Megaphone className="size-4" />
                  Use in campaign
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill tone={statusTone[selected.status]}>
                {selected.status.charAt(0) + selected.status.slice(1).toLowerCase()}
              </LabPill>
              <LabPill>{selected.category.toLowerCase()}</LabPill>
              <LabPill>{selected.language}</LabPill>
            </div>

            <div className="rounded-2xl border bg-[color-mix(in_srgb,var(--kt-surface)_76%,transparent)] p-4 text-sm leading-6 text-foreground">
              {selected.body}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Used in campaigns
                </p>
                <p className="mt-1 text-sm">{selected.usageCount}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Updated
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDate(selected.updatedAt)}</p>
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
