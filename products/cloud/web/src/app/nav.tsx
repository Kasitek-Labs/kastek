import { useState } from "react";
import { BrandMark } from "@kasitek-labs/ui/brand";
import { Check, ChevronsUpDown, CircleHelp, Plus, Server, Settings } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Popover } from "@kasitek-labs/ui/popover";
import { docsHelpUrl } from "@kasitek-labs/docs-help";
import type { CloudHost, CloudWorkspace } from "@kasitek-labs/contracts";
import type { ShellNavItem, ShellServerContext } from "@/nexus-ui";
import { useNavigate } from "react-router-dom";
import { hostStatusLabel, hostStatusTone } from "../features/common";

export function nexusHelpUrl(): string {
  return docsHelpUrl("nexus", "overview");
}

export function nexusHelpNavItem(): ShellNavItem {
  return {
    id: "help",
    label: "Help",
    icon: CircleHelp,
    title: "Open Nexus documentation",
    onSelect: () => window.open(nexusHelpUrl(), "_blank", "noopener,noreferrer"),
  };
}

export function NexusMark({ size = 24 }: { size?: number }) {
  return <BrandMark product="nexus" size={size} decorative className="nexus-mark" />;
}

export interface CloudServerContextOptions {
  workspace: CloudWorkspace | null;
  workspaces: CloudWorkspace[];
  hosts: CloudHost[];
  activeHost?: CloudHost | null;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectHost: (host: CloudHost) => void;
  onConnect?: () => void;
  onManageConnections?: () => void;
}

export function buildCloudServerContext({
  workspace,
  workspaces,
  hosts,
  activeHost,
  onSelectWorkspace,
  onSelectHost,
  onConnect,
  onManageConnections,
}: CloudServerContextOptions): ShellServerContext {
  const serverOptions = [
    ...hosts.map((host) => ({
      id: host.id,
      label: host.name,
      description: `${hostDescription(host)}${host.endpointUrl ? ` · ${host.endpointUrl}` : ""}`,
      icon: <Server size={14} />,
      tone: hostStatusTone(host.status),
      active: activeHost?.id === host.id,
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
    icon: activeHost ? <Server size={13} /> : <NexusMark size={13} />,
    label: activeHost ? activeHost.name : "Select server",
    tone: activeHost ? hostStatusTone(activeHost.status) : undefined,
    groups: [{ label: "Agent Servers", options: serverOptions }],
    workspace: workspace && (
      <WorkspaceSwitcher current={workspace} options={workspaces} onSelect={onSelectWorkspace} />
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

function WorkspaceSwitcher({ current, options, onSelect }: {
  current: CloudWorkspace;
  options: CloudWorkspace[];
  onSelect: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const matches = options.filter(item =>
    item.name.toLowerCase().includes(query.trim().toLowerCase())
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      placement="bottom-start"
      role="dialog"
      label="Switch workspace"
      className="nexus-workspace-panel"
      unstyled
      trigger={
        <button
          type="button"
          className="nexus-workspace"
          title={current.name}
          aria-label={`Switch workspace, ${current.name}`}
          aria-haspopup="dialog"
        >
          <span>{current.name}</span>
          <ChevronsUpDown size={15} aria-hidden="true" />
        </button>
      }
    >
      {({ close }) => (
        <>
          <div className="nexus-workspace-panel-title">Switch workspace</div>
          {options.length > 5 && (
            <Input
              className="text-input"
              type="search"
              aria-label="Search workspaces"
              placeholder="Search workspaces"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          )}
          <div className="workspace-choices">
            {matches.map(item => (
              <button key={item.id} type="button" aria-current={current.id === item.id}
                onClick={() => {
                  close();
                  if (current.id !== item.id) onSelect(item.id);
                }}>
                <span className="workspace-initial" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>
                <span>{item.name}</span>
                {current.id === item.id && <Check size={17} aria-label="Current workspace" />}
              </button>
            ))}
            {!matches.length && <p role="status">No workspaces found</p>}
          </div>
          <button type="button" className="workspace-add" onClick={() => {
            close();
            navigate("/settings?newWorkspace=1");
          }}>
            <Plus size={17} /> New workspace
          </button>
        </>
      )}
    </Popover>
  );
}
