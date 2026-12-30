import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard as CreditCardIcon,
  KeyRound,
  RefreshCw,
  Undo2,
} from "lucide-react";

import { AppearanceSettings } from "@kasitek-labs/ui/appearance-settings";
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
import { RadioGroup, RadioGroupItem } from "@kasitek-labs/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Switch } from "@kasitek-labs/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";

import type { ProductId } from "@/shared/data/types";
import { agencyApi, authApi, growthApiRoutes } from "@/shared/api";
import { useRealAuth } from "@/shared/auth/real-auth";
import { LabPill } from "@/shared/components/lab-page";
import { downloadLocalArtifact, formatSimDate } from "@/shared/lib/sim-format";
import { formatZar, formatZarExact, planPriceMinor, type Cadence } from "@/shared/simulation/pricing";
import { isValidEmail, normalizeEmail, passwordProblem } from "@/shared/simulation/auth";
import { availableTimeZones, resolveTimeZone } from "@/shared/lib/timezone";
import { usageDisplay } from "@/shared/simulation/eligibility";
import { useDemoStore } from "@/shared/store/demo-store";
import type { BillingProfile, PaymentMethod } from "@/shared/simulation/types";
import {
  BarChart3,
  Building2,
  Download,
  Megaphone,
  MessageSquare,
  Users,
} from "@/shared/icons";
import "./settings.css";

const sections = ["Workspace", "Profile", "Appearance", "Notifications", "Billing"].map(
  (label) => ({
    label,
    value: label.toLowerCase(),
  }),
);

const CURRENCIES = ["ZAR", "USD", "EUR"];

function StatusBanner({
  tone,
  children,
}: {
  tone: "warning" | "info" | "success" | "danger";
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    warning: "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200",
    info: "border-border bg-secondary/40 text-foreground",
    success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200",
    danger: "border-destructive/30 bg-destructive/10 text-destructive",
  };
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs ${styles[tone]}`} role="status">
      <span className="flex items-start gap-2">
        {tone === "warning" || tone === "danger" ? (
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{children}</span>
      </span>
    </div>
  );
}

export function SettingsPage({ product = "growth" }: { product?: ProductId }) {
  const store = useDemoStore();
  const realAuth = useRealAuth();
  const {
    activeOrg,
    account,
    activePlan,
    activeSubscription,
    activeUsage,
    activePermissions,
    activeRequests,
    sim,
    now,
  } = store;
  const isRealMode = realAuth.mode === "real";
  const isGrowth = product === "growth";
  const { confirm } = useConfirmationDialog();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("section");
  const visibleSections = React.useMemo(
    () => (isRealMode ? sections.filter((section) => section.value !== "notifications") : sections),
    [isRealMode],
  );
  const tab = visibleSections.find(({ value }) => value === tabParam)?.value ?? "workspace";
  const canEditWorkspaceName = isRealMode
    ? isGrowth
      ? activePermissions.manageSettings
      : Boolean(realAuth.user?.agencyPartner)
    : activePermissions.manageSettings;
  const canEditLocale = !isRealMode && activePermissions.manageSettings;
  const canEditProfile = !isRealMode || isGrowth;

  const [workspaceName, setWorkspaceName] = React.useState(activeOrg.name);
  const [workspaceSaving, setWorkspaceSaving] = React.useState(false);
  const [timezone, setTimezone] = React.useState(resolveTimeZone(activeOrg.timezone));
  const [currency, setCurrency] = React.useState(activeOrg.currency ?? "ZAR");
  const timeZones = React.useMemo(() => availableTimeZones(activeOrg.timezone, timezone), [activeOrg.timezone, timezone]);
  const [profileName, setProfileName] = React.useState(account?.name ?? "");
  const [profileEmail, setProfileEmail] = React.useState(account?.email ?? "");
  const [profileImage, setProfileImage] = React.useState(account?.image ?? "");
  const [profileSaving, setProfileSaving] = React.useState(false);
  const [profileError, setProfileError] = React.useState("");
  const [emailChallengeToken, setEmailChallengeToken] = React.useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState("");
  const [campaignUpdates, setCampaignUpdates] = React.useState(true);
  const [newMessages, setNewMessages] = React.useState(true);
  const [weeklySummary, setWeeklySummary] = React.useState(false);

  const [paymentDialogOpen, setPaymentDialogOpen] = React.useState(false);
  const [selectedMethodId, setSelectedMethodId] = React.useState<string>("");
  const [profileDialogOpen, setProfileDialogOpen] = React.useState(false);
  const [billingProfile, setBillingProfile] = React.useState<BillingProfile>({
    name: activeOrg.name,
    email: account?.email ?? "",
    line1: "",
    city: "",
    postalCode: "",
    country: "South Africa",
  });
  const [billingError, setBillingError] = React.useState("");
  const [billingMessage, setBillingMessage] = React.useState("");
  const [requestNotice, setRequestNotice] = React.useState("");
  const [convertOpen, setConvertOpen] = React.useState(false);
  const [convertName, setConvertName] = React.useState("");
  const [convertError, setConvertError] = React.useState("");

  React.useEffect(() => {
    setWorkspaceName(activeOrg.name);
    setTimezone(resolveTimeZone(activeOrg.timezone));
    setCurrency(activeOrg.currency ?? "ZAR");
  }, [activeOrg.id, activeOrg.name, activeOrg.timezone, activeOrg.currency]);

  React.useEffect(() => {
    setProfileName(account?.name ?? "");
    setProfileEmail(account?.email ?? "");
    setProfileImage(account?.image ?? "");
  }, [account?.id, account?.name, account?.email, account?.image]);

  React.useEffect(() => {
    if (activeSubscription?.billingProfile) {
      setBillingProfile(activeSubscription.billingProfile);
    } else {
      setBillingProfile({
        name: activeOrg.name,
        email: account?.email ?? "",
        line1: "",
        city: "",
        postalCode: "",
        country: "South Africa",
      });
    }
  }, [activeOrg.name, account?.email, activeSubscription?.billingProfile]);

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === "workspace") params.delete("section");
    else params.set("section", next);
    setSearchParams(params, { replace: true });
  }

  const teamHref = isGrowth ? "/growth/workspace/team" : "/agency/members";
  const upgradeHref = isGrowth ? "/growth/upgrade" : "/agency/upgrade";
  const billingHref = isGrowth
    ? "/growth/workspace/settings?section=billing"
    : "/agency/settings?section=billing";

  const invoices = sim.invoices
    .filter((invoice) => invoice.workspaceId === activeOrg.id)
    .sort((a, b) => b.issuedAt - a.issuedAt);
  const paymentMethods = sim.paymentMethods.filter(
    (method) => method.workspaceId === activeOrg.id,
  );
  const activeMethod = paymentMethods.find(
    (method) => method.id === activeSubscription?.paymentMethodId,
  );
  const usageRows = usageDisplay(activeOrg, activeUsage, activePlan);
  const pending = activeSubscription?.pendingChange ?? null;
  const pendingTarget = pending?.planId
    ? store.planFor(pending.planId, activeOrg.product)
    : undefined;
  const manageBilling = activePermissions.manageBilling;
  const openRequests = activeRequests.filter((request) => request.status === "open");
  const requestTarget = (planId: string) => store.planFor(planId, activeOrg.product);

  async function saveWorkspace() {
    const trimmed = workspaceName.trim();
    if (!trimmed || workspaceSaving) return;
    if (isRealMode) {
      if (isGrowth) {
        if (!activePermissions.manageSettings) return;
        setWorkspaceSaving(true);
        try {
          await authApi.growth.updateOrg(activeOrg.id, { name: trimmed });
          await realAuth.refresh();
          toast.success("Workspace settings saved.");
        } catch (err) {
          toast.error(
            err instanceof Error && err.message ? err.message : "Could not save workspace settings.",
          );
        } finally {
          setWorkspaceSaving(false);
        }
        return;
      }
      if (!realAuth.user?.agencyPartner) return;
      setWorkspaceSaving(true);
      try {
        await agencyApi.partner.updateBusinessBranding(activeOrg.id, { displayName: trimmed });
        await realAuth.refresh();
        toast.success("Workspace settings saved.");
      } catch (err) {
        toast.error(
          err instanceof Error && err.message ? err.message : "Could not save workspace settings.",
        );
      } finally {
        setWorkspaceSaving(false);
      }
      return;
    }
    const result = store.updateWorkspace(activeOrg.id, {
      name: trimmed,
      timezone,
      currency,
    });
    if (result.error) {
      toast.error("Could not save workspace settings.");
      return;
    }
    toast.success("Workspace settings saved.");
  }

  async function saveProfile() {
    setProfileError("");
    setEmailChallengeToken(null);
    const trimmedName = profileName.trim();
    if (!trimmedName) {
      setProfileError("Name is required.");
      return;
    }
    if (isRealMode) {
      if (!isGrowth || profileSaving) return;
      const trimmedImage = profileImage.trim();
      if (trimmedImage && !/^https?:\/\//i.test(trimmedImage)) {
        setProfileError("Avatar URL must start with http:// or https://.");
        return;
      }
      setProfileSaving(true);
      try {
        await authApi.growth.updateProfile({
          name: trimmedName,
          image: trimmedImage || null,
        });
        await realAuth.refresh();
        toast.success("Profile saved.");
      } catch (err) {
        setProfileError(
          err instanceof Error && err.message ? err.message : "Could not save your profile.",
        );
      } finally {
        setProfileSaving(false);
      }
      return;
    }
    if (!isValidEmail(profileEmail)) {
      setProfileError("Enter a valid email address.");
      return;
    }
    const result = store.updateAccountProfile({
      name: trimmedName,
      email: normalizeEmail(profileEmail),
      image: profileImage.trim() || null,
    });
    if (result.error === "email_in_use") {
      setProfileError("That email is already used by another demo account.");
      return;
    }
    if (result.error) {
      setProfileError("Could not save your profile.");
      return;
    }
    if (result.challenge) {
      setEmailChallengeToken(result.challenge.token);
      toast.info("Check the demo inbox to verify your new email.");
    } else {
      toast.success("Profile saved.");
    }
  }

  function savePassword() {
    if (isRealMode) return;
    setPasswordError("");
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    const issue = passwordProblem(newPassword);
    if (issue) {
      setPasswordError(issue);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    const result = store.changePassword(currentPassword, newPassword);
    if (result.error === "invalid_credentials") {
      setPasswordError("Current password is incorrect.");
      return;
    }
    if (result.error) {
      setPasswordError("Could not update your password.");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    toast.success("Password updated.");
  }

  async function signOutCurrent() {
    const ok = await confirm({
      title: "Sign out?",
      description:
        realAuth.mode === "real"
          ? "You will return to the sign-in page."
          : "Your demo workspace records remain available when you sign in again.",
      confirmLabel: "Sign out",
      variant: "destructive",
    });
    if (!ok) return;
    if (realAuth.mode === "real") {
      try {
        await store.signOut();
      } catch {
        toast.error("Could not sign out. Please try again.");
      }
      return;
    }
    store.signOut();
    navigate("/");
    toast.success("Signed out.");
  }

  function openPaymentDialog() {
    setSelectedMethodId(activeSubscription?.paymentMethodId ?? paymentMethods[0]?.id ?? "");
    setPaymentDialogOpen(true);
  }

  function addDemoCard(kind: PaymentMethod["kind"]) {
    const result = store.addPaymentMethod(activeOrg.id, kind);
    if (result.method) {
      setSelectedMethodId(result.method.id);
      toast.success(`${result.method.label} added.`);
    }
  }

  function applyPaymentMethod() {
    if (!selectedMethodId) return;
    const result = store.updateWorkspacePaymentMethod(activeOrg.id, selectedMethodId);
    if (result.error) {
      toast.error("Could not update the payment method.");
      return;
    }
    setPaymentDialogOpen(false);
    toast.success("Payment method updated.");
  }

  function saveBillingProfile() {
    setBillingError("");
    if (!billingProfile.name.trim() || !billingProfile.email.trim()) {
      setBillingError("Billing name and email are required.");
      return;
    }
    if (!isValidEmail(billingProfile.email)) {
      setBillingError("Enter a valid billing email.");
      return;
    }
    const result = store.updateBillingProfile(activeOrg.id, billingProfile);
    if (result.error) {
      setBillingError("Could not save billing details.");
      return;
    }
    setProfileDialogOpen(false);
    toast.success("Billing details saved.");
  }

  async function cancelRenewal() {
    if (!activeSubscription) return;
    const ok = await confirm({
      title: "Cancel renewal?",
      description: `Paid access to ${activeOrg.name} remains until ${formatSimDate(activeSubscription.cycleEnd)}. After that the workspace moves to Starter and data is kept.`,
      confirmLabel: "Cancel renewal",
      variant: "destructive",
    });
    if (!ok) return;
    const quoteResult = store.createCancelPlanQuote(activeOrg.id);
    if (!quoteResult.quote) {
      toast.error("Could not prepare the cancellation.");
      return;
    }
    const result = store.confirmCheckout(quoteResult.quote.id);
    if (result.error) {
      toast.error("Could not schedule the cancellation.");
      return;
    }
    toast.success("Renewal cancelled at period end.");
  }

  function undoPending() {
    const result = store.undoPendingChange(activeOrg.id);
    if (result.error === "permission") {
      toast.error("Only the workspace owner can undo a cancellation.");
      return;
    }
    if (result.error) {
      toast.error("Could not undo the scheduled change.");
      return;
    }
    toast.success("Scheduled change removed.");
  }

  function retryRenewal() {
    setBillingMessage("");
    const result = store.retryRenewal(activeOrg.id);
    if (result.error === "card_declined") {
      setBillingMessage("Payment was declined. Update the demo payment method and retry.");
      return;
    }
    if (result.error) {
      setBillingMessage("Could not retry the renewal.");
      return;
    }
    setBillingMessage("");
    toast.success("Renewal paid.");
  }

  function resolveRequest(requestId: string, decision: "approved" | "declined") {
    const request = activeRequests.find((item) => item.id === requestId);
    const result = store.resolveUpgradeRequest(
      requestId,
      decision,
      decision === "declined" ? "Declined by billing owner" : undefined,
    );
    if (result.error === "already_resolved") {
      setRequestNotice("That request was already resolved.");
      return;
    }
    if (result.error) {
      setRequestNotice("Could not update the upgrade request.");
      return;
    }
    if (decision === "declined") {
      toast.success("Upgrade request declined.");
      return;
    }
    toast.success("Upgrade approved. Review the plan change.");
    if (request) {
      const target = requestTarget(request.targetPlanId);
      const cadence =
        target && target.monthly > 0
          ? request.targetCadence
          : target?.monthly === 0
            ? null
            : null;
      navigate(
        `/${product}/checkout?plan=${encodeURIComponent(request.targetPlanId)}${cadence ? `&cadence=${encodeURIComponent(cadence)}` : ""}&returnTo=${encodeURIComponent(billingHref)}`,
      );
    }
  }

  function exportInvoices() {
    if (invoices.length === 0) return;
    const payload = {
      demo: true,
      workspace: activeOrg.name,
      workspaceId: activeOrg.id,
      exportedAt: new Date(now).toISOString(),
      invoices: invoices.map((invoice) => ({
        number: invoice.number,
        issued: new Date(invoice.issuedAt).toISOString(),
        amountMinor: invoice.totalMinor,
        currency: invoice.currency,
        status: invoice.status,
        description: invoice.description,
      })),
    };
    downloadLocalArtifact(
      `kasitek-${activeOrg.id}-invoices-demo.json`,
      JSON.stringify(payload, null, 2),
      "application/json",
    );
    toast.success("Invoice export downloaded.");
  }

  const priceLabel = activePlan
    ? activePlan.monthly === 0
      ? "Free plan"
      : `${formatZar(planPriceMinor(activePlan, (activeSubscription?.cadence ?? "monthly") as Cadence))} / ${activeSubscription?.cadence === "annual" ? "year" : "month"}`
    : "No plan";

  return (
    <section className="lab-page-surface settings-page">
      <Tabs value={tab} onValueChange={setTab} className="lab-section settings-panel">
        <h1 className="lab-page-title">Settings</h1>
        <TabsList aria-label="Settings" className="settings-tabs">
          {visibleSections.map(({ label, value }) => (
            <TabsTrigger key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <Select value={tab} onValueChange={setTab}>
          <SelectTrigger className="settings-picker" aria-label="Settings section">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {visibleSections.map(({ label, value }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <TabsContent value="workspace">
          <div className="settings-workspace">
            <div className="space-y-5">
              <div className="grid gap-2">
                <Label htmlFor="workspace-name">Workspace name</Label>
                <Input
                  id="workspace-name"
                  value={workspaceName}
                  disabled={!canEditWorkspaceName}
                  readOnly={isRealMode && !canEditWorkspaceName}
                  aria-readonly={isRealMode && !canEditWorkspaceName ? true : undefined}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                />
              </div>
              <div className="settings-fields">
                <div className="grid gap-2">
                  <Label>Timezone</Label>
                  <Select
                    value={timezone}
                    onValueChange={setTimezone}
                    disabled={!canEditLocale}
                  >
                    <SelectTrigger className="w-full" aria-label="Timezone">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {timeZones.map((zone) => (
                        <SelectItem key={zone} value={zone}>
                          {zone}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label>Currency</Label>
                  <Select
                    value={currency}
                    onValueChange={setCurrency}
                    disabled={!canEditLocale}
                  >
                    <SelectTrigger className="w-full" aria-label="Currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([activeOrg.currency ?? "ZAR", ...CURRENCIES])).map(
                        (value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {canEditWorkspaceName ? (
                <Button
                  onClick={() => void saveWorkspace()}
                  disabled={!workspaceName.trim() || workspaceSaving}
                >
                  {workspaceSaving ? "Saving…" : "Save workspace"}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {isRealMode && !isGrowth
                    ? "Managed by agency partner."
                    : "Only the workspace owner or an admin can edit workspace settings."}
                </p>
              )}
            </div>
            <div className="settings-sections">
              <div className="settings-block">
                <div className="settings-row">
                  <div className="settings-item">
                    <Users aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">Team</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {activeUsage.seats.value} of {activeUsage.seats.limit ?? "—"} seats used ·{" "}
                        {activeOrg.kind === "personal" ? "Personal workspace" : "Organization"}
                      </p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate(teamHref)}>
                    Manage team
                  </Button>
                </div>
              </div>
              <div className="settings-block">
                <div className="settings-row">
                  <div className="settings-item">
                    <CreditCardIcon aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">Current plan</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {activePlan?.name ?? "No plan"} ·{" "}
                        {activeSubscription?.status === "trialing"
                          ? "Trial"
                          : activeSubscription?.status === "past_due"
                            ? "Payment attention"
                            : activeSubscription?.status === "canceled"
                              ? "Canceled"
                              : priceLabel}
                      </p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate(upgradeHref)}>
                    Manage plan
                  </Button>
                </div>
              </div>
              {!isRealMode &&
              activeOrg.kind === "personal" &&
              activeOrg.ownerId === account?.id &&
              activePermissions.manageSettings ? (
                <div className="settings-block">
                  <div className="settings-row">
                    <div className="settings-item">
                      <Building2 aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium">Personal workspace</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Invite teammates. Data and subscription stay.
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setConvertName(`${account?.name ?? activeOrg.name} organization`);
                        setConvertError("");
                        setConvertOpen(true);
                      }}
                    >
                      Convert to organization
                    </Button>
                  </div>
                </div>
              ) : null}
              <div className="settings-block">
                <div className="settings-row">
                  <div className="settings-item">
                    <Building2 aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">Workspace ID</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{activeOrg.id}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="profile">
          <div className="space-y-6">
            <div className="space-y-5">
              <div className="flex min-w-0 items-center gap-3 break-all">
                {profileImage && /^(?:https?:\/\/|\/)/i.test(profileImage.trim()) ? (
                  <img
                    src={profileImage.trim()}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="size-[48px] rounded-full object-cover"
                  />
                ) : (
                  <span className="settings-avatar">{account?.initials ?? "KT"}</span>
                )}
                <div>
                  <p className="text-sm font-medium">{account?.name}</p>
                  <p className="text-xs text-muted-foreground">{account?.email}</p>
                  {!isRealMode && !account?.emailVerified ? (
                    <LabPill tone="warning">Email unverified</LabPill>
                  ) : null}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-name">Name</Label>
                <Input
                  id="profile-name"
                  value={profileName}
                  readOnly={!canEditProfile}
                  aria-readonly={!canEditProfile || undefined}
                  onChange={(event) => setProfileName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-email">Email</Label>
                <Input
                  id="profile-email"
                  type="email"
                  value={profileEmail}
                  readOnly={isRealMode}
                  aria-readonly={isRealMode || undefined}
                  onChange={(event) => setProfileEmail(event.target.value)}
                />
                {isRealMode && isGrowth ? (
                  <a
                    href={growthApiRoutes.auth.account}
                    className="inline-block text-[11px] font-medium text-primary underline underline-offset-2"
                  >
                    Manage account &amp; password
                  </a>
                ) : !isRealMode ? (
                  <p className="text-[11px] text-muted-foreground">
                    Email changes require verification.
                  </p>
                ) : null}
              </div>
              {canEditProfile ? (
                <div className="space-y-1.5">
                  <Label htmlFor="profile-image">Avatar URL (optional)</Label>
                  <Input
                    id="profile-image"
                    value={profileImage}
                    placeholder="https://…"
                    onChange={(event) => setProfileImage(event.target.value)}
                  />
                </div>
              ) : null}
              {profileError ? (
                <p className="text-sm text-destructive" role="alert">
                  {profileError}
                </p>
              ) : null}
              {!isRealMode && emailChallengeToken ? (
                <div className="rounded-md border border-border bg-secondary/30 p-3 text-xs">
                  <p>Verify {profileEmail} to finish changing your email.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() =>
                      navigate(`/${product}/verify?token=${encodeURIComponent(emailChallengeToken)}`)
                    }
                  >
                    Open demo verification link
                  </Button>
                </div>
              ) : null}
              {canEditProfile ? (
                <Button onClick={() => void saveProfile()} disabled={profileSaving}>
                  {profileSaving ? "Saving…" : "Save profile"}
                </Button>
              ) : null}
            </div>

            {!isRealMode ? (
              <div className="space-y-4 border-t pt-5">
                <div>
                  <h2 className="settings-label">Password</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Demo only — credentials stay in this browser.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="current-password">Current password</Label>
                    <Input
                      id="current-password"
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">New password</Label>
                    <Input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirm-new-password">Confirm password</Label>
                    <Input
                      id="confirm-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={confirmNewPassword}
                      onChange={(event) => setConfirmNewPassword(event.target.value)}
                    />
                  </div>
                </div>
                {passwordError ? (
                  <p className="text-sm text-destructive" role="alert">
                    {passwordError}
                  </p>
                ) : null}
                <Button variant="outline" onClick={savePassword}>
                  <KeyRound className="size-4" />
                  Change password
                </Button>
              </div>
            ) : null}

            <div className="space-y-3 border-t pt-5">
              <h2 className="settings-label">{isRealMode ? "Active session" : "Active demo session"}</h2>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/20 p-3 text-xs">
                <div>
                  <p className="font-medium text-foreground">This browser</p>
                  <p className="mt-0.5 text-muted-foreground">{account?.email}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void signOutCurrent()}>
                  Sign out
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="appearance">
          <AppearanceSettings />
        </TabsContent>

        {!isRealMode ? (
          <TabsContent value="notifications">
            <div className="divide-y">
              {[
                {
                  label: "Campaign updates",
                  icon: Megaphone,
                  description: "Delivery, completion and failure events.",
                  checked: campaignUpdates,
                  set: setCampaignUpdates,
                },
                {
                  label: "New messages",
                  icon: MessageSquare,
                  description: "New WhatsApp conversations and replies.",
                  checked: newMessages,
                  set: setNewMessages,
                },
                {
                  label: "Weekly summary",
                  icon: BarChart3,
                  description: "A Monday summary of workspace activity.",
                  checked: weeklySummary,
                  set: setWeeklySummary,
                },
              ].map((item) => (
                <div key={item.label} className="settings-row">
                  <div className="settings-item">
                    <item.icon aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">{item.label}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                    </div>
                  </div>
                  <Switch checked={item.checked} onCheckedChange={item.set} aria-label={item.label} />
                </div>
              ))}
            </div>
            <div className="border-t pt-5">
              <Button onClick={() => toast.success("Notification settings saved.")}>
                Save notifications
              </Button>
            </div>
          </TabsContent>
        ) : null}

        <TabsContent value="billing">
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="sr-only">Payer</p>
                <p className="text-base font-semibold">{activeOrg.name}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => navigate(upgradeHref)}>
                {manageBilling ? "Change plan" : "View plans"}
              </Button>
            </div>

            {activeSubscription?.status === "trialing" && activeSubscription.trialEndsAt ? (
              <StatusBanner tone="warning">
                <span>
                  Trial ends {formatSimDate(activeSubscription.trialEndsAt)}. Add a payment method to
                  keep {activePlan?.name} after the trial.
                </span>
                <Button size="sm" variant="outline" onClick={openPaymentDialog}>
                  {activeMethod ? "Change payment method" : "Add payment method"}
                </Button>
              </StatusBanner>
            ) : null}
            {activeSubscription?.status === "past_due" ? (
              <StatusBanner tone="danger">
                <span>
                  Payment failed for {activeOrg.name}. Update the payment method and retry the
                  renewal to restore full access.
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={openPaymentDialog}>
                    Update method
                  </Button>
                  <Button size="sm" onClick={retryRenewal}>
                    <RefreshCw className="size-3.5" />
                    Retry renewal
                  </Button>
                </div>
              </StatusBanner>
            ) : null}
            {activeSubscription?.status === "canceled" ? (
              <StatusBanner tone="info">
                <span>
                  Subscription canceled. Access to {activePlan?.name ?? "the paid plan"} ended{" "}
                  {activeSubscription.canceledAt ? formatSimDate(activeSubscription.canceledAt) : "at term end"}
                  . Choose a plan to restart.
                </span>
                <Button size="sm" onClick={() => navigate(upgradeHref)}>
                  Choose a plan
                </Button>
              </StatusBanner>
            ) : null}
            {pending ? (
              <StatusBanner tone={pending.blockedReason ? "warning" : "info"}>
                <span>
                  {pending.kind === "cancel"
                    ? `Renewal cancelled. Access ends ${formatSimDate(pending.effectiveAt)}.`
                    : `Scheduled change to ${pendingTarget?.name ?? pending.planId ?? "new plan"} on ${formatSimDate(pending.effectiveAt)}.`}
                  {pending.blockedReason
                    ? ` Blocked: ${pending.blockedReason}. Free capacity to apply it.`
                    : ""}
                </span>
                {manageBilling ? (
                  <Button size="sm" variant="outline" onClick={undoPending}>
                    <Undo2 className="size-3.5" />
                    Undo
                  </Button>
                ) : null}
              </StatusBanner>
            ) : null}
            {billingMessage ? (
              <StatusBanner tone="danger">
                <span>{billingMessage}</span>
                <Button size="sm" variant="outline" onClick={openPaymentDialog}>
                  Change method
                </Button>
              </StatusBanner>
            ) : null}
            {activePermissions.manageBilling ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div>
                  <p className="text-sm font-semibold">
                    {activePlan?.name ?? "No plan"}
                    {activeSubscription?.status === "trialing"
                      ? " · Trial"
                      : activeSubscription?.status === "past_due"
                        ? " · Past due"
                        : activeSubscription?.status === "canceled"
                          ? " · Canceled"
                          : activeSubscription?.cadence
                            ? ` · ${activeSubscription.cadence === "annual" ? "Annual" : "Monthly"}`
                            : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {priceLabel}
                    {activeSubscription?.status === "trialing" && activeSubscription.trialEndsAt
                      ? ` · trial ends ${formatSimDate(activeSubscription.trialEndsAt)}`
                      : activeSubscription?.status === "canceled" && activeSubscription.canceledAt
                        ? ` · ended ${formatSimDate(activeSubscription.canceledAt)}`
                        : pending?.kind === "cancel"
                          ? ` · access ends ${formatSimDate(pending.effectiveAt)}`
                          : pending?.kind === "downgrade" && pendingTarget
                            ? ` · switches to ${pendingTarget.name} on ${formatSimDate(pending.effectiveAt)}`
                            : activePlan && activePlan.monthly > 0
                              ? ` · next charge ${formatSimDate(activeSubscription?.cycleEnd ?? now)}`
                              : " · no upcoming charge"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => navigate(upgradeHref)}>
                    {activeSubscription?.status === "canceled" || activePlan?.monthly === 0
                      ? "Choose plan"
                      : "Change plan"}
                  </Button>
                  {activePermissions.cancelSubscription &&
                  activeSubscription?.status === "active" &&
                  activePlan &&
                  activePlan.monthly > 0 &&
                  !pending ? (
                    <Button variant="outline" size="sm" onClick={() => void cancelRenewal()}>
                      Cancel renewal
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <StatusBanner tone="info">
                <span>
                  You're on {activePlan?.name ?? "Starter"} for {activeOrg.name}. Payment details
                  and invoices are managed by the workspace billing owner.
                </span>
              </StatusBanner>
            )}

            <div className="settings-usage space-y-5">
              <p className="settings-label">
                Usage this billing period
                {activeSubscription?.status !== "canceled" && activePlan?.monthly !== 0 ? (
                  <span> · resets {formatSimDate(activeSubscription?.cycleEnd ?? now)}</span>
                ) : null}
              </p>
              {usageRows.map((row) => (
                <div key={row.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{row.label}</span>
                    <span className="tabular-nums">
                      {row.key === "sends" && activeOrg.product === "agency"
                        ? `${activeUsage.sends.value.toLocaleString("en-US")} · unavailable on Vessel`
                        : row.key === "contacts" && activeOrg.product === "agency"
                          ? "Unavailable"
                          : row.value}
                    </span>
                  </div>
                  {row.percent !== null ? <Progress value={row.percent} className="h-1.5" /> : null}
                </div>
              ))}
              {activeOrg.product === "agency" ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Clients</span>
                    <span className="tabular-nums">
                      {activeUsage.clients.value.toLocaleString("en-US")} /{" "}
                      {activeUsage.clients.limit?.toLocaleString("en-US") ?? "Unlimited"}
                    </span>
                  </div>
                  {activeUsage.clients.limit !== null ? (
                    <Progress
                      value={
                        activeUsage.clients.limit > 0
                          ? Math.min(
                              100,
                              (activeUsage.clients.value / activeUsage.clients.limit) * 100,
                            )
                          : 0
                      }
                      className="h-1.5"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>

            {openRequests.length > 0 ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                <p className="settings-label">Upgrade requests</p>
                {openRequests.map((request) => {
                  const target = requestTarget(request.targetPlanId);
                  return (
                    <div
                      key={request.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/20 p-3 text-xs"
                    >
                      <div>
                        <p className="font-medium text-foreground">
                          {request.requestedByName} requested {target?.name ?? request.targetPlanId}
                          {target && target.monthly > 0
                            ? ` · ${request.targetCadence}`
                            : ""}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">{request.reason}</p>
                      </div>
                      {manageBilling ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => resolveRequest(request.id, "declined")}
                          >
                            Decline
                          </Button>
                          <Button size="sm" onClick={() => resolveRequest(request.id, "approved")}>
                            Approve
                          </Button>
                        </div>
                      ) : (
                        <LabPill tone="info">Pending owner review</LabPill>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {requestNotice ? (
              <p className="text-xs text-muted-foreground" role="status">
                {requestNotice}
              </p>
            ) : null}

            {manageBilling ? (
              <>
                <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="settings-label">Payment method</p>
                    <Button variant="outline" size="sm" onClick={openPaymentDialog}>
                      {activeMethod ? "Change" : "Add method"}
                    </Button>
                  </div>
                  {activeMethod ? (
                    <div className="flex items-center gap-3 text-sm">
                      <CreditCardIcon className="size-5 text-muted-foreground" aria-hidden="true" />
                      <div>
                        <p className="font-medium">{activeMethod.label}</p>
                        <p className="text-xs text-muted-foreground">
                          Expires {activeMethod.expiry}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No payment method saved. Add a demo card before a paid change.
                    </p>
                  )}
                </div>

                <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="settings-label">Billing details</p>
                    <Button variant="outline" size="sm" onClick={() => setProfileDialogOpen(true)}>
                      Edit
                    </Button>
                  </div>
                  <div className="text-xs leading-5 text-muted-foreground">
                    <p className="font-medium text-foreground">
                      {billingProfile.name || activeOrg.name}
                    </p>
                    <p>{billingProfile.email || account?.email}</p>
                    <p>{billingProfile.line1 || "No billing address saved"}</p>
                    <p>
                      {[billingProfile.city, billingProfile.postalCode, billingProfile.country]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                </div>

                <div className="overflow-hidden">
                  <div className="flex items-center justify-between border-b py-3">
                    <p className="text-sm font-medium">Invoices</p>
                    {invoices.length > 0 ? (
                      <Button variant="ghost" size="sm" onClick={exportInvoices}>
                        <Download className="size-4" aria-hidden="true" /> Export
                      </Button>
                    ) : null}
                  </div>
                  {invoices.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">
                      No invoices yet. Your first paid invoice will appear here.
                    </p>
                  ) : (
                    invoices.map((invoice) => (
                      <div
                        key={invoice.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-xs last:border-0"
                      >
                        <span className="min-w-[92px] text-muted-foreground">
                          {formatSimDate(invoice.issuedAt)}
                        </span>
                        <span className="font-mono text-[11px]">{invoice.number}</span>
                        <span className="tabular-nums">{formatZarExact(invoice.totalMinor)}</span>
                        <LabPill tone={invoice.status === "paid" ? "success" : "neutral"}>
                          {invoice.status === "paid" ? "Paid" : invoice.status}
                        </LabPill>
                        <Button variant="ghost" size="sm" onClick={() => navigate(`/${product}/billing/invoices/${invoice.id}`)}>
                          View
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : null}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Convert to organization?</DialogTitle>
            <DialogDescription>
              Renames this workspace and keeps its data and subscription. No invitation is sent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="settings-convert-name">Organization name</Label>
              <Input
                id="settings-convert-name"
                value={convertName}
                onChange={(event) => {
                  setConvertName(event.target.value);
                  setConvertError("");
                }}
              />
            </div>
            {convertError ? (
              <p className="text-sm text-destructive" role="alert">
                {convertError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConvertOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!convertName.trim()) {
                  setConvertError("Enter an organization name.");
                  return;
                }
                const result = store.convertWorkspace(activeOrg.id, convertName.trim());
                if (result.error) {
                  setConvertError("Could not convert the workspace.");
                  return;
                }
                setConvertOpen(false);
                toast.success("Workspace converted.");
              }}
            >
              Convert workspace
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Payment method</DialogTitle>
            <DialogDescription>
              Demo cards only. No real card details or charges.
            </DialogDescription>
          </DialogHeader>
          <RadioGroup
            name="demo-payment-method"
            value={selectedMethodId}
            onValueChange={setSelectedMethodId}
            className="grid gap-3"
          >
            {paymentMethods.map((method) => (
              <label
                key={method.id}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm"
              >
                <RadioGroupItem
                  value={method.id}
                  aria-label={method.label}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium">{method.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    Expires {method.expiry}
                    {method.kind === "declined" ? " · declines on charge" : ""}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => addDemoCard("visa")}>
              Add demo Visa 4242
            </Button>
            <Button variant="outline" size="sm" onClick={() => addDemoCard("declined")}>
              Add demo Visa 0002
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={applyPaymentMethod} disabled={!selectedMethodId}>
              Use method
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={profileDialogOpen} onOpenChange={setProfileDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Billing details</DialogTitle>
            <DialogDescription>Used on demo invoices for {activeOrg.name}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="billing-name">Billing name</Label>
              <Input
                id="billing-name"
                value={billingProfile.name}
                onChange={(event) =>
                  setBillingProfile((current) => ({ ...current, name: event.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="billing-email">Billing email</Label>
              <Input
                id="billing-email"
                type="email"
                value={billingProfile.email}
                onChange={(event) =>
                  setBillingProfile((current) => ({ ...current, email: event.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="billing-line1">Address</Label>
              <Input
                id="billing-line1"
                value={billingProfile.line1}
                onChange={(event) =>
                  setBillingProfile((current) => ({ ...current, line1: event.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="billing-city">City</Label>
                <Input
                  id="billing-city"
                  value={billingProfile.city}
                  onChange={(event) =>
                    setBillingProfile((current) => ({ ...current, city: event.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="billing-postal">Postal code</Label>
                <Input
                  id="billing-postal"
                  value={billingProfile.postalCode}
                  onChange={(event) =>
                    setBillingProfile((current) => ({
                      ...current,
                      postalCode: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="billing-country">Country</Label>
              <Input
                id="billing-country"
                value={billingProfile.country}
                onChange={(event) =>
                  setBillingProfile((current) => ({ ...current, country: event.target.value }))
                }
              />
            </div>
            {billingError ? (
              <p className="text-sm text-destructive" role="alert">
                {billingError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProfileDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveBillingProfile}>Save details</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
