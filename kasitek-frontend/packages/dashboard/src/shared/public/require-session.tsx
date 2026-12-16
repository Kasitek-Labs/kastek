import { Navigate, Outlet } from "react-router";

import { useDemoStore } from "@/shared/store/demo-store";

export function RequireSession({ host }: { host: "growth" | "agency" | "demo" }) {
  const { session } = useDemoStore();
  if (session.status !== "signed-in") {
    const target = host === "growth" ? "/growth" : host === "agency" ? "/agency" : "/";
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}
