import * as React from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import {
  AccountMenu as UiAccountMenu,
  SidebarAccountButton as UiSidebarAccountButton,
  type AccountMenuActions,
} from "@kasitek-labs/ui/shell/account-menu";
import {
  NotificationsMenu as UiNotificationsMenu,
  type ShellNotification,
} from "@kasitek-labs/ui/shell/notifications-menu";
import type { ShellCommand } from "@kasitek-labs/ui/shell/command-palette";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";

import { Grid3X3, Moon, RotateCcw } from "@/shared/icons";
import type { ProductConfig } from "@/shared/products";
import { useDemoStore } from "@/shared/store/demo-store";
import { useWorkStore } from "@/shared/store/work-store";

/** Lab adapter: binds the shared @kasitek-labs/ui shell to Lab stores/router. */

export function useLabAccountActions(): AccountMenuActions {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  return {
    onProfile: () => navigate("/workspace/settings?section=profile"),
    onTeam: () => navigate("/workspace/team"),
    onSettings: () => navigate("/workspace/settings"),
    onUpgrade: () => navigate("/upgrade"),
    onTour: () => toast.info("Product tour restarted."),
    onSignOut: async () => {
      const confirmed = await confirm({
        title: "Sign out?",
        description: "This is a demo workspace. You will stay in the lab.",
        confirmLabel: "Sign out",
        variant: "destructive",
      });
      if (confirmed) toast.success("Signed out — demo only.");
    },
  };
}

export function LabAccountMenu({ children }: { children: React.ReactNode }) {
  const { state } = useDemoStore();
  const actions = useLabAccountActions();
  return (
    <UiAccountMenu user={state.user} actions={actions}>
      {children}
    </UiAccountMenu>
  );
}

export function LabSidebarAccountButton() {
  const { state } = useDemoStore();
  const actions = useLabAccountActions();
  return <UiSidebarAccountButton user={state.user} actions={actions} />;
}

export function LabNotificationsMenu() {
  const navigate = useNavigate();
  const { notifications, unreadCount, markNotificationRead, markAllNotificationsRead } =
    useWorkStore();
  return (
    <UiNotificationsMenu
      notifications={notifications as ShellNotification[]}
      unreadCount={unreadCount}
      groupOrder={["Conversations", "Requests", "Campaigns"]}
      onMarkRead={markNotificationRead}
      onMarkAllRead={markAllNotificationsRead}
      onOpenNotification={(item) => navigate(item.href)}
      onOpenMyWork={() => navigate("/work")}
      onOpenSettings={() => navigate("/workspace/settings?section=notifications")}
    />
  );
}

export function buildShellCommands({
  product,
  navigate,
  toggleTheme,
  onResetDemo,
  extraCommands = [],
  filterNavIds = [],
}: {
  product: ProductConfig;
  navigate: (href: string) => void;
  toggleTheme: () => void;
  onResetDemo: () => void;
  extraCommands?: ShellCommand[];
  filterNavIds?: string[];
}): ShellCommand[] {
  const navCommands: ShellCommand[] = product.navGroups.flatMap((group) =>
    group.items.map((item) => ({
      id: item.href,
      label: item.name,
      description: `Go to ${item.name}`,
      group: group.label,
      icon: item.icon,
      run: () => navigate(item.href),
    })),
  );
  const sharedCommands: ShellCommand[] = [
    {
      id: "catalog",
      label: "Component catalog",
      description: "Browse shared UI elements",
      group: "Lab",
      icon: Grid3X3,
      run: () => navigate(product.catalogHref),
    },
    {
      id: "theme",
      label: "Toggle theme",
      description: "Switch between light and dark",
      group: "Lab",
      icon: Moon,
      run: toggleTheme,
    },
    {
      id: "reset",
      label: "Reset demo data",
      description: "Restore the seeded workspace",
      group: "Lab",
      icon: RotateCcw,
      run: () => {
        onResetDemo();
        toast.success("Demo data reset.");
      },
    },
  ];
  return [
    ...sharedCommands,
    ...extraCommands,
    ...navCommands.filter((command) => !filterNavIds.includes(command.id)),
  ];
}
