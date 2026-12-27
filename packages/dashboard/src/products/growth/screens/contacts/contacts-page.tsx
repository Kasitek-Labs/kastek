import {useMarketingStore} from "@/shared/marketing/marketing-store";
import * as React from "react";
import {
  Download,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  SearchX,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from "@/shared/icons";
import { Link, useNavigate, useSearchParams } from "react-router";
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
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { formatDate } from "@/shared/lib/format";
import { type GrowthContact } from "../../data/growth-data";
import { ContactFormDialog, type ContactFormValues } from "./contact-form";
import {
  ContactAgentDialog,
  LinkedAgentRuns,
} from "@/shared/agents/record-agent-dialogs";
import { SegmentsPanel } from "@/shared/marketing/segments-panel";
import { contactTimeline } from "@/shared/marketing/timeline";
import { importRecipients } from "@/shared/marketing/delivery-audience";

type OptInFilter = "all" | "opted-in" | "opted-out";

function createContactId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `contact_${crypto.randomUUID()}`;
  }
  return `contact_${Date.now()}`;
}

export function ContactsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const {state,mutate}=useMarketingStore();
 const contacts=React.useMemo(()=>state.delivery.contacts.map(c=>{
 const saved=state.contacts.find(x=>x.id===c.id);
 return {id:c.id,name:c.name,email:c.email,phone:c.phone,tags:saved?.tags??c.tags,location:c.city,list:saved?.list??c.tags[0]??"Imported",optIn:c.consent,excluded:saved?.excluded??false,notes:saved?.notes??"",lastActivity:saved?.lastActivity??"—",createdAt:saved?.createdAt??new Date(state.now).toISOString()};
 }),[state]);
 function setContacts(change:(current:GrowthContact[])=>GrowthContact[]){
 return mutate("Updated contacts",d=>{
 d.contacts=change(contacts);
 d.delivery.contacts=d.contacts.map(c=>{
 const old=d.delivery.contacts.find(x=>x.id===c.id);
 return {stage:"Lead",booked:false,purchased:false,...old,id:c.id,name:c.name,phone:c.phone,email:c.email,tags:[...new Set([c.list,...c.tags])],city:c.location,consent:c.optIn&&!c.excluded}
 })
 })
 }
  const [view, setView] = React.useState<"contacts" | "segments">("contacts");
  const [importOpen, setImportOpen] = React.useState(false);
  const [importCsv, setImportCsv] = React.useState("");
  const [importError, setImportError] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [optInFilter, setOptInFilter] = React.useState<OptInFilter>("all");
  const [listFilter, setListFilter] = React.useState("all");
  const [selected, setSelected] = React.useState<GrowthContact | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<GrowthContact | null>(null);
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    const contactId = searchParams.get("contact");
    if (!contactId) return;
    const contact = contacts.find((item) => item.id === contactId);
    if (contact) setSelected(contact);
    setSearchParams({}, { replace: true });
  }, [contacts, searchParams, setSearchParams]);

  const lists = React.useMemo(
    () => [...new Set(contacts.map((contact) => contact.list))],
    [contacts],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (optInFilter === "opted-in" && !contact.optIn) return false;
      if (optInFilter === "opted-out" && contact.optIn) return false;
      if (listFilter !== "all" && contact.list !== listFilter) return false;
      if (!needle) return true;
      return [
        contact.name,
        contact.phone,
        contact.email,
        contact.location,
        contact.list,
        ...contact.tags,
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [contacts, listFilter, optInFilter, query]);

  const optedIn = contacts.filter((contact) => contact.optIn && !contact.excluded).length;
  const optedOut = contacts.filter((contact) => !contact.optIn && !contact.excluded).length;

  function upsertContact(values: ContactFormValues) {
    if (editing) {
      if(!setContacts((current) =>
        current.map((contact) =>
          contact.id === editing.id ? { ...contact, ...values } : contact,
        ),
      ))return;
      toast.success("Contact updated.");
      setEditing(null);
      return;
    }
    const contact: GrowthContact = {
      id: createContactId(),
      name: values.name,
      phone: values.phone,
      email: values.email,
      tags: values.tags,
      location: values.location,
      list: values.list,
      optIn: values.optIn,
      excluded: false,
      notes: values.notes,
      lastActivity: "Just now",
      createdAt: new Date().toISOString(),
    };
    if(!setContacts((current) => [contact, ...current]))return;
    toast.success("Contact added.");
  }

  async function deleteContact(contact: GrowthContact) {
    const confirmed = await confirm({
      title: "Delete contact?",
      description: `“${contact.name}” will be removed from this demo workspace.`,
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    if(!setContacts((current) => current.filter((item) => item.id !== contact.id)))return;
    setSelected(null);
    toast.success("Contact deleted.");
  }

  function submitImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const parsed = importRecipients(importCsv, state.delivery.contacts);
      if (!parsed.length) {
        setImportError("Add at least one contact row.");
        return;
      }
      if (!setContacts((current) => [
        ...parsed.map((person) => ({
          id: person.id,
          name: person.name,
          phone: person.phone,
          email: person.email,
          tags: person.tags,
          location: person.city,
          list: person.tags[0] ?? "Imported",
          optIn: person.consent,
          excluded: false,
          notes: "",
          lastActivity: "Imported",
          createdAt: new Date().toISOString(),
        })),
        ...current,
      ])) return;
      setImportOpen(false);
      setImportCsv("");
      setImportError("");
      toast.success(`${parsed.length} contact${parsed.length === 1 ? "" : "s"} imported.`);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Could not import contacts.");
    }
  }

  function openEdit(contact: GrowthContact) {
    setSelected(null);
    setEditing(contact);
    setFormOpen(true);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Contacts"
        description="Everyone you can reach, with consent and segments."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setImportError("");
                setImportOpen(true);
              }}
            >
              <Download className="size-4" />
              Import
            </Button>
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="size-4" />
              Add contact
            </Button>
          </div>
        }
        toolbar={
          <div className="lab-toolbar">
            <LabSearch
              value={query}
              onChange={setQuery}
              placeholder="Search contacts…"
              ariaLabel="Search contacts"
            />
            <Select
              value={optInFilter}
              onValueChange={(value) => setOptInFilter(value as OptInFilter)}
            >
              <SelectTrigger className="lab-select" aria-label="Opt-in status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All contacts</SelectItem>
                <SelectItem value="opted-in">Opted in</SelectItem>
                <SelectItem value="opted-out">Opted out</SelectItem>
              </SelectContent>
            </Select>
            <Select value={listFilter} onValueChange={setListFilter}>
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
            <span className="ml-auto text-[11px] text-muted-foreground">
              {filtered.length} shown
            </span>
          </div>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Total contacts", value: contacts.length },
            { label: "Opted in", value: optedIn, hint: "Marketing messages allowed" },
            { label: "Opted out", value: optedOut, hint: "Excluded from campaigns" },
            { label: "Lists", value: lists.length, hint: "Audience segments" },
          ]}
        />
        }
      >
      <nav className="lab-content-nav" aria-label="Contacts views">
        <Button
          type="button"
          variant="ghost"
          className={`h-auto justify-start rounded-none font-normal hover:bg-transparent${view === "contacts" ? " is-active" : ""}`}
          onClick={() => setView("contacts")}
        >
          Contacts
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={`h-auto justify-start rounded-none font-normal hover:bg-transparent${view === "segments" ? " is-active" : ""}`}
          onClick={() => setView("segments")}
        >
          Segments
        </Button>
      </nav>
      {view === "segments" ? (
        <SegmentsPanel />
      ) : (
      <LabTableSurface
        footer={`${filtered.length} ${filtered.length === 1 ? "contact" : "contacts"}`}
      >
        {filtered.length ? (
          <div className="lab-data-table-wrap">
            <Table className="lab-data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Contact</TableHead>
                  <TableHead>List</TableHead>
                  <TableHead>Tags</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last activity</TableHead>
                  <TableHead aria-label="Open" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((contact) => (
                  <TableRow
                    key={contact.id}
                    className="is-clickable"
                    onClick={() => setSelected(contact)}
                  >
                    <TableCell className="whitespace-normal">
                      <Button
                        type="button"
                        variant="ghost"
                        className="lab-cell-title h-auto justify-start whitespace-normal rounded-none bg-transparent p-0 text-left text-[13px] leading-[20px] font-medium hover:bg-transparent hover:text-[var(--kt-accent)]"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelected(contact);
                        }}
                      >
                        {contact.name}
                      </Button>
                      <div className="lab-secondary">{contact.phone}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal">{contact.list}</TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        {contact.tags.length ? (
                          contact.tags.map((tag) => (
                            <span key={tag} className="lab-pill">
                              {tag}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <LabPill
                        tone={
                          contact.excluded
                            ? "warning"
                            : contact.optIn
                              ? "success"
                              : "neutral"
                        }
                      >
                        {contact.excluded ? "Excluded" : contact.optIn ? "Opted in" : "Opted out"}
                      </LabPill>
                    </TableCell>
                    <TableCell className="whitespace-normal text-xs text-muted-foreground">{contact.lastActivity}</TableCell>
                    <TableCell className="lab-cell-actions">
                      <span className="text-muted-foreground">→</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <LabEmptyState
            icon={SearchX}
            title="No matching contacts"
            description="Try a different search or filter."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setOptInFilter("all");
                  setListFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}
      </LabTableSurface>
      )}
      </LabPage>

      <ContactFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        contact={editing}
        lists={lists}
        onSubmit={upsertContact}
      />

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import contacts</DialogTitle>
            <DialogDescription>
              CSV up to 64 KB and 250 rows. Include name and email or phone headers. Consent defaults to no.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={submitImport}>
            <Textarea
              className="min-h-36 font-mono text-xs"
              aria-label="CSV contacts"
              placeholder="name,email,phone,city,stage,tag,consent"
              value={importCsv}
              onChange={(event) => {
                setImportCsv(event.target.value);
                setImportError("");
              }}
            />
            {importError && (
              <p className="text-xs text-destructive" role="alert">
                {importError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!importCsv.trim()}>
                Import contacts
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Contact"}
        description={selected ? `${selected.list} · ${selected.location || "No location"}` : undefined}
        footer={
          selected ? (
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => void deleteContact(selected)}
              >
                <Trash2 className="size-4" />
                Delete
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAgentOpen(true)}
                >
                  <Sparkles className="size-3.5" />
                  Assign agent
                </Button>
                <Button variant="outline" onClick={() => openEdit(selected)}>
                  <Pencil className="size-4" />
                  Edit
                </Button>
                <Button
                  onClick={() => {
                    setSelected(null);
                    navigate("/growth/inbox");
                    toast.info("Opening conversations.");
                  }}
                >
                  <MessageCircle className="size-4" />
                  Message
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Phone
                </p>
                <p className="mt-1 flex items-center gap-2 text-sm">
                  <Phone className="size-3.5 text-muted-foreground" />
                  {selected.phone}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Email
                </p>
                <p className="mt-1 flex items-center gap-2 break-all text-sm">
                  <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                  {selected.email || "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Status
                </p>
                <div className="mt-1">
                  <LabPill
                    tone={
                      selected.excluded ? "warning" : selected.optIn ? "success" : "neutral"
                    }
                  >
                    {selected.excluded ? "Excluded" : selected.optIn ? "Opted in" : "Opted out"}
                  </LabPill>
                </div>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  Added
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDate(selected.createdAt)}
                </p>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Tags
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selected.tags.length ? (
                  selected.tags.map((tag) => (
                    <span key={tag} className="lab-pill">
                      {tag}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">No tags</span>
                )}
              </div>
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Notes
              </p>
              <p className="mt-1.5 text-sm leading-5 text-muted-foreground">
                {selected.notes || "No notes yet."}
              </p>
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Marketing timeline
              </p>
              <div className="mt-2 space-y-2">
                {contactTimeline(state, selected.id).slice(0, 20).map((event) => (
                  <div
                    key={event.id}
                    className="rounded-lg border border-border bg-card p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-foreground">{event.title}</strong>
                      <LabPill tone={event.kind === "suppression" ? "warning" : "info"}>
                        {event.kind.replaceAll("-", " ")}
                      </LabPill>
                    </div>
                    {event.detail && (
                      <p className="mt-1 text-muted-foreground">{event.detail}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>{new Date(event.at).toLocaleString()}</span>
                      {event.href && (
                        <Link className="text-primary underline" to={event.href}>
                          Open linked record
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
                {contactTimeline(state, selected.id).length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No message, click, reply, purchase, booking or suppression history yet.
                  </p>
                )}
              </div>
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Agent activity
              </p>
              <div className="mt-2">
                <LinkedAgentRuns sourceKind="contact" sourceId={selected.id} />
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>

      <ContactAgentDialog
        open={agentOpen && Boolean(selected)}
        onOpenChange={setAgentOpen}
        contact={{
          id: selected?.id ?? "",
          name: selected?.name ?? "Contact",
        }}
      />
    </LabPageLayout>
  );
}
