import { useLocation } from "react-router-dom";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from "@kasitek-labs/ui/dialog";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@kasitek-labs/ui/select";
import { Switch } from "@kasitek-labs/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, } from "@kasitek-labs/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { SettingsTabs } from "@/features/SettingsTabs";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { OAuthAppsPanel } from "./OAuthAppsPanel";
export type SettingsTab = "account" | "team" | "governance" | "system" | "oauth-apps";
const settingsTabs: Array<{
    id: SettingsTab;
    label: string;
}> = [
    { id: "account", label: "Account & security" },
    { id: "team", label: "Team" },
    { id: "governance", label: "Governance" },
    { id: "system", label: "System" },
    { id: "oauth-apps", label: "OAuth apps" },
];
export function SettingsScreen({ tab }: {
    tab: SettingsTab;
}) {
    const { navigate, runtimeMode, isAdmin, permissions } = useAgentsUi();
    const serverId = useLocation().pathname.split("/")[3];
    const canManageOAuthApps = runtimeMode === "live" && (isAdmin || permissions.manageProviders);
    const visibleTabs = runtimeMode === "live" && !isAdmin
        ? settingsTabs.filter((item) => item.id === "account" || (item.id === "oauth-apps" && permissions.manageProviders))
        : runtimeMode === "fixture"
            ? settingsTabs.filter((item) => item.id !== "oauth-apps")
            : settingsTabs;
    const activeTab = visibleTabs.some((item) => item.id === tab) ? tab : "account";
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Server settings</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <SettingsTabs serverId={serverId}/>
      <Tabs value={activeTab} onValueChange={(value) => navigate(`/settings/${value}`)}>
        <TabsList aria-label="Settings sections">
          {visibleTabs.map((item) => (<TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>))}
        </TabsList>
      </Tabs>
      <div className="flex flex-col gap-4" style={{ minWidth: 0 }}>
        {activeTab === "account" && <AccountPanel />}
        {activeTab === "team" && <TeamPanel />}
        {activeTab === "governance" && <GovernancePanel />}
        {activeTab === "system" && <SystemPanel />}
        {activeTab === "oauth-apps" && canManageOAuthApps ? <OAuthAppsPanel /> : null}
      </div>
    </>);
}
type PasswordState = {
    kind: "idle";
} | {
    kind: "saving";
} | {
    kind: "error";
    message: string;
} | {
    kind: "success";
    message: string;
};
interface SessionFixture {
    id: string;
    label: string;
    detail: string;
    current: boolean;
}
function validatePasswordChange(input: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
}): string | null {
    if (!input.currentPassword || !input.newPassword || !input.confirmPassword) {
        return "Enter your current password and the new password twice.";
    }
    if (input.newPassword.length < 10) {
        return "New password must be at least 10 characters.";
    }
    if (input.newPassword === input.currentPassword) {
        return "Choose a new password that differs from the current password.";
    }
    if (input.newPassword !== input.confirmPassword) {
        return "New passwords do not match.";
    }
    return null;
}
function AccountPanel() {
    const { role, pushToast, runtimeMode, session, permissions, changePassword, refresh, } = useAgentsUi();
    const [previewSessionMode, setPreviewSessionMode] = useState<"password" | "api-key">("password");
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [formKey, setFormKey] = useState(0);
    const [passwordState, setPasswordState] = useState<PasswordState>({ kind: "idle" });
    const [sessions, setSessions] = useState<SessionFixture[]>([
        { id: "session_current", label: "Chrome on Linux", detail: "This device · signed in now", current: true },
        { id: "session_tablet", label: "Safari on iPad", detail: "Last active yesterday", current: false },
    ]);
    const sessionMode = runtimeMode === "fixture" ? previewSessionMode : session?.hasPasswordAccount ? "password" : "api-key";
    const displayName = runtimeMode === "fixture"
        ? "Mina Patel"
        : session?.displayName?.trim() || session?.email?.split("@")[0] || session?.principalId || "Workspace member";
    const displayEmail = runtimeMode === "fixture" ? "mina@kasitek.example" : session?.email ?? session?.principalId ?? "";
    const roleLabel = runtimeMode === "fixture"
        ? role === "owner"
            ? "Owner"
            : "Member"
        : session?.role === "admin"
            ? "Owner / admin"
            : permissions.author
                ? "Builder"
                : "Member";
    const submitPassword = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const validation = validatePasswordChange({ currentPassword, newPassword, confirmPassword });
        if (validation) {
            setPasswordState({ kind: "error", message: validation });
            return;
        }
        setPasswordState({ kind: "saving" });
        if (runtimeMode === "fixture") {
            window.setTimeout(() => {
                const otherSessions = sessions.filter((sessionItem) => !sessionItem.current).length;
                const revocation = otherSessions === 0
                    ? "No other sessions were open; 1 login key was signed out."
                    : `${otherSessions} other session${otherSessions === 1 ? "" : "s"} and 1 login key were signed out.`;
                setPasswordState({ kind: "success", message: `Password changed. ${revocation}` });
                setCurrentPassword("");
                setNewPassword("");
                setConfirmPassword("");
                setFormKey((current) => current + 1);
                setSessions((current) => current.filter((sessionItem) => sessionItem.current));
                pushToast("Password changed. Other sessions were signed out.");
            }, 650);
            return;
        }
        void changePassword({ currentPassword, newPassword })
            .then((result) => {
            const parts: string[] = [];
            parts.push(result.revokedSessions === 0
                ? "No other sessions were open"
                : `${result.revokedSessions} other session${result.revokedSessions === 1 ? "" : "s"} signed out`);
            parts.push(result.revokedLoginKeys === 0
                ? "no login keys revoked"
                : `${result.revokedLoginKeys} login key${result.revokedLoginKeys === 1 ? "" : "s"} signed out`);
            setPasswordState({ kind: "success", message: `Password changed. ${parts.join("; ")}.` });
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setFormKey((current) => current + 1);
            setSessions((current) => current.filter((sessionItem) => sessionItem.current));
            pushToast("Password changed. Other sessions were signed out.");
        })
            .catch((error) => {
            const message = error && typeof error === "object" && "status" in error && (error as {
                status?: number;
            }).status === 401
                ? "Your session expired. Sign in again to change your password."
                : errorMessage(error);
            setPasswordState({ kind: "error", message });
            if (message.includes("expired"))
                void refresh();
        });
    };
    return (<>
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ alignItems: "flex-start" }}>
          <div className="flex items-center gap-2" style={{ alignItems: "flex-start", gap: 12 }}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted text-xs font-semibold" style={{ width: 38, height: 38, fontSize: 14 }} aria-hidden="true">
              {displayName.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <div className="text-base font-semibold leading-tight">{displayName}</div>
              <div className="text-xs text-muted-foreground">
                {displayEmail}
                {session?.tenantId && runtimeMode === "live" ? ` · tenant ${session.tenantId}` : " · KasiTek Labs"}
              </div>
            </div>
          </div>
          <StatusPill status={isAdminLike(role, runtimeMode, session) ? "accent" : "neutral"} tone={isAdminLike(role, runtimeMode, session) ? "accent" : "neutral"} label={roleLabel}/>
        </div>
        {runtimeMode === "fixture" ? (<div className="flex flex-wrap items-center gap-2" style={{ marginTop: 16 }}>
            <span className="text-sm font-medium">Preview session</span>
            <Tabs value={previewSessionMode} onValueChange={(value) => setPreviewSessionMode(value as "password" | "api-key")}>
              <TabsList aria-label="Preview session type">
                <TabsTrigger value="password">Password session</TabsTrigger>
                <TabsTrigger value="api-key">API-key-only session</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>) : session ? (<div className="flex flex-wrap items-center gap-2" style={{ marginTop: 14 }}>
            <span className="text-xs text-muted-foreground">Session expires {new Date(session.expiresAt).toLocaleString()}.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>
              Refresh account
            </Button>
          </div>) : null}
      </Card>

      {sessionMode === "password" ? (<Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Change password</h2>
            </div>
            <Icon name="KeyRound" size={18}/>
          </div>

          {passwordState.kind === "error" ? (<Notice tone="error" style={{ marginBottom: 14 }}><div>{passwordState.message}</div></Notice>) : null}
          {passwordState.kind === "success" ? (<Notice tone="success" style={{ marginBottom: 14 }}><div>
                <strong>Password updated.</strong> {passwordState.message.replace(/^Password changed\.\s*/, "")}
              </div></Notice>) : null}

          <form onSubmit={submitPassword} noValidate style={{ maxWidth: 480 }}>
            <PasswordField key={`${formKey}-current`} id="account-current-password" label="Current password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password" placeholder="Enter your current password"/>
            <PasswordField key={`${formKey}-new`} id="account-new-password" label="New password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" placeholder="At least 10 characters" hint="At least 10 characters."/>
            <PasswordField key={`${formKey}-confirm`} id="account-confirm-password" label="Confirm new password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Enter the new password again"/>
            <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 4 }}>
              <Button type="submit" disabled={passwordState.kind === "saving"}>
                {passwordState.kind === "saving" ? "Changing password…" : "Change password"}
              </Button>
            </div>
          </form>
        </Card>) : null}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold leading-tight">Active sessions</h2>
          </div>
          <Icon name="ShieldCheck" size={18}/>
        </div>
        {runtimeMode === "live" && session ? (<div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 p-3" style={{ flexWrap: "wrap" }}>
            <div>
              <div className="flex flex-wrap items-center gap-2" style={{ gap: 7 }}>
                <span className="text-sm font-medium">{session.displayName ?? session.email ?? "Current session"}</span>
                <StatusPill status={"success"} tone={"success"} label={<>Current session</>}/>
              </div>
              <div className="text-xs text-muted-foreground">
                {session.email ?? session.principalId} · expires {new Date(session.expiresAt).toLocaleString()}
              </div>
            </div>
            <span className="text-muted-foreground/80" style={{ fontSize: 12 }}>Active now</span>
          </div>) : (<div className="flex flex-col gap-4" style={{ gap: 8 }}>
            {sessions.map((sessionItem) => (<div key={sessionItem.id} className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 p-3" style={{ flexWrap: "wrap" }}>
                <div>
                  <div className="flex flex-wrap items-center gap-2" style={{ gap: 7 }}>
                    <span className="text-sm font-medium">{sessionItem.label}</span>
                    {sessionItem.current ? <StatusPill status={"success"} tone={"success"} label={<>Current session</>}/> : null}
                  </div>
                  <div className="text-xs text-muted-foreground">{sessionItem.detail}</div>
                </div>
                {sessionItem.current ? (<span className="text-muted-foreground/80" style={{ fontSize: 12 }}>Active now</span>) : (<Button type="button" size="sm" variant="outline" onClick={() => {
                        setSessions((current) => current.filter((item) => item.id !== sessionItem.id));
                        pushToast("Session revoked.");
                    }}>
                    Sign out
                  </Button>)}
              </div>))}
            {sessions.length === 1 ? (<p className="text-xs text-muted-foreground">Only this device is signed in.</p>) : null}
          </div>)}
      </Card>
    </>);
}
function isAdminLike(role: "owner" | "member", runtimeMode: "fixture" | "live", session: {
    role: "admin" | "user";
} | null) {
    return runtimeMode === "fixture" ? role === "owner" : session?.role === "admin";
}
interface TeamRow {
    id: string;
    name: string;
    email: string;
    role: string;
    lastActive: string;
    invited?: boolean;
}
function TeamPanel() {
    const { members, role, pushToast, runtimeMode, isAdmin } = useAgentsUi();
    const [rows, setRows] = useState<TeamRow[]>(() => members.map((member) => ({
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        lastActive: member.lastActive,
    })));
    const [liveInvites, setLiveInvites] = useState<TeamRow[]>([]);
    const [inviteLink, setInviteLink] = useState<string | null>(null);
    const [inviteEmailSent, setInviteEmailSent] = useState(false);
    const [inviteBusy, setInviteBusy] = useState(false);
    const [inviteError, setInviteError] = useState("");
    const [inviteOpen, setInviteOpen] = useState(false);
    const [email, setEmail] = useState("");
    const [inviteRole, setInviteRole] = useState("Builder");
    const [emailError, setEmailError] = useState("");
    const canManage = runtimeMode === "fixture" ? role !== "member" : isAdmin;
    const displayedRows: TeamRow[] = runtimeMode === "fixture"
        ? rows
        : [
            ...members.map((member) => ({
                id: member.id,
                name: member.name,
                email: member.email,
                role: member.role,
                lastActive: member.lastActive,
            })),
            ...liveInvites,
        ];
    const submitInvite = async () => {
        if (inviteBusy)
            return;
        const trimmed = email.trim().toLowerCase();
        setInviteError("");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
            setEmailError("Enter a valid email address.");
            return;
        }
        if (displayedRows.some((row) => row.email.toLowerCase() === trimmed)) {
            setEmailError("That email is already a member or has a pending invitation.");
            return;
        }
        if (runtimeMode === "fixture") {
            setRows((current) => [
                ...current,
                {
                    id: `invite_${Date.now()}`,
                    name: trimmed.split("@")[0] ?? "Invited teammate",
                    email: trimmed,
                    role: inviteRole,
                    lastActive: "Invitation pending",
                    invited: true,
                },
            ]);
            setInviteOpen(false);
            setEmail("");
            setInviteRole("Builder");
            setEmailError("");
            pushToast(`Invitation sent to ${trimmed} as ${inviteRole}.`);
            return;
        }
        setInviteBusy(true);
        try {
            const payload = await apiV1<{
                inviteUrl?: string;
                email?: string;
                role?: string;
                emailSent?: boolean;
            }>("POST", "/v1/users/invitations", { email: trimmed, role: inviteRole === "Admin" ? "admin" : "user" });
            const emailSent = Boolean(payload.emailSent);
            setInviteLink(payload.inviteUrl ?? null);
            setInviteEmailSent(emailSent);
            setLiveInvites((current) => [
                ...current,
                {
                    id: `invite_${Date.now()}`,
                    name: trimmed.split("@")[0] ?? "Invited teammate",
                    email: trimmed,
                    role: inviteRole,
                    lastActive: "Invitation pending",
                    invited: true,
                },
            ]);
            setInviteOpen(false);
            setEmail("");
            setInviteRole("Builder");
            pushToast(emailSent
                ? `Invitation email sent to ${trimmed}.`
                : `Invitation created for ${trimmed}. Copy the invite link and share it securely.`);
        }
        catch (error) {
            setInviteError(errorMessage(error));
        }
        finally {
            setInviteBusy(false);
        }
    };
    return (<>
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ alignItems: "flex-start", marginBottom: 14 }}>
          <div>
            <h2 className="text-base font-semibold leading-tight">Team</h2>
          </div>
          <Button type="button" disabled={!canManage} title={!canManage ? "Only owners and admins can invite teammates" : undefined} onClick={() => {
            setEmail("");
            setInviteRole("Builder");
            setEmailError("");
            setInviteError("");
            setInviteOpen(true);
        }}>
            <Icon name="UserPlus" size={15}/> Invite member
          </Button>
        </div>

        {inviteLink ? (<div className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-accent/40 p-4" style={{ marginBottom: 14 }} role="status">
            <div>
              <strong>{inviteEmailSent ? "Invitation email sent" : "Invitation link created"}</strong>
              <div className="text-xs text-muted-foreground">{inviteEmailSent ? "Sent by email." : "Share this link."}</div>
            </div>
            <CopyField value={inviteLink} label="invite link" copyLabel="Copy link" onCopy={() => pushToast("Invite link copied.")}/>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setInviteLink(null)}>
                {inviteEmailSent ? "Dismiss" : "I've shared this link"}
              </Button>
            </div>
          </div>) : null}

        <div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="hidden md:table-cell">Last active</TableHead>
                <TableHead className="hidden md:table-cell">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayedRows.length === 0 ? (<TableRow>
                  <TableCell colSpan={4}>
                    <span className="text-muted-foreground" style={{ fontSize: 12.5 }}>No team members found.</span>
                  </TableCell>
                </TableRow>) : null}
              {displayedRows.map((row) => (<TableRow key={row.id}>
                  <TableCell>
                    <div className="text-sm font-medium">{row.name}</div>
                    <div className="text-xs text-muted-foreground">{row.email}</div>
                  </TableCell>
                  <TableCell>
                    <StatusPill status={row.role === "Owner" ? "accent" : row.role === "Admin" ? "info" : "neutral"} tone={row.role === "Owner" ? "accent" : row.role === "Admin" ? "info" : "neutral"} label={row.role}/>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{row.lastActive}</TableCell>
                  <TableCell className="hidden md:table-cell">
                    {row.invited ? (<StatusPill status={"warning"} tone={"warning"} label={<>Invited · pending</>}/>) : (<StatusPill status={"success"} tone={"success"} label={<>Active</>}/>)}
                  </TableCell>
                </TableRow>))}
            </TableBody>
          </Table>
        </div>

      </Card>

      {runtimeMode === "live" && isAdmin ? <IdentityProvidersCard /> : null}

      <Dialog open={inviteOpen} onOpenChange={next => {
            if (!next) {
                (() => setInviteOpen(false))();
            }
        }}><DialogContent><DialogHeader><DialogTitle>{"Invite a teammate"}</DialogTitle><DialogDescription>{"Access starts after they sign in."}</DialogDescription></DialogHeader>
        {inviteError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{inviteError}</div></Notice>) : null}
        <Field label="Email" error={emailError}>
          <Input aria-label="Email" type="email" value={email} onChange={(event) => {
            setEmail(event.target.value);
            if (emailError)
                setEmailError("");
        }} placeholder="teammate@kasitek.example" autoFocus/>
        </Field>
        <Field label="Role">
          <Select value={inviteRole} onValueChange={setInviteRole}>
            <SelectTrigger id="invite-role" aria-label="Role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Builder">Builder · create and edit agents</SelectItem>
              <SelectItem value="Operator">Operator · run and inspect agents</SelectItem>
              <SelectItem value="Admin">Admin · manage workspace resources</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)} disabled={inviteBusy}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void submitInvite()} disabled={inviteBusy}>
              {inviteBusy ? "Sending…" : "Send invitation"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>
    </>);
}
function GovernancePanel() {
    const { role, pushToast, navigate, runtimeMode, isAdmin } = useAgentsUi();
    const [policies, setPolicies] = useState({
        requireApproval: true,
        redactToolArguments: true,
        restrictReplay: true,
        allowMemberUsage: false,
    });
    const [livePolicy, setLivePolicy] = useState<{
        requireEvidence: boolean;
        maxAgeSeconds: number | null;
    } | null>(null);
    const [maxAgeInput, setMaxAgeInput] = useState("");
    const [policyError, setPolicyError] = useState<string | null>(null);
    const [policyBusy, setPolicyBusy] = useState(false);
    const [auditEntries, setAuditEntries] = useState<Array<Record<string, unknown>>>([]);
    const [auditError, setAuditError] = useState<string | null>(null);
    const [principals, setPrincipals] = useState<Array<Record<string, unknown>>>([]);
    const [principalsError, setPrincipalsError] = useState<string | null>(null);
    const canManage = runtimeMode === "fixture" ? role !== "member" : isAdmin;
    useEffect(() => {
        if (runtimeMode !== "live" || !canManage)
            return;
        let cancelled = false;
        void apiV1<{
            policy?: {
                requireEvidence?: boolean;
                maxAgeSeconds?: number | null;
            };
        }>("GET", "/v1/release-policies")
            .then((payload) => {
            if (cancelled)
                return;
            const policy = payload.policy ?? {};
            setLivePolicy({
                requireEvidence: Boolean(policy.requireEvidence),
                maxAgeSeconds: typeof policy.maxAgeSeconds === "number" ? policy.maxAgeSeconds : null,
            });
            setMaxAgeInput(typeof policy.maxAgeSeconds === "number" ? String(policy.maxAgeSeconds) : "");
            setPolicyError(null);
        })
            .catch((error) => {
            if (!cancelled)
                setPolicyError(errorMessage(error));
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode, canManage]);
    useEffect(() => {
        if (runtimeMode !== "live" || !canManage)
            return;
        let cancelled = false;
        void apiV1<{
            entries?: Array<Record<string, unknown>>;
        }>("GET", "/v1/audit?limit=25")
            .then((payload) => {
            if (cancelled)
                return;
            setAuditEntries(payload.entries ?? []);
            setAuditError(null);
        })
            .catch((error) => {
            if (!cancelled)
                setAuditError(errorMessage(error));
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode, canManage]);
    useEffect(() => {
        if (runtimeMode !== "live" || !canManage)
            return;
        let cancelled = false;
        void apiV1<{
            principals?: Array<Record<string, unknown>>;
        }>("GET", "/v1/principals")
            .then((payload) => {
            if (cancelled)
                return;
            setPrincipals(payload.principals ?? []);
            setPrincipalsError(null);
        })
            .catch((error) => {
            if (!cancelled)
                setPrincipalsError(errorMessage(error));
        });
        return () => {
            cancelled = true;
        };
    }, [runtimeMode, canManage]);
    const rows: Array<{
        key: keyof typeof policies;
        label: string;
        description: string;
    }> = [
        {
            key: "requireApproval",
            label: "Require approval for external writes",
            description: "External effects wait for a human decision.",
        },
        {
            key: "redactToolArguments",
            label: "Redact tool arguments in Activity",
            description: "Hide recipient addresses and raw payloads in traces.",
        },
        {
            key: "restrictReplay",
            label: "Restrict manual webhook replay to owners",
            description: "Only owners can replay webhooks.",
        },
        {
            key: "allowMemberUsage",
            label: "Allow members to view usage costs",
            description: "Members can view usage costs.",
        },
    ];
    const saveLivePolicy = async () => {
        if (!livePolicy || policyBusy)
            return;
        let maxAgeSeconds: number | null = null;
        if (maxAgeInput.trim()) {
            const parsed = Number(maxAgeInput.trim());
            if (!Number.isInteger(parsed) || parsed <= 0) {
                setPolicyError("Max evidence age must be a positive whole number of seconds.");
                return;
            }
            maxAgeSeconds = parsed;
        }
        setPolicyBusy(true);
        setPolicyError(null);
        try {
            await apiV1("PUT", "/v1/release-policies", {
                requireEvidence: livePolicy.requireEvidence,
                maxAgeSeconds,
            });
            setLivePolicy({ requireEvidence: livePolicy.requireEvidence, maxAgeSeconds });
            setMaxAgeInput(maxAgeSeconds ? String(maxAgeSeconds) : "");
            pushToast("Release policy saved.");
        }
        catch (error) {
            setPolicyError(errorMessage(error));
        }
        finally {
            setPolicyBusy(false);
        }
    };
    return (<>
      {runtimeMode === "live" ? (<Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Governance</h2>
            </div>
            <Icon name="ShieldCheck" size={18}/>
          </div>
          {policyError ? (<Notice tone="error" style={{ marginBottom: 14 }}><div>{policyError}</div></Notice>) : null}
          {!livePolicy ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>Loading release policy…</p>) : (<>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div>
                  <Label htmlFor="governance-require-evidence" className="text-sm font-medium">Require release evidence before deployment</Label>
                  <p className="text-xs text-muted-foreground">Blocks deploy and rollback without current evidence.</p>
                </div>
                <Switch id="governance-require-evidence" checked={livePolicy.requireEvidence} disabled={!canManage} aria-label="Require release evidence before deployment" onCheckedChange={(checked) => setLivePolicy({ ...livePolicy, requireEvidence: checked })}/>
              </div>
              <Field label="Maximum evidence age (seconds)" hint="Blank means no limit." className="max-w-sm">
                <Input id="release-max-age" aria-label="Maximum evidence age (seconds)" inputMode="numeric" value={maxAgeInput} disabled={!canManage} onChange={(event) => setMaxAgeInput(event.target.value)} placeholder="No limit" style={{ marginTop: 12 }}/>
              </Field>
              <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12 }}>
                <Button type="button" onClick={() => void saveLivePolicy()} disabled={!canManage || policyBusy}>
                  {policyBusy ? "Saving…" : "Save policy"}
                </Button>
              </div>
            </>)}
        </Card>) : (<Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Governance</h2>
            </div>
            <Icon name="ShieldCheck" size={18}/>
          </div>
          <div className="flex flex-col gap-2">
            {rows.map((row) => (<div key={row.key} className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div>
                  <Label htmlFor={`governance-${row.key}`} className="text-sm font-medium">{row.label}</Label>
                  <p className="text-xs text-muted-foreground">{row.description}</p>
                </div>
                <Switch id={`governance-${row.key}`} checked={policies[row.key]} disabled={!canManage} aria-label={row.label} onCheckedChange={(checked) => {
                    setPolicies((current) => ({ ...current, [row.key]: checked }));
                    pushToast(`${row.label} ${checked ? "enabled" : "disabled"}.`);
                }}/>
              </div>))}
          </div>
        </Card>)}

      {runtimeMode === "live" ? (<Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Principals and grants</h2>
            </div>
            <Icon name="ShieldCheck" size={18}/>
          </div>
          {principalsError ? (<Notice tone="warning" style={{ marginBottom: 12 }}><div>Principals could not be loaded: {principalsError}</div></Notice>) : principals.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No principals found.</p>) : (<div>
              <Table>
                <TableHeader><TableRow><TableHead>Principal</TableHead><TableHead>Role</TableHead><TableHead>Grants</TableHead><TableHead>ID</TableHead></TableRow></TableHeader>
                <TableBody>
                  {principals.map((principal) => (<TableRow key={String(principal.id)}>
                      <TableCell className="text-sm font-medium">{String(principal.name ?? principal.id ?? "Principal")}</TableCell>
                      <TableCell><StatusPill status={principal.role === "admin" ? "accent" : "neutral"} tone={principal.role === "admin" ? "accent" : "neutral"} label={String(principal.role ?? "user")}/></TableCell>
                      <TableCell>{Array.isArray(principal.grants) && principal.grants.length > 0 ? principal.grants.join(", ") : "Workspace default"}</TableCell>
                      <TableCell className="font-mono text-xs">{String(principal.id ?? "")}</TableCell>
                    </TableRow>))}
                </TableBody>
              </Table>
            </div>)}
        </Card>) : null}

      {runtimeMode === "live" ? (<Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Recent audit events</h2>
            </div>
            <Icon name="ShieldCheck" size={18}/>
          </div>
          {auditError ? (<Notice tone="warning" style={{ marginBottom: 12 }}><div>Audit log could not be loaded: {auditError}</div></Notice>) : auditEntries.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No audit events recorded yet.</p>) : (<div>
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>Actor</TableHead><TableHead>Time</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {auditEntries.slice(0, 15).map((entry, index) => (<TableRow key={String(entry.id ?? index)}>
                      <TableCell className="font-mono text-xs">{String(entry.action ?? "event")}</TableCell>
                      <TableCell>{String(entry.targetType ?? entry.target_type ?? "—")}</TableCell>
                      <TableCell>{String(entry.principalId ?? entry.principal_id ?? entry.actor ?? "—")}</TableCell>
                      <TableCell>{String(entry.createdAt ?? entry.created_at ?? "—")}</TableCell>
                    </TableRow>))}
                </TableBody>
              </Table>
            </div>)}
        </Card>) : null}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold leading-tight">Developer credentials</h2>
          </div>
          <Icon name="KeyRound" size={18}/>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => navigate("/developers/api-keys")}>
            API keys <Icon name="ChevronRight" size={14}/>
          </Button>
          <Button type="button" variant="ghost" onClick={() => navigate("/developers/webhooks")}>
            Webhooks
          </Button>
          <Button type="button" variant="ghost" onClick={() => navigate("/developers/documentation")}>
            Documentation
          </Button>
        </div>
      </Card>
    </>);
}
function SystemPanel() {
    const { role, navigate, fixtureMode, runtimeMode, isAdmin } = useAgentsUi();
    const [system, setSystem] = useState<Record<string, unknown> | null>(null);
    const [health, setHealth] = useState<Record<string, unknown> | null>(null);
    const [systemError, setSystemError] = useState<string | null>(null);
    const canView = runtimeMode === "fixture" ? role !== "member" : isAdmin;
    useEffect(() => {
        if (runtimeMode !== "live" || !canView)
            return;
        let cancelled = false;
        void Promise.allSettled([
            apiV1<Record<string, unknown>>("GET", "/v1/system"),
            apiV1<{
                health?: Record<string, unknown>;
            }>("GET", "/v1/operations/health"),
        ]).then(([systemResult, healthResult]) => {
            if (cancelled)
                return;
            if (systemResult.status === "fulfilled") {
                setSystem(systemResult.value);
                setSystemError(null);
            }
            else {
                setSystemError(errorMessage(systemResult.reason));
            }
            if (healthResult.status === "fulfilled") {
                setHealth(asHealthObject(healthResult.value));
            }
        });
        return () => {
            cancelled = true;
        };
    }, [canView, runtimeMode]);
    if (!canView)
        return null;
    return (<>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold leading-tight">Operations</h2>
          </div>
          <Icon name="Server" size={18}/>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => navigate("/operations")}>
            Open Operations <Icon name="ChevronRight" size={14}/>
          </Button>
          {runtimeMode === "fixture" ? (<Button type="button" variant="ghost" onClick={() => navigate("/activity/run_8492")}>
              Inspect fixture failed run
            </Button>) : (<Button type="button" variant="ghost" onClick={() => navigate("/activity")}>
              Open Activity
            </Button>)}
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold leading-tight">System diagnostics</h2>
          </div>
          <Icon name="Info" size={18}/>
        </div>
        {runtimeMode === "live" ? (<>
            {systemError ? (<Notice tone="warning" style={{ marginBottom: 12 }}><div>System information could not be loaded: {systemError}</div></Notice>) : null}
            <Disclosure summary={"Runtime and console diagnostics"} className="rounded-md border bg-muted/40 p-3">

              <DescriptionList className="mt-3">
                <DescriptionListItem term="Console">React console · live</DescriptionListItem>
                <DescriptionListItem term="Database">{String(system?.database ?? "—")}</DescriptionListItem>
                <DescriptionListItem term="Migrations applied">{String(system?.migrations ?? "—")}</DescriptionListItem>
                <DescriptionListItem term="Execution mode">{String(system?.executionMode ?? "—")}</DescriptionListItem>
                <DescriptionListItem term="Model provider">
                  {system?.provider ? String((system.provider as Record<string, unknown>).provider ?? "configured") : "Not configured"}
                </DescriptionListItem>
                <DescriptionListItem term="Queue depth">
                  {health ? `${String((health.queues as Record<string, unknown> | undefined)?.agentRuns ?? "—")}` : "—"}
                </DescriptionListItem>
                <DescriptionListItem term="Feature policy">Gated by policy and approvals</DescriptionListItem>
              </DescriptionList>
            </Disclosure>
          </>) : (<>
            <Disclosure summary={"Runtime and console diagnostics"} className="rounded-md border bg-muted/40 p-3">

              <DescriptionList className="mt-3">
                <DescriptionListItem term="Console">React prototype · fixture mode: {fixtureMode}</DescriptionListItem>
                <DescriptionListItem term="Distribution">Self-hosted · single Fastify process</DescriptionListItem>
                <DescriptionListItem term="Data source">Typed fixtures (no production calls)</DescriptionListItem>
                <DescriptionListItem term="Worker heartbeat">8s ago · fixture</DescriptionListItem>
                <DescriptionListItem term="Feature flags">Real business writes disabled</DescriptionListItem>
              </DescriptionList>
            </Disclosure>
          </>)}
      </Card>

    </>);
}
function asHealthObject(payload: {
    health?: Record<string, unknown>;
}): Record<string, unknown> | null {
    return payload && typeof payload.health === "object" ? payload.health : null;
}
interface IdentityProviderRow {
    id: string;
    name?: string;
    status?: string;
    protocol?: string;
    issuer?: string | null;
    tokenEndpoint?: string;
    userinfoEndpoint?: string;
    authorizationEndpoint?: string | null;
    jwksUri?: string | null;
    clientId?: string;
    scopes?: string[];
    groupClaim?: string;
    hasClientSecret?: boolean;
    revision?: number;
}
function IdentityProvidersCard() {
    const { isAdmin, pushToast } = useAgentsUi();
    const [providers, setProviders] = useState<IdentityProviderRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [featureError, setFeatureError] = useState<string | null>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [formError, setFormError] = useState("");
    const [manageProvider, setManageProvider] = useState<IdentityProviderRow | null>(null);
    const [mappings, setMappings] = useState<Array<Record<string, unknown>>>([]);
    const [revisions, setRevisions] = useState<Array<Record<string, unknown>>>([]);
    const [manageError, setManageError] = useState<string | null>(null);
    const [manageBusy, setManageBusy] = useState<string | null>(null);
    const [mappingGroup, setMappingGroup] = useState("");
    const [mappingRole, setMappingRole] = useState<"user" | "admin">("user");
    const [mappingGrants, setMappingGrants] = useState("");
    const [rollbackRevision, setRollbackRevision] = useState("");
    const [form, setForm] = useState({
        name: "",
        issuer: "",
        authorizationEndpoint: "",
        tokenEndpoint: "",
        userinfoEndpoint: "",
        jwksUri: "",
        clientId: "",
        clientSecret: "",
        scopes: "openid profile email",
        groupClaim: "groups",
    });
    const load = async () => {
        if (!isAdmin) {
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const payload = await apiV1<{
                providers?: IdentityProviderRow[];
            }>("GET", "/v1/enterprise/identity-providers");
            setProviders(payload.providers ?? []);
            setFeatureError(null);
        }
        catch (error) {
            setProviders([]);
            setFeatureError(errorMessage(error));
        }
        finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        void load();
    }, [isAdmin]);
    const createProvider = async () => {
        if (busy)
            return;
        const name = form.name.trim();
        const tokenEndpoint = form.tokenEndpoint.trim();
        const userinfoEndpoint = form.userinfoEndpoint.trim();
        const clientId = form.clientId.trim();
        if (!name || !tokenEndpoint || !userinfoEndpoint || !clientId) {
            setFormError("Name, token endpoint, userinfo endpoint and client ID are required.");
            return;
        }
        const scopes = form.scopes
            .split(",")
            .map((entry) => entry.trim())
            .filter(Boolean);
        setBusy("create");
        setFormError("");
        try {
            await apiV1("POST", "/v1/enterprise/identity-providers", {
                name,
                protocol: "oidc",
                ...(form.issuer.trim() ? { issuer: form.issuer.trim() } : {}),
                ...(form.authorizationEndpoint.trim() ? { authorizationEndpoint: form.authorizationEndpoint.trim() } : {}),
                tokenEndpoint,
                userinfoEndpoint,
                ...(form.jwksUri.trim() ? { jwksUri: form.jwksUri.trim() } : {}),
                clientId,
                ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}),
                ...(scopes.length > 0 ? { scopes } : {}),
                ...(form.groupClaim.trim() ? { groupClaim: form.groupClaim.trim() } : {}),
            });
            await load();
            setCreateOpen(false);
            setForm((current) => ({ ...current, name: "", clientSecret: "" }));
            pushToast(`Identity provider “${name}” created.`);
        }
        catch (error) {
            setFormError(errorMessage(error));
        }
        finally {
            setBusy(null);
        }
    };
    const toggleStatus = async (provider: IdentityProviderRow) => {
        if (busy)
            return;
        const nextStatus = provider.status === "disabled" ? "active" : "disabled";
        setBusy(provider.id);
        try {
            await apiV1("POST", `/v1/enterprise/identity-providers/${encodeURIComponent(provider.id)}/status`, {
                status: nextStatus,
            });
            await load();
            pushToast(nextStatus === "disabled"
                ? `“${provider.name ?? provider.id}” disabled. Existing federated sessions and keys are revoked.`
                : `“${provider.name ?? provider.id}” enabled.`);
        }
        catch (error) {
            pushToast(errorMessage(error), "danger");
        }
        finally {
            setBusy(null);
        }
    };
    const loadProviderManage = async (provider: IdentityProviderRow) => {
        setManageProvider(provider);
        setManageError(null);
        setMappingGroup("");
        setMappingRole("user");
        setMappingGrants("");
        setRollbackRevision("");
        try {
            const [mappingPayload, revisionPayload] = await Promise.all([
                apiV1<{
                    mappings?: Array<Record<string, unknown>>;
                }>("GET", `/v1/enterprise/identity-providers/${encodeURIComponent(provider.id)}/group-mappings`),
                apiV1<{
                    revisions?: Array<Record<string, unknown>>;
                }>("GET", `/v1/enterprise/identity-providers/${encodeURIComponent(provider.id)}/revisions`),
            ]);
            setMappings(mappingPayload.mappings ?? []);
            setRevisions(revisionPayload.revisions ?? []);
        }
        catch (error) {
            setManageError(errorMessage(error));
        }
    };
    const createMapping = async () => {
        if (!manageProvider || manageBusy)
            return;
        const groupValue = mappingGroup.trim();
        if (!groupValue) {
            setManageError("Enter the exact IdP group value to map.");
            return;
        }
        const grants = mappingGrants
            .split(",")
            .map((entry) => entry.trim())
            .filter(Boolean);
        setManageBusy("mapping");
        setManageError(null);
        try {
            await apiV1("POST", `/v1/enterprise/identity-providers/${encodeURIComponent(manageProvider.id)}/group-mappings`, {
                groupValue,
                role: mappingRole,
                grants,
            });
            const payload = await apiV1<{
                mappings?: Array<Record<string, unknown>>;
            }>("GET", `/v1/enterprise/identity-providers/${encodeURIComponent(manageProvider.id)}/group-mappings`);
            setMappings(payload.mappings ?? []);
            setMappingGroup("");
            setMappingGrants("");
            pushToast(`Group “${groupValue}” mapped to ${mappingRole}.`);
        }
        catch (error) {
            setManageError(errorMessage(error));
        }
        finally {
            setManageBusy(null);
        }
    };
    const rollbackProvider = async () => {
        if (!manageProvider || manageBusy)
            return;
        const revision = Number(rollbackRevision);
        if (!Number.isInteger(revision) || revision < 1) {
            setManageError("Enter a positive revision number to roll back to.");
            return;
        }
        setManageBusy("rollback");
        setManageError(null);
        try {
            await apiV1("POST", `/v1/enterprise/identity-providers/${encodeURIComponent(manageProvider.id)}/rollback`, {
                revision,
            });
            await load();
            const payload = await apiV1<{
                revisions?: Array<Record<string, unknown>>;
            }>("GET", `/v1/enterprise/identity-providers/${encodeURIComponent(manageProvider.id)}/revisions`);
            setRevisions(payload.revisions ?? []);
            setRollbackRevision("");
            pushToast(`Provider rolled back from revision ${revision}. Current client secret is preserved.`);
        }
        catch (error) {
            setManageError(errorMessage(error));
        }
        finally {
            setManageBusy(null);
        }
    };
    return (<Card className="p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold leading-tight">Single sign-on (OIDC)</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => void load()} disabled={loading || !isAdmin}>
            Refresh
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!isAdmin || Boolean(featureError)} title={featureError
            ? "Enterprise identity federation is disabled on this server (ENTERPRISE_IDENTITY_ENABLED)"
            : undefined} onClick={() => {
            setFormError("");
            setCreateOpen(true);
        }}>
            Add identity provider
          </Button>
        </div>
      </div>
      {loading ? (<Loading label="Loading identity providers…"/>) : featureError ? (<Notice tone="warning"><div>
            <strong>Enterprise identity federation is disabled.</strong> {featureError}
          </div></Notice>) : providers.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5 }}>No identity providers configured yet.</p>) : (<div>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Provider</TableHead><TableHead>Protocol</TableHead><TableHead>Status</TableHead><TableHead>Revision</TableHead><TableHead>Client secret</TableHead><TableHead aria-label="Actions"/></TableRow>
            </TableHeader>
            <TableBody>
              {providers.map((provider) => (<TableRow key={provider.id}>
                  <TableCell>
                    <div className="text-sm font-medium">{provider.name ?? provider.id}</div>
                    <div className="font-mono text-xs text-muted-foreground">{provider.id}</div>
                  </TableCell>
                  <TableCell>{provider.protocol ?? "oidc"}</TableCell>
                  <TableCell>
                    <StatusPill status={provider.status === "disabled" ? "neutral" : "success"} tone={provider.status === "disabled" ? "neutral" : "success"} label={provider.status ?? "active"}/>
                  </TableCell>
                  <TableCell>{provider.revision ?? "—"}</TableCell>
                  <TableCell>{provider.hasClientSecret ? "Stored (encrypted)" : "Not set"}</TableCell>
                  <TableCell style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void loadProviderManage(provider)}>
                      Manage
                    </Button>
                    <Button type="button" size="sm" variant={provider.status === "disabled" ? "outline" : "ghost"} disabled={busy === provider.id} onClick={() => void toggleStatus(provider)}>
                      {busy === provider.id ? "Working…" : provider.status === "disabled" ? "Enable" : "Disable"}
                    </Button>
                  </TableCell>
                </TableRow>))}
            </TableBody>
          </Table>
        </div>)}

      <Dialog open={manageProvider !== null} onOpenChange={next => {
            if (!next) {
                (() => {
                    if (manageBusy)
                        return;
                    setManageProvider(null);
                    setManageError(null);
                })();
            }
        }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{manageProvider ? `Identity provider · ${manageProvider.name ?? manageProvider.id}` : "Identity provider"}</DialogTitle><DialogDescription>{"Unmapped groups are denied."}</DialogDescription></DialogHeader>
        {manageError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{manageError}</div></Notice>) : null}
        <h3 className="text-base font-semibold leading-tight" style={{ marginBottom: 8 }}>Group mappings</h3>
        {mappings.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5, marginBottom: 10 }}>No group mappings yet. Unmapped identities are denied.</p>) : (<div style={{ marginBottom: 12 }}>
            <Table>
              <TableHeader><TableRow><TableHead>Group value</TableHead><TableHead>Role</TableHead><TableHead>Grants</TableHead><TableHead>Enabled</TableHead></TableRow></TableHeader>
              <TableBody>
                {mappings.map((mapping) => (<TableRow key={String(mapping.id)}>
                    <TableCell className="font-mono text-xs">{String(mapping.groupValue ?? mapping.group_value ?? "")}</TableCell>
                    <TableCell>{String(mapping.role ?? "user")}</TableCell>
                    <TableCell>{Array.isArray(mapping.grants) && mapping.grants.length > 0 ? mapping.grants.join(", ") : "—"}</TableCell>
                    <TableCell>{mapping.enabled === false ? "No" : "Yes"}</TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>)}
        <div className="grid gap-3 sm:grid-cols-2" style={{ marginBottom: 14 }}>
          <Field label="IdP group value">
            <Input aria-label="IdP group value" value={mappingGroup} onChange={(event) => setMappingGroup(event.target.value)} placeholder="e.g. engineering"/>
          </Field>
          <Field label="Workspace role">
            <Select value={mappingRole} onValueChange={(value) => setMappingRole(value as "user" | "admin")}>
              <SelectTrigger id="idp-mapping-role" aria-label="Workspace role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="user">user</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Grants (optional)" hint="Comma-separated, e.g. agents:author, agents:test">
            <Input aria-label="Grants (optional)" value={mappingGrants} onChange={(event) => setMappingGrants(event.target.value)} placeholder="agents:author, agents:test"/>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 16 }}>
          <Button type="button" onClick={() => void createMapping()} disabled={!isAdmin || Boolean(manageBusy)}>
            {manageBusy === "mapping" ? "Adding…" : "Add group mapping"}
          </Button>
        </div>
        <h3 className="text-base font-semibold leading-tight" style={{ marginBottom: 8 }}>Revisions</h3>
        {revisions.length === 0 ? (<p className="text-muted-foreground" style={{ fontSize: 12.5, marginBottom: 10 }}>No revision snapshots recorded yet.</p>) : (<div style={{ marginBottom: 12 }}>
            <Table>
              <TableHeader><TableRow><TableHead>Revision</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead>Created by</TableHead></TableRow></TableHeader>
              <TableBody>
                {revisions.map((revision) => (<TableRow key={String(revision.id ?? revision.revision)}>
                    <TableCell>r{String(revision.revision ?? "—")}</TableCell>
                    <TableCell>{String(revision.status ?? "active")}</TableCell>
                    <TableCell>{String(revision.createdAt ?? revision.created_at ?? "—")}</TableCell>
                    <TableCell className="font-mono text-xs">{String(revision.createdByPrincipalId ?? revision.created_by_principal_id ?? "—")}</TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>)}
        <div className="flex flex-wrap items-center gap-2">
          <Input style={{ maxWidth: 160 }} aria-label="Rollback revision" inputMode="numeric" value={rollbackRevision} onChange={(event) => setRollbackRevision(event.target.value)} placeholder="Revision number"/>
          <Button type="button" variant="outline" onClick={() => void rollbackProvider()} disabled={!isAdmin || Boolean(manageBusy)}>
            {manageBusy === "rollback" ? "Rolling back…" : "Roll back to revision"}
          </Button>
        </div>
      <DialogFooter>{<Button type="button" variant="outline" onClick={() => setManageProvider(null)} disabled={Boolean(manageBusy)}>Close</Button>}</DialogFooter></DialogContent></Dialog>

      <Dialog open={createOpen} onOpenChange={next => {
            if (!next) {
                (() => setCreateOpen(false))();
            }
        }}><DialogContent className="sm:max-w-3xl"><DialogHeader><DialogTitle>{"Add OIDC identity provider"}</DialogTitle><DialogDescription>{"Client secret is encrypted at rest."}</DialogDescription></DialogHeader>
        {formError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{formError}</div></Notice>) : null}
        <Field label="Provider name">
          <Input aria-label="Provider name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Corporate Okta" autoFocus/>
        </Field>
        <Field label="Issuer (optional)">
          <Input aria-label="Issuer (optional)" value={form.issuer} onChange={(event) => setForm({ ...form, issuer: event.target.value })} placeholder="https://idp.example.com"/>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Authorization endpoint (optional)">
            <Input aria-label="Authorization endpoint (optional)" value={form.authorizationEndpoint} onChange={(event) => setForm({ ...form, authorizationEndpoint: event.target.value })} placeholder="https://idp.example.com/authorize"/>
          </Field>
          <Field label="Token endpoint">
            <Input aria-label="Token endpoint" value={form.tokenEndpoint} onChange={(event) => setForm({ ...form, tokenEndpoint: event.target.value })} placeholder="https://idp.example.com/oauth/token"/>
          </Field>
          <Field label="Userinfo endpoint">
            <Input aria-label="Userinfo endpoint" value={form.userinfoEndpoint} onChange={(event) => setForm({ ...form, userinfoEndpoint: event.target.value })} placeholder="https://idp.example.com/userinfo"/>
          </Field>
          <Field label="JWKS URI (optional)">
            <Input aria-label="JWKS URI (optional)" value={form.jwksUri} onChange={(event) => setForm({ ...form, jwksUri: event.target.value })} placeholder="https://idp.example.com/.well-known/jwks.json"/>
          </Field>
          <Field label="Client ID">
            <Input aria-label="Client ID" value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value })} placeholder="kasitek-agents"/>
          </Field>
          <PasswordField id="oidc-client-secret" label="Client secret (optional)" value={form.clientSecret} onChange={(event) => setForm({ ...form, clientSecret: event.target.value })} autoComplete="new-password" placeholder="Paste the client secret"/>
          <Field label="Scopes (optional)" hint="Defaults to openid profile email.">
            <Input aria-label="Scopes (optional)" value={form.scopes} onChange={(event) => setForm({ ...form, scopes: event.target.value })} placeholder="openid profile email"/>
          </Field>
          <Field label="Group claim (optional)">
            <Input aria-label="Group claim (optional)" value={form.groupClaim} onChange={(event) => setForm({ ...form, groupClaim: event.target.value })} placeholder="groups"/>
          </Field>
        </div>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={busy === "create"}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void createProvider()} disabled={busy === "create"}>
              {busy === "create" ? "Creating…" : "Create provider"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>
    </Card>);
}
