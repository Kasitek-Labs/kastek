import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { hasRole } from "../lib/managed";
import {
  createDirectWorkflowClient,
  createManagedWorkflowClient,
  type WorkflowClient,
  type WorkflowMode,
} from "../lib/workflow";
import { useSpectra } from "./session";

export interface WorkflowContextValue {
  client: WorkflowClient;
  mode: WorkflowMode;
  sourceKey: string;
  epoch: number;
  canEdit: boolean;
  canRun: boolean;
  roleLabel: string;
  dirty: boolean;
  setDirty: (value: boolean) => void;
}

const WorkflowContext = createContext<WorkflowContextValue | null>(null);

export function WorkflowProvider({ children }: { children: ReactNode }) {
  const { activeWorkspace, epoch, activeDirect, activeDirectToken, activeDirectPermissions, directTokenVersion } = useSpectra();
  const [dirty, setDirty] = useState(false);

  const value = useMemo<WorkflowContextValue | null>(() => {
    void directTokenVersion;
    if (activeDirect && activeDirectToken) {
      const client = createDirectWorkflowClient(activeDirect, activeDirectToken);
      const permissions = activeDirectPermissions.length ? activeDirectPermissions : activeDirect.permissions;
      const label = permissions.includes("manage")
        ? "manage"
        : permissions.includes("write")
          ? "write"
          : permissions.includes("run")
            ? "run"
            : "read";
      return {
        client,
        mode: "direct",
        sourceKey: client.sourceKey,
        epoch,
        canEdit: permissions.includes("write"),
        canRun: permissions.includes("run"),
        roleLabel: label,
        dirty,
        setDirty,
      };
    }
    if (activeWorkspace) {
      const client = createManagedWorkflowClient(activeWorkspace.id);
      return {
        client,
        mode: "managed",
        sourceKey: client.sourceKey,
        epoch,
        canEdit: hasRole(activeWorkspace.role, "editor"),
        canRun: hasRole(activeWorkspace.role, "runner"),
        roleLabel: activeWorkspace.role,
        dirty,
        setDirty,
      };
    }
    return null;
  }, [activeWorkspace, activeDirect, activeDirectToken, activeDirectPermissions, directTokenVersion, epoch, dirty]);

  if (!value) return <>{children}</>;
  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>;
}

export function useWorkflow(): WorkflowContextValue {
  const value = useContext(WorkflowContext);
  if (!value) throw new Error("useWorkflow must be used inside an authenticated workspace or direct connection");
  return value;
}

export function useDirtyFlag(active: boolean): void {
  const { setDirty } = useWorkflow();
  useEffect(() => {
    setDirty(active);
  }, [active, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active]);
}
