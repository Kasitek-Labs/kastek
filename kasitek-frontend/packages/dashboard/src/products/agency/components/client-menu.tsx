import { Check, ChevronDown, Settings } from "@/shared/icons";
import { useNavigate } from "react-router";

import { Avatar, AvatarFallback } from "@kasitek-labs/ui/avatar";
import { Button } from "@kasitek-labs/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";

import { useDemoStore } from "@/shared/store/demo-store";
import type { AgencyClient } from "../data/clients";

export function ClientMenu({
  client,
}: {
  client: AgencyClient & { workspaceId?: string };
}) {
  const navigate = useNavigate();
  const store = useDemoStore();
  const workspaceId = client.workspaceId ?? store.activeOrg.id;
  const reviewerGrant = store.sim.memberships.find(
    (membership) =>
      membership.userId === store.account?.id &&
      membership.workspaceId === workspaceId &&
      membership.role === "reviewer",
  );
  const clients = store.sim.clients.filter(
    (item) =>
      item.workspaceId === workspaceId &&
      (!reviewerGrant || reviewerGrant.clientId === item.id),
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="lab-header-org h-auto justify-start p-1 hover:bg-transparent"
          aria-label="Switch client"
        >
          <Avatar className="size-8 shrink-0 rounded-md border border-border">
            <AvatarFallback className="rounded-md bg-secondary text-[10px] font-semibold text-muted-foreground">
              {client.initials}
            </AvatarFallback>
          </Avatar>
          <span className="lab-header-org-name">{client.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {clients.map((item) => (
          <DropdownMenuItem
            key={item.id}
            className="flex items-center gap-2"
            onSelect={() => {
              if (item.id === client.id) return;
              navigate(`/agency/clients/${item.id}/overview`);
            }}
          >
            <Avatar className="size-6 shrink-0 rounded-md border border-border">
              <AvatarFallback className="rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
                {item.initials}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
            {item.id === client.id ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
        {!reviewerGrant ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/agency/clients")}>
              All clients
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/agency/clients/${client.id}/settings`)}>
              <Settings className="size-4" />
              Client settings
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
