import { useTransition } from "react";
import { useRevalidator } from "react-router";
import { toast } from "sonner";
import { useConfirmationDialog } from "@/components/ui/confirmation-provider";
import { apiUrl } from "@/lib/server-api";
import type { Org, OrgMember, OrgInvitation, OrgRole } from "@/lib/orgs";
import { TeamScreen } from "@kasitek-labs/ui/screens/settings";
import "@kasitek-labs/ui/page.css";

const ROLE_BY_LABEL: Record<string, OrgRole> = {
  Owner: "OWNER",
  Admin: "ADMIN",
  Member: "MEMBER",
};

/**
 * Production team adapter (Plan 03 C6): org membership APIs (invite,
 * revoke, role change, remove) stay here with server-side role
 * enforcement; list/invite/detail chrome comes from the shared
 * @kasitek-labs/ui TeamScreen (the same screen the Lab renders).
 */
export function TeamPageClient({
  org,
  orgs,
  members,
  invitations,
  currentUserId,
  currentRole,
}: {
  org: Org;
  orgs: Org[];
  members: OrgMember[];
  invitations: OrgInvitation[];
  currentUserId: string;
  currentRole: OrgRole;
}) {
  const revalidator = useRevalidator();
  const [, startTransition] = useTransition();
  const { confirm } = useConfirmationDialog();

  const canManage = currentRole === "OWNER" || currentRole === "ADMIN";
  const pendingInvitations = invitations.filter((i) => !i.acceptedAt);

  function refresh() {
    startTransition(() => revalidator.revalidate());
  }

  async function handleInvite({ email, role }: { email: string; role: string }) {
    const res = await fetch(apiUrl(`/api/orgs/${org.id}/invitations`), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), role: ROLE_BY_LABEL[role] ?? "MEMBER" }),
    });
    if (res.ok) {
      toast.success("Invitation sent", { description: email.trim() });
      refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error ?? "Failed to send invitation");
    }
  }

  async function handleRevokeInvite(invitationId: string) {
    if (!(await confirm({ title: "Revoke invitation?", confirmLabel: "Revoke", variant: "destructive" }))) return;
    await fetch(apiUrl(`/api/orgs/${org.id}/invitations/${invitationId}`), {
      method: "DELETE",
      credentials: "include",
    });
    refresh();
  }

  async function handleRemoveMember(userId: string) {
    await fetch(apiUrl(`/api/orgs/${org.id}/members/${userId}`), {
      method: "DELETE",
      credentials: "include",
    });
    refresh();
  }

  async function handleChangeRole(userId: string, role: string) {
    await fetch(apiUrl(`/api/orgs/${org.id}/members/${userId}`), {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: ROLE_BY_LABEL[role] ?? "MEMBER" }),
    });
    refresh();
  }

  return (
    <TeamScreen
      members={members.map((member) => ({
        id: member.userId,
        name: member.name ?? member.email ?? "Unknown",
        email: member.email ?? "",
        role:
          member.role === "OWNER" ? "Owner" : member.role === "ADMIN" ? "Admin" : "Member",
        detail: member.joinedAt ? `Joined ${member.joinedAt}` : undefined,
      }))}
      invitations={pendingInvitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.email,
        role:
          invitation.role === "OWNER"
            ? "Owner"
            : invitation.role === "ADMIN"
              ? "Admin"
              : "Member",
        detail: invitation.invitedByName ? `Invited by ${invitation.invitedByName}` : undefined,
      }))}
      roles={currentRole === "OWNER" ? ["Owner", "Admin", "Member"] : ["Admin", "Member"]}
      currentUserId={currentUserId}
      canManage={canManage}
      onInvite={handleInvite}
      onRoleChange={(member, role) => handleChangeRole(member.id, role)}
      onRemove={(member) => handleRemoveMember(member.id)}
      onRevokeInvite={(invitation) => handleRevokeInvite(invitation.id)}
      extraSections={
        orgs.length > 1 ? (
          <section className="mt-4 rounded-xl border border-border bg-card p-5">
            <h2 className="mb-3 text-base font-semibold text-foreground">Your organisations</h2>
            <div className="space-y-2">
              {orgs.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center gap-3 rounded-xl border border-border bg-secondary/35 px-4 py-3"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-xs font-semibold text-primary">
                    {o.name[0]?.toUpperCase()}
                  </div>
                  <span className="flex-1 text-sm font-medium text-foreground">{o.name}</span>
                  {o.id === org.id ? (
                    <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary">
                      Active
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null
      }
    />
  );
}
