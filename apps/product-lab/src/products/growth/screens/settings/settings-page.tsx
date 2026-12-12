import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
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
import { Switch } from "@kasitek-labs/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";

import { SectionAppearance } from "@/shared/components/section-appearance";
import { AccentPicker } from "@/shared/components/accent-picker";
import { LabPage, LabPageLayout, LabPill } from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

type SettingsTab = "workspace" | "profile" | "appearance" | "notifications" | "billing";

export function SettingsPage() {
  const { activeOrg, state, dispatch } = useDemoStore();
  const { theme, setTheme, reduceMotion, setReduceMotion } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("section");
  const tab: SettingsTab =
    tabParam === "profile" ||
    tabParam === "appearance" ||
    tabParam === "notifications" ||
    tabParam === "billing"
      ? tabParam
      : "workspace";
  const [workspaceName, setWorkspaceName] = React.useState(activeOrg.name);
  const [timezone, setTimezone] = React.useState("Africa/Johannesburg");
  const [currency, setCurrency] = React.useState("ZAR");
  const [profileName, setProfileName] = React.useState(state.user.name);
  const [profileEmail, setProfileEmail] = React.useState(state.user.email);
  const [campaignUpdates, setCampaignUpdates] = React.useState(true);
  const [newMessages, setNewMessages] = React.useState(true);
  const [weeklySummary, setWeeklySummary] = React.useState(false);

  React.useEffect(() => {
    setWorkspaceName(activeOrg.name);
  }, [activeOrg.id, activeOrg.name]);

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === "workspace") params.delete("section");
    else params.set("section", next);
    setSearchParams(params, { replace: true });
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Settings"
        description="Workspace, profile, appearance, notifications and billing."
      >
        <Tabs value={tab} onValueChange={setTab} className="lab-section-stack">
          <div className="lab-section p-2">
            <TabsList className="lab-settings-tabs w-full max-w-2xl bg-transparent">
              <TabsTrigger value="workspace">Workspace</TabsTrigger>
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="appearance">Appearance</TabsTrigger>
              <TabsTrigger value="notifications">Notifications</TabsTrigger>
              <TabsTrigger value="billing">Billing</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="workspace">
            <div className="lab-section-grid xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="lab-glass-card space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name">Workspace name</Label>
                  <Input
                    id="workspace-name"
                    value={workspaceName}
                    onChange={(event) => setWorkspaceName(event.target.value)}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Timezone</Label>
                    <Select value={timezone} onValueChange={setTimezone}>
                      <SelectTrigger className="w-full" aria-label="Timezone">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Africa/Johannesburg">Africa/Johannesburg</SelectItem>
                        <SelectItem value="Europe/London">Europe/London</SelectItem>
                        <SelectItem value="America/New_York">America/New_York</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger className="w-full" aria-label="Currency">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ZAR">ZAR</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                        <SelectItem value="EUR">EUR</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button
                  onClick={() => {
                    if (!workspaceName.trim()) return;
                    dispatch({ type: "renameOrg", id: activeOrg.id, name: workspaceName.trim() });
                    toast.success("Workspace settings saved.");
                  }}
                >
                  Save workspace
                </Button>
              </div>
              <div className="lab-section-stack">
                <div className="lab-glass-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">Team</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Invite people and manage roles.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate("/growth/workspace/team")}
                    >
                      Manage team
                    </Button>
                  </div>
                </div>
                <div className="lab-glass-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">Current plan</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Growth workspace · billed monthly
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <LabPill tone="info">Pro</LabPill>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate("/growth/upgrade")}
                      >
                        Manage plan
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="profile" className="lab-glass-card">
            <div className="max-w-2xl space-y-4">
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-full bg-secondary text-sm font-semibold">
                  {state.user.initials}
                </span>
                <div>
                  <p className="text-sm font-medium">{state.user.name}</p>
                  <p className="text-xs text-muted-foreground">{state.user.email}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-name">Name</Label>
                <Input
                  id="profile-name"
                  value={profileName}
                  onChange={(event) => setProfileName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-email">Email</Label>
                <Input
                  id="profile-email"
                  type="email"
                  value={profileEmail}
                  onChange={(event) => setProfileEmail(event.target.value)}
                />
              </div>
              <Button
                onClick={() => {
                  if (!profileName.trim() || !profileEmail.trim()) return;
                  const initials =
                    profileName
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() ?? "")
                      .join("") || "KT";
                  dispatch({
                    type: "updateUser",
                    patch: { name: profileName.trim(), email: profileEmail.trim(), initials },
                  });
                  toast.success("Profile saved.");
                }}
              >
                Save profile
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="appearance">
            <div className="lab-section-stack">
              <div className="lab-section-grid lg:grid-cols-2">
                <div className="lab-glass-card">
                  <p className="text-sm font-medium">Theme</p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      variant={theme === "light" ? "default" : "outline"}
                      aria-pressed={theme === "light"}
                      size="sm"
                      onClick={() => setTheme("light")}
                    >
                      Light
                    </Button>
                    <Button
                      variant={theme === "dark" ? "default" : "outline"}
                      aria-pressed={theme === "dark"}
                      size="sm"
                      onClick={() => setTheme("dark")}
                    >
                      Dark
                    </Button>
                  </div>
                  <SectionAppearance group="glass" />
                </div>
                <div className="lab-glass-card">
                  <p className="text-sm font-medium">Layout</p>
                  <SectionAppearance group="layout" />
                  <div className="mt-4 border-t pt-4">
                    <p className="text-sm font-medium">Accent color</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Used for primary actions and selected states.
                    </p>
                    <div className="mt-3">
                      <AccentPicker />
                    </div>
                  </div>
                </div>
              </div>
              <div className="lab-glass-card flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Reduce motion</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Limit non-essential interface animation.
                  </p>
                </div>
                <Switch
                  checked={reduceMotion}
                  onCheckedChange={setReduceMotion}
                  aria-label="Reduce motion"
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="notifications" className="lab-section">
            <div className="divide-y">
              {[
                {
                  label: "Campaign updates",
                  description: "Delivery, completion and failure events.",
                  checked: campaignUpdates,
                  set: setCampaignUpdates,
                },
                {
                  label: "New messages",
                  description: "New WhatsApp conversations and replies.",
                  checked: newMessages,
                  set: setNewMessages,
                },
                {
                  label: "Weekly summary",
                  description: "A Monday summary of workspace activity.",
                  checked: weeklySummary,
                  set: setWeeklySummary,
                },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                  </div>
                  <Switch
                    checked={item.checked}
                    onCheckedChange={item.set}
                    aria-label={item.label}
                  />
                </div>
              ))}
            </div>
            <div className="border-t p-4">
              <Button onClick={() => toast.success("Notification settings saved.")}>
                Save notifications
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="billing">
            <div className="lab-section-stack">
              <div className="lab-glass-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Growth Pro</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      R499 per month · renews 7 January 2027
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate("/growth/upgrade")}>
                    Change plan
                  </Button>
                </div>
              </div>

              <div className="lab-glass-card space-y-3">
                <p className="text-sm font-medium">Usage this month</p>
                {[
                  { label: "Messages sent", value: 1231, max: 5000 },
                  { label: "Contacts", value: 8, max: 1000 },
                  { label: "Team members", value: 4, max: 5 },
                ].map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{row.label}</span>
                      <span className="tabular-nums">
                        {row.value.toLocaleString("en-US")} / {row.max.toLocaleString("en-US")}
                      </span>
                    </div>
                    <Progress value={(row.value / row.max) * 100} className="h-1.5" />
                  </div>
                ))}
              </div>

              <div className="lab-section overflow-hidden">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <p className="text-sm font-medium">Invoices</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toast.success("Invoices exported.")}
                  >
                    Export
                  </Button>
                </div>
                {[
                  ["7 Dec 2026", "R499.00", "Paid"],
                  ["7 Nov 2026", "R499.00", "Paid"],
                  ["7 Oct 2026", "R499.00", "Paid"],
                ].map(([date, amount, status]) => (
                  <div
                    key={date}
                    className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-xs last:border-0"
                  >
                    <span className="text-muted-foreground">{date}</span>
                    <span className="tabular-nums">{amount}</span>
                    <LabPill tone="success">{status}</LabPill>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </LabPage>
    </LabPageLayout>
  );
}
