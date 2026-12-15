import * as React from "react";
import {
  ChevronDownIcon,
  HelpCircleIcon,
  LogOutIcon,
  SettingsIcon,
  SparklesIcon,
  UserRoundIcon,
  UsersIcon,
} from "./icons.js";

import { Avatar, AvatarFallback } from "../avatar.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu.js";

export type ShellUser = {
  name: string;
  email: string;
  initials: string;
};

export type AccountMenuActions = {
  onProfile: () => void;
  onTeam: () => void;
  onSettings: () => void;
  onUpgrade: () => void;
  onTour: () => void;
  onSignOut: () => void;
};

export function AccountMenuContent({
  user,
  actions,
  align = "end",
}: {
  user: ShellUser;
  actions: AccountMenuActions;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenuContent align={align} className="w-56">
      <div className="flex items-center gap-2 px-2 py-2">
        <Avatar className="h-8 w-8 shrink-0 ring-1 ring-line">
          <AvatarFallback className="bg-surface-2 text-[10px] font-medium text-ink-2">
            {user.initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-ink-1">{user.name}</p>
          <p className="truncate text-[11px] text-ink-3">{user.email}</p>
        </div>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <button type="button" onClick={actions.onProfile}>
          <UserRoundIcon className="mr-2 size-4" />
          Profile
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={actions.onTeam}>
          <UsersIcon className="mr-2 size-4" />
          Team
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={actions.onSettings}>
          <SettingsIcon className="mr-2 size-4" />
          Settings
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={actions.onUpgrade}>
          <SparklesIcon className="mr-2 size-4" />
          Upgrade
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={actions.onTour}>
        <HelpCircleIcon className="mr-2 size-4" />
        Take a tour
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={actions.onSignOut}>
        <LogOutIcon className="mr-2 size-4" />
        Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

export function AccountMenu({
  user,
  actions,
  children,
  align = "end",
}: {
  user: ShellUser;
  actions: AccountMenuActions;
  children: React.ReactNode;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <AccountMenuContent user={user} actions={actions} align={align} />
    </DropdownMenu>
  );
}

export function SidebarAccountButton({
  user,
  actions,
}: {
  user: ShellUser;
  actions: AccountMenuActions;
}) {
  return (
    <AccountMenu user={user} actions={actions} align="start">
      <button type="button" className="lab-sidebar-account" aria-label="Workspace account">
        <Avatar className="size-8 shrink-0">
          <AvatarFallback className="bg-surface-2 text-[10px] font-medium text-ink-2">
            {user.initials}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{user.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {user.email}
          </span>
        </span>
        <ChevronDownIcon className="size-3.5 text-muted-foreground" />
      </button>
    </AccountMenu>
  );
}
