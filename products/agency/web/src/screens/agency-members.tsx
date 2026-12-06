"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AgencyShell } from "@/components/agency-shell";
import { useAuth } from "@/lib/auth";
import { useAgencyContext } from "@/lib/agency-context-provider";
import { tenantFetch } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";

type Role = "owner" | "admin" | "member";

type Member = {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
};

type Invite = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  createdAt: string;
  invitedByName: string | null;
};

type MembersResponse = { members: Member[]; invites: Invite[] };

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

export default function AgencyMembersScreen() {
  const router = useRouter();
  const { agency } = useAuth();
  const { displayName } = useAgencyContext();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);

  const canManage = agency?.identity.role === "owner" || agency?.identity.role === "admin";
  const isOwner = agency?.identity.role === "owner";

  async function load() {
    const result = await tenantFetch<MembersResponse>("/api/agency/members");
    setMembers(result.members);
    setInvites(result.invites);
  }

  useEffect(() => {
    void load()
      .catch(() => router.replace("/login"))
      .finally(() => setLoading(false));
  }, [router]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    setBusy("invite");
    setError("");
    setNotice("");
    setInviteUrl("");
    try {
      const result = await tenantFetch<{
        invite: Invite;
        emailSent: boolean;
        inviteUrl?: string;
      }>("/api/agency/members/invites", {
        method: "POST",
        body: JSON.stringify({ email, role }),
      });
      setEmail("");
      setRole("member");
      setNotice(result.emailSent ? "Invite sent." : "Invite created.");
      if (result.inviteUrl) setInviteUrl(result.inviteUrl);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send the invite.");
    } finally {
      setBusy(null);
    }
  }

  async function resend(inviteId: string) {
    setBusy(`resend-${inviteId}`);
    setError("");
    setNotice("");
    setInviteUrl("");
    try {
      const result = await tenantFetch<{ emailSent: boolean; inviteUrl?: string }>(
        `/api/agency/members/invites/${encodeURIComponent(inviteId)}/resend`,
        { method: "POST", body: "{}" },
      );
      setNotice(result.emailSent ? "Invite resent." : "Invite refreshed.");
      if (result.inviteUrl) setInviteUrl(result.inviteUrl);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not resend the invite.");
    } finally {
      setBusy(null);
    }
  }

  async function revoke(inviteId: string) {
    setBusy(`revoke-${inviteId}`);
    setError("");
    try {
      await tenantFetch(`/api/agency/members/invites/${encodeURIComponent(inviteId)}`, {
        method: "DELETE",
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not revoke the invite.");
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(member: Member, next: Role) {
    setBusy(`role-${member.id}`);
    setError("");
    try {
      await tenantFetch(`/api/agency/members/${encodeURIComponent(member.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ role: next }),
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the role.");
    } finally {
      setBusy(null);
    }
  }

  async function removeMember() {
    if (!removeTarget) return;
    setBusy(`remove-${removeTarget.id}`);
    setError("");
    try {
      await tenantFetch(`/api/agency/members/${encodeURIComponent(removeTarget.id)}`, {
        method: "DELETE",
      });
      setRemoveTarget(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the member.");
    } finally {
      setBusy(null);
    }
  }

  if (loading)
    return (
      <main className="grid min-h-[calc(100dvh-4rem)] place-items-center bg-background text-muted-foreground">
        Loading members…
      </main>
    );

  return (
    <AgencyShell mode="agency">
      <main className="min-h-[calc(100dvh-4rem)] bg-background px-4 py-8 text-foreground sm:px-7">
        <div className="mx-auto max-w-4xl space-y-8">
          <header>
            <h1 className="text-3xl font-semibold tracking-tight">Members</h1>
            <p className="mt-2 text-muted-foreground">
              People with access to {displayName}.
            </p>
          </header>

          {error ? (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {notice ? (
            <div role="status" className="rounded-md bg-secondary/40 p-3 text-sm">
              {notice}
              {inviteUrl ? (
                <a className="mt-1 block break-all text-primary underline" href={inviteUrl}>
                  {inviteUrl}
                </a>
              ) : null}
            </div>
          ) : null}

          {canManage ? (
            <form onSubmit={invite} className="space-y-4 rounded-lg border border-border bg-card p-6">
              <h2 className="text-lg font-semibold">Invite a member</h2>
              <div className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                <div className="flex flex-col gap-2">
                  <label htmlFor="invite-email" className="text-sm font-medium">
                    Email
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus:border-ring"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="invite-role" className="text-sm font-medium">
                    Role
                  </label>
                  <select
                    id="invite-role"
                    value={role}
                    onChange={(event) => setRole(event.target.value as Role)}
                    className="h-10 rounded-md border border-input bg-card px-3 text-sm outline-none focus:border-ring"
                  >
                    {isOwner ? <option value="owner">Owner</option> : null}
                    <option value="admin">Admin</option>
                    <option value="member">Member</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy === "invite" || !email.trim()}
                  className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {busy === "invite" ? "Sending…" : "Send invite"}
                </button>
              </div>
            </form>
          ) : null}

          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <h2 className="text-lg font-semibold">Team</h2>
            <ul className="divide-y divide-border">
              {members.map((member) => {
                const self = member.id === agency?.identity.id;
                const canEdit =
                  canManage &&
                  (isOwner || member.role === "member") &&
                  !(member.role === "owner" && !isOwner);
                return (
                  <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {member.displayName || member.email}
                        {self ? <span className="ml-2 text-xs text-muted-foreground">You</span> : null}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">{member.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {member.lastLoginAt
                          ? `Last signed in ${new Date(member.lastLoginAt).toLocaleString()}`
                          : "Has not signed in"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canEdit ? (
                        <select
                          aria-label={`Role for ${member.email}`}
                          value={member.role}
                          disabled={busy === `role-${member.id}`}
                          onChange={(event) =>
                            void changeRole(member, event.target.value as Role)
                          }
                          className="rounded-md border border-input bg-card px-3 py-2 text-sm"
                        >
                          {isOwner ? <option value="owner">Owner</option> : null}
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                        </select>
                      ) : (
                        <span className="rounded-md bg-secondary px-3 py-1 text-xs font-medium">
                          {ROLE_LABEL[member.role]}
                        </span>
                      )}
                      {canManage && !self ? (
                        <button
                          type="button"
                          onClick={() => setRemoveTarget(member)}
                          className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-destructive/10"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {invites.length ? (
            <section className="space-y-4 rounded-lg border border-border bg-card p-6">
              <h2 className="text-lg font-semibold">Pending invites</h2>
              <ul className="divide-y divide-border">
                {invites.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div>
                      <p className="font-medium">{invite.email}</p>
                      <p className="text-sm text-muted-foreground">
                        {ROLE_LABEL[invite.role]} · expires{" "}
                        {new Date(invite.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    {canManage ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void resend(invite.id)}
                          disabled={busy === `resend-${invite.id}`}
                          className="rounded-md border border-input px-3 py-2 text-sm hover:bg-secondary disabled:opacity-50"
                        >
                          {busy === `resend-${invite.id}` ? "Resending…" : "Resend"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void revoke(invite.id)}
                          disabled={busy === `revoke-${invite.id}`}
                          className="rounded-md border border-input px-3 py-2 text-sm text-destructive hover:bg-destructive/10 disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </main>

      <Dialog open={!!removeTarget} onOpenChange={(open) => !open && setRemoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove member?</DialogTitle>
            <DialogDescription>
              {removeTarget?.email} will lose access to {displayName}. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setRemoveTarget(null)}
              className="rounded-md border border-input px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void removeMember()}
              disabled={busy === `remove-${removeTarget?.id}`}
              className="rounded-md bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-50"
            >
              {busy === `remove-${removeTarget?.id}` ? "Removing…" : "Remove"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AgencyShell>
  );
}
