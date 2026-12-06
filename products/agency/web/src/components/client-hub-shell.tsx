"use client";

import { useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Globe,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  Users,
} from "lucide-react";
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kasitek-labs/ui/dialog";
import { InitialsAvatar } from "@/components/engagement-ui";
import { useAuth } from "@/lib/auth";
import { useRouter } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type ClientHubClient = {
  id: string;
  displayName: string;
  website: string | null;
};

type ClientHubShellProps = {
  client: ClientHubClient;
  businesses: Array<{ id: string; displayName: string }>;
  businessId: string;
  basePath: string;
  children: ReactNode;
};

type HubItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
};

export function ClientHubShell({
  client,
  businesses,
  businessId,
  basePath,
  children,
}: ClientHubShellProps) {
  const router = useRouter();
  const { agency, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const accountName = agency?.identity.displayName?.trim() || agency?.identity.email || "Account";
  const accountEmail = agency?.identity.email || "";
  const items: HubItem[] = [
    { to: basePath, label: "Overview", icon: LayoutDashboard, end: true },
    { to: `${basePath}/brief`, label: "Business profile", icon: FileText },
    { to: `${basePath}/content`, label: "Content", icon: CalendarDays },
    { to: `${basePath}/campaigns`, label: "Campaigns", icon: Megaphone },
    { to: `${basePath}/work`, label: "Work", icon: ListChecks },
    { to: `${basePath}/approvals`, label: "Approvals", icon: ClipboardCheck },
    { to: `${basePath}/reports`, label: "Reports", icon: BarChart3 },
    { to: `${basePath}/team`, label: "Team", icon: Users },
    { to: `${basePath}/portal`, label: "Portal", icon: Globe },
  ];

  const sidebar = (onNavigate?: () => void) => (
    <>
      <div className="shrink-0 border-b border-border p-3">
        <Button asChild variant="outline" size="sm" className="w-full justify-start">
          <Link to="/clients" onClick={onNavigate}>
            <Building2 />
            Clients
          </Link>
        </Button>
      </div>

      <div className="shrink-0 border-b border-border px-4 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <InitialsAvatar name={client.displayName} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{client.displayName}</p>
            <p className="truncate text-xs text-muted-foreground">{client.website || "Client"}</p>
          </div>
        </div>
        {businesses.length > 1 ? (
          <label className="mt-3 block">
            <span className="sr-only">Select client</span>
            <select
              aria-label="Select client"
              value={businessId}
              onChange={(event) => {
                router.push(`/clients/${encodeURIComponent(event.target.value)}`);
                onNavigate?.();
              }}
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>{business.displayName}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <nav aria-label="Client sections" className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "flex h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
                isActive
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )
            }
          >
            <item.icon className="size-[18px] shrink-0" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="shrink-0 border-t border-border p-3">
        <NavLink
          to={`${basePath}/settings`}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              "flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors",
              isActive
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )
          }
        >
          <Settings className="size-[18px] shrink-0" />
          Settings
        </NavLink>
        <div className="mt-2 flex min-w-0 items-center gap-2 px-1 pb-2">
          <InitialsAvatar name={accountName} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{accountName}</p>
            <p className="truncate text-xs text-muted-foreground">{accountEmail}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start text-muted-foreground"
          onClick={() => void logout()}
        >
          <LogOut />
          Sign out
        </Button>
      </div>
    </>
  );

  return (
    <div className="dashboard-theme h-dvh overflow-hidden bg-background text-foreground">
      <a
        href="#client-hub-main"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3"
      >
        Skip to content
      </a>
      <div className="flex h-full min-h-0">
        <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
          {sidebar()}
        </aside>

        <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
            className="inset-y-0 left-0 flex h-dvh max-h-dvh w-[280px] max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-sidebar p-0 sm:max-w-[280px]"
          >
            <DialogTitle className="sr-only">Client navigation</DialogTitle>
            <DialogDescription className="sr-only">
              Navigate this client.
            </DialogDescription>
            {sidebar(() => setMobileOpen(false))}
          </DialogContent>
        </Dialog>

        <div className="flex h-full min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 md:hidden">
            <Button
              ref={trigger}
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu />
            </Button>
            <span className="truncate text-sm font-semibold">{client.displayName}</span>
          </header>
          <main id="client-hub-main" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div className="p-4 sm:p-8">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
