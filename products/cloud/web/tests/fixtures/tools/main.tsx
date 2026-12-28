import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/nexus.css";
import "../../../src/nexus-ui/styles/playground-chat.css";
import { FixtureFoundation } from "../foundation";
import { AgentsUiProvider, type AgentsUiStore } from "../../../src/nexus-ui/context";
import { AgentsRouteView } from "../../../src/nexus-ui/routes";
import { setNexusTransport } from "../../../src/nexus-ui/api";
import type { AgentFixture } from "../../../src/nexus-ui/types";

const params = new URLSearchParams(window.location.search);
const api = params.get("api") ?? "http://127.0.0.1:3100";
const agentId = params.get("agent") ?? "agent-e2e";
const draftId = params.get("draft") ?? null;
let activeKey = params.get("key") ?? "owner-key";
let activePrincipal = params.get("principal") ?? "principal-owner";
let activeTenant = params.get("tenant") ?? "tenant-tools-e2e";

function installTransport() {
  setNexusTransport({
    apiUrl: (path) => `${api}${path}`,
    uiUrl: (path) => `${api}${path}`,
    headers: () => ({ authorization: `Bearer ${activeKey}` }),
    credentials: "omit",
    fetchImpl: ((input, init) => fetch(input, init)) as typeof fetch,
  });
}
installTransport();

function routeFromLocation(): string {
  if (window.location.hash.startsWith("#/")) return window.location.hash.slice(1);
  return "/applications";
}

const fixtureAgent: AgentFixture = {
  id: agentId,
  name: "Chat E2E Agent",
  project: "E2E",
  source: "Console",
  status: "live",
  liveVersion: 1,
  draftVersion: 1,
  draftChanges: [],
  updatedAt: "Just now",
  model: "openai/gpt-4.1-mini",
  connectionId: "pc_fixture_openai",
  liveModel: "openai/gpt-4.1-mini",
  liveConnectionId: "pc_fixture_openai",
  instructions: "Chat E2E agent.",
  tools: [],
  builtinTools: [],
  knowledge: [],
  capabilities: [],
  liveDeployedAt: "Just now",
  versions: [],
  draftId,
  draftRevision: 1,
  configHash: "fixture-hash",
  can: { read: true, author: true, test: true, deploy: true, invoke: true },
  rawConfig: {},
  history: [],
  lastTestRun: null,
};

function ToolsFixture() {
  const [route, setRoute] = useState(routeFromLocation);
  const [identity, setIdentity] = useState({
    key: activeKey,
    principal: activePrincipal,
    tenant: activeTenant,
  });
  useEffect(() => {
    const onPop = () => setRoute(routeFromLocation());
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onPop);
    };
  }, []);
  useEffect(() => {
    (window as unknown as { __switchChatIdentity?: (key: string, principal: string) => void }).__switchChatIdentity = (
      key: string,
      principal: string,
    ) => {
      activeKey = key;
      activePrincipal = principal;
      installTransport();
      setIdentity({ key, principal, tenant: activeTenant });
    };
  }, []);
  const navigate = (path: string) => {
    const next = path.startsWith("/") ? path : `/${path}`;
    window.history.pushState({ scrollY: 0 }, "", `${window.location.pathname}${window.location.search}#${next}`);
    setRoute(next);
  };
  const store = {
    runtimeMode: "live",
    connectionState: "authenticated",
    session: {
      authenticated: true,
      tenantId: identity.tenant,
      principalId: identity.principal,
      role: identity.principal === "principal-owner" ? "admin" : "user",
      grants: ["*"],
      hasPasswordAccount: false,
      csrfToken: "",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      email: `${identity.principal}@example.test`,
      displayName: identity.principal,
    },
    permissions: {
      author: true,
      test: true,
      deploy: true,
      invoke: true,
      manageWorkspace: true,
      manageProviders: true,
      manageWebSearch: true,
      manageTools: identity.principal === "principal-owner",
      approve: true,
    },
    role: "owner",
    allAgents: [fixtureAgent],
    agents: [fixtureAgent],
    runs: [],
    knowledgeBases: [],
    projects: [],
    applications: [],
    fixtureMode: "populated",
    isAdmin: identity.principal === "principal-owner",
    refresh: async () => undefined,
    route,
    navigate,
    pushToast: (message: string) => {
      document.getElementById("fixture-feedback")!.textContent = message;
    },
    loadAgentDetail: async () => fixtureAgent,
    saveAgentDraft: async () => ({ ok: true, revision: 1, configHash: "fixture-hash" }),
    deployAgent: async () => ({ ok: true, version: 2 }),
    rollbackAgent: async () => ({ ok: true, version: 1 }),
    pauseAgent: async () => ({ ok: true }),
    resumeAgent: async () => ({ ok: true }),
    discardDraft: async () => ({ ok: true }),
    deleteAgent: async () => ({ ok: true }),
    moveAgent: async () => ({ ok: true }),
    runDraftTest: async () => ({ output: "", status: "completed" }),
  } as unknown as AgentsUiStore;
  return (
    <FixtureFoundation>
      <AgentsUiProvider value={store}>
        <div id="fixture-feedback" role="status" /><AgentsRouteView route={route} />
      </AgentsUiProvider>
    </FixtureFoundation>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
createRoot(root).render(<ToolsFixture />);
