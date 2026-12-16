import * as React from "react";
import { ArrowRight, Plus, SearchX } from "@/shared/icons";
import { LabPage, LabSearch, LabTableSurface } from "@/shared/components/lab-page";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import {
  agencyClientStatusLabel,
  agencyClients,
  type AgencyClientStatus,
} from "../data/clients";

type StatusFilter = "all" | AgencyClientStatus;

export function AgencyClientsPage() {
  const navigate = useNavigate();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<StatusFilter>("all");

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return agencyClients.filter((client) => {
      const matchesStatus = status === "all" || client.status === status;
      const matchesQuery =
        !needle ||
        [client.name, client.contactName, client.contactEmail, client.website]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      return matchesStatus && matchesQuery;
    });
  }, [query, status]);

  const activeCount = agencyClients.filter((client) => client.status === "active").length;

  return (
    <LabPage
      title="Clients"
      description={`${agencyClients.length} clients · ${activeCount} active`}
      actions={
        <Button onClick={() => toast.info("New client flow is next.")}>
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
                      <span>{client.contactName}</span>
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

        {filtered.length ? (
          <div className="lab-mobile-client-list">
            {filtered.map((client) => (
              <button
                key={client.id}
                type="button"
                className="lab-mobile-client-row"
                onClick={() => navigate(`/agency/clients/${client.id}/overview`)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="lab-campaign-name">{client.name}</p>
                    <p className="lab-secondary">
                      {client.contactName} · {client.website}
                    </p>
                  </div>
                  <span className="lab-client-status" data-status={client.status}>
                    {agencyClientStatusLabel(client.status)}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="lab-date">{client.lastActivity}</span>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {filtered.length === 0 ? (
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
    </LabPage>
  );
}
