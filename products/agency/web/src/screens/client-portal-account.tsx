"use client";

import { LogOut } from "lucide-react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { DetailList, InitialsAvatar, PageHeader, PageSection } from "@/components/engagement-ui";
import { ClientPortalPage } from "@/components/client-portal-shell";
import { useAuth } from "@/lib/auth";
import { useTenantContext } from "@/lib/tenant-context-provider";

export default function ClientPortalAccount() {
  const { user, logout } = useAuth();
  const { brandName, context } = useTenantContext();
  const displayName = user?.name?.trim() || user?.email || "Client account";
  const roles = user?.roles ?? [];

  return (
    <ClientPortalPage>
      <PageHeader title="Account" description="Your profile and workspace access." />

      <PageSection title="Profile">
        <div className="flex items-center gap-3 border-y border-border py-4">
          <InitialsAvatar name={displayName} />
          <div className="min-w-0">
            <p className="truncate font-medium">{displayName}</p>
            <p className="truncate text-sm text-muted-foreground">{user?.email}</p>
          </div>
        </div>
        <DetailList
          className="mt-4"
          items={[
            {
              label: "Roles",
              value: roles.length ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {roles.map((role) => (
                    <Badge key={role} variant="outline" className="capitalize">
                      {role.replaceAll("_", " ")}
                    </Badge>
                  ))}
                </div>
              ) : (
                "Member"
              ),
            },
          ]}
        />
      </PageSection>

      <PageSection title="Workspace">
        <DetailList
          items={[
            { label: "Client", value: brandName },
            { label: "Workspace", value: context.workspace?.displayName || brandName },
          ]}
        />
      </PageSection>

      <PageSection title="Session">
        <Button type="button" variant="outline" onClick={() => void logout()}>
          <LogOut />
          Sign out
        </Button>
      </PageSection>
    </ClientPortalPage>
  );
}
