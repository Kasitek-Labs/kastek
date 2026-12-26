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
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";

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

/** Only root-relative paths are valid dashboard destinations. */
function safeInternalHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const value = href.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}

function safeImageSrc(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const src = value.trim();
  if (!src || src.includes("\\") || src.startsWith("//")) return undefined;
  if (src.startsWith("/")) return src;
  if (/^https?:\/\//i.test(src)) return src;
  if (/^data:image\/(?:png|jpe?g|gif|webp|avif);/i.test(src)) return src;
  if (/^blob:/i.test(src)) return src;
  if (/^[a-z][a-z\d+.-]*:/i.test(src)) return undefined;
  return src;
}

function handlePilotMenuKeys(
  event: React.KeyboardEvent<HTMLElement>,
  close: () => void,
) {
  const { key } = event;
  if (key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") {
    return;
  }
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)',
    ),
  ).filter((item) => item.getAttribute("aria-disabled") !== "true");
  if (!items.length) return;
  const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
  let next = 0;
  if (key === "ArrowDown") next = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
  else if (key === "ArrowUp") next = activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length;
  else if (key === "End") next = items.length - 1;
  event.preventDefault();
  items[next]?.focus();
}

type PilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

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
  const kit = useDesignPilotKit();

  function itemDetails(workspace: Workspace) {
    const membership = sim.memberships.find(
      (item) => item.workspaceId === workspace.id && item.userId === account?.id,
    );
    const subscription = sim.subscriptions.find((item) => item.workspaceId === workspace.id);
    const plan = subscription ? store.planFor(subscription.planId, workspace.product) : undefined;
    const role = membership ? ROLE_LABELS[membership.role] ?? membership.role : "";
    return [role, plan?.name].filter(Boolean).join(" · ");
  }

  function switchWorkspace(org: Workspace) {
    if (org.id === activeOrg.id) return;
    if (!store.setActiveWorkspace(org.id)) return;
    const nextPath = safeInternalHref(location.pathname) ?? "/";
    navigate(nextPath, { replace: true });
    toast.success(`Switched to ${org.name}`);
  }

  function go(href: string) {
    const safeHref = safeInternalHref(href);
    if (safeHref) navigate(safeHref);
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
              onSelect={() => switchWorkspace(org)}
            >
              <Avatar className="size-6 shrink-0 rounded-md border border-border">
                {safeImageSrc(org.logo) ? <AvatarImage src={safeImageSrc(org.logo)} alt="" /> : null}
                <AvatarFallback className="flex size-full items-center justify-center rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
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
  const planStatus = activeSubscription?.status === "trialing"
    ? " · Trial"
    : activeSubscription?.status === "past_due"
      ? " · Payment attention"
      : activeSubscription?.status === "canceled"
        ? " · Canceled"
        : "";
  const planLabel = `${activePlan?.name ?? "No plan"}${planStatus}`;

  if (kit) {
    return (
      <PilotOrgMenu
        kit={kit}
        product={product}
        mark={mark}
        activeOrg={activeOrg}
        personal={personal}
        organizations={organizations}
        account={
          account
            ? {
                name: account.name,
                email: account.email,
                initials: account.initials,
                image: safeImageSrc(account.image),
              }
            : null
        }
        planLabel={planLabel}
        itemDetails={itemDetails}
        listOrgImage={(org) => safeImageSrc(org.logo)}
        onSelectWorkspace={switchWorkspace}
        onNavigate={go}
      />
    );
  }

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
                {safeImageSrc(account.image) ? (
                  <AvatarImage
                    src={safeImageSrc(account.image)}
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <AvatarFallback className="flex size-full items-center justify-center bg-secondary text-[10px] font-medium">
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
        <div className="px-2 pb-1 text-[10px] text-muted-foreground">{planLabel}</div>
        <DropdownMenuItem onSelect={() => go(product.settingsHref)}>
          <Settings className="size-4" />
          Manage organisation
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => go(`/${product.id}/onboarding?new=1`)}>
          <Plus className="size-4" />
          Create workspace
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => go(`/${product.id}/invite`)}>
          <UserRound className="size-4" />
          Join organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PilotOrgMenu({
  kit,
  product,
  mark,
  activeOrg,
  personal,
  organizations,
  account,
  planLabel,
  itemDetails,
  listOrgImage,
  onSelectWorkspace,
  onNavigate,
}: {
  kit: PilotKit;
  product: ProductConfig;
  mark?: React.ReactNode;
  activeOrg: Workspace;
  personal: Workspace[];
  organizations: Workspace[];
  account: {
    name: string;
    email: string;
    initials: string;
    image?: string;
  } | null;
  planLabel: string;
  itemDetails: (workspace: Workspace) => string;
  listOrgImage: (workspace: Workspace) => string | undefined;
  onSelectWorkspace: (workspace: Workspace) => void;
  onNavigate: (href: string) => void;
}) {
  const trigger = (
    <button
      type="button"
      className="lab-header-org kt-workspace-trigger"
      aria-label="Switch organisation"
    >
      {mark ?? (
        <span className="lab-product-mark lab-product-mark-default">
          <Building2 className="size-4" />
        </span>
      )}
      <span className="lab-header-org-name">{activeOrg.name}</span>
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );

  function renderPilotGroup(
    label: string,
    workspaces: Workspace[],
    helpers: { close: () => void },
  ) {
    if (workspaces.length === 0) return null;
    return (
      <>
        <div className="kt-menu-label mt-1 uppercase tracking-[0.1em]" role="presentation">
          {label}
        </div>
        {workspaces.map((org) => {
          const active = org.id === activeOrg.id;
          const image = listOrgImage(org);
          return (
            <button
              key={org.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-current={active ? "true" : undefined}
              data-kt-menu-item=""
              data-pilot-menu-item=""
              className="kt-menu-item flex items-center gap-2"
              onClick={() => {
                helpers.close();
                onSelectWorkspace(org);
              }}
            >
              <Avatar className="size-6 shrink-0 rounded-md border border-border">
                {image ? <AvatarImage src={image} alt="" /> : null}
                <AvatarFallback className="flex size-full items-center justify-center rounded-md bg-secondary text-[9px] font-semibold text-muted-foreground">
                  {org.initials}
                </AvatarFallback>
              </Avatar>
              <span className="kt-menu-text min-w-0 flex-1">
                <span className="kt-menu-title block truncate text-sm">{org.name}</span>
                <span className="kt-menu-desc block truncate text-[10px]">
                  {itemDetails(org)}
                </span>
              </span>
              {active ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </>
    );
  }

  return (
    <kit.Popover
      trigger={trigger}
      role="menu"
      label="Switch organisation"
      placement="bottom-start"
      offset={6}
      className="kt-menu kt-pilot-menu kt-workspace-menu w-72 max-w-[calc(100vw-1rem)]"
    >
      {(helpers) => (
        <div role="presentation" className="contents" onKeyDown={(event) => handlePilotMenuKeys(event, helpers.close)}>
          {account ? (
            <>
              <div className="kt-menu-account" role="presentation">
                <Avatar className="size-6 shrink-0 overflow-hidden">
                  {account.image ? (
                    <AvatarImage
                      src={account.image}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="size-full object-cover"
                    />
                  ) : null}
                  <AvatarFallback className="flex size-full items-center justify-center bg-secondary text-[10px] font-medium">
                    {account.initials}
                  </AvatarFallback>
                </Avatar>
                <span className="kt-menu-account-meta min-w-0">
                  <span className="kt-menu-account-name truncate text-xs font-medium">
                    {account.name}
                  </span>
                  <span className="kt-menu-account-email truncate text-[10px]">
                    {account.email}
                  </span>
                </span>
              </div>
              <div className="kt-menu-separator" role="separator" />
            </>
          ) : null}
          {renderPilotGroup("Personal", personal, helpers)}
          {personal.length > 0 && organizations.length > 0 ? (
            <div className="kt-menu-separator" role="separator" />
          ) : null}
          {renderPilotGroup("Organizations", organizations, helpers)}
          <div className="kt-menu-separator" role="separator" />
          <div className="px-2 pb-1 text-[10px] text-muted-foreground" role="presentation">
            {planLabel}
          </div>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-kt-menu-item=""
            data-pilot-menu-item=""
            className="kt-menu-item"
            onClick={() => {
              helpers.close();
              onNavigate(product.settingsHref);
            }}
          >
            <span className="kt-menu-icon" aria-hidden="true">
              <Settings className="size-4" />
            </span>
            <span className="kt-menu-text">
              <span className="kt-menu-title">Manage organisation</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-kt-menu-item=""
            data-pilot-menu-item=""
            className="kt-menu-item"
            onClick={() => {
              helpers.close();
              onNavigate(`/${product.id}/onboarding?new=1`);
            }}
          >
            <span className="kt-menu-icon" aria-hidden="true">
              <Plus className="size-4" />
            </span>
            <span className="kt-menu-text">
              <span className="kt-menu-title">Create workspace</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-kt-menu-item=""
            data-pilot-menu-item=""
            className="kt-menu-item"
            onClick={() => {
              helpers.close();
              onNavigate(`/${product.id}/invite`);
            }}
          >
            <span className="kt-menu-icon" aria-hidden="true">
              <UserRound className="size-4" />
            </span>
            <span className="kt-menu-text">
              <span className="kt-menu-title">Join organization</span>
            </span>
          </button>
        </div>
      )}
    </kit.Popover>
  );
}
