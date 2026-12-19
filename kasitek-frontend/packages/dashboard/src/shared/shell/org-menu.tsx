import * as React from "react";
import { Building2, Check, ChevronDown, Plus, Settings, UserRound } from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@kasitek-labs/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";

import type { ProductConfig } from "@/shared/products";
import { useDemoStore } from "@/shared/store/demo-store";
import type { Workspace } from "@/shared/simulation/identity";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  billing: "Billing",
  member: "Member",
  reviewer: "Reviewer",
};

export function OrgMenu({
  product,
  mark,
}: {
  product: ProductConfig;
  mark?: React.ReactNode;
}) {
  const store = useDemoStore();
  const { activeOrg, activeWorkspaces, account, sim, activeSubscription, activePlan } = store;
  const navigate = useNavigate();
  const location = useLocation();

  function itemDetails(workspace: Workspace) {
    const membership = sim.memberships.find(
      (item) => item.workspaceId === workspace.id && item.userId === account?.id,
    );
    const subscription = sim.subscriptions.find((item) => item.workspaceId === workspace.id);
    const plan = subscription ? store.planFor(subscription.planId, workspace.product) : undefined;
    const role = membership ? ROLE_LABELS[membership.role] ?? membership.role : "";
    return [role, plan?.name].filter(Boolean).join(" · ");
  }

  function renderGroup(label: string, workspaces: Workspace[]) {
    if (workspaces.length === 0) return null;
    return (
      <>
        <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
          {label}
        </DropdownMenuLabel>
        {workspaces.map((org) => {
          const active = org.id === activeOrg.id;
          return (
            <DropdownMenuItem
              key={org.id}
              className="flex items-center gap-2"
              onSelect={() => {
                if (active) return;
                if (!store.setActiveWorkspace(org.id)) return;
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
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{org.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {itemDetails(org)}
                </span>
              </span>
              {active ? <Check className="size-3.5 shrink-0" /> : null}
            </DropdownMenuItem>
          );
        })}
      </>
    );
  }

  const personal = activeWorkspaces.filter((workspace) => workspace.kind === "personal");
  const organizations = activeWorkspaces.filter((workspace) => workspace.kind === "organization");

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
      <DropdownMenuContent align="start" className="w-72">
        {account ? (
          <>
            <DropdownMenuLabel className="flex items-center gap-2 pb-1">
              <Avatar className="size-6 shrink-0">
                {account.image ? (
                  <AvatarImage src={account.image} alt="" referrerPolicy="no-referrer" />
                ) : null}
                <AvatarFallback className="bg-secondary text-[10px] font-medium">
                  {account.initials}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-foreground">
                  {account.name}
                </span>
                <span className="block truncate text-[10px] font-normal text-muted-foreground">
                  {account.email}
                </span>
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {renderGroup("Personal", personal)}
        {personal.length > 0 && organizations.length > 0 ? <DropdownMenuSeparator /> : null}
        {renderGroup("Organizations", organizations)}
        <DropdownMenuSeparator />
        <div className="px-2 pb-1 text-[10px] text-muted-foreground">
          {activePlan?.name ?? "No plan"}
          {activeSubscription?.status === "trialing"
            ? " · Trial"
            : activeSubscription?.status === "past_due"
              ? " · Payment attention"
              : activeSubscription?.status === "canceled"
                ? " · Canceled"
                : ""}
        </div>
        <DropdownMenuItem onSelect={() => navigate(product.settingsHref)}>
          <Settings className="size-4" />
          Manage organisation
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate(`/${product.id}/onboarding?new=1`)}>
          <Plus className="size-4" />
          Create workspace
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate(`/${product.id}/invite`)}>
          <UserRound className="size-4" />
          Join organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
