import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import type { DevelopersBootstrap } from "@/lib/developers";
import { DevelopersDataProvider } from "./developers-data";
import { DevelopersShell } from "@kasitek-labs/ui/screens/developers";
import "@kasitek-labs/ui/page.css";

const sections = [
  { id: "overview", label: "Quick Start", href: "/developers" },
  { id: "api-keys", label: "API Keys", href: "/developers/api-keys" },
  { id: "cli", label: "CLI", href: "/developers/cli" },
  { id: "api", label: "API", href: "/developers/api" },
  { id: "resources", label: "Resources", href: "/developers/resources" },
];

/**
 * Production developers shell adapter (Plan 03 C7): bootstrap data
 * (workspace keys + REST config) stays provided via context; portal
 * chrome comes from the shared @kasitek-labs/ui DevelopersShell.
 */
export function DevelopersPortalShell({
  initial,
  children,
}: {
  initial: DevelopersBootstrap;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activeSection =
    sections.find(
      (section) =>
        pathname === section.href || pathname.startsWith(`${section.href}/`),
    )?.id ?? "overview";

  return (
    <DevelopersDataProvider value={initial}>
      <DevelopersShell
        sections={sections}
        activeSection={activeSection}
        onNavigateItem={(href) => navigate(href)}
        headerActions={
          <Button asChild variant="outline" size="sm">
            <Link to="/developers/api">Full docs</Link>
          </Button>
        }
      >
        {children}
      </DevelopersShell>
    </DevelopersDataProvider>
  );
}
