import type * as React from "react";
import {
  AgentsIcon,
  AnalyticsIcon,
  CalendarDays,
  CampaignsIcon,
  ClientsIcon,
  ConnectionsIcon,
  ContactsIcon,
  CreditCard,
  DevelopersIcon,
  InboxIcon,
  MyWorkIcon,
  OverviewIcon,
  TeamIcon,
  ContentIcon,
  PostsIcon,
  TasksIcon,
  WorkIcon,
  TemplatesIcon,
} from "@/shared/icons";
import type { ProductId } from "@/shared/data/types";

export type LabNavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string; size?: number }>;
  badgeKey?: "inbox";
};

export type LabNavGroup = {
  id: string;
  label: string;
  items: LabNavItem[];
};

export type ProductConfig = {
  id: ProductId;
  name: string;
  tagline: string;
  basePath: string;
  homeHref: string;
  homeLabel: string;
  settingsHref: string;
  catalogHref: string;
  navGroups: LabNavGroup[];
};

export const growthProduct: ProductConfig = {
  id: "growth",
  name: "Ripple",
  tagline: "Marketing and customer workspace",
  basePath: "/growth",
  homeHref: "/growth/campaigns",
  homeLabel: "Campaigns",
  settingsHref: "/growth/workspace/settings",
  catalogHref: "/growth/catalog",
  navGroups: [
    {
      id: "home",
      label: "Home",
      items: [
        { name: "Overview", href: "/growth/workspace", icon: OverviewIcon },
        { name: "My work", href: "/growth/work", icon: MyWorkIcon },
        { name: "Tasks", href: "/growth/tasks", icon: TasksIcon },
        { name: "Agents", href: "/growth/agents", icon: AgentsIcon },
      ],
    },
    {
      id: "customer",
      label: "Customer",
      items: [
        { name: "Inbox", href: "/growth/inbox", icon: InboxIcon, badgeKey: "inbox" },
        { name: "Contacts", href: "/growth/contacts", icon: ContactsIcon },
      ],
    },
    {
      id: "schedule",
      label: "Schedule",
      items: [{ name: "Calendar", href: "/growth/calendar", icon: CalendarDays }],
    },
    {
      id: "marketing",
      label: "Marketing",
      items: [
        { name: "Overview", href: "/growth/marketing-overview", icon: OverviewIcon },
        { name: "Campaigns", href: "/growth/campaigns", icon: CampaignsIcon },
        { name: "Content", href: "/growth/content", icon: ContentIcon },
        { name: "Templates", href: "/growth/templates", icon: TemplatesIcon },
        { name: "Analytics", href: "/growth/analytics", icon: AnalyticsIcon },
      ],
    },
    {
      id: "manage",
      label: "Manage",
      items: [
        { name: "Developers", href: "/growth/developers", icon: DevelopersIcon },
        { name: "Connections", href: "/growth/connections", icon: ConnectionsIcon },
      ],
    },
  ],
};

export const agencyProduct: ProductConfig = {
  id: "agency",
  name: "Vessel",
  tagline: "Partner and client workspaces",
  basePath: "/agency",
  homeHref: "/agency/overview",
  homeLabel: "Overview",
  settingsHref: "/agency/settings",
  catalogHref: "/agency/catalog",
  navGroups: [
    {
      id: "vessel",
      label: "Vessel",
      items: [
        { name: "Overview", href: "/agency/overview", icon: OverviewIcon },
        { name: "Clients", href: "/agency/clients", icon: ClientsIcon },
        { name: "Agents", href: "/agency/agents", icon: AgentsIcon },
        { name: "Calendar", href: "/agency/calendar", icon: CalendarDays },
        { name: "Members", href: "/agency/members", icon: TeamIcon },
      ],
    },
  ],
};

export const labProducts: ProductConfig[] = [growthProduct, agencyProduct];

export function getActiveNavItem(product: ProductConfig, pathname: string) {
  const isGrowthAdminPath =
    product.id === "growth" &&
    (pathname.startsWith("/growth/workspace/settings") ||
      pathname.startsWith("/growth/workspace/team"));
  return product.navGroups
    .flatMap((group) => group.items)
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .filter((item) => !(isGrowthAdminPath && item.href === "/growth/workspace"))
    .sort((left, right) => right.href.length - left.href.length)[0];
}

export function getSectionLabel(product: ProductConfig, pathname: string) {
  if (/^\/agency\/clients\/[^/]+\/marketing-overview$/.test(pathname)) {
    return "Marketing overview";
  }
  if (pathname === product.catalogHref) return "Catalog";
  if (pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`)) {
    return "Settings";
  }
  if (product.id === "growth") {
    if (pathname === "/growth/marketing-overview") return "Marketing overview";
    if (pathname === "/growth/upgrade") return "Plans & pricing";
    if (pathname === "/growth/checkout") return "Review subscription";
    if (pathname.startsWith("/growth/billing/invoices/")) return "Receipt";
    if (pathname === "/growth/billing") return "Billing";
    if (pathname === "/growth/calendar") return "Calendar";
    if (pathname === "/growth/sales" || pathname.startsWith("/growth/sales/")) return "Sales";
    if (pathname === "/growth/bookings" || pathname.startsWith("/growth/bookings/")) {
      return "Bookings";
    }
  }
  if (product.id === "agency") {
    if (pathname === "/agency/upgrade") return "Plans & pricing";
    if (pathname === "/agency/checkout") return "Review subscription";
    if (pathname.startsWith("/agency/billing/invoices/")) return "Receipt";
    if (pathname === "/agency/settings") return "Settings";
    if (pathname === "/agency/calendar") return "Calendar";
    if (pathname === "/agency/members") return "Team";
  }
  if (product.id === "growth") {
    if (pathname === "/growth/content/calendar") return "Calendar";
    if (pathname === "/growth/content/media") return "Media";
    if (pathname === "/growth/content/history") return "History";
    if (pathname === "/growth/content/templates") return "Templates";
    if (pathname === "/growth/content/analytics") return "Analytics";
    if (pathname.startsWith("/growth/workspace/team")) return "Team";
  }
  return getActiveNavItem(product, pathname)?.name ?? "Home";
}

export function getNavItemForPathname(product: ProductConfig, pathname: string) {
  return (
    getActiveNavItem(product, pathname) ??
    product.navGroups
      .flatMap((group) => group.items)
      .find((item) => item.name === getSectionLabel(product, pathname))
  );
}
