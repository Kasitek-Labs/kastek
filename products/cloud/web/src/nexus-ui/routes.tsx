import { lazy, Suspense, useEffect } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { EmptyState } from "@kasitek-labs/ui/feedback";
import { useAgentsUi } from "./context";
import { AgentsDirectory } from "./features/AgentsDirectory";
import { AgentDetail } from "./features/AgentDetail";
import { OverviewScreen } from "./features/OverviewScreen";
import type { ConnectionsTab } from "./features/ConnectionsScreen";
import type { MemoryTab } from "./features/MemoryScreen";
import type { DeveloperTab } from "./features/DevelopersScreen";
import type { SettingsTab } from "./features/SettingsScreen";

const ApprovalsScreen = lazy(() => import("./features/ApprovalsScreen").then((module) => ({ default: module.ApprovalsScreen })));
const ApplicationsScreen = lazy(() => import("./features/ApplicationsScreen").then((module) => ({ default: module.ApplicationsScreen })));
const ApplicationDetail = lazy(() => import("./features/ApplicationsScreen").then((module) => ({ default: module.ApplicationDetail })));
const ConnectionsScreen = lazy(() => import("./features/ConnectionsScreen").then((module) => ({ default: module.ConnectionsScreen })));
const ActivityScreen = lazy(() => import("./features/ActivityScreen").then((module) => ({ default: module.ActivityScreen })));
const OperationsScreen = lazy(() => import("./features/ActivityScreen").then((module) => ({ default: module.OperationsScreen })));
const RunInspector = lazy(() => import("./features/ActivityScreen").then((module) => ({ default: module.RunInspector })));
const DevelopersScreen = lazy(() => import("./features/DevelopersScreen").then((module) => ({ default: module.DevelopersScreen })));
const SettingsScreen = lazy(() => import("./features/SettingsScreen").then((module) => ({ default: module.SettingsScreen })));
const ProvidersScreen = lazy(() => import("./features/ProvidersScreen").then((module) => ({ default: module.ProvidersScreen })));
const KnowledgeScreen = lazy(() => import("./features/ResourceScreens").then((module) => ({ default: module.KnowledgeScreen })));
const WorkflowsScreen = lazy(() => import("./features/ResourceScreens").then((module) => ({ default: module.WorkflowsScreen })));
const EvaluationsScreen = lazy(() => import("./features/ResourceScreens").then((module) => ({ default: module.EvaluationsScreen })));
const UsageScreen = lazy(() => import("./features/ResourceScreens").then((module) => ({ default: module.UsageScreen })));
const MemoryScreen = lazy(() => import("./features/MemoryScreen").then((module) => ({ default: module.MemoryScreen })));

type AgentTab = "chat" | "configure" | "channels" | "activity" | "versions";
const agentTabs: AgentTab[] = ["chat", "configure", "channels", "activity", "versions"];
const developerTabs: DeveloperTab[] = ["quickstart", "api-keys", "webhooks", "documentation"];
const settingsTabs: SettingsTab[] = ["account", "team", "governance", "system"];

function RouteRedirect({ to }: { to: string }) {
  const { navigate } = useAgentsUi();
  useEffect(() => {
    navigate(to);
  }, [navigate, to]);
  return (
    <div role="status">
      <EmptyState title="Redirecting…" />
    </div>
  );
}

function LegacyPlaygroundRedirect({ to }: { to: string }) {
  const { navigate } = useAgentsUi();
  useEffect(() => {
    navigate(to);
  }, [navigate, to]);
  return (
    <div role="status">
      <EmptyState title="Opening chat…" />
    </div>
  );
}

function normalizePath(route: string): string {
  const [path, query] = route.split("?");
  const value = (path ?? "/overview").replace(/\/+$/, "") || "/overview";
  return query ? `${value}?${query}` : value;
}

export function AgentsRouteView({ route }: { route: string }) {
  const { navigate } = useAgentsUi();
  const path = normalizePath(route);
  const [pathname, queryString = ""] = path.split("?");
  const search = new URLSearchParams(queryString);
  const segments = (pathname ?? "/overview").split("/").filter(Boolean);
  const head = segments[0] ?? "overview";

  const screen = (() => {
    switch (head) {
      case "overview":
        return <OverviewScreen />;
      case "agents": {
        const agentId = segments[1];
        if (!agentId) return <AgentsDirectory autoOpenCreate={search.get("new") === "1"} />;
        const rawTab = segments[2];
        if (rawTab === "playground") {
          const query = queryString ? `?${queryString}` : "";
          return <LegacyPlaygroundRedirect to={`/agents/${encodeURIComponent(agentId)}/chat${query}`} />;
        }
        const tab: AgentTab = rawTab && agentTabs.includes(rawTab as AgentTab) ? (rawTab as AgentTab) : "chat";
        return <AgentDetail agentId={decodeURIComponent(agentId)} tab={tab} />;
      }
      case "approvals":
        return <ApprovalsScreen />;
      case "tools":
      case "applications": {
        const applicationId = segments[1];
        if (!applicationId) return <ApplicationsScreen />;
        return <ApplicationDetail applicationId={decodeURIComponent(applicationId)} />;
      }
      case "providers":
        return <ProvidersScreen />;
      case "connections": {
        const rawTab = segments[1];
        const tab: ConnectionsTab = rawTab === "oauth-apps" ? "oauth-apps" : "channels";
        return <ConnectionsScreen tab={tab} />;
      }
      case "knowledge":
        return <KnowledgeScreen />;
      case "workflows":
        return <WorkflowsScreen />;
      case "memory": {
        const rawTab = segments[1];
        const tab: MemoryTab =
          rawTab === "categories" || rawTab === "bindings" || rawTab === "stores" || rawTab === "records"
            ? rawTab
            : "records";
        return <MemoryScreen tab={tab} />;
      }
      case "activity": {
        const runId = segments[1];
        if (!runId) return <ActivityScreen />;
        return <RunInspector runId={decodeURIComponent(runId)} />;
      }
      case "operations":
        return <OperationsScreen />;
      case "evaluations":
        return <EvaluationsScreen />;
      case "usage":
        return <UsageScreen />;
      case "developers": {
        const rawTab = segments[1];
        const tab: DeveloperTab =
          rawTab && developerTabs.includes(rawTab as DeveloperTab) ? (rawTab as DeveloperTab) : "quickstart";
        return <DevelopersScreen tab={tab} />;
      }
      case "settings": {
        const rawTab = segments[1];
        if (rawTab === "providers") return <RouteRedirect to="/providers" />;
        if (rawTab === "oauth-apps") return <RouteRedirect to="/connections/oauth-apps" />;
        const tab: SettingsTab =
          rawTab && settingsTabs.includes(rawTab as SettingsTab) ? (rawTab as SettingsTab) : "account";
        return <SettingsScreen tab={tab} />;
      }
      default:
        return (
          <EmptyState
            title="Page not found"
            description="This workspace route does not exist."
            actions={
              <Button type="button" variant="default" onClick={() => navigate("/agents")}>
                Back to Agents
              </Button>
            }
          />
        );
    }
  })();

  return (
    <Suspense fallback={<div role="status"><EmptyState title="Loading view…" /></div>}>
      {screen}
    </Suspense>
  );
}
