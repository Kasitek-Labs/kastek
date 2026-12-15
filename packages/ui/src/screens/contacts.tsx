import * as React from "react";
import {
  DownloadIcon,
  MailIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  SearchXIcon,
  Trash2Icon,
} from "../shell/icons.js";

import { Button } from "../button.js";
import { Checkbox } from "../checkbox.js";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { Textarea } from "../textarea.js";
import { DetailSheet, EmptyState, Page, PageLayout, PageSearch, Pill, StatStrip, TableSurface } from "../page.js";
import { cn } from "../utils.js";

/**
 * Shared Contacts screen (Plan 02 whole-frontend extraction).
 * One list/detail/form implementation for Lab and production; adapters
 * supply contacts, lists, and mutations (browser simulation in Lab,
 * real APIs in production). Server-driven workspaces (prod) disable
 * client filtering and inject tabs, filters, bulk actions, lists view,
 * and pagination through slots.
 */

export type SharedContact = {
  id: string;
  name: string;
  phone: string;
  email: string;
  list: string;
  location: string;
  tags: string[];
  notes: string;
  optIn: boolean;
  excluded: boolean;
  lastActivity: string;
  createdAt: string;
};

export type ContactFormValues = {
  name: string;
  phone: string;
  email: string;
  list: string;
  location: string;
  tags: string[];
  notes: string;
  optIn: boolean;
  excluded: boolean;
};

export type ContactsViewTab = {
  label: string;
  count: number;
  active: boolean;
  onSelect: () => void;
};

export type ContactsColumn = {
  id: string;
  label: string;
  render: (contact: SharedContact) => React.ReactNode;
};

export type ContactsListSummary = {
  label: string;
  totalContacts: number;
  primaryLocation?: string | null;
  metadataKeys?: string[];
};

type OptInFilter = "all" | "opted-in" | "opted-out";

function contactStatus(contact: SharedContact) {
  return contact.excluded
    ? { tone: "warning" as const, label: "Excluded" }
    : contact.optIn
      ? { tone: "success" as const, label: "Opted in" }
      : { tone: "neutral" as const, label: "Opted out" };
}

function ContactFormDialog({
  open,
  onOpenChange,
  contact,
  lists,
  showExcluded,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: SharedContact | null;
  lists: string[];
  showExcluded: boolean;
  onSubmit: (values: ContactFormValues) => void | Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [list, setList] = React.useState(lists[0] ?? "default");
  const [location, setLocation] = React.useState("");
  const [tags, setTags] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [optIn, setOptIn] = React.useState(true);
  const [excluded, setExcluded] = React.useState(false);
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setName(contact?.name ?? "");
    setPhone(contact?.phone ?? "");
    setemail(contact?.email ?? "");
    setList(contact?.list ?? lists[0] ?? "default");
    setLocation(contact?.location ?? "");
    setTags(contact?.tags.join(", ") ?? "");
    setNotes(contact?.notes ?? "");
    setOptIn(contact?.optIn ?? true);
    setExcluded(contact?.excluded ?? false);
    setError("");
  }, [contact, lists, open]);

  function setemail(value: string) {
    setEmail(value);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Contact name is required.");
      return;
    }
    if (!phone.trim()) {
      setError("Phone number is required.");
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        list,
        location: location.trim(),
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        notes: notes.trim(),
        optIn,
        excluded,
      });
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save contact.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contact ? "Edit contact" : "Add contact"}</DialogTitle>
          <DialogDescription>
            {contact ? "Update the contact details." : "Add a contact to the workspace."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Name</Label>
              <Input id="contact-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Thandi Mokoena" autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">Phone</Label>
              <Input id="contact-phone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+27 82 555 0134" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">Email</Label>
              <Input id="contact-email" type="email" value={email} onChange={(event) => setemail(event.target.value)} placeholder="thandi@example.co.za" />
            </div>
            <div className="space-y-1.5">
              <Label>List</Label>
              <Select value={list} onValueChange={setList}>
                <SelectTrigger className="w-full" aria-label="Contact list">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {lists.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-location">Location</Label>
              <Input id="contact-location" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Johannesburg" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-tags">Tags</Label>
              <Input id="contact-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="customer, family" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact-notes">Notes</Label>
            <Textarea id="contact-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything useful for the next conversation." className="min-h-20" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Checkbox id="contact-opt-in" checked={optIn} onCheckedChange={(value) => setOptIn(value === true)} />
              <Label htmlFor="contact-opt-in">Opted in to marketing messages</Label>
            </div>
            {showExcluded ? (
              <div className="flex items-center gap-2">
                <Checkbox id="contact-excluded" checked={excluded} onCheckedChange={(value) => setExcluded(value === true)} />
                <Label htmlFor="contact-excluded">Excluded</Label>
              </div>
            ) : null}
          </div>
          {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {contact ? "Save changes" : "Add contact"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContactsScreen({
  title = "Contacts",
  description,
  contacts,
  lists,
  stats,
  viewTabs,
  view: controlledView,
  onViewChange,
  query,
  onQueryChange,
  onSearchSubmit,
  optInFilter,
  onOptInChange,
  onClearFilters,
  listFilter,
  onListChange,
  clientFilter = true,
  selectedId,
  onSelectContact,
  onSaveContact,
  onDeleteContact,
  onMessageContact,
  detailExtra,
  toolbarActions,
  filtersExtra,
  selectionBar,
  checkedIds,
  onToggleChecked,
  onToggleAllChecked,
  columns,
  listsView,
  footer,
  showExcludedField = false,
  formatDate,
}: {
  title?: string;
  description?: string;
  contacts: SharedContact[];
  lists: string[];
  stats?: Array<{ label: string; value: React.ReactNode; hint?: string }>;
  viewTabs?: ContactsViewTab[];
  view?: "contacts" | "lists";
  onViewChange?: (view: "contacts" | "lists") => void;
  query: string;
  onQueryChange: (value: string) => void;
  onSearchSubmit?: () => void;
  optInFilter: OptInFilter | string;
  onOptInChange: (value: OptInFilter) => void;
  onClearFilters?: () => void;
  listFilter: string;
  onListChange: (value: string) => void;
  clientFilter?: boolean;
  selectedId: string | null;
  onSelectContact: (contact: SharedContact | null) => void;
  onSaveContact: (values: ContactFormValues, editingId: string | null) => void | Promise<void>;
  onDeleteContact?: (contact: SharedContact) => void | Promise<void>;
  onMessageContact?: (contact: SharedContact) => void;
  detailExtra?: (contact: SharedContact) => React.ReactNode;
  toolbarActions?: React.ReactNode;
  filtersExtra?: React.ReactNode;
  selectionBar?: React.ReactNode;
  checkedIds?: Set<string>;
  onToggleChecked?: (id: string, checked: boolean) => void;
  onToggleAllChecked?: (checked: boolean) => void;
  columns?: ContactsColumn[];
  listsView?: {
    lists: ContactsListSummary[];
    onOpenList: (label: string) => void;
    renderListActions?: (label: string) => React.ReactNode;
  };
  footer?: React.ReactNode;
  showExcludedField?: boolean;
  formatDate?: (iso: string) => string;
}) {
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<SharedContact | null>(null);
  const [view, setView] = React.useState<"contacts" | "lists">("contacts");

  const selected = selectedId ? contacts.find((c) => c.id === selectedId) ?? null : null;
  const effectiveView = controlledView ?? view;

  const filtered = React.useMemo(() => {
    if (!clientFilter) return contacts;
    const needle = query.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (optInFilter === "opted-in" && !contact.optIn) return false;
      if (optInFilter === "opted-out" && contact.optIn) return false;
      if (listFilter !== "all" && contact.list !== listFilter) return false;
      if (!needle) return true;
      return [contact.name, contact.phone, contact.email, contact.location, contact.list, ...contact.tags]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [clientFilter, contacts, listFilter, optInFilter, query]);

  const defaultColumns: ContactsColumn[] = [
    {
      id: "contact",
      label: "Contact",
      render: (contact) => (
        <>
          <button
            type="button"
            className="lab-cell-title text-left hover:text-[var(--brand)]"
            onClick={(event) => {
              event.stopPropagation();
              onSelectContact(contact);
            }}
          >
            {contact.name}
          </button>
          <div className="lab-secondary">{contact.phone}</div>
        </>
      ),
    },
    { id: "list", label: "List", render: (contact) => contact.list },
    {
      id: "tags",
      label: "Tags",
      render: (contact) =>
        contact.tags.length ? (
          <div className="flex flex-wrap gap-1">
            {contact.tags.map((tag) => (
              <span key={tag} className="lab-pill">{tag}</span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      id: "status",
      label: "Status",
      render: (contact) => {
        const status = contactStatus(contact);
        return <Pill tone={status.tone}>{status.label}</Pill>;
      },
    },
    { id: "activity", label: "Last activity", render: (contact) => contact.lastActivity || "—" },
  ];
  const activeColumns = columns ?? defaultColumns;

  function openEdit(contact: SharedContact) {
    onSelectContact(null);
    setEditing(contact);
    setFormOpen(true);
  }

  return (
    <PageLayout>
      <Page
        title={title}
        description={description}
        actions={
            <div className="flex flex-wrap gap-2">
              {toolbarActions}
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <PlusIcon className="size-4" />
                Add contact
              </Button>
            </div>
        }
        toolbar={
          <div className="contents">
            {viewTabs ? (
              <div className="lab-content-nav mb-3" aria-label="Contact views">
                {viewTabs.map((tab) => (
                  <button
                    key={tab.label}
                    type="button"
                    aria-current={tab.active ? "page" : undefined}
                    className={tab.active ? "is-active" : ""}
                    onClick={() => {
                      tab.onSelect();
                      (onViewChange ?? setView)(tab.label === "Lists" ? "lists" : "contacts");
                    }}
                  >
                    {tab.label} <span>{tab.count}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="lab-toolbar">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  onSearchSubmit?.();
                }}
                className="contents"
              >
                <PageSearch
                  value={query}
                  onChange={onQueryChange}
                  placeholder="Search contacts…"
                  ariaLabel="Search contacts"
                />
              </form>
              <Select value={optInFilter} onValueChange={(value) => onOptInChange(value as OptInFilter)}>
                <SelectTrigger className="lab-select" aria-label="Opt-in status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All contacts</SelectItem>
                  <SelectItem value="opted-in">Opted in</SelectItem>
                  <SelectItem value="opted-out">Opted out</SelectItem>
                </SelectContent>
              </Select>
              <Select value={listFilter} onValueChange={onListChange}>
                <SelectTrigger className="lab-select" aria-label="Contact list">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All lists</SelectItem>
                  {lists.map((list) => (
                    <SelectItem key={list} value={list}>
                      {list}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {filtersExtra}
              <span className="ml-auto text-[11px] text-muted-foreground">
                {filtered.length} shown
              </span>
            </div>
          </div>
        }
        summary={stats ? <StatStrip items={stats} /> : undefined}
      >
        {selectionBar}
        {effectiveView === "lists" && listsView ? (
          <TableSurface>
            <div className="lab-data-table-wrap">
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>List</th>
                    <th>Contacts</th>
                    <th>Location</th>
                    <th>Custom fields</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {listsView.lists.map((list) => (
                    <tr key={list.label}>
                      <td>
                        <button
                          type="button"
                          className="lab-cell-title hover:text-[var(--brand)]"
                          onClick={() => listsView.onOpenList(list.label)}
                        >
                          {list.label}
                        </button>
                      </td>
                      <td>{list.totalContacts}</td>
                      <td>{list.primaryLocation || "—"}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {(list.metadataKeys ?? []).map((key) => (
                            <span key={key} className="lab-pill">{key}</span>
                          ))}
                        </div>
                      </td>
                      <td className="lab-cell-actions">{listsView.renderListActions?.(list.label)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!listsView.lists.length ? (
                <EmptyState icon={SearchXIcon} title="No lists yet" />
              ) : null}
            </div>
          </TableSurface>
        ) : (
          <TableSurface footer={footer ?? `${filtered.length} ${filtered.length === 1 ? "contact" : "contacts"}`}>
            {filtered.length ? (
              <div className="lab-data-table-wrap">
                <table className="lab-data-table">
                  <thead>
                    <tr>
                      {onToggleChecked ? (
                        <th className="lab-cell-actions">
                          <Checkbox
                            aria-label="Select contacts on this page"
                            checked={
                              checkedIds && filtered.length && checkedIds.size === filtered.length
                                ? true
                                : checkedIds?.size
                                  ? "indeterminate"
                                  : false
                            }
                            onCheckedChange={(checked) => onToggleAllChecked?.(checked === true)}
                          />
                        </th>
                      ) : null}
                      {activeColumns.map((column) => (
                        <th key={column.id}>{column.label}</th>
                      ))}
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((contact) => (
                      <tr
                        key={contact.id}
                        className="is-clickable"
                        onClick={() => onSelectContact(contact)}
                      >
                        {onToggleChecked ? (
                          <td className="lab-cell-actions">
                            <Checkbox
                              aria-label={`Select contact ${contact.name || contact.phone}`}
                              checked={checkedIds?.has(contact.id) ?? false}
                              onCheckedChange={(checked) => onToggleChecked(contact.id, checked === true)}
                              onClick={(event) => event.stopPropagation()}
                            />
                          </td>
                        ) : null}
                        {activeColumns.map((column) => (
                          <td key={column.id}>{column.render(contact)}</td>
                        ))}
                        <td className="lab-cell-actions">
                          <span className="text-muted-foreground">→</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={SearchXIcon}
                title="No matching contacts"
                description="Try a different search or filter."
                action={
                  onClearFilters ? (
                    <Button variant="outline" onClick={onClearFilters}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            )}
          </TableSurface>
        )}
      </Page>

      <ContactFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        contact={editing}
        lists={lists}
        showExcluded={showExcludedField}
        onSubmit={async (values) => {
          await onSaveContact(values, editing?.id ?? null);
          setEditing(null);
        }}
      />

      <DetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) onSelectContact(null);
        }}
        title={selected?.name ?? "Contact"}
        description={selected ? `${selected.list} · ${selected.location || "No location"}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              {onDeleteContact ? (
                <Button
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => void onDeleteContact(selected)}
                >
                  <Trash2Icon className="size-4" />
                  Delete
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => openEdit(selected)}>
                  <PencilIcon className="size-4" />
                  Edit
                </Button>
                {onMessageContact ? (
                  <Button
                    onClick={() => {
                      onSelectContact(null);
                      onMessageContact(selected);
                    }}
                  >
                    <MessageCircleIcon className="size-4" />
                    Message
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Phone</p>
                <p className="mt-1 flex items-center gap-2 text-sm">
                  <PhoneIcon className="size-3.5 text-muted-foreground" />
                  {selected.phone}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Email</p>
                <p className="mt-1 flex items-center gap-2 break-all text-sm">
                  <MailIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  {selected.email || "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Status</p>
                <div className="mt-1">
                  <Pill tone={contactStatus(selected).tone}>{contactStatus(selected).label}</Pill>
                </div>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Added</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selected.createdAt
                    ? formatDate
                      ? formatDate(selected.createdAt)
                      : new Date(selected.createdAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })
                    : "—"}
                </p>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Tags</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selected.tags.length ? (
                  selected.tags.map((tag) => (
                    <span key={tag} className="lab-pill">{tag}</span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">No tags</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Notes</p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">{selected.notes || "No notes yet."}</p>
            </div>
            {detailExtra?.(selected)}
          </div>
        ) : null}
      </DetailSheet>
    </PageLayout>
  );
}
