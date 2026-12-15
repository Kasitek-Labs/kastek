import { Outlet, useLocation, useNavigate } from "react-router";

import { AppShell } from "@kasitek-labs/ui/shell/app-shell";

import { MarketingTools } from "@/shared/marketing/marketing-tools";
import { agencyProduct, getActiveNavItem, getSectionLabel } from "@/shared/products";
import { ProductSwitcher } from "@/shared/shell/product-switcher";
import {
  buildShellCommands,
  LabAccountMenu,
  LabNotificationsMenu,
  LabSidebarAccountButton,
} from "@/shared/shell-adapter";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

import { AgencyBrand } from "./components/agency-brand";

export function AgencyShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { state, reset, unreadCount } = useDemoStore();
  const { theme, toggleTheme } = useTheme();

  const commands = buildShellCommands({
    product: agencyProduct,
    navigate,
    toggleTheme,
    onResetDemo: reset,
  });

  return (
    <AppShell
      product={agencyProduct}
      brand={<AgencyBrand />}
      pathname={location.pathname}
      sectionLabel={getSectionLabel(agencyProduct, location.pathname)}
      activeHref={getActiveNavItem(agencyProduct, location.pathname)?.href ?? null}
      unreadCount={unreadCount}
      theme={theme}
      onToggleTheme={toggleTheme}
      onNavigateItem={(href) => navigate(href)}
      onOpenLab={() => window.dispatchEvent(new Event("kasitek:open-lab"))}
      commands={commands}
      productSwitcher={<ProductSwitcher current={agencyProduct} />}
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
