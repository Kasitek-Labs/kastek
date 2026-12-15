import * as React from "react";
import type { ProductConfig } from "./nav.js";
import { CommandPalette, type ShellCommand } from "./command-palette.js";
import { SidebarContent } from "./sidebar.js";
import { Topbar } from "./topbar.js";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../sheet.js";

/**
 * Shared application shell (Plan 02 whole-frontend extraction).
 * Router, stores, theming, and product-specific content are injected by
 * the composing app through props and slots; this component owns only
 * shell layout, mobile navigation, scroll reset, and the command palette.
 */
export function AppShell({
  product,
  brand,
  sidebarLeading,
  contextLabel,
  sectionLabel,
  pathname,
  activeHref,
  unreadCount = 0,
  theme,
  onToggleTheme,
  onNavigateItem,
  onOpenLab,
  commands,
  productSwitcher,
  accountButton,
  notifications,
  account,
  contentTop,
  mainId,
  children,
}: {
  product: ProductConfig;
  brand: React.ReactNode;
  sidebarLeading?: React.ReactNode;
  contextLabel?: string;
  sectionLabel: string;
  pathname: string;
  activeHref?: string | null;
  unreadCount?: number;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onNavigateItem?: (href: string) => void;
  onOpenLab?: () => void;
  commands: ShellCommand[];
  productSwitcher?: React.ReactNode;
  accountButton?: React.ReactNode;
  notifications?: React.ReactNode;
  account?: React.ReactNode;
  contentTop?: React.ReactNode;
  mainId?: string;
  children: React.ReactNode;
}) {
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);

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

  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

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
            pathname={pathname}
            activeHref={activeHref}
            unreadCount={unreadCount}
            productSwitcher={productSwitcher}
            accountButton={accountButton}
            onNavigateItem={onNavigateItem}
            onOpenLab={onOpenLab}
          />
        </div>

        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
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
              mobile
              pathname={pathname}
              activeHref={activeHref}
              unreadCount={unreadCount}
              productSwitcher={productSwitcher}
              accountButton={accountButton}
              onNavigateItem={onNavigateItem}
              onNavigate={() => setMobileNavOpen(false)}
              onOpenLab={onOpenLab}
            />
          </SheetContent>
        </Sheet>

        <main id={mainId} className="lab-main">
          <Topbar
            productName={product.name}
            sectionLabel={sectionLabel}
            contextLabel={contextLabel}
            theme={theme}
            onToggleTheme={onToggleTheme}
            onOpenCommand={() => setCommandOpen(true)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            notifications={notifications}
            account={account}
          />
          <div className="lab-content" ref={contentRef}>
            <div key={pathname} className="lab-route-enter">
              {contentTop}
              {children}
            </div>
          </div>
        </main>

        <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} commands={commands} />
      </div>
    </>
  );
}
