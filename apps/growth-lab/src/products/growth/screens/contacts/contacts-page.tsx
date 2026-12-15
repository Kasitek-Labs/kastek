import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  ContactsScreen,
  type ContactFormValues,
  type SharedContact,
} from "@kasitek-labs/ui/screens/contacts";

import { Download } from "@/shared/icons";
import { formatDate } from "@/shared/lib/format";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { type GrowthContact } from "../../data/growth-data";

/**
 * Lab Contacts adapter: Lab marketing-store contacts into the shared
 * @kasitek-labs/ui ContactsScreen that production Growth also renders
 * (real adapter in the Growth web app).
 */

function createContactId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `contact_${crypto.randomUUID()}`;
  }
  return `contact_${Date.now()}`;
}

export function ContactsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const { state, mutate } = useMarketingStore();

  const contacts: SharedContact[] = React.useMemo(
    () =>
      state.delivery.contacts.map((c) => {
        const saved = state.contacts.find((x) => x.id === c.id);
        return {
          id: c.id,
          name: c.name,
          email: c.email,
          phone: c.phone,
          tags: saved?.tags ?? c.tags,
          location: c.city,
          list: saved?.list ?? c.tags[0] ?? "Imported",
          optIn: c.consent,
          excluded: saved?.excluded ?? false,
          notes: saved?.notes ?? "",
          lastActivity: saved?.lastActivity ?? "—",
          createdAt: saved?.createdAt ?? new Date(state.now).toISOString(),
        };
      }),
    [state],
  );

  function setContacts(change: (current: GrowthContact[]) => GrowthContact[]) {
    return mutate("Updated contacts", (d) => {
      const current: GrowthContact[] = contacts as GrowthContact[];
      d.contacts = change(current);
      d.delivery.contacts = d.contacts.map((c: GrowthContact) => {
        const old = d.delivery.contacts.find((x: { id: string }) => x.id === c.id);
        return {
          stage: "Lead",
          booked: false,
          purchased: false,
          ...old,
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
          tags: [...new Set([c.list, ...c.tags])],
          city: c.location,
          consent: c.optIn && !c.excluded,
        };
      });
    });
  }

  const [query, setQuery] = React.useState("");
  const [optInFilter, setOptInFilter] = React.useState<"all" | "opted-in" | "opted-out">("all");
  const [listFilter, setListFilter] = React.useState("all");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    const contactId = searchParams.get("contact");
    if (!contactId) return;
    if (contacts.some((item) => item.id === contactId)) setSelectedId(contactId);
    setSearchParams({}, { replace: true });
  }, [contacts, searchParams, setSearchParams]);

  const lists = React.useMemo(() => [...new Set(contacts.map((c) => c.list))], [contacts]);
  const optedIn = contacts.filter((c) => c.optIn && !c.excluded).length;
  const optedOut = contacts.filter((c) => !c.optIn && !c.excluded).length;

  function saveContact(values: ContactFormValues, editingId: string | null) {
    if (editingId) {
      if (!setContacts((current) => current.map((c) => (c.id === editingId ? { ...c, ...values } : c)))) return;
      toast.success("Contact updated.");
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
    if (!setContacts((current) => [contact, ...current])) return;
    toast.success("Contact added.");
  }

  async function deleteContact(contact: SharedContact) {
    const confirmed = await confirm({
      title: "Delete contact?",
      description: `“${contact.name}” will be removed from this demo workspace.`,
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    if (!setContacts((current) => current.filter((item) => item.id !== contact.id))) return;
    setSelectedId(null);
    toast.success("Contact deleted.");
  }

  return (
    <ContactsScreen
      description="Everyone you can reach, with consent and segments."
      contacts={contacts}
      lists={lists}
      stats={[
        { label: "Total contacts", value: contacts.length },
        { label: "Opted in", value: optedIn, hint: "Marketing messages allowed" },
        { label: "Opted out", value: optedOut, hint: "Excluded from campaigns" },
        { label: "Lists", value: lists.length, hint: "Audience segments" },
      ]}
      query={query}
      onQueryChange={setQuery}
      optInFilter={optInFilter}
      onOptInChange={setOptInFilter}
      onClearFilters={() => {
        setQuery("");
        setOptInFilter("all");
        setListFilter("all");
      }}
      listFilter={listFilter}
      onListChange={setListFilter}
      selectedId={selectedId}
      onSelectContact={(contact) => setSelectedId(contact?.id ?? null)}
      onSaveContact={saveContact}
      onDeleteContact={deleteContact}
      onMessageContact={() => {
        navigate("/inbox");
        toast.info("Opening conversations.");
      }}
      toolbarActions={
        <Button variant="outline" onClick={() => toast.info("CSV import is next.")}>
          <Download className="size-4" />
          Import
        </Button>
      }
      formatDate={formatDate}
    />
  );
}
