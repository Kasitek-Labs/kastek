import * as React from "react";
import { Building2Icon, CheckIcon, ChevronDownIcon, PlusIcon, SettingsIcon } from "./icons.js";

import { Avatar, AvatarFallback, AvatarImage } from "../avatar.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu.js";

export type ShellOrganization = {
  id: string;
  name: string;
  initials: string;
  logo?: string | null;
};

export function OrgMenu({
  organizations,
  activeOrganizationId,
  activeOrganizationName,
  mark,
  onSelectOrganization,
  onManage,
  onCreate,
}: {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
  activeOrganizationName: string;
  mark?: React.ReactNode;
  onSelectOrganization: (organization: ShellOrganization) => void;
  onManage: () => void;
  onCreate: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="lab-header-org" aria-label="Switch organisation">
          {mark ?? (
            <span className="lab-product-mark lab-product-mark-default">
              <Building2Icon className="size-4" />
            </span>
          )}
          <span className="lab-header-org-name">{activeOrganizationName}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {organizations.map((org) => (
          <DropdownMenuItem
            key={org.id}
            className="flex items-center gap-2"
            onSelect={() => {
              if (org.id === activeOrganizationId) return;
              onSelectOrganization(org);
            }}
          >
            <Avatar className="size-6 shrink-0 rounded-md border border-border">
              {org.logo ? <AvatarImage src={org.logo} alt="" /> : null}
              <AvatarFallback className="rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
                {org.initials}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate text-sm">{org.name}</span>
            {org.id === activeOrganizationId ? <CheckIcon className="size-3.5" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onManage}>
          <SettingsIcon className="size-4" />
          Manage organisation
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onCreate}>
          <PlusIcon className="size-4" />
          Create organisation
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
