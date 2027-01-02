import { House, Rocket, Server, Settings } from "@kasitek-labs/ui/icons";
import { buildWorkspaceNavGroups, WORKSPACE_NAV_GROUPS } from "../nexus-ui/workspaceNav";
import type { ShellNavGroup } from "../nexus-ui/shell";
import { nexusHelpNavItem } from "./nav";

export function serverTarget(id: string, path = "/overview") {
  // Detail IDs, drafts and query parameters belong to the previous server.
  const section = WORKSPACE_NAV_GROUPS.flatMap(group => group.items).find(item => item.match(path));
  return `/settings/connections/${encodeURIComponent(id)}/workspace${section?.path ?? "/overview"}`;
}

export function nexusNavigation(
  cloudPath: string, go: (url: string) => void,
  server?: { path: string; go: (url: string) => void; pendingApprovals?: number },
): ShellNavGroup[] {
  const items = server
    ? buildWorkspaceNavGroups(server.path, server.go, server).flatMap(group => group.items)
    : [];
  const pick = (...ids: string[]) => ids.flatMap(id => items.filter(item => item.id === id));
  const groups = [
    { id: "home", label: "", items: [{
      id: "overview", label: "Overview", icon: House,
      active: cloudPath === "/overview" || !!pick("overview")[0]?.active,
      onSelect: () => go("/overview"),
    }] },
    { id: "build", label: "Build", items: pick("agents", "conversations", "providers", "tools", "connections", "knowledge", "memory", "workflows") },
    { id: "monitor", label: "Monitor", items: pick("activity", "approvals", "evaluations", "usage") },
    { id: "manage", label: "Manage", items: [
      { id: "servers", label: "Servers", icon: Server, active: cloudPath.startsWith("/settings/connections"),
        onSelect: () => go("/settings/connections") },
      { id: "deployments", label: "Deployments", icon: Rocket, active: cloudPath === "/deployments",
        onSelect: () => go("/deployments") },
      ...pick("developers"),
      { id: "settings", label: "Settings", icon: Settings,
        active: cloudPath === "/settings" || cloudPath === "/usage" || !!pick("settings")[0]?.active,
        onSelect: () => go("/settings") },
      nexusHelpNavItem(),
    ] },
  ];
  return groups.filter(group => group.items.length).map(group => ({ ...group, collapsible: false }));
}
