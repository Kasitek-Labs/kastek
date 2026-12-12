import type * as React from "react";
import {
  AgentsIcon,
  AgentsOverviewIcon,
  AnalyticsIcon,
  AskAiIcon,
  CalendarDays,
  CampaignsIcon,
  ClientsIcon,
  ConnectionsIcon,
  ContactsIcon,
  CustomersIcon,
  DevelopersIcon,
  InboxIcon,
  KnowledgeIcon,
  MyWorkIcon,
  OverviewIcon,
  TeamIcon,
  PlugIcon,
  ContentIcon,
  PostsIcon,
  RobotIcon,
  SchedulesIcon,
  SettingsNavIcon,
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
        { name: "Agents", href: "/growth/agents", icon: AgentsIcon },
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

export const agentsProduct: ProductConfig = {
  id: "agents",
  name: "Agents",
  tagline: "AI support workspace",
  basePath: "/agents",
  homeHref: "/agents/overview",
  homeLabel: "Overview",
  settingsHref: "/agents/settings",
  catalogHref: "/agents/catalog",
  navGroups: [
    {
      label: "Workspace",
      items: [
        { name: "Overview", href: "/agents/overview", icon: AgentsOverviewIcon },
        { name: "Ask AI", href: "/agents/assistant", icon: AskAiIcon },
        { name: "Agents", href: "/agents/agents", icon: RobotIcon },
        { name: "Customers", href: "/agents/customers", icon: CustomersIcon },
        { name: "Tasks", href: "/agents/tasks", icon: TasksIcon },
        { name: "Knowledge", href: "/agents/knowledge", icon: KnowledgeIcon },
      ],
    },
    {
      label: "Operations",
      items: [
        { name: "Analytics", href: "/agents/analytics", icon: AnalyticsIcon },
        { name: "Connections", href: "/agents/connections", icon: PlugIcon },
        { name: "Schedules", href: "/agents/schedules", icon: SchedulesIcon },
      ],
    },
    {
      label: "Manage",
      items: [{ name: "Settings", href: "/agents/settings", icon: SettingsNavIcon }],
    },
  ],
};

export const labProducts: ProductConfig[] = [growthProduct, agencyProduct, agentsProduct];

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
