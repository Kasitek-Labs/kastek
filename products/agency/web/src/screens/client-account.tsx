"use client";

import { LogOut } from "lucide-react";
import { ProtectedRoute, useAuth } from "@/lib/auth";
import { ClientLayout } from "@/components/client-layout";
import { Button } from "@kasitek-labs/ui/button";
import { PageHeader } from "@/components/engagement-ui";

export default function ClientAccountScreen() {
  const { clientUser, logout } = useAuth();

  return (
    <ProtectedRoute audience="client">
      <ClientLayout>
        <div className="space-y-8">
          <PageHeader title="Account" description="Your customer portal access." />
          <section className="rounded-lg border border-border bg-card p-5">
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Name</dt>
                <dd className="mt-1 font-medium">{clientUser?.name || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="mt-1 font-medium">{clientUser?.email}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="mt-1 font-medium">{clientUser?.tenantClientName || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Workspace</dt>
                <dd className="mt-1 font-mono text-xs">{clientUser?.workspaceSlug}</dd>
              </div>
            </dl>
          </section>
          <Button type="button" variant="outline" onClick={() => void logout()}>
            <LogOut className="mr-2 size-4" />
            Sign out
          </Button>
        </div>
      </ClientLayout>
    </ProtectedRoute>
  );
}
