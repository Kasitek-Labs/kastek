import * as React from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import {
  BookOpen,
  Code2,
  LifeBuoy,
  Plus,
  ShieldCheck,
  Terminal,
  Webhook,
} from "@/shared/icons";
import { Button } from "@kasitek-labs/ui/button";
import {
  ApiKeysScreen,
  ApiReferenceScreen,
  CliScreen,
  DevelopersOverview,
  DevelopersShell,
  McpScreen,
  ResourcesScreen,
  type SharedApiKey,
} from "@kasitek-labs/ui/screens/developers";

import { growthApiKeys, type GrowthApiKey } from "../../data/growth-data";

const SECTIONS = [
  { id: "overview", label: "Quick start", href: "/developers" },
  { id: "api-keys", label: "API keys", href: "/developers/api-keys" },
  { id: "api", label: "API", href: "/developers/api" },
  { id: "cli", label: "CLI", href: "/developers/cli" },
  { id: "mcp", label: "MCP", href: "/developers/mcp" },
  { id: "resources", label: "Resources", href: "/developers/resources" },
];

const availableScopes = [
  { value: "campaigns:read", label: "Read campaigns" },
  { value: "campaigns:write", label: "Create and schedule campaigns" },
  { value: "contacts:read", label: "Read contacts" },
  { value: "contacts:write", label: "Import and update contacts" },
  { value: "conversations:read", label: "Read conversations" },
  { value: "analytics:read", label: "Read analytics" },
];

const endpoints = [
  { method: "GET", path: "/v1/campaigns", description: "List campaigns with delivery totals." },
  { method: "POST", path: "/v1/campaigns", description: "Create and schedule a campaign." },
  { method: "GET", path: "/v1/contacts", description: "List contacts with opt-in state and tags." },
  { method: "POST", path: "/v1/messages", description: "Send a WhatsApp message to a contact." },
  { method: "GET", path: "/v1/analytics", description: "Query workspace metrics by date range." },
];

const cliCommands = [
  { command: "growth auth login", description: "Authenticate the CLI with this workspace." },
  { command: "growth campaigns list", description: "List campaigns and delivery totals." },
  { command: "growth contacts import contacts.csv", description: "Import contacts from a CSV file." },
  { command: "growth messages send --to +27…", description: "Send a WhatsApp message." },
];

function makePrefix() {
  return `gk_live_${Math.random().toString(36).slice(2, 6)}`;
}

function makeSecret() {
  return `gk_live_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/**
 * Lab Developers adapter: fixture keys/docs against the shared
 * @kasitek-labs/ui Developers screens (the same portal production
 * renders through the real developers APIs). Creating/revoking keys
 * mutates local fixtures only.
 */
export function DevelopersPage() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const section =
    pathname === "/developers" ? "overview" : pathname.replace("/developers/", "") || "overview";
  const [keys, setKeys] = React.useState<GrowthApiKey[]>(growthApiKeys);

  const activeKeys = keys.filter((key) => key.status === "ACTIVE").length;
  const sharedKeys: SharedApiKey[] = keys.map((key) => ({
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    scopes: key.scopes,
    status: key.status,
    lastUsedAt: key.lastUsedAt,
    createdAt: key.createdAt,
  }));

  return (
    <DevelopersShell
      sections={SECTIONS}
      activeSection={section}
      onNavigateItem={(href) => navigate(href)}
      headerActions={
        <Button onClick={() => navigate("/developers/api-keys")}>
          <Plus className="size-4" />
          Create API key
        </Button>
      }
    >
      {section === "overview" ? (
        <DevelopersOverview
          stats={[
            { label: "API requests", value: "12,480", hint: "Last 30 days" },
            { label: "Active keys", value: activeKeys, hint: "Used by integrations" },
            { label: "Webhooks", value: "3", hint: "All delivering" },
            { label: "Last request", value: "4m ago", hint: "campaigns:read" },
          ]}
          cards={[
            {
              icon: <BookOpen className="size-5" />,
              title: "API reference",
              description: "Endpoints, payloads and authentication for the Growth API.",
              ctaLabel: "Open API reference",
              onOpen: () => navigate("/developers/api"),
            },
            {
              icon: <Terminal className="size-5" />,
              title: "CLI",
              description: "Manage campaigns and contacts from the terminal.",
              ctaLabel: "Open CLI",
              onOpen: () => navigate("/developers/cli"),
            },
            {
              icon: <Code2 className="size-5" />,
              title: "MCP",
              description: "Connect an AI client to the workspace tools.",
              ctaLabel: "Open MCP",
              onOpen: () => navigate("/developers/mcp"),
            },
            {
              icon: <Webhook className="size-5" />,
              title: "Webhooks",
              description: "Receive campaign and conversation events.",
              ctaLabel: "Open Webhooks",
              onOpen: () => navigate("/developers/resources"),
            },
          ]}
          quickStartCode={`curl https://api.kasitek.co.za/v1/campaigns \\
  -H "Authorization: Bearer $GROWTH_API_KEY"`}
        />
      ) : null}

      {section === "api-keys" ? (
        <ApiKeysScreen
          keys={sharedKeys}
          scopeOptions={availableScopes}
          defaultScopes={["campaigns:read", "contacts:read"]}
          restBaseUrl="https://api.kasitek.co.za/v1"
          onCreate={async ({ name, scopes }) => {
            const secret = makeSecret();
            const key: GrowthApiKey = {
              id: `key_${Date.now()}`,
              name,
              prefix: makePrefix(),
              createdAt: new Date().toISOString(),
              lastUsedAt: null,
              scopes,
              status: "ACTIVE",
            };
            setKeys((current) => [key, ...current]);
            return { secret };
          }}
          onRevoke={async (key) => {
            setKeys((current) =>
              current.map((item) => (item.id === key.id ? { ...item, status: "REVOKED" } : item)),
            );
            toast.success("API key revoked.");
          }}
        />
      ) : null}

      {section === "api" ? (
        <ApiReferenceScreen restBaseUrl="https://api.kasitek.co.za/v1" endpoints={endpoints} />
      ) : null}

      {section === "cli" ? (
        <CliScreen
          code={`npm install -g @kasitek/growth-cli
growth auth login`}
          commands={cliCommands}
        />
      ) : null}

      {section === "mcp" ? (
        <McpScreen
          intro="Connect an MCP client to the Growth workspace. The server exposes campaigns, contacts, conversations and analytics as tools."
          code={`{
  "mcpServers": {
    "growth": {
      "command": "npx",
      "args": ["-y", "@kasitek/growth-mcp"],
      "env": { "GROWTH_API_KEY": "gk_live_..." }
    }
  }
}`}
        />
      ) : null}

      {section === "resources" ? (
        <ResourcesScreen
          resources={[
            {
              icon: <ShieldCheck className="size-5" />,
              title: "Authentication",
              description: "Bearer keys, scopes and workspace ownership.",
              onOpen: () => toast.info("Authentication docs are next."),
            },
            {
              icon: <Webhook className="size-5" />,
              title: "Webhooks",
              description: "Campaign, message and connection event payloads.",
              onOpen: () => toast.info("Webhooks docs are next."),
            },
            {
              icon: <Code2 className="size-5" />,
              title: "SDKs",
              description: "TypeScript and Python clients for the Growth API.",
              onOpen: () => toast.info("SDKs docs are next."),
            },
            {
              icon: <LifeBuoy className="size-5" />,
              title: "Support",
              description: "Developer support and integration reviews.",
              onOpen: () => toast.info("Support docs are next."),
            },
          ]}
        />
      ) : null}
    </DevelopersShell>
  );
}
