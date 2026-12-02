import { ArrowUpRight, Building2 } from "lucide-react";
import Link from "@/lib/link";

import styles from "./auth-shell.module.css";

export function AuthShell({
  children,
  brandName = "KasiTek Agency",
  logoUrl = null,
  homeHref = "/",
  homeLabel = "Back to home",
}: {
  children: React.ReactNode;
  brandName?: string;
  logoUrl?: string | null;
  homeHref?: string;
  homeLabel?: string;
}) {
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link href={homeHref} className={styles.brand} aria-label={brandName}>
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-7 max-w-40 object-contain" />
            ) : (
              <span className="inline-flex items-center gap-2">
                <Building2 size={18} aria-hidden="true" />
                {brandName}
              </span>
            )}
          </Link>
          <Link href={homeHref} className={styles.home}>
            {homeLabel} <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </header>
        <main className={styles.main}>
          <div className={styles.card}>{children}</div>
        </main>
      </div>
    </div>
  );
}
