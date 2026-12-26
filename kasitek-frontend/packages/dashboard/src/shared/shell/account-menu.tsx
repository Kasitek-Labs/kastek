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
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";

import { useRealAuth } from "@/shared/auth/real-auth";
import { useDemoStore } from "@/shared/store/demo-store";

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

function useAccountMenuModel() {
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

  function go(href: string) {
    const safeHref = safeInternalHref(href);
    if (safeHref) navigate(safeHref);
  }

  function restartTour() {
    toast.info("Product tour restarted.");
  }

  async function signOutFromMenu() {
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
  }

  return {
    user,
    account,
    image: safeImageSrc(account?.image),
    profileHref,
    teamHref,
    settingsHref,
    upgradeHref,
    go,
    restartTour,
    signOutFromMenu,
  };
}

export function AccountMenuContent({ align = "end" }: { align?: "start" | "end" }) {
  const {
    user,
    image,
    profileHref,
    teamHref,
    settingsHref,
    upgradeHref,
    go,
    restartTour,
    signOutFromMenu,
  } = useAccountMenuModel();

  return (
    <DropdownMenuContent align={align} className="w-56">
      <div className="flex items-center gap-2 px-2 py-2">
        <Avatar className="h-8 w-8 shrink-0 ring-1 ring-line">
          {image ? (
            <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <AvatarFallback className="flex size-full items-center justify-center bg-surface-2 text-[10px] font-medium text-ink-2">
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
        <button type="button" onClick={() => go(profileHref)}>
          <UserRound className="mr-2 size-4" />
          Profile
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => go(teamHref)}>
          <Users className="mr-2 size-4" />
          Team
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => go(settingsHref)}>
          <Settings className="mr-2 size-4" />
          Settings
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <button type="button" onClick={() => go(upgradeHref)}>
          <Sparkles className="mr-2 size-4" />
          Upgrade
        </button>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={restartTour}>
        <HelpCircle className="mr-2 size-4" />
        Take a tour
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={signOutFromMenu}>
        <LogOut className="mr-2 size-4" />
        Sign out
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

function PilotMenuAction({
  icon,
  label,
  onSelect,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  onSelect: () => void;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      data-kt-menu-item=""
      data-pilot-menu-item=""
      data-tone={tone === "danger" ? "danger" : undefined}
      className="kt-menu-item"
      onClick={onSelect}
    >
      <span className="kt-menu-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="kt-menu-text">
        <span className="kt-menu-title">{label}</span>
      </span>
    </button>
  );
}

type PilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

function PilotAccountMenu({
  kit,
  children,
  align = "end",
}: {
  kit: PilotKit;
  children: React.ReactNode;
  align?: "start" | "end";
}) {
  const {
    user,
    image,
    profileHref,
    teamHref,
    settingsHref,
    upgradeHref,
    go,
    restartTour,
    signOutFromMenu,
  } = useAccountMenuModel();

  const trigger = React.isValidElement(children) ? (
    children
  ) : (
    <button type="button" aria-label="Account">
      {children}
    </button>
  );

  return (
    <kit.Popover
      trigger={trigger}
      role="menu"
      label="Account menu"
      placement={align === "end" ? "bottom-end" : "bottom-start"}
      offset={6}
      className="kt-menu kt-pilot-menu kt-account-menu w-56 max-w-[calc(100vw-1rem)]"
    >
      {(helpers) => (
        <div role="presentation" className="contents" onKeyDown={(event) => handlePilotMenuKeys(event, helpers.close)}>
          <div className="kt-menu-account" role="presentation">
            <Avatar className="size-8 shrink-0 overflow-hidden ring-1 ring-line">
              {image ? (
                <AvatarImage
                  src={image}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              ) : null}
              <AvatarFallback className="flex size-full items-center justify-center bg-surface-2 text-[10px] font-medium text-ink-2">
                {user.initials}
              </AvatarFallback>
            </Avatar>
            <span className="kt-menu-account-meta min-w-0">
              <span className="kt-menu-account-name truncate text-[13px] font-medium">
                {user.name}
              </span>
              <span className="kt-menu-account-email truncate text-[11px]">
                {user.email}
              </span>
            </span>
          </div>
          <div className="kt-menu-separator" role="separator" />
          <PilotMenuAction
            icon={<UserRound className="size-4" />}
            label="Profile"
            onSelect={() => {
              helpers.close();
              go(profileHref);
            }}
          />
          <PilotMenuAction
            icon={<Users className="size-4" />}
            label="Team"
            onSelect={() => {
              helpers.close();
              go(teamHref);
            }}
          />
          <PilotMenuAction
            icon={<Settings className="size-4" />}
            label="Settings"
            onSelect={() => {
              helpers.close();
              go(settingsHref);
            }}
          />
          <PilotMenuAction
            icon={<Sparkles className="size-4" />}
            label="Upgrade"
            onSelect={() => {
              helpers.close();
              go(upgradeHref);
            }}
          />
          <PilotMenuAction
            icon={<HelpCircle className="size-4" />}
            label="Take a tour"
            onSelect={() => {
              helpers.close();
              restartTour();
            }}
          />
          <div className="kt-menu-separator" role="separator" />
          <PilotMenuAction
            icon={<LogOut className="size-4" />}
            label="Sign out"
            tone="danger"
            onSelect={() => {
              helpers.close();
              void signOutFromMenu();
            }}
          />
        </div>
      )}
    </kit.Popover>
  );
}

export function AccountMenu({
  children,
  align = "end",
}: {
  children: React.ReactNode;
  align?: "start" | "end";
}) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <PilotAccountMenu kit={kit} align={align}>
        {children}
      </PilotAccountMenu>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <AccountMenuContent align={align} />
    </DropdownMenu>
  );
}

export function SidebarAccountButton() {
  const { state, account } = useDemoStore();
  const image = safeImageSrc(account?.image);
  return (
    <AccountMenu align="start">
      <button type="button" className="lab-sidebar-account" aria-label="Workspace account">
        <Avatar className="size-8 shrink-0">
          {image ? (
            <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <AvatarFallback className="flex size-full items-center justify-center bg-surface-2 text-[10px] font-medium text-ink-2">
            {state.user.initials}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{state.user.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {state.user.email}
          </span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
    </AccountMenu>
  );
}
