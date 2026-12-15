import { Outlet } from "react-router";

import { AuthShell as SharedAuthShell } from "@kasitek-labs/ui/screens/auth-shell";
import "@kasitek-labs/ui/screens/auth-shell.css";

/**
 * Growth auth chrome adapter (Plan 03 C13): shared AuthShell around the
 * (auth) route outlet. Identity flows (Ory) in the route pages/forms
 * are unchanged.
 */
export function AuthShell() {
  return (
    <SharedAuthShell
      logoUrl="/logo.png"
      logoAlt="KasiTek"
      legal={
        <>
          By continuing you agree to the{" "}
          <a href="https://kasitek.co.za/terms">Terms</a> and{" "}
          <a href="https://kasitek.co.za/privacy-policy">Privacy Policy</a>.
        </>
      }
    >
      <Outlet />
    </SharedAuthShell>
  );
}
