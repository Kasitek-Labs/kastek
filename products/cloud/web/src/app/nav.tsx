import {
  BarChart3,
  HelpCircle,
  House,
  Plus,
  Rocket,
  Server,
  Settings,
} from "lucide-react";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import type { CloudHost, CloudWorkspace } from "@kasitek-labs/contracts";
import {
  ShellOptionRow,
  type ShellNavGroup,
  type ShellServerContext,
} from "@/nexus-ui";
import { hostStatusLabel, hostStatusTone } from "../features/common";

export function NexusMark({ size = 24 }: { size?: number }) {
  return (
    <span className="nexus-mark" style={{ width: size, height: size }}>
      <img src="/nexus/svg/nexus-mark-on-light.svg" alt="" className="nexus-mark-light" />
      <img src="/nexus/svg/nexus-mark-on-dark.svg" alt="" className="nexus-mark-dark" />
    </span>
  );
}

export function buildCloudNavGroups(
  pathname: string,
  navigate: (to: string) => void,
): ShellNavGroup[] {
  return [
    {
      id: "cloud",
      label: "",
      collapsible: false,
      items: [
        {
          id: "overview",
          label: "Overview",
          icon: House,
          active: pathname === "/overview",
          onSelect: () => navigate("/overview"),
        },
        {
          id: "deployments",
          label: "Deployments",
          icon: Rocket,
          active: pathname.startsWith("/deployments"),
          onSelect: () => navigate("/deployments"),
        },
        {
          id: "usage",
          label: "Usage",
          icon: BarChart3,
          active: pathname.startsWith("/usage"),
          onSelect: () => navigate("/usage"),
        },
      ],
    },
    {
      id: "manage",
      label: "Manage",
      collapsible: false,
      items: [
        {
          id: "settings",
          label: "Settings",
          icon: Settings,
          active: pathname === "/settings" || pathname.startsWith("/settings/"),
          onSelect: () => navigate("/settings"),
        },
        {
          id: "help",
          label: "Help",
          icon: HelpCircle,
          title: "Open Nexus documentation",
          onSelect: () => window.open(docsHelpUrl("nexus", "overview"), "_blank", "noopener,noreferrer"),
        },
      ],
    },
  ];
}

export interface CloudServerContextOptions {
  workspace: CloudWorkspace | null;
  workspaces: CloudWorkspace[];
  hosts: CloudHost[];
  activeHost?: CloudHost | null;
  /** When true, the selector shows the Nexus workspace scope (not an Agent Server). */
  cloudScope?: boolean;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectCloud: () => void;
  onSelectHost: (host: CloudHost) => void;
  onConnect?: () => void;
  onManageConnections?: () => void;
}

export function buildCloudServerContext({
  workspace,
  workspaces,
  hosts,
  activeHost,
  cloudScope = false,
  onSelectWorkspace,
  onSelectCloud,
  onSelectHost,
  onConnect,
  onManageConnections,
}: CloudServerContextOptions): ShellServerContext {
  const workspaceOption = {
    id: "workspace",
    label: "Workspace overview",
    description: workspace?.name ?? "Deployments, usage & settings",
    icon: <NexusMark size={14} />,
    active: cloudScope || !activeHost,
    onSelect: onSelectCloud,
  };
  const serverOptions = [
    ...hosts.map((host) => ({
      id: host.id,
      label: host.name,
      description: `${hostDescription(host)}${host.endpointUrl ? ` · ${host.endpointUrl}` : ""}`,
      icon: <Server size={14} />,
      tone: hostStatusTone(host.status),
      active: !cloudScope && activeHost?.id === host.id,
      onSelect: () => onSelectHost(host),
    })),
    ...(onConnect
      ? [
          {
            id: "connect-server",
            label: "Connect server",
            description: "Add a local or remote Nexus server",
            icon: <Plus size={14} />,
            active: false,
            onSelect: onConnect,
          },
        ]
      : []),
    ...(onManageConnections
      ? [
          {
            id: "manage-connections",
            label: "Manage connections",
            description: "Test, reauthorise or remove saved links",
            icon: <Settings size={14} />,
            active: false,
            onSelect: onManageConnections,
          },
        ]
      : []),
  ];

  return {
    icon: activeHost && !cloudScope ? <Server size={13} /> : <NexusMark size={13} />,
    label: activeHost && !cloudScope ? activeHost.name : (workspace?.name ?? "Nexus"),
    tone: activeHost && !cloudScope ? hostStatusTone(activeHost.status) : undefined,
    groups: [
      { label: "Workspace", options: [workspaceOption] },
      { label: "Agent Servers", options: serverOptions },
    ],
    children: (
      <>
        {workspaces.length > 1 ? (
          <ShellOptionRow label="Workspace">
            <select
              className="cloud-shell-select"
              aria-label="Workspace"
              value={workspace?.id ?? ""}
              onChange={(event) => onSelectWorkspace(event.target.value)}
            >
              {workspaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </ShellOptionRow>
        ) : null}
        {workspaces.length > 1 && workspace ? (
          <div className="cloud-shell-context">
            <span className="cloud-shell-context-role">{workspace.role}</span>
            <span className="mono">{workspace.slug}</span>
          </div>
        ) : null}
        {hosts.length === 0 && onConnect ? (
          <div className="cloud-shell-context">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onConnect}>
              Connect Agent Server
            </button>
          </div>
        ) : null}
      </>
    ),
  };
}

export function openHostTarget(host: CloudHost, navigate: (to: string) => void) {
  if (host.endpointUrl) {
    navigate(`/settings/connections/${host.id}/workspace`);
  } else {
    navigate(`/settings/connections/${host.id}`);
  }
}

/** The first healthy Agent Server that can back the Nexus overview dashboard. */
export function pickOverviewHost(hosts: CloudHost[], selectedHostId?: string | null): CloudHost | null {
  const usable = (host: CloudHost) => host.status === "connected" && Boolean(host.endpointUrl);
  const selected = selectedHostId ? hosts.find((host) => host.id === selectedHostId && usable(host)) : undefined;
  return selected ?? hosts.find(usable) ?? null;
}

export function routingLabel(mode: CloudHost["routingMode"]): string {
  return mode === "direct" ? "Browser-direct" : "Cloud proxy";
}

export function hostDescription(host: CloudHost): string {
  const kind = host.kind === "external" ? "External Agent Server" : "Managed deployment";
  return `${kind} · ${routingLabel(host.routingMode)} · ${hostStatusLabel(host.status)}`;
}
