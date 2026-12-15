import { Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { AppShell } from "@kasitek-labs/ui/shell/app-shell";
import { OrgMenu } from "@kasitek-labs/ui/shell/org-menu";
import type { ShellCommand } from "@kasitek-labs/ui/shell/command-palette";

import { BarChart3, CampaignsIcon, InboxIcon, OverviewIcon, Plus } from "@/shared/icons";
import { MarketingTools } from "@/shared/marketing/marketing-tools";
import { getActiveNavItem, getSectionLabel, growthProduct } from "@/shared/products";
import { ProductSwitcher } from "@/shared/shell/product-switcher";
import {
  buildShellCommands,
  LabAccountMenu,
  LabNotificationsMenu,
  LabSidebarAccountButton,
} from "@/shared/shell-adapter";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

export function GrowthShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { state, dispatch, activeOrg, reset, unreadCount } = useDemoStore();
  const { theme, toggleTheme } = useTheme();

  const extraCommands: ShellCommand[] = [
    {
      id: "campaigns",
      label: "Campaigns",
      description: "Open the campaign workspace",
      group: "Go to",
      icon: CampaignsIcon,
      run: () => navigate("/campaigns"),
    },
    {
      id: "inbox",
      label: "Inbox",
      description: "Open WhatsApp conversations",
      group: "Go to",
      icon: InboxIcon,
      run: () => navigate("/inbox"),
    },
    {
      id: "overview",
      label: "Overview",
      description: "Workspace summary",
      group: "Go to",
      icon: OverviewIcon,
      run: () => navigate("/workspace"),
    },
    {
      id: "new-campaign",
      label: "New campaign",
      description: "Create a campaign with demo data",
      group: "Actions",
      keywords: "create add",
      icon: Plus,
      run: () => navigate("/campaigns/create"),
    },
    {
      id: "reporting",
      label: "View marketing analytics",
      description: "Open Campaigns & Content performance",
      group: "Actions",
      keywords: "analytics metrics reporting",
      icon: BarChart3,
      run: () => navigate("/analytics"),
    },
  ];

  const commands = buildShellCommands({
    product: growthProduct,
    navigate,
    toggleTheme,
    onResetDemo: reset,
    extraCommands,
    filterNavIds: ["/campaigns", "/inbox", "/workspace"],
  });

  return (
    <AppShell
      product={growthProduct}
      brand={
        <OrgMenu
          organizations={state.orgs}
          activeOrganizationId={state.activeOrgId}
          activeOrganizationName={activeOrg.name}
          mark={<img src="/logo.svg" alt="" className="lab-brand-mark" />}
          onSelectOrganization={(org) => {
            dispatch({ type: "setActiveOrg", orgId: org.id });
            navigate(location.pathname, { replace: true });
            toast.success(`Switched to ${org.name}`);
          }}
          onManage={() => navigate(growthProduct.settingsHref)}
          onCreate={() => toast.info("Create organisation is not wired yet.")}
        />
      }
      pathname={location.pathname}
      sectionLabel={getSectionLabel(growthProduct, location.pathname)}
      activeHref={getActiveNavItem(growthProduct, location.pathname)?.href ?? null}
      unreadCount={unreadCount}
      theme={theme}
      onToggleTheme={toggleTheme}
      onNavigateItem={(href) => navigate(href)}
      onOpenLab={() => window.dispatchEvent(new Event("kasitek:open-lab"))}
      commands={commands}
      productSwitcher={<ProductSwitcher current={growthProduct} />}
      accountButton={<LabSidebarAccountButton />}
      notifications={<LabNotificationsMenu />}
      account={
        <LabAccountMenu>
          <button type="button" aria-label="Account" className="lab-avatar-button">
            {state.user.initials}
          </button>
        </LabAccountMenu>
      }
      contentTop={<MarketingTools />}
    >
      <Outlet />
    </AppShell>
  );
}
