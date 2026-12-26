import {MarketingTools} from "../marketing/marketing-tools";
import * as React from "react";
import { BarChart3, Moon, Plus } from "@/shared/icons";
import { Outlet, useLocation, useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@kasitek-labs/ui/sheet";

import { CampaignsIcon, ContactsIcon, ContentIcon, CreditCard, InboxIcon, OverviewIcon } from "@/shared/icons";
import { isDemoLabMode } from "@/shared/lab-mode";
import { usePageTitle } from "@/shared/lib/use-page-title";
import { getSectionLabel, type ProductConfig } from "@/shared/products";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";
import { CommandPalette, type LabCommand } from "@/shared/shell/command-palette";
import { SidebarContent } from "@/shared/shell/sidebar";
import { Topbar } from "@/shared/shell/topbar";
import { ContextualAssistant } from "@/shared/agents/contextual-assistant";

export function AppShell({
  product,
  brand,
  sidebarLeading,
  contextLabel,
  workspaceId,
}: {
  product: ProductConfig;
  brand: React.ReactNode;
  sidebarLeading?: React.ReactNode;
  contextLabel?: string;
  workspaceId?: string;
}) {
  const kit = useDesignPilotKit();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { toggleTheme } = useTheme();
  const { storageProblem, recoverStorage } = useDemoStore();
  const { state: marketingState } = useMarketingStore();
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const sectionLabel = getSectionLabel(product, pathname);
  usePageTitle(`${sectionLabel} | ${product.name}`);

  React.useEffect(() => {
    if (!contentRef.current) return;
    contentRef.current.scrollTop = 0;
    contentRef.current.scrollLeft = 0;
  }, [pathname]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const restoreMobileFocusRef = React.useRef(false);

  const handleMobileNavOpenChange = React.useCallback((open: boolean) => {
    if (!open) restoreMobileFocusRef.current = true;
    setMobileNavOpen(open);
  }, []);

  React.useEffect(() => {
    if (mobileNavOpen) restoreMobileFocusRef.current = true;
    setMobileNavOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (mobileNavOpen) {
      restoreMobileFocusRef.current = false;
      return;
    }
    if (!restoreMobileFocusRef.current) return;
    restoreMobileFocusRef.current = false;
    document
      .querySelector<HTMLButtonElement>(".kt-app-menu, .lab-mobile-menu")
      ?.focus({ preventScroll: true });
  }, [mobileNavOpen]);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 861px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileNavOpen(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const closeMobileNav = React.useCallback(() => {
    if (!mobileNavOpen) return;
    handleMobileNavOpenChange(false);
  }, [handleMobileNavOpenChange, mobileNavOpen]);

  const commands = React.useMemo<LabCommand[]>(() => {
    const navCommands: LabCommand[] = product.navGroups.flatMap((group) =>
      group.items.map((item) => ({
        id: item.href,
        label: item.name,
        description: `Go to ${item.name}`,
        group: group.label,
        icon: item.icon,
        run: () => navigate(item.href),
      })),
    );

    const sharedCommands: LabCommand[] = [
      {
        id: "theme",
        label: "Toggle theme",
        description: "Switch between light and dark",
        group: "Actions",
        icon: Moon,
        run: toggleTheme,
      },
    ];

    if (product.id !== "growth") {
      return [...sharedCommands, ...navCommands];
    }

    const growthCommands: LabCommand[] = [
      {
        id: "campaigns",
        label: "Campaigns",
        description: "Open the campaign workspace",
        group: "Go to",
        icon: CampaignsIcon,
        run: () => navigate("/growth/campaigns"),
      },
      {
        id: "inbox",
        label: "Inbox",
        description: "Open WhatsApp conversations",
        group: "Go to",
        icon: InboxIcon,
        run: () => navigate("/growth/inbox"),
      },
      {
        id: "overview",
        label: "Workspace overview",
        description: "Business summary",
        group: "Go to",
        icon: OverviewIcon,
        run: () => navigate("/growth/workspace"),
      },
      {
        id: "marketing-overview",
        label: "Marketing overview",
        description: "Campaign, content and approval summary",
        group: "Go to",
        icon: CampaignsIcon,
        run: () => navigate("/growth/marketing-overview"),
      },
      {
        id: "new-campaign",
        label: "New campaign",
        description: "Create a campaign with demo data",
        group: "Actions",
        keywords: "create add",
        icon: Plus,
        run: () => navigate("/growth/campaigns/create"),
      },
      {
        id: "reporting",
        label: "View marketing analytics",
        description: "Open Campaigns & Content performance",
        group: "Actions",
        keywords: "analytics metrics reporting",
        icon: BarChart3,
        run: () => navigate("/growth/analytics"),
      },
    ];

    const recordCommands: LabCommand[] = [
      ...marketingState.campaigns.map((campaign) => ({
        id: `campaign:${campaign.id}`,
        label: campaign.name,
        description: `Campaign · ${campaign.status}`,
        group: "Campaigns",
        keywords: `${campaign.id} ${campaign.subtitle} ${campaign.brief.goal}`,
        icon: CampaignsIcon,
        run: () => navigate(`${product.basePath}/campaigns/${campaign.id}?stage=Overview`),
      })),
      ...marketingState.deliverables.map((item) => ({
        id: `content:${item.id}`,
        label: item.title,
        description: `Content · ${item.channelLabel} · ${item.status.replaceAll("_", " ")}`,
        group: "Content",
        keywords: `${item.id} ${item.body} ${item.owner} ${item.channelLabel}`,
        icon: ContentIcon,
        run: () => navigate(`${product.basePath}/content?edit=${encodeURIComponent(item.id)}`),
      })),
      ...marketingState.delivery.contacts.map((contact) => ({
        id: `contact:${contact.id}`,
        label: contact.name,
        description: `Contact · ${contact.email || contact.phone}`,
        group: "Contacts",
        keywords: `${contact.id} ${contact.email} ${contact.phone} ${contact.tags.join(" ")}`,
        icon: ContactsIcon,
        run: () => navigate(`/growth/contacts?contact=${encodeURIComponent(contact.id)}`),
      })),
      ...marketingState.orders.map((order) => ({
        id: `order:${order.id}`,
        label: `Order ${order.reference}`,
        description: `Sale · ${order.status} · R${(order.amountMinor / 100).toFixed(2)}`,
        group: "Sales",
        keywords: `${order.id} ${order.promoCode ?? ""} ${order.reference}`,
        icon: CreditCard,
        run: () => navigate(`/growth/sales?order=${encodeURIComponent(order.id)}`),
      })),
    ];

    return [
      ...sharedCommands,
      ...growthCommands,
      ...navCommands.filter(
        (command) =>
          ![
            "/growth/campaigns",
            "/growth/inbox",
            "/growth/workspace",
            "/growth/marketing-overview",
          ].includes(command.id),
      ),
      ...recordCommands,
    ];
  }, [marketingState.campaigns, marketingState.deliverables, marketingState.delivery.contacts, marketingState.orders, navigate, product, toggleTheme]);

  const routeContent = (
    <div key={pathname} className="lab-route-enter">
      {storageProblem ? (
        <div
          role="alert"
          className="lab-section mb-3 flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
        >
          <span>{storageProblem}</span>
          <Button size="sm" variant="outline" onClick={recoverStorage}>
            Reset local demo data
          </Button>
        </div>
      ) : null}
      {isDemoLabMode("demo") ? <MarketingTools /> : null}
      <Outlet />
    </div>
  );

  if (kit) {
    return (
      <>
        <kit.AppShell
          sidebar={
            <SidebarContent
              product={product}
              brand={brand}
              sidebarLeading={sidebarLeading}
              workspaceId={workspaceId}
              onNavigate={closeMobileNav}
            />
          }
          header={
            <Topbar
              product={product}
              sectionLabel={sectionLabel}
              contextLabel={contextLabel}
              onOpenCommand={() => setCommandOpen(true)}
              onOpenMobileNav={() => setMobileNavOpen(true)}
            />
          }
          mobileOpen={mobileNavOpen}
          onMobileOpenChange={handleMobileNavOpenChange}
          layout="auto"
          frame="flush"
          className="lab-pilot-app"
          contentClassName="lab-pilot-main"
        >
          <div className="lab-content" ref={contentRef}>
            {routeContent}
          </div>
        </kit.AppShell>

        <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} commands={commands} />
        <ContextualAssistant />
      </>
    );
  }

  return (
    <>
      <img src="/lab-bg.jpg" alt="" aria-hidden="true" className="lab-bg" />
      <div className="lab-bg-overlay" aria-hidden="true" />
      <div className="lab-shell">
        <div className="hidden md:block">
          <SidebarContent
            product={product}
            brand={brand}
            sidebarLeading={sidebarLeading}
            workspaceId={workspaceId}
          />
        </div>

        <Sheet open={mobileNavOpen} onOpenChange={handleMobileNavOpenChange}>
          <SheetContent
            side="left"
            className="w-[290px] max-w-[86vw] gap-0 overflow-hidden border-0 bg-transparent p-0 [&>button]:hidden"
          >
            <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
            <SheetDescription className="sr-only">
              Navigate between workspace sections.
            </SheetDescription>
            <SidebarContent
              product={product}
              brand={brand}
              sidebarLeading={sidebarLeading}
              workspaceId={workspaceId}
              mobile
              onNavigate={closeMobileNav}
            />
          </SheetContent>
        </Sheet>

        <main className="lab-main">
          <Topbar
            product={product}
            sectionLabel={sectionLabel}
            contextLabel={contextLabel}
            onOpenCommand={() => setCommandOpen(true)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
          />
          <div className="lab-content" ref={contentRef}>
            {routeContent}
          </div>
        </main>

        <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} commands={commands} />
        <ContextualAssistant />
      </div>
    </>
  );
}
