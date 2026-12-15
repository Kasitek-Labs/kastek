import * as React from "react";
import { CheckIcon, CopyIcon, KeyRoundIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "../shell/icons.js";
import { toast } from "sonner";

import { Button } from "../button.js";
import { useConfirmationDialog } from "../confirmation-provider.js";
import { Checkbox } from "../checkbox.js";
import { Input } from "../input.js";
import { DetailSheet, EmptyState, Page, PageLayout, Pill, StatStrip, TableSurface } from "../page.js";
import { cn } from "../utils.js";

/**
 * Shared Developers screens (Plan 03 C7).
 * One developer portal for Lab/Demo and production: section shell,
 * quick-start overview, API keys (create/reveal/rotate/revoke),
 * API reference, CLI, MCP, and resources. Adapters supply keys,
 * config (REST base URL), docs content, and mutations — fixture keys
 * in the Lab, real workspace keys via the developers APIs in prod.
 */

export type DevelopersSectionDef = { id: string; label: string; href: string };

export type DevelopersShellProps = {
  sections: DevelopersSectionDef[];
  activeSection: string;
  onNavigateItem?: (href: string) => void;
  headerActions?: React.ReactNode;
  children?: React.ReactNode;
};

export function DevelopersShell({ sections, activeSection, onNavigateItem, headerActions, children }: DevelopersShellProps) {
  return (
    <PageLayout>
      <Page
        title="Developers"
        description="REST API, keys and terminal setup."
        actions={headerActions}
        onNavigateItem={onNavigateItem}
        toolbar={
          <nav className="lab-content-nav" aria-label="Developer resources">
            {sections.map((section) => (
              <a
                key={section.id}
                href={section.href}
                aria-current={activeSection === section.id ? "page" : undefined}
                className={cn(activeSection === section.id && "is-active")}
                onClick={(event) => {
                  if (!onNavigateItem) return;
                  event.preventDefault();
                  onNavigateItem(section.href);
                }}
              >
                {section.label}
              </a>
            ))}
          </nav>
        }
      >
        {children}
      </Page>
    </PageLayout>
  );
}

export function CodeBlock({ children, title }: { children: string; title?: string }) {
  return (
    <div className="lab-glass-card relative">
      {title ? <h3 className="mb-3 pr-8 text-sm font-semibold">{title}</h3> : null}
      <pre className="overflow-x-auto pr-8 text-[11px] leading-5 text-muted-foreground">{children}</pre>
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
        <CopyIcon className="size-3.5" />
      </Button>
    </div>
  );
}

export type DeveloperCard = {
  title: string;
  description: string;
  icon?: React.ReactNode;
  ctaLabel?: string;
  onOpen?: () => void;
};

export type DevelopersOverviewProps = {
  stats?: { label: string; value: React.ReactNode; hint?: string }[];
  heading?: string;
  intro?: string;
  cards: DeveloperCard[];
  footnote?: string;
  quickStartCode?: string;
};

export function DevelopersOverview({ stats, heading, intro, cards, footnote, quickStartCode }: DevelopersOverviewProps) {
  return (
    <div className="lab-section-stack">
      {stats ? <StatStrip items={stats} /> : null}
      {heading ? <h2 className="text-lg font-semibold text-foreground">{heading}</h2> : null}
      {intro ? <p className="text-sm text-muted-foreground">{intro}</p> : null}
      <div className="lab-card-grid">
        {cards.map((card) => (
          <div key={card.title} className="lab-card">
            {card.icon ? (
              <span className="grid size-10 place-items-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                {card.icon}
              </span>
            ) : null}
            <p className="mt-4 text-sm font-semibold">{card.title}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{card.description}</p>
            {card.onOpen ? (
              <Button variant="ghost" size="sm" className="mt-3 -ml-2 text-[var(--brand)]" onClick={card.onOpen}>
                {card.ctaLabel ?? "Open"}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
      {footnote ? <p className="text-xs text-muted-foreground">{footnote}</p> : null}
      {quickStartCode ? <CodeBlock title="Quick start">{quickStartCode}</CodeBlock> : null}
    </div>
  );
}

export type SharedApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  status: string;
  lastUsedAt?: string | null;
  createdAt?: string;
};

export type ApiKeysScreenProps = {
  keys: SharedApiKey[];
  scopeOptions: { value: string; label: string }[];
  defaultScopes?: string[];
  restBaseUrl: string;
  onCreate: (values: { name: string; scopes: string[] }) => Promise<{ secret: string }>;
  onRotate?: (key: SharedApiKey) => Promise<{ secret: string }>;
  onRevoke?: (key: SharedApiKey) => Promise<void>;
};

function formatKeyDate(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return value || "Never";
  return new Date(value).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export function ApiKeysScreen({ keys, scopeOptions, defaultScopes, restBaseUrl, onCreate, onRotate, onRevoke }: ApiKeysScreenProps) {
  const { confirm } = useConfirmationDialog();
  const [name, setName] = React.useState("");
  const [scopes, setScopes] = React.useState<string[]>(defaultScopes ?? scopeOptions.slice(0, 2).map((o) => o.value));
  const [secret, setSecret] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<SharedApiKey | null>(null);

  const activeCount = keys.filter((key) => key.status.toUpperCase() === "ACTIVE").length;
  const restExample = `curl ${restBaseUrl}/capabilities \\
  -H "Authorization: Bearer <developer-api-key>"`;

  function toggleScope(scope: string, checked: boolean) {
    setScopes((current) => (checked === true ? [...current, scope] : current.filter((value) => value !== scope)));
  }

  async function submitCreate() {
    if (!name.trim() || !scopes.length || busy) return;
    setBusy("create");
    setError("");
    try {
      const created = await onCreate({ name: name.trim(), scopes });
      setSecret(created.secret);
      setName("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create API key");
    } finally {
      setBusy(null);
    }
  }

  async function rotate(key: SharedApiKey) {
    if (!onRotate || busy) return;
    setBusy(`rotate:${key.id}`);
    setError("");
    try {
      const created = await onRotate(key);
      setSecret(created.secret);
      setSelected(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rotate API key");
    } finally {
      setBusy(null);
    }
  }

  async function revoke(key: SharedApiKey) {
    if (!onRevoke || busy) return;
    const ok = await confirm({
      title: `Revoke “${key.name}”?`,
      description: "Applications using this key will stop working immediately.",
      confirmLabel: "Revoke",
      variant: "destructive",
    });
    if (!ok) return;
    setBusy(`revoke:${key.id}`);
    setError("");
    try {
      await onRevoke(key);
      setSelected((current) => (current?.id === key.id ? { ...current, status: "REVOKED" } : current));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke API key");
    } finally {
      setBusy(null);
    }
  }

  const selectedLive = selected ? (keys.find((key) => key.id === selected.id) ?? selected) : null;

  async function copySecret() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      toast.success("API key copied.");
    } catch {
      toast.error("Couldn’t copy API key.");
    }
  }

  return (
    <div className="lab-section-stack">
      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <section className="lab-section space-y-4 p-4">
        <div className="flex items-start gap-3">
          <KeyRoundIcon className="mt-0.5 size-5 text-muted-foreground" />
          <h2 className="text-base font-semibold">Create API key</h2>
        </div>
        <fieldset disabled={Boolean(busy)} className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Permissions</legend>
          {scopeOptions.map((option) => (
            <label key={option.value} className="flex items-start gap-3 text-sm">
              <Checkbox checked={scopes.includes(option.value)} onCheckedChange={(checked) => toggleScope(option.value, checked === true)} />
              <span>
                <span className="font-mono text-xs">{option.value}</span>
                <span className="block text-xs text-muted-foreground">{option.label}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Input
            aria-label="API key name"
            value={name}
            disabled={Boolean(busy)}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitCreate();
            }}
            placeholder="Key name"
            maxLength={80}
          />
          <Button type="button" onClick={() => void submitCreate()} disabled={!name.trim() || !scopes.length || Boolean(busy)}>
            <PlusIcon className="size-4" />
            {busy === "create" ? "Creating…" : "Create API key"}
          </Button>
        </div>
      </section>

      {secret ? (
        <div className="rounded-xl border border-status-attention/40 bg-status-attention-soft p-5" role="alert">
          <p className="flex items-center gap-2 text-sm font-semibold text-status-attention">
            <CheckIcon className="size-4" />
            Copy this API key now
          </p>
          <p className="mt-1 text-xs text-muted-foreground">This is the only time the complete secret will be shown.</p>
          <div className="mt-3 flex gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-md bg-background px-3 py-2 text-xs text-foreground">{secret}</code>
            <Button type="button" variant="outline" size="sm" onClick={() => void copySecret()}>
              <CopyIcon className="mr-2 size-3.5" />
              Copy
            </Button>
          </div>
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setSecret(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      <section className="lab-section space-y-3 p-4">
        <div>
          <h2 className="text-base font-semibold">Use the key</h2>
          <p className="mt-1 text-sm text-muted-foreground">Use this workspace key as a Bearer credential for REST.</p>
        </div>
        <div className="rounded-lg border border-border bg-secondary/30 p-4">
          <p className="text-xs text-muted-foreground">REST base URL</p>
          <div className="mt-2 flex gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-md bg-background px-3 py-2 text-xs text-foreground">{restBaseUrl}</code>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(restBaseUrl);
                  toast.success("REST base URL copied.");
                } catch {
                  toast.error("Couldn’t copy REST base URL.");
                }
              }}
              aria-label="Copy REST base URL"
            >
              <CopyIcon className="size-3.5" />
            </Button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-md bg-background p-3 text-xs text-muted-foreground">{restExample}</pre>
        </div>
      </section>

      <TableSurface footer={`${keys.length} ${keys.length === 1 ? "key" : "keys"} · ${activeCount} active`}>
        {keys.length ? (
          <div className="lab-data-table-wrap">
            <table className="lab-data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Key</th>
                  <th>Scopes</th>
                  <th>Last used</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {keys.map((key) => {
                  const active = key.status.toUpperCase() === "ACTIVE";
                  return (
                    <tr key={key.id} className="is-clickable" onClick={() => setSelected(key)}>
                      <td className="lab-cell-title">{key.name}</td>
                      <td className="font-mono text-xs">{key.prefix}••••••••</td>
                      <td className="text-xs text-muted-foreground">
                        {key.scopes.length} {key.scopes.length === 1 ? "scope" : "scopes"}
                      </td>
                      <td className="text-xs text-muted-foreground">{formatKeyDate(key.lastUsedAt)}</td>
                      <td>
                        <Pill tone={active ? "success" : "neutral"}>
                          {key.status.charAt(0) + key.status.slice(1).toLowerCase()}
                        </Pill>
                      </td>
                      <td>
                        <div className="flex justify-end gap-2">
                          {active && onRotate ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={Boolean(busy)}
                              onClick={(event) => {
                                event.stopPropagation();
                                void rotate(key);
                              }}
                            >
                              <RotateCcwIcon className="mr-1.5 size-3.5" />
                              Rotate
                            </Button>
                          ) : null}
                          {active && onRevoke ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-destructive"
                              disabled={Boolean(busy)}
                              onClick={(event) => {
                                event.stopPropagation();
                                void revoke(key);
                              }}
                            >
                              <Trash2Icon className="mr-1.5 size-3.5" />
                              Revoke
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={KeyRoundIcon} title="No developer API keys yet" description="Create one above to get started." />
        )}
      </TableSurface>

      <DetailSheet
        open={Boolean(selectedLive)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selectedLive?.name ?? "API key"}
        description={selectedLive?.prefix}
        footer={
          selectedLive && selectedLive.status.toUpperCase() === "ACTIVE" ? (
            <div className="flex flex-wrap justify-end gap-2">
              {onRotate ? (
                <Button variant="outline" disabled={Boolean(busy)} onClick={() => void rotate(selectedLive)}>
                  <RotateCcwIcon className="size-4" />
                  Rotate key
                </Button>
              ) : null}
              {onRevoke ? (
                <Button variant="destructive" disabled={Boolean(busy)} onClick={() => void revoke(selectedLive)}>
                  <Trash2Icon className="size-4" />
                  Revoke key
                </Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selectedLive ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={selectedLive.status.toUpperCase() === "ACTIVE" ? "success" : "neutral"}>
                {selectedLive.status.charAt(0) + selectedLive.status.slice(1).toLowerCase()}
              </Pill>
              {selectedLive.createdAt ? (
                <span className="text-xs text-muted-foreground">Created {formatKeyDate(selectedLive.createdAt)}</span>
              ) : null}
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Key</p>
              <p className="mt-1 font-mono text-xs">{selectedLive.prefix}••••••••</p>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Scopes</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {selectedLive.scopes.map((scope) => (
                  <span key={scope} className="lab-pill font-mono">
                    {scope}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Last used</p>
              <p className="mt-1 text-xs text-muted-foreground">{formatKeyDate(selectedLive.lastUsedAt)}</p>
            </div>
          </div>
        ) : null}
      </DetailSheet>
    </div>
  );
}

export type ApiReferenceScreenProps = {
  restBaseUrl: string;
  endpoints?: { method: string; path: string; description: string }[];
  topics?: { title: string; body: string }[];
  actions?: React.ReactNode;
};

export function ApiReferenceScreen({ restBaseUrl, endpoints, topics, actions }: ApiReferenceScreenProps) {
  const [example, setExample] = React.useState<"curl" | "javascript" | "python">("curl");
  const examples: Record<string, string> = {
    curl: `curl ${restBaseUrl}/capabilities \\
  -H "Authorization: Bearer <developer-api-key>"`,
    javascript: `const response = await fetch("${restBaseUrl}/capabilities", {\n  headers: { Authorization: "Bearer <developer-api-key>" },\n});\nconst capabilities = await response.json();`,
    python: `import requests\n\nresponse = requests.get(\n    "${restBaseUrl}/capabilities",\n    headers={"Authorization": "Bearer <developer-api-key>"},\n)\nprint(response.json())`,
  };

  return (
    <div className="lab-section-stack">
      {endpoints?.length ? (
        <div className="lab-section divide-y">
          {endpoints.map((endpoint) => (
            <div key={`${endpoint.method}-${endpoint.path}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Pill tone={endpoint.method.toUpperCase() === "GET" ? "info" : "success"}>{endpoint.method}</Pill>
              <code className="text-xs font-medium">{endpoint.path}</code>
              <span className="text-xs text-muted-foreground">{endpoint.description}</span>
            </div>
          ))}
        </div>
      ) : null}

      <section className="lab-section space-y-4 p-4">
        <div>
          <h2 className="text-base font-semibold">List capabilities</h2>
          <p className="mt-1 text-sm text-muted-foreground">Replace the placeholder with a key created in API Keys.</p>
        </div>
        <div className="flex gap-5 overflow-x-auto border-b border-border" role="tablist" aria-label="API examples">
          {(["curl", "javascript", "python"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={example === id}
              onClick={() => setExample(id)}
              className={cn(
                "min-h-10 shrink-0 border-b-2 px-1 py-3 text-sm font-medium capitalize",
                example === id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {id === "curl" ? "cURL" : id}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <pre className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-secondary/50 p-4 text-xs leading-6 text-foreground">{examples[example]}</pre>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(examples[example]!);
                toast.success("Example copied.");
              } catch {
                toast.error("Couldn’t copy example.");
              }
            }}
            aria-label="Copy API example"
          >
            <CopyIcon className="size-3.5" />
          </Button>
        </div>
      </section>

      {topics?.length ? (
        <div className="lab-card-grid">
          {topics.map((topic) => (
            <div key={topic.title} className="lab-card">
              <p className="text-sm font-semibold">{topic.title}</p>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{topic.body}</p>
            </div>
          ))}
        </div>
      ) : null}

      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export type CliScreenProps = {
  code: string;
  commands?: { command: string; description: string }[];
  action?: React.ReactNode;
};

export function CliScreen({ code, commands, action }: CliScreenProps) {
  return (
    <div className="lab-section-stack">
      <CodeBlock>{code}</CodeBlock>
      {commands?.length ? (
        <div className="lab-section divide-y">
          {commands.map((item) => (
            <div key={item.command} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <code className="text-xs">{item.command}</code>
              <span className="text-xs text-muted-foreground">{item.description}</span>
            </div>
          ))}
        </div>
      ) : null}
      {action}
    </div>
  );
}

export function McpScreen({ intro, code }: { intro: string; code: string }) {
  return (
    <div className="lab-section-stack">
      <p className="lab-glass-card text-sm leading-5 text-muted-foreground">{intro}</p>
      <CodeBlock>{code}</CodeBlock>
    </div>
  );
}

export type ResourcesScreenProps = {
  resources: { title: string; description: string; icon?: React.ReactNode; onOpen?: () => void }[];
};

export function ResourcesScreen({ resources }: ResourcesScreenProps) {
  return (
    <div className="lab-card-grid">
      {resources.map((resource) => (
        <div key={resource.title} className="lab-card">
          {resource.icon ? (
            <span className="grid size-10 place-items-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
              {resource.icon}
            </span>
          ) : null}
          <p className="mt-4 text-sm font-semibold">{resource.title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{resource.description}</p>
          {resource.onOpen ? (
            <Button variant="ghost" size="sm" className="mt-3 -ml-2 text-[var(--brand)]" onClick={resource.onOpen}>
              Open docs
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
