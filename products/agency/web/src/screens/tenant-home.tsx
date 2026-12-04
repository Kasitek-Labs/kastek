"use client";

import { useEffect } from "react";
import { useRouter } from "@/lib/navigation";
import DashboardPage from "@/screens/dashboard";
import AgencyLandingScreen from "@/screens/agency-landing";
import AgencyLoginScreen from "@/screens/agency-login";
import { useAuth } from "@/lib/auth";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { useTenantContext } from "@/lib/tenant-context-provider";

export default function TenantHome() {
  const router = useRouter();
  const { audience, agency, isLoading: authLoading } = useAuth();
  const { context, isLoading: contextLoading } = useTenantContext();
  const { context: agencyContext, isLoading: agencyLoading } = useAgencyContext();

  useEffect(() => {
    if (!authLoading && audience === "client") router.replace("/client");
  }, [audience, authLoading, router]);

  useEffect(() => {
    if (!authLoading && agency && !context.workspace) router.replace("/app/businesses");
  }, [agency, authLoading, context.workspace, router]);

  if (authLoading || agencyLoading || contextLoading) return <AgencyLandingScreen />;
  if (context.workspace && audience === "tenant") return <DashboardPage />;
  if (agencyContext.agency) {
    return agency ? <AgencyLandingScreen /> : <AgencyLoginScreen />;
  }
  if (context.workspace) return <DashboardPage />;
  if (!audience) return <AgencyLandingScreen />;
  return <AgencyLandingScreen />;
}
