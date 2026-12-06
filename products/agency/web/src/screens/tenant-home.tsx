"use client";

import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useRouter } from "@/lib/navigation";
import AgencyLandingScreen from "@/screens/agency-landing";
import AgencyLoginScreen from "@/screens/agency-login";
import ClientPortalOverview from "@/screens/client-portal-overview";
import { ClientPortalLayout } from "@/components/client-portal-shell";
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
  if (context.workspace && audience === "tenant") {
    return (
      <ClientPortalLayout>
        <ClientPortalOverview />
      </ClientPortalLayout>
    );
  }
  if (agencyContext.agency) {
    return agency ? <AgencyLandingScreen /> : <AgencyLoginScreen />;
  }
  if (context.workspace) return <Navigate to="/login" replace />;
  if (!audience) return <AgencyLandingScreen />;
  return <AgencyLandingScreen />;
}
