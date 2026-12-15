import * as React from "react";
import { ChevronRightIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from "./icons.js";

export function Topbar({
  productName,
  sectionLabel,
  contextLabel,
  theme,
  onToggleTheme,
  onOpenCommand,
  onOpenMobileNav,
  notifications,
  account,
}: {
  productName: string;
  sectionLabel: string;
  contextLabel?: string;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onOpenCommand: () => void;
  onOpenMobileNav: () => void;
  notifications?: React.ReactNode;
  account?: React.ReactNode;
}) {
  return (
    <header className="lab-topbar">
      <button
        type="button"
        className="lab-icon-button lab-mobile-menu"
        aria-label="Open navigation"
        onClick={onOpenMobileNav}
      >
        <MenuIcon className="size-4" />
      </button>

      <nav className="lab-breadcrumb" aria-label="Breadcrumb">
        <span className="lab-breadcrumb-root">{productName}</span>
        <ChevronRightIcon className="size-3.5 shrink-0 text-ink-3" />
        {contextLabel ? (
          <>
            <span className="lab-breadcrumb-context" title={contextLabel}>
              {contextLabel}
            </span>
            <ChevronRightIcon className="size-3.5 shrink-0 text-ink-3" />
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
        <SearchIcon className="size-4 shrink-0" />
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
          <SearchIcon className="size-4" />
        </button>
        {notifications}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
          className="lab-theme-button"
          data-tour="theme"
        >
          {theme === "dark" ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
        </button>
        {account}
      </div>
    </header>
  );
}
