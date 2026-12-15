import * as React from "react";
import { ArrowUpRightIcon, Building2Icon } from "../shell/icons.js";

/**
 * Shared auth chrome (Plan 03 C13).
 * One centered-card shell for sign-in/sign-up/set-password/verify/
 * invite flows across Growth and Agency. Identity flows themselves
 * stay in the adapters (Ory-backed in production, simulated in Demo);
 * only the chrome is shared. Import `screens/auth-shell.css` alongside.
 */

export type AuthShellProps = {
  children: React.ReactNode;
  /** Top bar brand label (Agency style). Omit for the plain centered card (Growth style). */
  brandName?: string;
  logoUrl?: string | null;
  logoAlt?: string;
  homeHref?: string;
  homeLabel?: string;
  /** Legal line under the card (Growth style). */
  legal?: React.ReactNode;
  onNavigateItem?: (href: string) => void;
};

export function AuthShell({
  children,
  brandName,
  logoUrl,
  logoAlt = "",
  homeHref,
  homeLabel = "Back to home",
  legal,
  onNavigateItem,
}: AuthShellProps) {
  const showTopbar = Boolean(brandName || homeHref);
  const brand = logoUrl ? (
    <img src={logoUrl} alt={logoAlt} className="h-7 max-w-40 object-contain" />
  ) : (
    <span className="inline-flex items-center gap-2">
      <Building2Icon className="size-[18px]" />
      {brandName}
    </span>
  );

  return (
    <div className="kasitek-auth-page">
      <div className="kasitek-auth-shell">
        {showTopbar ? (
          <header className="kasitek-auth-topbar">
            {homeHref ? (
              <a
                href={homeHref}
                className="kasitek-auth-brand"
                aria-label={brandName}
                onClick={(event) => {
                  if (!onNavigateItem) return;
                  event.preventDefault();
                  onNavigateItem(homeHref);
                }}
              >
                {brand}
              </a>
            ) : (
              <span className="kasitek-auth-brand">{brand}</span>
            )}
            {homeHref ? (
              <a
                href={homeHref}
                className="kasitek-auth-home"
                onClick={(event) => {
                  if (!onNavigateItem) return;
                  event.preventDefault();
                  onNavigateItem(homeHref);
                }}
              >
                {homeLabel} <ArrowUpRightIcon className="size-3.5" />
              </a>
            ) : null}
          </header>
        ) : null}
        <main className="kasitek-auth-main">
          <div className="kasitek-auth-card">
            {logoUrl && !showTopbar ? (
              <img src={logoUrl} alt={logoAlt || "KasiTek"} width={36} height={36} className="kasitek-auth-logo" />
            ) : null}
            {children}
          </div>
          {legal ? <p className="kasitek-auth-legal">{legal}</p> : null}
        </main>
      </div>
    </div>
  );
}
