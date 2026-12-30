import * as React from "react";
import { LogOut, Settings, Sparkles, UserRound, Users } from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { AccountMenu, type AccountMenuItem } from "@kasitek-labs/ui/shell";

import { useRealAuth } from "@/shared/auth/real-auth";
import { useDemoStore } from "@/shared/store/demo-store";
import {
  buildAccountMenuItemDefs,
  resolveClientReviewerSession,
  type AccountMenuItemId,
} from "./account-menu-model";

/** Only root-relative paths are valid dashboard destinations. */
function safeInternalHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const value = href.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}

const ITEM_ICONS: Record<AccountMenuItemId, React.ReactNode> = {
  profile: <UserRound className="size-4" />,
  team: <Users className="size-4" />,
  settings: <Settings className="size-4" />,
  upgrade: <Sparkles className="size-4" />,
  "sign-out": <LogOut className="size-4" />,
};

function DashboardAccountMenu({
  triggerVariant,
  triggerLabel,
  align,
}: {
  triggerVariant: "detailed" | "avatar";
  triggerLabel: string;
  align: "start" | "end";
}) {
  const { state, signOut, account, sim, activePermissions } = useDemoStore();
  const realAuth = useRealAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { confirm } = useConfirmationDialog();
  const { user } = state;
  const isAgency = location.pathname.startsWith("/agency");

  const { isClientReviewer, reviewerClientId } = resolveClientReviewerSession({
    realAuthMode: realAuth.mode,
    realUser: realAuth.user,
    memberships: sim.memberships,
    accountId: account?.id,
  });

  const itemDefs = React.useMemo(
    () =>
      buildAccountMenuItemDefs({
        isAgency,
        isClientReviewer,
        reviewerClientId,
        canRequestUpgrade: activePermissions.requestUpgrade,
      }),
    [activePermissions.requestUpgrade, isAgency, isClientReviewer, reviewerClientId],
  );

  const items = React.useMemo<AccountMenuItem[]>(
    () =>
      itemDefs.map((item) => ({
        id: item.id,
        label: item.label,
        icon: ITEM_ICONS[item.id],
        separatorBefore: item.separatorBefore,
        tone: item.tone,
      })),
    [itemDefs],
  );

  const go = React.useCallback(
    (href: string) => {
      const safeHref = safeInternalHref(href);
      if (safeHref) navigate(safeHref);
    },
    [navigate],
  );

  const signOutFromMenu = React.useCallback(async () => {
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
  }, [confirm, navigate, realAuth.mode, signOut]);

  const handleAction = React.useCallback(
    (id: string) => {
      if (id === "sign-out") {
        void signOutFromMenu();
        return;
      }
      const match = itemDefs.find((item) => item.id === id);
      if (match?.href) go(match.href);
    },
    [go, itemDefs, signOutFromMenu],
  );

  return (
    <AccountMenu
      user={{
        name: user.name,
        email: user.email,
        initials: user.initials,
        avatarUrl: account?.image ?? null,
      }}
      items={items}
      onAction={handleAction}
      label="Account menu"
      triggerLabel={triggerLabel}
      triggerVariant={triggerVariant}
      align={align}
    />
  );
}

export function SidebarAccountButton() {
  return (
    <DashboardAccountMenu
      triggerVariant="detailed"
      triggerLabel="Workspace account"
      align="start"
    />
  );
}

export function TopbarAccountButton() {
  return (
    <DashboardAccountMenu
      triggerVariant="avatar"
      triggerLabel="Account"
      align="end"
    />
  );
}
