import * as React from "react";
import {
  CreditCardIcon,
  DownloadIcon,
  PlusIcon,
  SearchXIcon,
  UsersIcon,
} from "../shell/icons.js";

import { Button } from "../button.js";
import { useConfirmationDialog } from "../confirmation-provider.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog.js";
import { Input } from "../input.js";
import { Label } from "../label.js";
import { DetailSheet, EmptyState, Page, PageLayout, Pill, TableSurface } from "../page.js";
import { Progress } from "../progress.js";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select.js";
import { Switch } from "../switch.js";
import { cn } from "../utils.js";
import { AppearanceSettings, type AppearanceSettingsProps } from "./appearance-settings.js";

/**
 * Shared Settings + Team screens (Plan 03 C6).
 * One settings workspace (workspace / profile / appearance /
 * notifications / billing / usage sections) and one team screen for
 * Lab/Demo and production. Built-in section forms cover the common
 * shapes; deep per-environment panels (prod billing flow, profile
 * security, push notifications, org logo upload) plug in through
 * section slots so production authority/enforcement stays in adapters.
 */

export type SettingsSectionDef = { id: string; label: string };

export type SettingsNotificationItem = {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  icon?: React.ReactNode;
};

export type SettingsBillingData = {
  planName: string;
  planDetail: string;
  usage: { label: string; value: number; max: number }[];
  invoices?: { date: string; amount: string; status: string }[];
};

export type SettingsScreenProps = {
  sections: SettingsSectionDef[];
  activeSection: string;
  onSectionChange: (id: string) => void;
  onNavigateItem?: (href: string) => void;
  /** Built-in workspace form (Lab shape). Slot `workspace` overrides. */
  workspace?: {
    name: string;
    timezones?: string[];
    currencies?: string[];
    onSave?: (values: { name: string; timezone: string; currency: string }) => void | Promise<void>;
  };
  /** Built-in profile form (Lab shape). Slot `profile` overrides. */
  profile?: {
    name: string;
    email: string;
    initials?: string;
    onSave?: (values: { name: string; email: string }) => void | Promise<void>;
  };
  /** Built-in appearance section (shared AppearanceSettings). Slot `appearance` overrides. */
  appearance?: AppearanceSettingsProps;
  /** Built-in notifications toggles. Slot `notifications` overrides. */
  notifications?: {
    items: SettingsNotificationItem[];
    onToggle: (id: string, checked: boolean) => void;
    onSave?: () => void;
  };
  /** Built-in billing display. Slot `billing` overrides. */
  billing?: SettingsBillingData & {
    onManagePlan?: () => void;
    onExportInvoices?: () => void;
  };
  /** Per-section content overriding the built-ins (deep prod panels). */
  slots?: Partial<Record<string, React.ReactNode>>;
  /** Extra content under the workspace form (team/plan blocks). */
  workspaceExtra?: React.ReactNode;
  /** Extra content under the profile form. */
  profileExtra?: React.ReactNode;
};

const DEFAULT_TIMEZONES = ["Africa/Johannesburg", "Europe/London", "America/New_York"];
const DEFAULT_CURRENCIES = ["ZAR", "USD", "EUR"];

export function SettingsScreen({
  sections,
  activeSection,
  onSectionChange,
  onNavigateItem,
  workspace,
  profile,
  appearance,
  notifications,
  billing,
  slots,
  workspaceExtra,
  profileExtra,
}: SettingsScreenProps) {
  const [workspaceName, setWorkspaceName] = React.useState(workspace?.name ?? "");
  const [timezone, setTimezone] = React.useState(workspace?.timezones?.[0] ?? DEFAULT_TIMEZONES[0]!);
  const [currency, setCurrency] = React.useState(workspace?.currencies?.[0] ?? DEFAULT_CURRENCIES[0]!);
  const [profileName, setProfileName] = React.useState(profile?.name ?? "");
  const [profileEmail, setProfileEmail] = React.useState(profile?.email ?? "");

  React.useEffect(() => {
    setWorkspaceName(workspace?.name ?? "");
  }, [workspace?.name]);
  React.useEffect(() => {
    setProfileName(profile?.name ?? "");
    setProfileEmail(profile?.email ?? "");
  }, [profile?.name, profile?.email]);

  const initials =
    profile?.initials ??
    (profileName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") ||
      "KT");

  function renderSection(id: string): React.ReactNode {
    if (slots?.[id]) return slots[id];
    if (id === "workspace" && workspace) {
      return (
        <div className="space-y-5">
          <div className="space-y-5">
            <div className="grid gap-2">
              <Label htmlFor="workspace-name">Workspace name</Label>
              <Input id="workspace-name" value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>Timezone</Label>
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger className="w-full" aria-label="Timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(workspace.timezones ?? DEFAULT_TIMEZONES).map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Currency</Label>
                <Select value={currency} onValueChange={setCurrency}>
                  <SelectTrigger className="w-full" aria-label="Currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(workspace.currencies ?? DEFAULT_CURRENCIES).map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {workspace.onSave ? (
              <Button
                onClick={() => {
                  if (!workspaceName.trim()) return;
                  void workspace.onSave?.({ name: workspaceName.trim(), timezone, currency });
                }}
              >
                Save workspace
              </Button>
            ) : null}
          </div>
          {workspaceExtra}
        </div>
      );
    }
    if (id === "profile" && profile) {
      return (
        <div className="space-y-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{profile.name}</p>
              <p className="truncate text-xs text-muted-foreground">{profile.email}</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Name</Label>
            <Input id="profile-name" value={profileName} onChange={(event) => setProfileName(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-email">Email</Label>
            <Input id="profile-email" type="email" value={profileEmail} onChange={(event) => setProfileEmail(event.target.value)} />
          </div>
          {profile.onSave ? (
            <Button
              onClick={() => {
                if (!profileName.trim() || !profileEmail.trim()) return;
                void profile.onSave?.({ name: profileName.trim(), email: profileEmail.trim() });
              }}
            >
              Save profile
            </Button>
          ) : null}
          {profileExtra}
        </div>
      );
    }
    if (id === "appearance" && appearance) {
      return <AppearanceSettings {...appearance} />;
    }
    if (id === "notifications" && notifications) {
      return (
        <div className="space-y-5">
          <div className="divide-y">
            {notifications.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-4 py-3 first:pt-0">
                <div className="flex min-w-0 items-center gap-3">
                  {item.icon}
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                  </div>
                </div>
                <Switch checked={item.checked} onCheckedChange={(checked) => notifications.onToggle(item.id, checked === true)} aria-label={item.label} />
              </div>
            ))}
          </div>
          {notifications.onSave ? (
            <div className="border-t pt-5">
              <Button onClick={notifications.onSave}>Save notifications</Button>
            </div>
          ) : null}
        </div>
      );
    }
    if (id === "billing" && billing) {
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
            <div className="flex items-center gap-3">
              <CreditCardIcon className="size-5 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">{billing.planName}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{billing.planDetail}</p>
              </div>
            </div>
            {billing.onManagePlan ? (
              <Button variant="outline" size="sm" onClick={billing.onManagePlan}>
                Manage plan
              </Button>
            ) : null}
          </div>
          <div className="space-y-4">
            <p className="text-xs font-medium text-muted-foreground">Usage this month</p>
            {billing.usage.map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{row.label}</span>
                  <span className="tabular-nums">
                    {row.value.toLocaleString("en-US")} / {row.max.toLocaleString("en-US")}
                  </span>
                </div>
                <Progress value={row.max > 0 ? (row.value / row.max) * 100 : 0} className="h-1.5" />
              </div>
            ))}
          </div>
          {billing.invoices?.length ? (
            <div className="overflow-hidden">
              <div className="flex items-center justify-between border-b py-3">
                <p className="text-sm font-medium">Invoices</p>
                {billing.onExportInvoices ? (
                  <Button variant="ghost" size="sm" onClick={billing.onExportInvoices}>
                    <DownloadIcon className="size-4" /> Export
                  </Button>
                ) : null}
              </div>
              {billing.invoices.map((invoice) => (
                <div key={`${invoice.date}-${invoice.amount}`} className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-xs last:border-0">
                  <span className="text-muted-foreground">{invoice.date}</span>
                  <span className="tabular-nums">{invoice.amount}</span>
                  <Pill tone={invoice.status.toLowerCase() === "paid" ? "success" : "neutral"}>{invoice.status}</Pill>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      );
    }
    return (
      <EmptyState icon={SearchXIcon} title="Section unavailable" description="This section has no content in this environment." />
    );
  }

  return (
    <PageLayout>
      <Page
        title="Settings"
        description="Workspace, profile, appearance, notifications and billing."
        onNavigateItem={onNavigateItem}
        toolbar={
          <nav className="lab-tabs" aria-label="Settings sections">
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                className={cn("lab-tab", activeSection === section.id && "is-active")}
                aria-current={activeSection === section.id ? "page" : undefined}
                aria-pressed={activeSection === section.id}
                onClick={() => onSectionChange(section.id)}
              >
                {section.label}
              </button>
            ))}
          </nav>
        }
      >
        {renderSection(activeSection)}
      </Page>
    </PageLayout>
  );
}

export type TeamMemberItem = {
  id: string;
  name: string;
  email: string;
  role: string;
  status?: string;
  detail?: string;
};

export type TeamInvitationItem = {
  id: string;
  email: string;
  role: string;
  detail?: string;
};

export type TeamScreenProps = {
  members: TeamMemberItem[];
  invitations?: TeamInvitationItem[];
  roles: string[];
  currentUserId?: string;
  canManage?: boolean;
  showNameField?: boolean;
  onInvite?: (values: { name?: string; email: string; role: string }) => void | Promise<void>;
  onRoleChange?: (member: TeamMemberItem, role: string) => void | Promise<void>;
  onRemove?: (member: TeamMemberItem) => void | Promise<void>;
  onRevokeInvite?: (invitation: TeamInvitationItem) => void | Promise<void>;
  onNavigateItem?: (href: string) => void;
  backHref?: string;
  extraSections?: React.ReactNode;
};

export function TeamScreen({
  members,
  invitations = [],
  roles,
  currentUserId,
  canManage = true,
  showNameField = false,
  onInvite,
  onRoleChange,
  onRemove,
  onRevokeInvite,
  onNavigateItem,
  backHref,
  extraSections,
}: TeamScreenProps) {
  const { confirm } = useConfirmationDialog();
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteName, setInviteName] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState(roles[0] ?? "");
  const [selected, setSelected] = React.useState<TeamMemberItem | null>(null);
  const [selectedRole, setSelectedRole] = React.useState("");

  React.useEffect(() => {
    if (selected) setSelectedRole(selected.role);
  }, [selected]);

  async function submitInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inviteEmail.trim()) return;
    await onInvite?.({ name: inviteName.trim() || undefined, email: inviteEmail.trim(), role: inviteRole });
    setInviteOpen(false);
    setInviteName("");
    setInviteEmail("");
  }

  async function removeSelected() {
    if (!selected) return;
    const ok = await confirm({
      title: `Remove ${selected.name}?`,
      description: "They will lose access to this workspace.",
      confirmLabel: "Remove",
      variant: "destructive",
    });
    if (!ok) return;
    await onRemove?.(selected);
    setSelected(null);
  }

  return (
    <PageLayout>
      <Page
        title="Team"
        description="People in this workspace, their roles and pending invitations."
        backHref={backHref}
        backLabel="Settings"
        onNavigateItem={onNavigateItem}
        actions={
          canManage && onInvite ? (
            <Button
              onClick={() => {
                setInviteRole(roles[0] ?? "");
                setInviteOpen(true);
              }}
            >
              <PlusIcon className="size-4" />
              Invite member
            </Button>
          ) : undefined
        }
      >
        <TableSurface footer={`${members.length} ${members.length === 1 ? "member" : "members"}`}>
          {members.length ? (
            <div className="lab-data-table-wrap">
              <table className="lab-data-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.id} className="is-clickable" onClick={() => setSelected(member)}>
                      <td>
                        <span className="lab-cell-title">{member.name}</span>
                        <div className="lab-secondary">{member.email}</div>
                      </td>
                      <td>{member.role}</td>
                      <td>
                        {member.status ? (
                          <Pill tone={member.status.toLowerCase() === "invited" ? "warning" : "success"}>
                            {member.status}
                          </Pill>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="lab-cell-actions text-muted-foreground">→</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={UsersIcon}
              title="No team members yet"
              description="Invite people to collaborate in this workspace."
            />
          )}
        </TableSurface>

        {invitations.length ? (
          <section className="lab-section mt-4 p-4">
            <h2 className="mb-3 text-sm font-semibold">Pending invitations</h2>
            <div className="divide-y">
              {invitations.map((invitation) => (
                <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <span className="font-medium">{invitation.email}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {invitation.role}
                      {invitation.detail ? ` · ${invitation.detail}` : ""}
                    </span>
                  </div>
                  {canManage && onRevokeInvite ? (
                    <Button variant="outline" size="sm" onClick={() => void onRevokeInvite(invitation)}>
                      Revoke
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {extraSections}
      </Page>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite member</DialogTitle>
            <DialogDescription>They will receive an invitation email.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitInvite} className="space-y-4">
            {showNameField ? (
              <div className="space-y-1.5">
                <Label htmlFor="invite-name">Name</Label>
                <Input id="invite-name" value={inviteName} onChange={(event) => setInviteName(event.target.value)} />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger className="w-full" aria-label="Invite role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Send invite</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Member"}
        description={selected?.email}
        footer={
          selected && canManage && onRemove && selected.id !== currentUserId ? (
            <div className="flex justify-end">
              <Button variant="destructive" onClick={() => void removeSelected()}>
                Remove member
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Role</p>
                {canManage && onRoleChange && selected.id !== currentUserId ? (
                  <Select
                    value={selectedRole}
                    onValueChange={(role) => {
                      setSelectedRole(role);
                      void onRoleChange(selected, role);
                    }}
                  >
                    <SelectTrigger className="mt-1 w-full" aria-label="Member role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role} value={role}>
                          {role}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="mt-1 text-sm">{selected.role}</p>
                )}
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Status</p>
                <p className="mt-1 text-sm">{selected.status ?? "Active"}</p>
              </div>
            </div>
            {selected.detail ? (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.04em] text-muted-foreground">Details</p>
                <p className="mt-1 text-sm text-muted-foreground">{selected.detail}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </DetailSheet>
    </PageLayout>
  );
}
