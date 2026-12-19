import { Avatar, AvatarFallback, AvatarImage } from "@kasitek-labs/ui/avatar";
import { ChevronRight, Menu, Moon, Search, Sun } from "@/shared/icons";

import { useTheme } from "@/shared/theme";
import { useDemoStore } from "@/shared/store/demo-store";
import type { ProductConfig } from "@/shared/products";
import { NotificationsMenu } from "@/shared/shell/notifications-menu";
import { AccountMenu } from "@/shared/shell/account-menu";
import { AssistantTopbarButton } from "@/shared/agents/contextual-assistant";

export function Topbar({
  product,
  sectionLabel,
  contextLabel,
  onOpenCommand,
  onOpenMobileNav,
}: {
  product: ProductConfig;
  sectionLabel: string;
  contextLabel?: string;
  onOpenCommand: () => void;
  onOpenMobileNav: () => void;
}) {
  const { state, account } = useDemoStore();
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="lab-topbar">
      <button
        type="button"
        className="lab-icon-button lab-mobile-menu"
        aria-label="Open navigation"
        onClick={onOpenMobileNav}
      >
        <Menu className="size-4" />
      </button>

      <nav className="lab-breadcrumb" aria-label="Breadcrumb">
        <span className="lab-breadcrumb-root">{product.name}</span>
        <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
        {contextLabel ? (
          <>
            <span className="lab-breadcrumb-context" title={contextLabel}>
              {contextLabel}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
          </>
        ) : null}
        <span className="lab-breadcrumb-current">{sectionLabel}</span>
      </nav>

      <button
        type="button"
        onClick={onOpenCommand}
        className="lab-command-trigger"
        aria-label="Search"
      >
        <Search className="size-4 shrink-0" />
        <span>Search…</span>
        <kbd className="lab-kbd">⌘K</kbd>
      </button>

      <div className="lab-topbar-actions">
        <button
          type="button"
          className="lab-icon-button lab-mobile-search"
          aria-label="Search"
          onClick={onOpenCommand}
        >
          <Search className="size-4" />
        </button>
        <AssistantTopbarButton />
        <NotificationsMenu />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
          className="lab-theme-button"
        >
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <AccountMenu>
          <button type="button" aria-label="Account" className="lab-avatar-button">
            <Avatar className="size-full">
              {account?.image ? (
                <AvatarImage src={account.image} alt="" referrerPolicy="no-referrer" />
              ) : null}
              <AvatarFallback className="bg-transparent text-[11px] font-medium text-ink-2">
                {state.user.initials}
              </AvatarFallback>
            </Avatar>
          </button>
        </AccountMenu>
      </div>
    </header>
  );
}
