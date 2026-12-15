import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { SettingsScreen } from "@kasitek-labs/ui/screens/settings";
import type { AppearanceSettingsProps } from "@kasitek-labs/ui/screens/appearance-settings";

import { SectionAppearance } from "@/shared/components/section-appearance";
import { LAB_ACCENTS } from "@/shared/accent-presets";
import { LabPill } from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { BarChart3, Megaphone, MessageSquare, Users, CreditCard } from "@/shared/icons";
import { useTheme } from "@/shared/theme";

/**
 * Lab Settings adapter: demo-store workspace/profile + Lab theme state
 * mapped onto the shared @kasitek-labs/ui SettingsScreen (the same
 * screen production renders through its real settings adapters). Lab
 * glass/layout appearance sliders plug in as appearance children.
 */
export function SettingsPage() {
  const { activeOrg, state, dispatch } = useDemoStore();
  const { themePreference, setTheme, accent, setAccent, reduceMotion, setReduceMotion } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("section");
  const tab = ["workspace", "profile", "appearance", "notifications", "billing"].includes(tabParam ?? "")
    ? (tabParam as string)
    : "workspace";

  const [liveIndicators, setLiveIndicators] = React.useState(true);
  const [weekStartsMonday, setWeekStartsMonday] = React.useState(true);
  const [campaignUpdates, setCampaignUpdates] = React.useState(true);
  const [newMessages, setNewMessages] = React.useState(true);
  const [weeklySummary, setWeeklySummary] = React.useState(false);

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === "workspace") params.delete("section");
    else params.set("section", next);
    setSearchParams(params, { replace: true });
  }

  const appearanceProps: AppearanceSettingsProps = {
    theme: themePreference,
    accentId: accent,
    accents: LAB_ACCENTS.map((preset) => ({ id: preset.id, name: preset.name, swatch: preset.swatch })),
    density: "comfortable",
    interfacePreferences: { reduceMotion, liveIndicators, weekStartsMonday },
    onThemeChange: setTheme,
    onAccentChange: (id) => setAccent(id as (typeof LAB_ACCENTS)[number]["id"]),
    onDensityChange: () => {},
    onInterfaceChange: (key, checked) => {
      if (key === "reduceMotion") setReduceMotion(checked);
      else if (key === "liveIndicators") setLiveIndicators(checked);
      else setWeekStartsMonday(checked);
    },
    showDensity: false,
    children: (
      <>
        <SectionAppearance group="glass" />
        <SectionAppearance group="layout" />
      </>
    ),
  };

  return (
    <SettingsScreen
      sections={[
        { id: "workspace", label: "Workspace" },
        { id: "profile", label: "Profile" },
        { id: "appearance", label: "Appearance" },
        { id: "notifications", label: "Notifications" },
        { id: "billing", label: "Billing" },
      ]}
      activeSection={tab}
      onSectionChange={setTab}
      onNavigateItem={(href) => navigate(href)}
      workspace={{
        name: activeOrg.name,
        onSave: ({ name }) => {
          dispatch({ type: "renameOrg", id: activeOrg.id, name });
          toast.success("Workspace settings saved.");
        },
      }}
      workspaceExtra={
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
            <div className="flex items-center gap-3">
              <Users aria-hidden="true" className="size-5 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">Team</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Invite people and manage roles.</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate("/workspace/team")}>
              Manage team
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
            <div className="flex items-center gap-3">
              <CreditCard aria-hidden="true" className="size-5 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">Current plan</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Growth workspace · billed monthly</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <LabPill tone="info">Pro</LabPill>
              <Button variant="outline" size="sm" onClick={() => navigate("/upgrade")}>
                Manage plan
              </Button>
            </div>
          </div>
        </div>
      }
      profile={{
        name: state.user.name,
        email: state.user.email,
        initials: state.user.initials,
        onSave: ({ name, email }) => {
          const initials =
            name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase() ?? "")
              .join("") || "KT";
          dispatch({ type: "updateUser", patch: { name, email, initials } });
          toast.success("Profile saved.");
        },
      }}
      appearance={appearanceProps}
      notifications={{
        items: [
          {
            id: "campaignUpdates",
            label: "Campaign updates",
            description: "Delivery, completion and failure events.",
            checked: campaignUpdates,
            icon: <Megaphone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />,
          },
          {
            id: "newMessages",
            label: "New messages",
            description: "New WhatsApp conversations and replies.",
            checked: newMessages,
            icon: <MessageSquare aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />,
          },
          {
            id: "weeklySummary",
            label: "Weekly summary",
            description: "A Monday summary of workspace activity.",
            checked: weeklySummary,
            icon: <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />,
          },
        ],
        onToggle: (id, checked) => {
          if (id === "campaignUpdates") setCampaignUpdates(checked);
          else if (id === "newMessages") setNewMessages(checked);
          else setWeeklySummary(checked);
        },
        onSave: () => toast.success("Notification settings saved."),
      }}
      billing={{
        planName: "Growth Pro",
        planDetail: "R499 per month · renews 7 January 2027",
        usage: [
          { label: "Messages sent", value: 1231, max: 5000 },
          { label: "Contacts", value: 8, max: 1000 },
          { label: "Team members", value: 4, max: 5 },
        ],
        invoices: [
          { date: "7 Dec 2026", amount: "R499.00", status: "Paid" },
          { date: "7 Nov 2026", amount: "R499.00", status: "Paid" },
          { date: "7 Oct 2026", amount: "R499.00", status: "Paid" },
        ],
        onManagePlan: () => navigate("/upgrade"),
        onExportInvoices: () => toast.success("Invoices exported."),
      }}
    />
  );
}
