import { AuthShell as SharedAuthShell } from "@kasitek-labs/ui/screens/auth-shell";
import "@kasitek-labs/ui/screens/auth-shell.css";

/**
 * Agency auth chrome adapter (Plan 03 C13): shared AuthShell with the
 * Agency top bar (brand + home). Auth flows themselves are unchanged.
 */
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
    <SharedAuthShell brandName={brandName} logoUrl={logoUrl} homeHref={homeHref} homeLabel={homeLabel}>
      {children}
    </SharedAuthShell>
  );
}
