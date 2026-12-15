import * as React from "react";
import { Building2, Check, ChevronDown, Plus, Settings } from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@kasitek-labs/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";

import type { ProductConfig } from "@/shared/products";
import { useDemoStore } from "@/shared/store/demo-store";

export function OrgMenu({
  product,
  mark,
}: {
  product: ProductConfig;
  mark?: React.ReactNode;
}) {
  const { state, dispatch, activeOrg } = useDemoStore();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="lab-header-org" aria-label="Switch organisation">
          {mark ?? (
            <span className="lab-product-mark lab-product-mark-default">
              <Building2 className="size-4" />
            </span>
          )}
          <span className="lab-header-org-name">{activeOrg.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {state.orgs.map((org) => (
          <DropdownMenuItem
            key={org.id}
            className="flex items-center gap-2"
            onSelect={() => {
              if (org.id === state.activeOrgId) return;
              dispatch({ type: "setActiveOrg", orgId: org.id });
              navigate(location.pathname, { replace: true });
              toast.success(`Switched to ${org.name}`);
            }}
          >
            <Avatar className="size-6 shrink-0 rounded-md border border-border">
              {org.logo ? <AvatarImage src={org.logo} alt="" /> : null}
              <AvatarFallback className="rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
                {org.initials}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate text-sm">{org.name}</span>
            {org.id === state.activeOrgId ? <Check className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(product.settingsHref)}>
          <Settings className="size-4" />
          Manage organisation
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => toast.info("Create organisation is not wired yet.")}>
          <Plus className="size-4" />
          Create organisation
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
