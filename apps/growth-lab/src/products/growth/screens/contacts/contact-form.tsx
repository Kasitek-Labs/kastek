import * as React from "react";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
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

import type { GrowthContact } from "../../data/growth-data";

export type ContactFormValues = {
  name: string;
  phone: string;
  email: string;
  list: string;
  location: string;
  tags: string[];
  notes: string;
  optIn: boolean;
};

export function ContactFormDialog({
  open,
  onOpenChange,
  contact,
  lists,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact?: GrowthContact | null;
  lists: string[];
  onSubmit: (values: ContactFormValues) => void;
}) {
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [list, setList] = React.useState(lists[0] ?? "default");
  const [location, setLocation] = React.useState("");
  const [tags, setTags] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [optIn, setOptIn] = React.useState(true);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setName(contact?.name ?? "");
    setPhone(contact?.phone ?? "");
    setEmail(contact?.email ?? "");
    setList(contact?.list ?? lists[0] ?? "default");
    setLocation(contact?.location ?? "");
    setTags(contact?.tags.join(", ") ?? "");
    setNotes(contact?.notes ?? "");
    setOptIn(contact?.optIn ?? true);
    setError("");
  }, [contact, lists, open]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Contact name is required.");
      return;
    }
    if (!phone.trim()) {
      setError("Phone number is required.");
      return;
    }
    onSubmit({
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      list,
      location: location.trim(),
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      notes: notes.trim(),
      optIn,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contact ? "Edit contact" : "Add contact"}</DialogTitle>
          <DialogDescription>
            {contact
              ? "Update the contact details in the demo workspace."
              : "Add a contact to the demo workspace."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Name</Label>
              <Input
                id="contact-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Thandi Mokoena"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">Phone</Label>
              <Input
                id="contact-phone"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+27 82 555 0134"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">Email</Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="thandi@example.co.za"
              />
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
              <Input
                id="contact-location"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Johannesburg"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-tags">Tags</Label>
              <Input
                id="contact-tags"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="customer, family"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact-notes">Notes</Label>
            <Textarea
              id="contact-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Anything useful for the next conversation."
              className="min-h-20"
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="contact-opt-in"
              checked={optIn}
              onCheckedChange={(value) => setOptIn(value === true)}
            />
            <Label htmlFor="contact-opt-in">Opted in to marketing messages</Label>
          </div>
          {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{contact ? "Save changes" : "Add contact"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
