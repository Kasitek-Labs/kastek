import * as React from "react";
import { Plus, Trash2, UserPlus, Users } from "@/shared/icons";
import { useNavigate, useSearchParams } from "react-router";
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
import { Progress } from "@kasitek-labs/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabStatStrip,
  LabTableSurface,
} from "@/shared/components/lab-page";
import type { ProductId } from "@/shared/data/types";
import { isValidEmail, normalizeEmail } from "@/shared/simulation/auth";
import { effectiveInvitationStatus } from "@/shared/simulation/actions";
import type { Eligibility } from "@/shared/simulation/types";
import { hasBillingCadence } from "@/shared/simulation/pricing";
import { useDemoStore } from "@/shared/store/demo-store";

type InviteDraft = { name: string; email: string; role: "admin" | "member" };

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  billing: "Billing",
  member: "Member",
  reviewer: "Reviewer",
};

function draftKey(workspaceId: string, userId: string) {
  return `kasitek:sim-draft:invite:${workspaceId}:${userId}`;
}

function loadInviteDraft(key: string): InviteDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InviteDraft> | null;
    if (!parsed || typeof parsed.email !== "string") return null;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      email: parsed.email,
      role: parsed.role === "admin" ? "admin" : "member",
    };
  } catch {
    return null;
  }
}

function saveInviteDraft(key: string, draft: InviteDraft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft stays in the open dialog if storage is unavailable.
  }
}

function clearInviteDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

export function TeamPage({ product = "growth" }: { product?: ProductId }) {
  const store = useDemoStore();
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = React.useState("");
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null);
  const [selectedRole, setSelectedRole] = React.useState<string>("member");
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteDraft, setInviteDraft] = React.useState<InviteDraft>({
    name: "",
    email: "",
    role: "member",
  });
  const [inviteError, setInviteError] = React.useState("");
  const [inviteNotice, setInviteNotice] = React.useState("");
  const [limit, setLimit] = React.useState<Eligibility | null>(null);
  const [conversionOpen, setConversionOpen] = React.useState(false);
  const [orgName, setOrgName] = React.useState("");
  const [conversionError, setConversionError] = React.useState("");
  const [requested, setRequested] = React.useState(false);

  const workspace = store.activeOrg;
  const account = store.account;
  const members = store.activeMembers;
  const invitations = store.activeInvitations;
  const pendingInvitations = invitations.filter(
    (invitation) => effectiveInvitationStatus(invitation, store.now) === "pending",
  );
  const expiredInvitations = invitations.filter(
    (invitation) => effectiveInvitationStatus(invitation, store.now) === "expired",
  );
  const canManage = store.activePermissions.manageTeam;
  const plan = store.activePlan;
  const usage = store.activeUsage;
  const settingsHref =
    product === "growth" ? "/growth/workspace/settings" : "/agency/settings";
  const teamHref = product === "growth" ? "/growth/workspace/team" : "/agency/members";
  const inviteStorageKey =
    account ? draftKey(workspace.id, account.id) : null;
  const pendingTransfer = store.sim.ownershipTransfers.find(
    (transfer) =>
      transfer.workspaceId === workspace.id &&
      transfer.status === "pending" &&
      transfer.expiresAt > store.now,
  );

  React.useEffect(() => {
    if (searchParams.get("invite") !== "1") return;
    const key = inviteStorageKey;
    const draft = key ? loadInviteDraft(key) : null;
    if (draft) setInviteDraft(draft);
    setInviteOpen(true);
    setInviteError("");
    setInviteNotice("");
    const params = new URLSearchParams(searchParams);
    params.delete("invite");
    setSearchParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, inviteStorageKey]);

  React.useEffect(() => {
    if (!inviteStorageKey || !inviteOpen) return;
    saveInviteDraft(inviteStorageKey, inviteDraft);
  }, [inviteDraft, inviteOpen, inviteStorageKey]);

  const filteredMembers = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return members;
    return members.filter(({ account: member }) =>
      [member.name, member.email].join(" ").toLowerCase().includes(needle),
    );
  }, [members, query]);

  const selected = selectedUserId
    ? members.find(({ account: member }) => member.id === selectedUserId)
    : undefined;
  const selectedMembership = selected?.membership;

  const activeCount = members.length;
  const adminCount = members.filter(
    ({ membership }) => membership.role === "owner" || membership.role === "admin",
  ).length;

  function openInvite() {
    setInviteError("");
    setInviteNotice("");
    setLimit(null);
    setRequested(false);
    const draft = inviteStorageKey ? loadInviteDraft(inviteStorageKey) : null;
    setInviteDraft(draft ?? { name: "", email: "", role: "member" });
    setInviteOpen(true);
  }

  function closeInvite() {
    setInviteOpen(false);
    setInviteError("");
    setInviteNotice("");
    setLimit(null);
    setRequested(false);
    if (inviteStorageKey) clearInviteDraft(inviteStorageKey);
  }

  function submitInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError("");
    setInviteNotice("");
    setLimit(null);
    const email = normalizeEmail(inviteDraft.email);
    if (!inviteDraft.name.trim()) {
      setInviteError("Enter the person's name.");
      return;
    }
    if (!isValidEmail(email)) {
      setInviteError("Enter a valid email address.");
      return;
    }
    if (workspace.kind === "personal") {
      setOrgName(`${account?.name ?? workspace.name} organization`);
      setConversionError("");
      setConversionOpen(true);
      return;
    }
    const result = store.inviteMember(workspace.id, {
      email,
      role: inviteDraft.role,
    });
    if (result.error === "conversion_required") {
      setOrgName(`${account?.name ?? workspace.name} organization`);
      setConversionError("");
      setConversionOpen(true);
      return;
    }
    if (
      result.error === "limit_reached" ||
      result.error === "unavailable" ||
      result.error === "payment_attention"
    ) {
      setLimit(result.eligibility ?? null);
      if (!result.eligibility) {
        setInviteError("Invite could not be created.");
      }
      return;
    }
    if (result.error === "duplicate_invite") {
      setInviteError("An invitation is already pending for that email.");
      return;
    }
    if (result.error === "already_member") {
      setInviteError("That person is already a member of this workspace.");
      return;
    }
    if (result.error === "self_invite") {
      setInviteError("You can't invite yourself.");
      return;
    }
    if (result.error === "permission") {
      setInviteError("Only workspace owners and admins can invite members.");
      return;
    }
    if (result.error) {
      setInviteError("Could not send the invitation. Try again.");
      return;
    }
    toast.success("Invitation sent.");
    if (inviteStorageKey) clearInviteDraft(inviteStorageKey);
    setInviteOpen(false);
    setInviteDraft({ name: "", email: "", role: "member" });
    setLimit(null);
    setInviteError("");
    setInviteNotice("");
  }

  function convertWorkspace() {
    if (!orgName.trim()) {
      setConversionError("Enter an organization name.");
      return;
    }
    const result = store.convertWorkspace(workspace.id, orgName.trim());
    if (result.error) {
      setConversionError("Could not convert the workspace. Your personal workspace is unchanged.");
      return;
    }
    setConversionOpen(false);
    setInviteNotice("Workspace converted. Send the invitation when you're ready.");
    toast.success(`${orgName.trim()} is now an organization.`);
  }

  function limitTargetPlan() {
    if (!limit || limit.status !== "limit_reached" || !limit.nextPlanId) return undefined;
    return store.planFor(limit.nextPlanId, workspace.product);
  }

  function upgradeFromLimit() {
    const target = limitTargetPlan();
    if (!target) {
      navigate(product === "growth" ? "/growth/upgrade" : "/agency/upgrade");
      return;
    }
    const cadence =
      limit && "nextCadence" in limit && limit.nextCadence
        ? limit.nextCadence
        : target.monthly > 0
          ? "monthly"
          : null;
    if (!hasBillingCadence(target)) {
      navigate(product === "growth" ? "/growth/upgrade" : "/agency/upgrade");
      return;
    }
    navigate(
      `/${product}/checkout?plan=${encodeURIComponent(target.id)}&cadence=${encodeURIComponent(cadence ?? "monthly")}&returnTo=${encodeURIComponent(`${teamHref}?invite=1`)}`,
    );
  }

  function requestUpgradeFromLimit() {
    const target = limitTargetPlan();
    if (!target) return;
    const cadence =
      limit && "nextCadence" in limit && limit.nextCadence
        ? limit.nextCadence
        : target.monthly > 0
          ? "monthly"
          : "monthly";
    const result = store.createUpgradeRequest(
      workspace.id,
      target.id,
      cadence,
      "Team member limit reached",
    );
    if (result.error === "duplicate_request" || result.request) {
      setRequested(true);
      toast.info("Upgrade already requested.");
      return;
    }
    if (result.error) {
      toast.error("Could not send the upgrade request.");
      return;
    }
    setRequested(true);
    toast.success("Upgrade requested.");
  }

  async function removeSelected() {
    if (!selected) return;
    const isSelf = selected.account.id === account?.id;
    const ok = await confirm({
      title: isSelf ? "Leave workspace?" : `Remove ${selected.account.name}?`,
      description: isSelf
        ? "You will lose access to this workspace."
        : "They will lose access to this workspace.",
      confirmLabel: isSelf ? "Leave" : "Remove",
      variant: "destructive",
    });
    if (!ok) return;
    const result = store.removeMember(workspace.id, selected.account.id);
    if (result.error === "transfer_ownership") {
      toast.error("Transfer ownership before leaving the workspace.");
      return;
    }
    if (result.error) {
      toast.error("Could not remove the member.");
      return;
    }
    toast.success(isSelf ? "You left the workspace." : "Team member removed.");
    setSelectedUserId(null);
    if (isSelf) {
      navigate(`/${product}`, { replace: true });
    }
  }

  function saveRole() {
    if (!selectedMembership || !selected) return;
    if (selectedRole === selectedMembership.role) {
      toast.info("Role is unchanged.");
      return;
    }
    const result = store.changeMemberRole(workspace.id, selected.account.id, selectedRole as typeof selectedMembership.role);
    if (result.error === "permission") {
      toast.error("You can't change that role.");
      return;
    }
    if (result.error) {
      toast.error("Could not update the role.");
      return;
    }
    toast.success("Role updated.");
  }

  async function requestTransfer() {
    if (!selected) return;
    const ok = await confirm({
      title: `Transfer ownership to ${selected.account.name}?`,
      description: "They must accept before ownership changes. You will become an admin.",
      confirmLabel: "Request transfer",
    });
    if (!ok) return;
    const result = store.requestOwnershipTransfer(workspace.id, selected.account.id);
    if (result.error === "organization_only") {
      toast.error("Personal workspaces can't transfer ownership.");
      return;
    }
    if (result.error) {
      toast.error("Could not request the transfer.");
      return;
    }
    toast.success("Ownership transfer requested.");
  }

  async function respondTransfer(accept: boolean) {
    if (!pendingTransfer) return;
    const result = store.respondOwnershipTransfer(pendingTransfer.id, accept);
    if (result.error) {
      toast.error(result.error === "expired" ? "The transfer expired." : "Could not update transfer.");
      return;
    }
    toast.success(accept ? "Ownership transferred." : "Transfer declined.");
  }

  async function cancelTransfer() {
    if (!pendingTransfer) return;
    const result = store.cancelOwnershipTransfer(pendingTransfer.id);
    if (result.error) {
      toast.error("Could not cancel the transfer.");
      return;
    }
    toast.success("Transfer cancelled.");
  }

  async function revokeInvitation(invitationId: string) {
    const ok = await confirm({
      title: "Revoke invitation?",
      description: "The invitation link will stop working.",
      confirmLabel: "Revoke",
      variant: "destructive",
    });
    if (!ok) return;
    const result = store.revokeInvitation(invitationId);
    if (result.error) {
      toast.error("Could not revoke the invitation.");
      return;
    }
    toast.success("Invitation revoked.");
  }

  function resendInvitation(invitationId: string) {
    const result = store.resendInvitation(invitationId);
    if (result.error === "already_accepted") {
      toast.info("That invitation was already accepted.");
      return;
    }
    if (result.error) {
      toast.error("Could not resend the invitation.");
      return;
    }
    toast.success("Invitation resent.");
  }

  const limitPlan = limitTargetPlan();
  const nextCadence =
    limit && "nextCadence" in limit && limit.nextCadence
      ? limit.nextCadence
      : limitPlan?.monthly
        ? "monthly"
        : null;

  return (
    <LabPageLayout>
      <LabPage
        title="Team"
        description={`${members.length} ${members.length === 1 ? "person" : "people"} with access to this workspace.`}
        backHref={settingsHref}
        backLabel="Settings"
        actions={
          <Button onClick={openInvite} disabled={!canManage && workspace.kind !== "personal"}>
            <UserPlus className="size-4" />
            Invite member
          </Button>
        }
        summary={
          <LabStatStrip
            items={[
              { label: "Members", value: members.length },
              { label: "Active", value: activeCount, hint: "Current workspace members" },
              { label: "Invited", value: pendingInvitations.length, hint: "Pending acceptance" },
              { label: "Admins", value: adminCount, hint: "Owner and admins" },
            ]}
          />
        }
        toolbar={
          <div className="lab-toolbar">
            <LabSearch
              value={query}
              onChange={setQuery}
              placeholder="Search members…"
              ariaLabel="Search members"
            />
            <span className="ml-auto text-[11px] text-muted-foreground">
              {usage.seats.value} / {usage.seats.limit ?? "—"} seats on {plan?.name ?? "current plan"}
            </span>
          </div>
        }
      >
        {workspace.kind === "personal" && store.activePermissions.manageTeam ? (
          <section className="lab-section mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-sm font-medium">Personal workspace</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Convert this workspace to an organization before inviting teammates.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOrgName(`${account?.name ?? workspace.name} organization`);
                setConversionError("");
                setConversionOpen(true);
              }}
            >
              Convert to organization
            </Button>
          </section>
        ) : null}

        {pendingTransfer ? (
          <div className="lab-section mb-4 flex flex-wrap items-center justify-between gap-3 p-4" role="status">
            <div className="text-sm">
              <p className="font-medium">Ownership transfer pending</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {store.accountById(pendingTransfer.fromUserId)?.name ?? "Owner"} →{" "}
                {store.accountById(pendingTransfer.toUserId)?.name ?? "Member"} · expires{" "}
                {new Intl.DateTimeFormat("en-ZA", {
                  day: "numeric",
                  month: "short",
                  timeZone: "Africa/Johannesburg",
                }).format(new Date(pendingTransfer.expiresAt))}
              </p>
            </div>
            {pendingTransfer.toUserId === account?.id ? (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void respondTransfer(false)}>
                  Decline
                </Button>
                <Button size="sm" onClick={() => void respondTransfer(true)}>
                  Accept ownership
                </Button>
              </div>
            ) : pendingTransfer.fromUserId === account?.id ? (
              <Button size="sm" variant="outline" onClick={() => void cancelTransfer()}>
                Cancel transfer
              </Button>
            ) : null}
          </div>
        ) : null}

        <LabTableSurface
          footer={`${filteredMembers.length} ${filteredMembers.length === 1 ? "member" : "members"}`}
        >
          {filteredMembers.length ? (
            <div className="lab-data-table-wrap">
              <Table className="lab-data-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last active</TableHead>
                    <TableHead aria-label="Open" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMembers.map(({ account: member, membership }) => (
                    <TableRow
                      key={member.id}
                      className="is-clickable"
                      onClick={() => {
                        setSelectedUserId(member.id);
                        setSelectedRole(membership.role);
                      }}
                    >
                      <TableCell>
                        <span className="lab-cell-title">
                          {member.name}
                          {member.id === account?.id ? " (you)" : ""}
                        </span>
                        <div className="lab-secondary">{member.email}</div>
                      </TableCell>
                      <TableCell>{ROLE_LABELS[membership.role] ?? membership.role}</TableCell>
                      <TableCell>
                        <LabPill tone={member.emailVerified ? "success" : "warning"}>
                          {member.emailVerified ? "Active" : "Unverified"}
                        </LabPill>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {member.lastActiveAt
                          ? new Intl.DateTimeFormat("en-ZA", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                              timeZone: "Africa/Johannesburg",
                            }).format(new Date(member.lastActiveAt))
                          : "—"}
                      </TableCell>
                      <TableCell className="lab-cell-actions text-muted-foreground">→</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="lab-empty-state">
              <Users className="size-8 text-muted-foreground" />
              <h2>No matching members</h2>
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                }}
              >
                Clear search
              </Button>
            </div>
          )}
        </LabTableSurface>

        {pendingInvitations.length + expiredInvitations.length > 0 ? (
          <section className="lab-section mt-4 p-4">
            <h2 className="mb-1 text-sm font-semibold">Pending invitations</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              {pendingInvitations.length} pending · {expiredInvitations.length} expired
            </p>
            <div className="divide-y">
              {[...pendingInvitations, ...expiredInvitations].map((invitation) => {
                const status = effectiveInvitationStatus(invitation, store.now);
                return (
                  <div
                    key={invitation.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{invitation.email}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {ROLE_LABELS[invitation.role] ?? invitation.role}
                        {invitation.clientId
                          ? ` · ${store.sim.clients.find((client) => client.id === invitation.clientId)?.name ?? invitation.clientId}`
                          : ""}{" "}
                        · {status === "expired" ? "Expired" : "Invited by " + invitation.invitedByName}
                      </span>
                    </div>
                    {canManage ? (
                      <div className="flex items-center gap-2">
                        <LabPill tone={status === "expired" ? "warning" : "info"}>
                          {status === "expired" ? "Expired" : "Pending"}
                        </LabPill>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => resendInvitation(invitation.id)}
                        >
                          Resend
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void revokeInvitation(invitation.id)}
                        >
                          Revoke
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </LabPage>

      <Dialog
        open={inviteOpen}
        onOpenChange={(open) => {
          if (!open) closeInvite();
          else setInviteOpen(true);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite member</DialogTitle>
            <DialogDescription>Send an invitation to join this workspace.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitInvite} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="invite-name">Name</Label>
              <Input
                id="invite-name"
                value={inviteDraft.name}
                placeholder="Nomsa Khumalo"
                autoFocus
                onChange={(event) => {
                  setInviteDraft((current) => ({ ...current, name: event.target.value }));
                  setInviteError("");
                  setInviteNotice("");
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                type="email"
                value={inviteDraft.email}
                placeholder="nomsa@example.co.za"
                onChange={(event) => {
                  setInviteDraft((current) => ({ ...current, email: event.target.value }));
                  setInviteError("");
                  setInviteNotice("");
                  setLimit(null);
                  setRequested(false);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select
                value={inviteDraft.role}
                onValueChange={(value) => {
                  if (value === "admin" || value === "member") {
                    setInviteDraft((current) => ({ ...current, role: value }));
                  }
                }}
              >
                <SelectTrigger className="w-full" aria-label="Invite role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="member">Member</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {inviteError ? (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                {inviteError}
              </p>
            ) : null}
            {inviteNotice ? (
              <p className="rounded-md border border-border bg-secondary/30 p-3 text-sm" role="status">
                {inviteNotice}
              </p>
            ) : null}
            {limit && limit.status === "limit_reached" ? (
              <div className="space-y-3 rounded-lg border border-border bg-card p-4" role="alert">
                <div>
                  <p className="text-sm font-semibold">Team member limit reached</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {limit.current} of {limit.limit} seats used on {plan?.name ?? "the current plan"}.
                    Your invite draft is saved.
                  </p>
                </div>
                <div className="space-y-1">
                  <Progress
                    value={limit.limit > 0 ? Math.min(100, (limit.current / limit.limit) * 100) : 0}
                    className="h-1.5"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>{limit.current} used</span>
                    <span>{limit.limit} allowance</span>
                  </div>
                </div>
                {limitPlan ? (
                  <div className="rounded-md border border-border bg-secondary/30 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{limitPlan.name}</span>
                      <span>
                        {limitPlan.monthly > 0
                          ? `R${(limitPlan.monthly / 100).toLocaleString("en-US")} / month`
                          : "Free"}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Includes {limitPlan.seats} team seats
                      {nextCadence === "annual" && limitPlan.annual > 0
                        ? ` · annual R${(limitPlan.annual / 100).toLocaleString("en-US")}`
                        : ""}
                      .
                    </p>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {limitPlan && limit.nextAction === "upgrade" ? (
                    <Button type="button" size="sm" onClick={upgradeFromLimit}>
                      Upgrade to {limitPlan.name}
                    </Button>
                  ) : null}
                  {limitPlan && limit.nextAction === "request_upgrade" ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={requestUpgradeFromLimit}
                      disabled={requested}
                    >
                      {requested ? "Upgrade requested" : "Request upgrade"}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(product === "growth" ? "/growth/upgrade" : "/agency/upgrade")}
                  >
                    Compare plans
                  </Button>
                </div>
                {limit.nextAction === "manage" ? (
                  <p className="text-xs text-muted-foreground">
                    Remove a member or manage the current plan to free a seat.
                  </p>
                ) : null}
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeInvite}>
                Cancel
              </Button>
              <Button type="submit" disabled={!inviteDraft.name.trim() || !inviteDraft.email.trim()}>
                <Plus className="size-4" />
                Send invite
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={conversionOpen} onOpenChange={setConversionOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Convert to organization?</DialogTitle>
            <DialogDescription>
              Update this personal workspace in place. Its ID, contacts, campaigns, conversations,
              subscription and invoices stay the same.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-secondary/30 p-3 text-xs">
              <p className="font-medium text-foreground">{account?.name}</p>
              <p className="mt-0.5 text-muted-foreground">{account?.email}</p>
              <p className="mt-2 text-muted-foreground">
                Plan: {plan?.name ?? "Starter"} · {usage.seats.limit ?? "—"} seats. Converting does
                not charge or send an invitation.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="conversion-org-name">Organization name</Label>
              <Input
                id="conversion-org-name"
                value={orgName}
                onChange={(event) => {
                  setOrgName(event.target.value);
                  setConversionError("");
                }}
              />
            </div>
            {conversionError ? (
              <p className="text-sm text-destructive" role="alert">
                {conversionError}
              </p>
            ) : null}
            <DialogFooter className="flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setConversionOpen(false);
                  navigate(`/${product}/onboarding?new=1`);
                }}
              >
                Create separate org
              </Button>
              <Button type="button" variant="outline" onClick={() => setConversionOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={convertWorkspace}>
                Convert workspace
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedUserId(null);
        }}
        title={selected?.account.name ?? "Team member"}
        description={selected?.account.email}
        footer={
          selected ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {selected.account.id !== account?.id && canManage ? (
                <Button
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => void removeSelected()}
                >
                  <Trash2 className="size-4" />
                  Remove
                </Button>
              ) : selected.account.id === account?.id &&
                selectedMembership?.role !== "owner" ? (
                <Button variant="ghost" className="text-destructive" onClick={() => void removeSelected()}>
                  Leave workspace
                </Button>
              ) : (
                <span />
              )}
              {canManage &&
              selected.account.id !== account?.id &&
              selectedMembership?.role !== "owner" ? (
                <Button onClick={saveRole}>Save role</Button>
              ) : null}
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <LabPill
                tone={selected.account.emailVerified ? "success" : "warning"}
              >
                {selected.account.emailVerified ? "Active" : "Unverified"}
              </LabPill>
              <span className="text-xs text-muted-foreground">
                Joined{" "}
                {new Intl.DateTimeFormat("en-ZA", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Africa/Johannesburg",
                }).format(new Date(selected.membership.joinedAt ?? store.now))}
              </span>
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              {canManage &&
              selectedMembership &&
              selectedMembership.role !== "owner" &&
              selected.account.id !== account?.id ? (
                <Select value={selectedRole} onValueChange={setSelectedRole}>
                  <SelectTrigger className="w-full" aria-label="Member role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="billing">Billing</SelectItem>
                    <SelectItem value="member">Member</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm">
                  {ROLE_LABELS[selectedMembership?.role ?? "member"] ?? selectedMembership?.role}
                </p>
              )}
              {selectedMembership?.role === "owner" ? (
                <p className="text-[11px] text-muted-foreground">
                  The workspace owner cannot be changed here.
                </p>
              ) : null}
              {selected.account.id === account?.id && selectedMembership?.role !== "owner" ? (
                <p className="text-[11px] text-muted-foreground">
                  You can't change your own role here.
                </p>
              ) : null}
            </div>
            {canManage &&
            workspace.kind === "organization" &&
            store.activePermissions.cancelSubscription &&
            selectedMembership?.role !== "owner" &&
            selected.account.id !== account?.id ? (
              <div className="border-t pt-4">
                <Button variant="outline" size="sm" onClick={() => void requestTransfer()}>
                  Transfer ownership
                </Button>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Applies only to organizations. The recipient must accept before control changes.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
