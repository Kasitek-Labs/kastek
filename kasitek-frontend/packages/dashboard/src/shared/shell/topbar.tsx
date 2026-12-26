import { Avatar, AvatarFallback, AvatarImage } from "@kasitek-labs/ui/avatar";
import { Button } from "@kasitek-labs/ui/button";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { ChevronRight, Menu, Moon, Search, Sun } from "@/shared/icons";

import { useTheme } from "@/shared/theme";
import { useDemoStore } from "@/shared/store/demo-store";
import type { ProductConfig } from "@/shared/products";
import { NotificationsMenu } from "@/shared/shell/notifications-menu";
import { AccountMenu } from "@/shared/shell/account-menu";
import { AssistantTopbarButton } from "@/shared/agents/contextual-assistant";

type TopbarProps = {
  product: ProductConfig;
  sectionLabel: string;
  contextLabel?: string;
  onOpenCommand: () => void;
  onOpenMobileNav: () => void;
};

type DesignPilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

export function Topbar(props: TopbarProps) {
  const kit = useDesignPilotKit();
  if (kit) return <PilotTopbar kit={kit} {...props} />;
  return <LegacyTopbar {...props} />;
}

function LegacyTopbar({
  product,
  sectionLabel,
  contextLabel,
  onOpenCommand,
  onOpenMobileNav,
}: TopbarProps) {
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

function PilotTopbar({
  kit,
  product,
  sectionLabel,
  contextLabel,
  onOpenCommand,
}: TopbarProps & { kit: DesignPilotKit }) {
  const { state, account } = useDemoStore();
  const { theme, toggleTheme } = useTheme();
  const themeLabel = theme === "dark" ? "Use light theme" : "Use dark theme";
  const breadcrumbItems = [
    {
      label: (
        <span className="kasitek-pilot-breadcrumb-root" title={product.name}>
          {product.name}
        </span>
      ),
    },
    ...(contextLabel
      ? [
          {
            label: (
              <span className="kasitek-pilot-breadcrumb-context" title={contextLabel}>
                {contextLabel}
              </span>
            ),
          },
        ]
      : []),
    {
      label: (
        <span className="kasitek-pilot-breadcrumb-current" title={sectionLabel}>
          {sectionLabel}
        </span>
      ),
      current: true,
    },
  ];

  return (
    <div className="lab-topbar kasitek-pilot-topbar">
      <kit.Breadcrumbs
        className="kasitek-pilot-breadcrumb"
        label="Breadcrumb"
        items={breadcrumbItems}
      />

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onOpenCommand}
        className="kasitek-pilot-search-trigger"
        aria-label="Search"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="kasitek-pilot-search-label">Search…</span>
        <kbd className="kasitek-pilot-kbd">⌘K</kbd>
      </Button>

      <div className="kasitek-pilot-actions">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="kasitek-pilot-mobile-search"
          aria-label="Search"
          onClick={onOpenCommand}
        >
          <Search className="size-4" aria-hidden="true" />
        </Button>
        <AssistantTopbarButton />
        <NotificationsMenu />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={themeLabel}
          title={themeLabel}
          className="kasitek-pilot-theme-button"
        >
          {theme === "dark" ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>
        <AccountMenu>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Account"
            className="kasitek-pilot-avatar-button"
          >
            <Avatar className="kasitek-pilot-avatar">
              {account?.image ? (
                <AvatarImage src={account.image} alt="" referrerPolicy="no-referrer" />
              ) : null}
              <AvatarFallback className="kasitek-pilot-avatar-fallback">
                {state.user.initials}
              </AvatarFallback>
            </Avatar>
          </Button>
        </AccountMenu>
      </div>
    </div>
  );
}
