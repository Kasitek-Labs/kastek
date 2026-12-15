import type * as React from "react";
import {
  AnalyticsIcon,
  CalendarDays,
  CampaignsIcon,
  ClientsIcon,
  ConnectionsIcon,
  ContactsIcon,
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
  name: "Growth",
  tagline: "Marketing and customer workspace",
  basePath: "/",
  homeHref: "/campaigns",
  homeLabel: "Campaigns",
  settingsHref: "/workspace/settings",
  catalogHref: "/catalog",
  navGroups: [
    {
      label: "Home",
      items: [
        { name: "Overview", href: "/workspace", icon: OverviewIcon },
        { name: "My work", href: "/work", icon: MyWorkIcon },
        { name: "Tasks", href: "/tasks", icon: TasksIcon },
      ],
    },
    {
      label: "Customer",
      items: [
        { name: "Inbox", href: "/inbox", icon: InboxIcon, badgeKey: "inbox" },
        { name: "Contacts", href: "/contacts", icon: ContactsIcon },
      ],
    },
    {
      label: "Schedule",
      items: [{ name: "Calendar", href: "/calendar", icon: CalendarDays }],
    },
    {
      label: "Marketing",
      items: [
        { name: "Campaigns", href: "/campaigns", icon: CampaignsIcon },
        { name: "Content", href: "/content", icon: ContentIcon },
        { name: "Templates", href: "/templates", icon: TemplatesIcon },
        { name: "Analytics", href: "/analytics", icon: AnalyticsIcon },
      ],
    },
    {
      label: "Manage",
      items: [
        { name: "Developers", href: "/developers", icon: DevelopersIcon },
        { name: "Connections", href: "/connections", icon: ConnectionsIcon },
      ],
    },
  ],
};

export const agencyProduct: ProductConfig = {
  id: "agency",
  name: "Agency",
  tagline: "Partner and client workspaces",
  basePath: "/agency",
  homeHref: "/agency/overview",
  homeLabel: "Overview",
  settingsHref: "/agency/settings",
  catalogHref: "/agency/catalog",
  navGroups: [
    {
      label: "Agency",
      items: [
        { name: "Overview", href: "/agency/overview", icon: OverviewIcon },
        { name: "Clients", href: "/agency/clients", icon: ClientsIcon },
        { name: "Members", href: "/agency/members", icon: TeamIcon },
      ],
    },
  ],
};

export const labProducts: ProductConfig[] = [growthProduct, agencyProduct];

export function getActiveNavItem(product: ProductConfig, pathname: string) {
  const isGrowthAdminPath =
    product.id === "growth" &&
    (pathname.startsWith("/workspace/settings") ||
      pathname.startsWith("/workspace/team"));
  return product.navGroups
    .flatMap((group) => group.items)
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .filter((item) => !(isGrowthAdminPath && item.href === "/workspace"))
    .sort((left, right) => right.href.length - left.href.length)[0];
}

export function getSectionLabel(product: ProductConfig, pathname: string) {
  if (pathname === product.catalogHref) return "Catalog";
  if (pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`)) {
    return "Settings";
  }
  if (product.id === "growth") {
    if (pathname === "/upgrade") return "Upgrade";
    if (pathname === "/billing") return "Billing";
    if (pathname === "/calendar") return "Calendar";
    if (pathname === "/bookings" || pathname.startsWith("/bookings/")) {
      return "Bookings";
    }
  }
  if (product.id === "growth") {
    if (pathname === "/content/calendar") return "Calendar";
    if (pathname === "/content/media") return "Media";
    if (pathname === "/content/history") return "History";
    if (pathname === "/content/templates") return "Templates";
    if (pathname === "/content/analytics") return "Analytics";
    if (pathname.startsWith("/workspace/team")) return "Team";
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
