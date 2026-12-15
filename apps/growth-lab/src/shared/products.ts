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

import { buildNavGroups, GROWTH_NAV_REGISTRY } from "@kasitek-labs/ui/nav-registry";

const growthIconResolver = (iconKey: string) => {
  switch (iconKey) {
    case "overview": return OverviewIcon;
    case "work": return MyWorkIcon;
    case "tasks": return TasksIcon;
    case "inbox": return InboxIcon;
    case "contacts": return ContactsIcon;
    case "calendar": return CalendarDays;
    case "campaigns": return CampaignsIcon;
    case "content": return ContentIcon;
    case "templates": return TemplatesIcon;
    case "analytics": return AnalyticsIcon;
    case "developers": return DevelopersIcon;
    case "connections": return ConnectionsIcon;
    default: return OverviewIcon;
  }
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
  navGroups: buildNavGroups(GROWTH_NAV_REGISTRY, { environment: "demo", iconResolver: growthIconResolver }),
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
