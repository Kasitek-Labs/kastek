import * as React from "react";
import { Plus, Trash2, UserPlus, Users } from "@/shared/icons";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
  LabTableSurface,
  LabStatStrip,
} from "@/shared/components/lab-page";
import {
  growthTeam,
  type TeamMember,
} from "../../data/growth-data";

type TeamRole = TeamMember["role"];

export function TeamPage() {
  const { confirm } = useConfirmationDialog();
  const [members, setMembers] = React.useState<TeamMember[]>(growthTeam);
  const [selected, setSelected] = React.useState<TeamMember | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<TeamRole>("Member");
  const [selectedRole, setSelectedRole] = React.useState<TeamRole>("Member");
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    if (searchParams.get("invite") !== "1") return;
    setInviteOpen(true);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const active = members.filter((member) => member.status === "Active").length;
  const invited = members.filter((member) => member.status === "Invited").length;
  const admins = members.filter((member) => member.role !== "Member").length;

  function inviteMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !email.trim()) return;
    const member: TeamMember = {
      id: `team_${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      role,
      status: "Invited",
      lastActive: "—",
    };
    setMembers((current) => [...current, member]);
    setInviteOpen(false);
    setName("");
    setEmail("");
    setRole("Member");
    toast.success("Invitation sent.");
  }

  async function removeMember(member: TeamMember) {
    const confirmed = await confirm({
      title: `Remove ${member.name}?`,
      description: "They will lose access to this demo workspace.",
      confirmLabel: "Remove",
      variant: "destructive",
    });
    if (!confirmed) return;
    setMembers((current) => current.filter((item) => item.id !== member.id));
    setSelected(null);
    toast.success("Team member removed.");
  }

  function changeRole(member: TeamMember, nextRole: TeamRole) {
    setMembers((current) =>
      current.map((item) => (item.id === member.id ? { ...item, role: nextRole } : item)),
    );
    setSelected((current) => (current ? { ...current, role: nextRole } : current));
    toast.success("Role updated.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Team"
        description={`${members.length} people with access to this workspace.`}
        actions={
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="size-4" />
            Invite member
          </Button>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Members", value: members.length },
            { label: "Active", value: active, hint: "Signed in recently" },
            { label: "Invited", value: invited, hint: "Pending acceptance" },
            { label: "Admins", value: admins, hint: "Owner and admins" },
          ]}
        />
        }
      >
      <LabTableSurface footer={`${members.length} ${members.length === 1 ? "member" : "members"}`}>
        <div className="lab-data-table-wrap">
          <table className="lab-data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last active</th>
                <th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr
                  key={member.id}
                  className="is-clickable"
                  onClick={() => {
                    setSelected(member);
                    setSelectedRole(member.role);
                  }}
                >
                  <td>
                    <span className="lab-cell-title">{member.name}</span>
                    <div className="lab-secondary">{member.email}</div>
                  </td>
                  <td>{member.role}</td>
                  <td>
                    <LabPill tone={member.status === "Active" ? "success" : "warning"}>
                      {member.status}
                    </LabPill>
                  </td>
                  <td className="text-xs text-muted-foreground">{member.lastActive}</td>
                  <td className="lab-cell-actions text-muted-foreground">→</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LabTableSurface>
      </LabPage>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite member</DialogTitle>
            <DialogDescription>Send an invitation to join this workspace.</DialogDescription>
          </DialogHeader>
          <form onSubmit={inviteMember} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="invite-name">Name</Label>
              <Input
                id="invite-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nomsa Khumalo"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nomsa@example.co.za"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={(value) => setRole(value as TeamRole)}>
                <SelectTrigger className="w-full" aria-label="Invite role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Admin">Admin</SelectItem>
                  <SelectItem value="Member">Member</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || !email.trim()}>
                <Plus className="size-4" />
                Send invite
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Team member"}
        description={selected?.email}
        footer={
          selected && selected.role !== "Owner" ? (
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => void removeMember(selected)}
              >
                <Trash2 className="size-4" />
                Remove
              </Button>
              <Button onClick={() => changeRole(selected, selectedRole)}>Save role</Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              <LabPill tone={selected.status === "Active" ? "success" : "warning"}>
                {selected.status}
              </LabPill>
              <span className="text-xs text-muted-foreground">Last active {selected.lastActive}</span>
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select
                value={selectedRole}
                onValueChange={(value) => setSelectedRole(value as TeamRole)}
                disabled={selected.role === "Owner"}
              >
                <SelectTrigger className="w-full" aria-label="Member role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Owner">Owner</SelectItem>
                  <SelectItem value="Admin">Admin</SelectItem>
                  <SelectItem value="Member">Member</SelectItem>
                </SelectContent>
              </Select>
              {selected.role === "Owner" ? (
                <p className="text-[11px] text-muted-foreground">
                  The workspace owner cannot be changed here.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
