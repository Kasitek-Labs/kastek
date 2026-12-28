import { HttpToolsPanel } from "../http-tools";
import { BuiltinToolsSection } from "./BuiltinToolsSection";
import type { BuiltinTool } from "./types";

interface MyToolsPanelProps {
  runtimeMode: "fixture" | "live";
  role: "owner" | "member";
  epoch: number;
  canManage: boolean;
  canManageProviders: boolean;
  canManageWebSearch: boolean;
  isAdmin: boolean;
  navigate: (path: string) => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  onHttpChanged: () => void | Promise<void>;
  builtins: BuiltinTool[];
  builtinsLoading: boolean;
  builtinsError: string | null;
  builtinsSource: "server" | "fallback" | "fixture";
  reloadBuiltins: () => void;
  includeBuiltinMetadata: boolean;
}

export function MyToolsPanel({
  runtimeMode,
  role,
  epoch,
  canManage,
  canManageProviders,
  canManageWebSearch,
  isAdmin,
  navigate,
  pushToast,
  onHttpChanged,
  builtins,
  builtinsLoading,
  builtinsError,
  builtinsSource,
  reloadBuiltins,
  includeBuiltinMetadata,
}: MyToolsPanelProps) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      <BuiltinToolsSection
        builtins={builtins}
        loading={builtinsLoading}
        error={builtinsError}
        source={builtinsSource}
        includeMetadata={includeBuiltinMetadata}
        canConfigureWebSearch={canManageWebSearch}
        onReload={reloadBuiltins}
        navigate={navigate}
      />
      <HttpToolsPanel
        canManage={canManage}
        isAdmin={isAdmin}
        canManageProviders={canManageProviders}
        runtimeMode={runtimeMode}
        role={role}
        epoch={epoch}
        navigate={navigate}
        pushToast={pushToast}
        onChanged={onHttpChanged}
        onOpenConnection={(applicationId) =>
          navigate(`/tools/${encodeURIComponent(applicationId)}`)
        }
        onOpenAgent={(agentId) => navigate(`/agents/${encodeURIComponent(agentId)}/chat`)}
      />
    </div>
  );
}
