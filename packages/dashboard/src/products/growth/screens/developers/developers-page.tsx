import * as React from "react";
import {
  BookOpen,
  Check,
  Code2,
  Copy,
  KeyRound,
  LifeBuoy,
  Plus,
  ShieldCheck,
  Terminal,
  Trash2,
  Webhook,
} from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import { formatDate } from "@/shared/lib/format";
import {
  growthApiKeys,
  type GrowthApiKey,
} from "../../data/growth-data";
import { DevelopersNav } from "./developers-nav";

const availableScopes = [
  "campaigns:read",
  "campaigns:write",
  "contacts:read",
  "contacts:write",
  "conversations:read",
  "analytics:read",
];

const endpoints = [
  { method: "GET", path: "/v1/campaigns", description: "List campaigns with delivery totals." },
  { method: "POST", path: "/v1/campaigns", description: "Create and schedule a campaign." },
  { method: "GET", path: "/v1/contacts", description: "List contacts with opt-in state and tags." },
  { method: "POST", path: "/v1/messages", description: "Send a WhatsApp message to a contact." },
  { method: "GET", path: "/v1/analytics", description: "Query workspace metrics by date range." },
];

const cliCommands = [
  ["growth auth login", "Authenticate the CLI with this workspace."],
  ["growth campaigns list", "List campaigns and delivery totals."],
  ["growth contacts import contacts.csv", "Import contacts from a CSV file."],
  ["growth messages send --to +27…", "Send a WhatsApp message."],
];

function makePrefix() {
  return `gk_live_${Math.random().toString(36).slice(2, 6)}`;
}

function makeSecret() {
  return `gk_live_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

function CodeBlock({ children, title }: { children: string; title?: string }) {
  return (
    <div className="lab-glass-card relative">
      {title ? <h3 className="mb-3 pr-8">{title}</h3> : null}
      <pre className="overflow-x-auto pr-8 text-[11px] leading-5 text-muted-foreground">
        {children}
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-2 top-2 size-7"
        aria-label="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(children);
            toast.success("Example copied.");
          } catch {
            toast.error("Couldn’t copy code.");
          }
        }}
      >
        <Copy className="size-3.5" />
      </Button>
    </div>
  );
}

export function DevelopersPage() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const section = pathname === "/growth/developers"
    ? "overview"
    : pathname.replace("/growth/developers/", "") || "overview";
  const { confirm } = useConfirmationDialog();
  const [keys, setKeys] = React.useState<GrowthApiKey[]>(growthApiKeys);
  const [selected, setSelected] = React.useState<GrowthApiKey | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [scopes, setScopes] = React.useState<string[]>(["campaigns:read", "contacts:read"]);
  const [createdKey, setCreatedKey] = React.useState<{ name: string; secret: string } | null>(null);

  const activeKeys = keys.filter((key) => key.status === "ACTIVE").length;

  function toggleScope(scope: string) {
    setScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    );
  }

  function createKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    const secret = makeSecret();
    const key: GrowthApiKey = {
      id: `key_${Date.now()}`,
      name: name.trim(),
      prefix: makePrefix(),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      scopes,
      status: "ACTIVE",
    };
    setKeys((current) => [key, ...current]);
    setCreatedKey({ name: key.name, secret });
    setName("");
  }

  async function revokeKey(key: GrowthApiKey) {
    const confirmed = await confirm({
      title: `Revoke “${key.name}”?`,
      description: "Applications using this key will stop working immediately.",
      confirmLabel: "Revoke",
      variant: "destructive",
    });
    if (!confirmed) return;
    setKeys((current) =>
      current.map((item) => (item.id === key.id ? { ...item, status: "REVOKED" } : item)),
    );
    setSelected((current) => (current ? { ...current, status: "REVOKED" } : current));
    toast.success("API key revoked.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Developers"
        description="REST API, keys and terminal setup."
        actions={
          <Button
            onClick={() => {
              setCreatedKey(null);
              setName("");
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" />
            Create API key
          </Button>
        }
        toolbar={<DevelopersNav />}
      >
        {section === "overview" ? (
          <>
            <LabStatStrip
              items={[
                { label: "API requests", value: "12,480", hint: "Last 30 days" },
                { label: "Active keys", value: activeKeys, hint: "Used by integrations" },
                { label: "Webhooks", value: "3", hint: "All delivering" },
                { label: "Last request", value: "4m ago", hint: "campaigns:read" },
              ]}
            />

            <div className="lab-card-grid">
              {[
                {
                  icon: BookOpen,
                  title: "API reference",
                  description: "Endpoints, payloads and authentication for the Ripple API.",
                  section: "api",
                },
                {
                  icon: Terminal,
                  title: "CLI",
                  description: "Manage campaigns and contacts from the terminal.",
                  section: "cli",
                },
                {
                  icon: Code2,
                  title: "MCP",
                  description: "Connect an AI client to the workspace tools.",
                  section: "mcp",
                },
                {
                  icon: Webhook,
                  title: "Webhooks",
                  description: "Receive campaign and conversation events.",
                  section: "resources",
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.title} className="lab-card">
                    <span className="grid size-10 place-items-center rounded-lg bg-[var(--kt-soft)] text-[var(--kt-accent)]">
                      <Icon className="size-5" />
                    </span>
                    <p className="mt-4 text-sm font-semibold">{card.title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{card.description}</p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-3 -ml-2 text-[var(--kt-accent)]"
                      onClick={() => navigate(`/growth/developers/${card.section}`)}
                    >
                      Open {card.title}
                    </Button>
                  </div>
                );
              })}
            </div>

            <CodeBlock title="Quick start">{`curl https://api.kasitek.co.za/v1/campaigns \\
  -H "Authorization: Bearer $GROWTH_API_KEY"`}</CodeBlock>
          </>
        ) : null}

        {section === "api" ? (
          <div className="lab-section-stack">
            <div className="lab-section divide-y">
              {endpoints.map((endpoint) => (
                <div
                  key={`${endpoint.method}-${endpoint.path}`}
                  className="flex flex-wrap items-center gap-3 px-4 py-3"
                >
                  <LabPill tone={endpoint.method === "GET" ? "info" : "success"}>
                    {endpoint.method}
                  </LabPill>
                  <code className="text-xs font-medium">{endpoint.path}</code>
                  <span className="text-xs text-muted-foreground">{endpoint.description}</span>
                </div>
              ))}
            </div>
            <CodeBlock>{`const response = await fetch("https://api.kasitek.co.za/v1/campaigns", {
  headers: { Authorization: \`Bearer \${process.env.GROWTH_API_KEY}\` },
});`}</CodeBlock>
          </div>
        ) : null}

        {section === "cli" ? (
          <div className="lab-section-stack">
            <CodeBlock>{`npm install -g @kasitek/growth-cli
growth auth login`}</CodeBlock>
            <div className="lab-section divide-y">
              {cliCommands.map(([command, description]) => (
                <div
                  key={command}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <code className="text-xs">{command}</code>
                  <span className="text-xs text-muted-foreground">{description}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {section === "mcp" ? (
          <div className="lab-section-stack">
            <p className="lab-glass-card text-sm leading-5 text-muted-foreground">
              Connect an MCP client to the Ripple workspace. The server exposes campaigns, contacts,
              conversations and analytics as tools.
            </p>
            <CodeBlock>{`{
  "mcpServers": {
    "growth": {
      "command": "npx",
      "args": ["-y", "@kasitek/growth-mcp"],
      "env": { "GROWTH_API_KEY": "gk_live_..." }
    }
  }
}`}</CodeBlock>
          </div>
        ) : null}

        {section === "resources" ? (
          <div className="lab-card-grid">
            {[
              {
                icon: ShieldCheck,
                title: "Authentication",
                description: "Bearer keys, scopes and workspace ownership.",
              },
              {
                icon: Webhook,
                title: "Webhooks",
                description: "Campaign, message and connection event payloads.",
              },
              {
                icon: Code2,
                title: "SDKs",
                description: "TypeScript and Python clients for the Ripple API.",
              },
              {
                icon: LifeBuoy,
                title: "Support",
                description: "Developer support and integration reviews.",
              },
            ].map((resource) => {
              const Icon = resource.icon;
              return (
                <div key={resource.title} className="lab-card">
                  <span className="grid size-10 place-items-center rounded-lg bg-[var(--kt-soft)] text-[var(--kt-accent)]">
                    <Icon className="size-5" />
                  </span>
                  <p className="mt-4 text-sm font-semibold">{resource.title}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{resource.description}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-3 -ml-2 text-[var(--kt-accent)]"
                    onClick={() => toast.info(`${resource.title} docs are next.`)}
                  >
                    Open docs
                  </Button>
                </div>
              );
            })}
          </div>
        ) : null}

        {section === "api-keys" ? (
          <LabTableSurface footer={`${keys.length} ${keys.length === 1 ? "key" : "keys"}`}>
            <p className="border-b px-4 py-3 text-sm text-muted-foreground">
              Keys authenticate server-side requests. The secret is shown once on creation.
            </p>
            <div className="lab-data-table-wrap">
              <Table className="lab-data-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Key</TableHead>
                    <TableHead>Scopes</TableHead>
                    <TableHead>Last used</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {keys.map((key) => (
                    <TableRow key={key.id} className="is-clickable" onClick={() => setSelected(key)}>
                      <TableCell className="lab-cell-title">{key.name}</TableCell>
                      <TableCell className="font-mono text-xs">{key.prefix}…</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {key.scopes.length} {key.scopes.length === 1 ? "scope" : "scopes"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{key.lastUsedAt ?? "Never"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{formatDate(key.createdAt)}</TableCell>
                      <TableCell>
                        <LabPill tone={key.status === "ACTIVE" ? "success" : "neutral"}>
                          {key.status.charAt(0) + key.status.slice(1).toLowerCase()}
                        </LabPill>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </LabTableSurface>
        ) : null}
      </LabPage>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setCreatedKey(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          {createdKey ? (
            <>
              <DialogHeader>
                <DialogTitle>API key created</DialogTitle>
                <DialogDescription>Copy this key now. It will not be shown again.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm font-medium">{createdKey.name}</p>
                <div className="flex items-center gap-2 rounded-md border bg-secondary/30 p-3">
                  <code className="min-w-0 flex-1 break-all text-xs">{createdKey.secret}</code>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Copy API key"
                    onClick={() => {
                      void navigator.clipboard?.writeText(createdKey.secret);
                      toast.success("API key copied.");
                    }}
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={() => setCreateOpen(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={createKey} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Create API key</DialogTitle>
                <DialogDescription>Give the key a name and choose its scopes.</DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="api-key-name">Name</Label>
                <Input
                  id="api-key-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Production integration"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label>Scopes</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {availableScopes.map((scope) => (
                    <label key={scope} className="flex items-center gap-2 text-xs">
                      <Checkbox
                        checked={scopes.includes(scope)}
                        onCheckedChange={() => toggleScope(scope)}
                      />
                      <span className="font-mono">{scope}</span>
                    </label>
                  ))}
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!name.trim() || !scopes.length}>
                  Create key
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "API key"}
        description={selected ? selected.prefix : undefined}
        footer={
          selected && selected.status === "ACTIVE" ? (
            <div className="flex justify-end">
              <Button variant="ghost" className="text-destructive" onClick={() => void revokeKey(selected)}>
                <Trash2 className="size-4" />
                Revoke key
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <LabPill tone={selected.status === "ACTIVE" ? "success" : "neutral"}>
                {selected.status.charAt(0) + selected.status.slice(1).toLowerCase()}
              </LabPill>
              <span className="text-xs text-muted-foreground">Created {formatDate(selected.createdAt)}</span>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Key</p>
              <p className="mt-1 font-mono text-xs">{selected.prefix}…</p>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Scopes</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selected.scopes.map((scope) => (
                  <span key={scope} className="lab-pill font-mono">
                    {scope}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Last used</p>
              <p className="mt-1 text-xs text-muted-foreground">{selected.lastUsedAt ?? "Never"}</p>
            </div>
            {selected.status === "ACTIVE" ? (
              <div className="flex items-center gap-2 rounded-lg border bg-status-success-soft p-3 text-xs text-status-success">
                <Check className="size-4" />
                This key is active.
              </div>
            ) : null}
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
