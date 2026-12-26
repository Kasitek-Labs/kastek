import type * as React from "react";
import { Link } from "react-router";

import { useRealAuth } from "@/shared/auth/real-auth";
import type { ProductId } from "@/shared/data/types";
import { DesignPilotBoundary } from "@/shared/design/pilot-boundary";
import { useDashboardHostOptions } from "@/shared/host-options";
import { usePageTitle } from "@/shared/lib/use-page-title";
import { PUBLIC_SITE_URL } from "./public-routes";
import styles from "./auth-shell.module.css";

const LABELS: Record<ProductId, { brand: string; label: string }> = {
  growth: { brand: "ripple", label: "Ripple" },
  agency: { brand: "vessel", label: "Vessel" },
};

export function AuthShell({
  product,
  title,
  children,
}: {
  product: ProductId;
  title: string;
  children: React.ReactNode;
}) {
  const copy = LABELS[product];
  const { mode } = useRealAuth();
  const hostOptions = useDashboardHostOptions();
  const homeHref =
    product === "growth"
      ? (hostOptions.growthEntryRedirect ?? "/growth")
      : hostOptions.landingAtRoot
        ? "/"
        : "/agency";
  usePageTitle(`${title} | ${copy.label}`);

  return (
    <DesignPilotBoundary product={product} variant="public">
      <div className={`${styles.page} kt-public-theme`}>
        <div className={styles.shell}>
          <header className={styles.topbar}>
            <Link
              to={homeHref}
              className={styles.brand}
              aria-label={`${copy.label} home`}
            >
              <img
                src={`/${copy.brand}/svg/${copy.brand}-horizontal-on-light.svg`}
                alt={copy.label}
                className={`${copy.brand}-mark-light`}
              />
              <img
                src={`/${copy.brand}/svg/${copy.brand}-horizontal-on-dark.svg`}
                alt={copy.label}
                className={`${copy.brand}-mark-dark`}
              />
            </Link>
            <Link to={homeHref} className={styles.home}>
              Back to {copy.label}
            </Link>
          </header>
          <main className={styles.main}>
            <div className={styles.card}>
              <div className={styles.cardHead}>
                <img
                  src={`/${copy.brand}/svg/${copy.brand}-mark-on-light.svg`}
                  alt={copy.label}
                  width={36}
                  height={36}
                  className={`${styles.logo} ${copy.brand}-mark-light`}
                />
                <img
                  src={`/${copy.brand}/svg/${copy.brand}-mark-on-dark.svg`}
                  alt={copy.label}
                  width={36}
                  height={36}
                  className={`${styles.logo} ${copy.brand}-mark-dark`}
                />
                {mode === "simulation" ? (
                  <span className={styles.cue}>Demo only. Use a sample password.</span>
                ) : null}
              </div>
              {children}
            </div>
            <p className={styles.legal}>
              By continuing you agree to the{" "}
              <a href={`${PUBLIC_SITE_URL}/terms`}>Terms</a> and{" "}
              <a href={`${PUBLIC_SITE_URL}/privacy-policy`}>Privacy Policy</a>.
            </p>
          </main>
        </div>
      </div>
    </DesignPilotBoundary>
  );
}
