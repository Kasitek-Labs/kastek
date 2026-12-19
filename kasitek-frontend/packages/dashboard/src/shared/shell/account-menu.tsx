import * as React from "react";
import {
  ChevronDown,
  HelpCircle,
  LogOut,
  Settings,
  Sparkles,
  UserRound,
  Users,
} from "@/shared/icons";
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
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import { useRealAuth } from "@/shared/auth/real-auth";
import { useDemoStore } from "@/shared/store/demo-store";

export function AccountMenuContent({ align = "end" }: { align?: "start" | "end" }) {
  const { state, signOut, account } = useDemoStore();
  const realAuth = useRealAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { confirm } = useConfirmationDialog();
  const { user } = state;
  const isAgency = location.pathname.startsWith("/agency");
  const profileHref = isAgency
    ? "/agency/settings?section=profile"
    : "/growth/workspace/settings?section=profile";
  const teamHref = isAgency ? "/agency/members" : "/growth/workspace/team";
  const settingsHref = isAgency ? "/agency/settings" : "/growth/workspace/settings";
  const upgradeHref = isAgency ? "/agency/upgrade" : "/growth/upgrade";

  return (
    <DropdownMenuContent align={align} className="w-56">
      <div className="flex items-center gap-2 px-2 py-2">
        <Avatar className="h-8 w-8 shrink-0 ring-1 ring-line">
          {account?.image ? (
            <AvatarImage src={account.image} alt="" referrerPolicy="no-referrer" />
          ) : null}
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
        <button type="button" onClick={() => navigate(profileHref)}>
          <UserRound className="mr-2 size-4" />
          Profile
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => navigate(teamHref)}>
          <Users className="mr-2 size-4" />
          Team
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => navigate(settingsHref)}>
          <Settings className="mr-2 size-4" />
          Settings
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => navigate(upgradeHref)}>
          <Sparkles className="mr-2 size-4" />
          Upgrade
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => toast.info("Product tour restarted.")}>
        <HelpCircle className="mr-2 size-4" />
        Take a tour
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onSelect={async () => {
          const confirmed = await confirm({
            title: "Sign out?",
            description:
              realAuth.mode === "real"
                ? "You will return to the sign-in page."
                : "You will return to the public entry.",
            confirmLabel: "Sign out",
            variant: "destructive",
          });
          if (!confirmed) return;
          if (realAuth.mode === "real") {
            try {
              await signOut();
            } catch {
              toast.error("Could not sign out. Please try again.");
            }
            return;
          }
          signOut();
          navigate("/");
          toast.success("Signed out.");
        }}
      >
        <LogOut className="mr-2 size-4" />
        Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

export function AccountMenu({
  children,
  align = "end",
}: {
  children: React.ReactNode;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <AccountMenuContent align={align} />
    </DropdownMenu>
  );
}

export function SidebarAccountButton() {
  const { state, account } = useDemoStore();
  return (
    <AccountMenu align="start">
      <button type="button" className="lab-sidebar-account" aria-label="Workspace account">
        <Avatar className="size-8 shrink-0">
          {account?.image ? (
            <AvatarImage src={account.image} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <AvatarFallback className="bg-surface-2 text-[10px] font-medium text-ink-2">
            {state.user.initials}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{state.user.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {state.user.email}
          </span>
        </span>
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
    </AccountMenu>
  );
}
