import * as React from "react";
import { ArrowRight, Plus, SearchX } from "@/shared/icons";
import { LabPage, LabSearch, LabTableSurface, LabPill } from "@/shared/components/lab-page";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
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

import { useDemoStore } from "@/shared/store/demo-store";
import type { Eligibility } from "@/shared/simulation/types";
import { agencyClientStatusLabel, type AgencyClientStatus } from "../data/clients";

type StatusFilter = "all" | AgencyClientStatus;

const TIMEZONES = ["Africa/Johannesburg", "Europe/London", "America/New_York"];

type ClientDraft = {
  name: string;
  timezone: string;
  contactName: string;
  contactEmail: string;
  website: string;
};

function clientDraftKey(workspaceId: string, userId: string) {
  return `kasitek:sim-draft:client:${workspaceId}:${userId}`;
}

function loadClientDraft(key: string): Partial<ClientDraft> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientDraft> | null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveClientDraft(key: string, draft: ClientDraft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft stays in memory if storage is blocked.
  }
}

function clearClientDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

export function AgencyClientsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const store = useDemoStore();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<StatusFilter>("all");
  const [addOpen, setAddOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [timezone, setTimezone] = React.useState("Africa/Johannesburg");
  const [contactName, setContactName] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [fieldError, setFieldError] = React.useState("");
  const [limit, setLimit] = React.useState<Eligibility | null>(null);
  const [requested, setRequested] = React.useState(false);
  const draftStorageKey =
    store.account ? clientDraftKey(store.activeOrg.id, store.account.id) : null;

  const clients = store.activeClients;
  const canManage = store.activePermissions.manageSettings;

  React.useEffect(() => {
    if (searchParams.get("add") !== "1") return;
    const draft = draftStorageKey ? loadClientDraft(draftStorageKey) : null;
    if (draft) {
      setName(draft.name ?? "");
      setTimezone(draft.timezone ?? "Africa/Johannesburg");
      setContactName(draft.contactName ?? "");
      setContactEmail(draft.contactEmail ?? "");
      setWebsite(draft.website ?? "");
    }
    setAddOpen(true);
    setFieldError("");
    setLimit(null);
    const params = new URLSearchParams(searchParams);
    params.delete("add");
    setSearchParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, draftStorageKey]);

  React.useEffect(() => {
    if (!draftStorageKey || !addOpen) return;
    saveClientDraft(draftStorageKey, { name, timezone, contactName, contactEmail, website });
  }, [addOpen, contactEmail, contactName, draftStorageKey, name, timezone, website]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return clients.filter((client) => {
      const matchesStatus = status === "all" || client.status === status;
      const matchesQuery =
        !needle ||
        [client.name, client.contactName, client.contactEmail, client.website]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      return matchesStatus && matchesQuery;
    });
  }, [clients, query, status]);

  const activeCount = clients.filter((client) => client.status === "active").length;
  const plan = store.activePlan;
  const clientLimit = plan?.clients ?? 0;

  function resetForm() {
    setName("");
    setTimezone("Africa/Johannesburg");
    setContactName("");
    setContactEmail("");
    setWebsite("");
    setFieldError("");
    setLimit(null);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError("");
    setLimit(null);
    if (!name.trim()) {
      setFieldError("Enter a client name.");
      return;
    }
    const result = store.addAgencyClient(store.activeOrg.id, {
      name: name.trim(),
      timezone,
      contactName: contactName.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      website: website.trim() || undefined,
      status: "onboarding",
    });
    if (result.error === "limit_reached" || result.error === "unavailable") {
      setLimit(result.eligibility ?? null);
      return;
    }
    if (result.error === "duplicate_client") {
      setFieldError("A client with that name already exists.");
      return;
    }
    if (result.error) {
      setFieldError("Could not add the client.");
      return;
    }
    toast.success(`${result.client?.name ?? name.trim()} added.`);
    if (draftStorageKey) clearClientDraft(draftStorageKey);
    setAddOpen(false);
    resetForm();
  }

  const nextPlan =
    limit && "nextPlanId" in limit && limit.nextPlanId
      ? store.planFor(limit.nextPlanId, "agency")
      : undefined;
  const nextCadence = limit && "nextCadence" in limit ? limit.nextCadence : undefined;

  return (
    <LabPage
      title="Clients"
      description={`${clients.length} clients · ${activeCount} active · ${clientLimit || "—"} client allowance on ${plan?.name ?? "current plan"}`}
      actions={
        <Button
          onClick={() => {
            resetForm();
            setAddOpen(true);
          }}
          disabled={!canManage}
          title={!canManage ? "Only the agency owner or an admin can add clients." : undefined}
        >
          <Plus className="size-4" />
          New client
        </Button>
      }
      toolbar={
        <div className="lab-toolbar">
          <LabSearch value={query} onChange={setQuery} placeholder="Search clients…" ariaLabel="Search clients" />
          <Select value={status} onValueChange={(value) => setStatus(value as StatusFilter)}>
            <SelectTrigger className="lab-select" aria-label="Client status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="onboarding">Onboarding</SelectItem>
              <SelectItem value="paused">Paused</SelectItem>
            </SelectContent>
          </Select>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {filtered.length} shown
          </span>
        </div>
      }
    >
      <LabTableSurface
        footer={filtered.length ? `${filtered.length} ${filtered.length === 1 ? "client" : "clients"}` : undefined}
      >
        {filtered.length ? (
          <div className="lab-table-wrap">
            <table className="lab-campaigns-table lab-clients-table" aria-label="Client list">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Primary contact</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last activity</th>
                  <th scope="col" aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((client) => (
                  <tr
                    key={client.id}
                    onClick={() => navigate(`/agency/clients/${client.id}/overview`)}
                  >
                    <td>
                      <button
                        type="button"
                        className="lab-campaign-name"
                        onClick={(event) => {
                          event.stopPropagation();
                          navigate(`/agency/clients/${client.id}/overview`);
                        }}
                      >
                        {client.name}
                      </button>
                      <div className="lab-secondary">{client.website}</div>
                    </td>
                    <td>
                      <span>{client.contactName || "—"}</span>
                      <div className="lab-secondary">{client.contactEmail}</div>
                    </td>
                    <td>
                      <span className="lab-client-status" data-status={client.status}>
                        {agencyClientStatusLabel(client.status)}
                      </span>
                    </td>
                    <td className="lab-date">{client.lastActivity}</td>
                    <td className="text-right">
                      <ArrowRight className="ml-auto size-4 text-muted-foreground" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {clients.length === 0 ? (
          <div className="lab-empty-state">
            <h2>No clients yet</h2>
            <Button onClick={() => setAddOpen(true)} disabled={!canManage}>
              <Plus className="size-4" />
              Add client
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="lab-empty-state">
            <SearchX className="size-8 text-muted-foreground" />
            <h2>No matching clients</h2>
            <p>Try a different search or status.</p>
            <Button
              variant="outline"
              onClick={() => {
                setQuery("");
                setStatus("all");
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : null}
      </LabTableSurface>

      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          setAddOpen(open);
          if (!open) {
            resetForm();
            setRequested(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add client</DialogTitle>
            <DialogDescription>Create a separate client workspace in {store.activeOrg.name}.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="new-client-name">Client name</Label>
              <Input
                id="new-client-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setFieldError("");
                  setLimit(null);
                }}
                aria-invalid={fieldError ? true : undefined}
              />
              {fieldError ? (
                <p className="text-xs text-destructive" role="alert">
                  {fieldError}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-client-timezone">Reporting timezone</Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger id="new-client-timezone" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((zone) => (
                    <SelectItem key={zone} value={zone}>
                      {zone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-client-contact">Contact name (optional)</Label>
                <Input
                  id="new-client-contact"
                  value={contactName}
                  onChange={(event) => setContactName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-email">Contact email (optional)</Label>
                <Input
                  id="new-client-email"
                  type="email"
                  value={contactEmail}
                  onChange={(event) => setContactEmail(event.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-client-website">Website (optional)</Label>
              <Input
                id="new-client-website"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </div>
            {limit && limit.status === "limit_reached" ? (
              <div className="rounded-lg border border-border bg-secondary/30 p-3 text-sm" role="alert">
                <p className="font-medium">Client limit reached</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {limit.current} of {limit.limit} clients used on {plan?.name ?? "the current plan"}.
                  {nextPlan
                    ? ` ${nextPlan.name} includes up to ${nextPlan.clients} clients for ${nextPlan.monthly > 0 ? `R${(nextPlan.monthly / 100).toLocaleString("en-US")}` : "R0"} per month.`
                    : " Remove a client or manage the current plan."}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {nextPlan && limit.nextAction === "upgrade" ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setAddOpen(false);
                        navigate(
                          `/agency/checkout?plan=${encodeURIComponent(nextPlan.id)}&cadence=${encodeURIComponent(nextCadence ?? "monthly")}&returnTo=${encodeURIComponent("/agency/clients?add=1")}`,
                        );
                      }}
                    >
                      Review {nextPlan.name}
                    </Button>
                  ) : null}
                  {nextPlan && limit.nextAction === "request_upgrade" ? (
                    <Button
                      size="sm"
                      disabled={requested}
                      onClick={() => {
                        const result = store.createUpgradeRequest(
                          store.activeOrg.id,
                          nextPlan.id,
                          nextCadence ?? "monthly",
                          "Agency client limit reached",
                        );
                        if (result.error === "duplicate_request" || result.request) {
                          setRequested(true);
                          toast.info("Upgrade already requested.");
                          return;
                        }
                        if (result.error) {
                          toast.error("Could not send the upgrade request.");
                          return;
                        }
                        setRequested(true);
                        toast.success("Upgrade requested.");
                      }}
                    >
                      {requested ? "Upgrade requested" : "Request upgrade"}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" onClick={() => navigate("/agency/upgrade")}>
                    Compare plans
                  </Button>
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Add client</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </LabPage>
  );
}
