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

import type { ProductConfig } from "@kasitek-labs/ui/shell/nav";
export type { LabNavItem, LabNavGroup, ProductConfig } from "@kasitek-labs/ui/shell/nav";

export const growthProduct: ProductConfig = {
  id: "growth",
  name: "Growth",
  tagline: "Marketing and customer workspace",
  basePath: "/growth",
  homeHref: "/growth/campaigns",
  homeLabel: "Campaigns",
  settingsHref: "/growth/workspace/settings",
  catalogHref: "/growth/catalog",
  navGroups: [
    {
      label: "Home",
      items: [
        { name: "Overview", href: "/growth/workspace", icon: OverviewIcon },
        { name: "My work", href: "/growth/work", icon: MyWorkIcon },
        { name: "Tasks", href: "/growth/tasks", icon: TasksIcon },
      ],
    },
    {
      label: "Customer",
      items: [
        { name: "Inbox", href: "/growth/inbox", icon: InboxIcon, badgeKey: "inbox" },
        { name: "Contacts", href: "/growth/contacts", icon: ContactsIcon },
      ],
    },
    {
      label: "Schedule",
      items: [{ name: "Calendar", href: "/growth/calendar", icon: CalendarDays }],
    },
    {
      label: "Marketing",
      items: [
        { name: "Campaigns", href: "/growth/campaigns", icon: CampaignsIcon },
        { name: "Content", href: "/growth/content", icon: ContentIcon },
        { name: "Templates", href: "/growth/templates", icon: TemplatesIcon },
        { name: "Analytics", href: "/growth/analytics", icon: AnalyticsIcon },
      ],
    },
    {
      label: "Manage",
      items: [
        { name: "Developers", href: "/growth/developers", icon: DevelopersIcon },
        { name: "Connections", href: "/growth/connections", icon: ConnectionsIcon },
      ],
    },
  ],
};

import { buildNavGroups, AGENCY_NAV_REGISTRY } from "@kasitek-labs/ui/nav-registry";

const agencyIconResolver = (iconKey: string) => {
  switch (iconKey) {
    case "clients": return ClientsIcon;
    case "members": return TeamIcon;
    case "content": return ContentIcon;
    default: return OverviewIcon;
  }
};

export const agencyProduct: ProductConfig = {
  id: "agency",
  name: "Agency",
  tagline: "Partner and client workspaces",
  basePath: "/",
  homeHref: "/overview",
  homeLabel: "Overview",
  settingsHref: "/settings",
  catalogHref: "/catalog",
  navGroups: buildNavGroups(AGENCY_NAV_REGISTRY, { environment: "demo", iconResolver: agencyIconResolver }),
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
  if (pathname === product.catalogHref) return "Catalog";
  if (pathname === product.settingsHref || pathname.startsWith(`${product.settingsHref}/`)) {
    return "Settings";
  }
  if (product.id === "growth") {
    if (pathname === "/growth/upgrade") return "Upgrade";
    if (pathname === "/growth/billing") return "Billing";
    if (pathname === "/growth/calendar") return "Calendar";
    if (pathname === "/growth/bookings" || pathname.startsWith("/growth/bookings/")) {
      return "Bookings";
    }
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
