"use client";

import { useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { CalendarDays, ClipboardCheck, LayoutDashboard, LogOut, Menu, UserRound } from "lucide-react";
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kasitek-labs/ui/dialog";
import { InitialsAvatar } from "@/components/engagement-ui";
import { TenantBrandMark, TenantBrandName } from "@/components/tenant-brand";
import { ProtectedRoute, useAuth } from "@/lib/auth";
import { TENANT_ROUTE_ACCESS, hasAnyTenantRole } from "@/lib/tenant-access";
import { useTenantContext } from "@/lib/tenant-context-provider";
import { cn } from "@/lib/utils";

type PortalItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
};

export function ClientPortalPage({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto max-w-5xl space-y-8 p-4 sm:p-8", className)}>
      {children}
    </div>
  );
}

export function ClientPortalLayout({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute allowedRoles={TENANT_ROUTE_ACCESS.dashboard}>
      <ClientPortalShell>{children}</ClientPortalShell>
    </ProtectedRoute>
  );
}

function ClientPortalShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { brandName, engagementEnabled } = useTenantContext();
  const [mobileOpen, setMobileOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const displayName = user?.name?.trim() || user?.email || "Client account";
  const showContent =
    engagementEnabled &&
    hasAnyTenantRole(user?.roles, [...TENANT_ROUTE_ACCESS.content]);
  const showApprovals =
    engagementEnabled &&
    hasAnyTenantRole(user?.roles, [...TENANT_ROUTE_ACCESS.approvals]);

  const items: PortalItem[] = [
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    ...(showContent
      ? [{ to: "/content", label: "Content", icon: CalendarDays } as PortalItem]
      : []),
    ...(showApprovals
      ? [{ to: "/approvals", label: "Approvals", icon: ClipboardCheck } as PortalItem]
      : []),
    { to: "/account", label: "Account", icon: UserRound },
  ];

  const sidebar = (onNavigate?: () => void) => (
    <>
      <Link
        to="/"
        onClick={onNavigate}
        className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-5"
        aria-label={`${brandName} home`}
      >
        <TenantBrandMark compact className="size-9" />
        <TenantBrandName subtitle="Client portal" />
      </Link>
      <nav aria-label="Client portal navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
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
        <div className="flex min-w-0 items-center gap-2 px-1 pb-3">
          <InitialsAvatar name={displayName} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{displayName}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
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
        href="#client-portal-main"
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
            <DialogTitle className="sr-only">Client portal navigation</DialogTitle>
            <DialogDescription className="sr-only">
              Navigate your client portal.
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
            <span className="truncate text-sm font-semibold">{brandName}</span>
          </header>
          <main id="client-portal-main" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
