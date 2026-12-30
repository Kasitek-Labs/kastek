import { useSearchParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { AppearanceSettings } from "@kasitek-labs/ui/appearance-settings";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Notice } from "@kasitek-labs/ui/feedback";
import { TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { cloudApi, errorMessage, type ProductTelemetryStatus } from "@/app/api";
import { useCloud } from "@/app/session";
import { SettingsTabs } from "./SettingsTabs";

type SettingsSection = "workspace" | "account" | "appearance";

function parseSettingsSection(value: string | null): SettingsSection {
  if (value === "account" || value === "appearance") return value;
  return "workspace";
}

export function SettingsPage({ serverId }: { serverId?: string }) {
  const { account, workspaces, activeWorkspace, createWorkspace, refresh, logout } =
    useCloud();
  const [params, setParams] = useSearchParams();
  const nameInput = useRef<HTMLInputElement>(null);
  const activeSection: SettingsSection = params.has("newWorkspace")
    ? "workspace"
    : parseSettingsSection(params.get("section"));

  const setSection = (value: string) => {
    const nextSection = parseSettingsSection(value);
    const next = new URLSearchParams(params);
    next.set("section", nextSection);
    next.delete("newWorkspace");
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (!params.has("newWorkspace")) return;
    nameInput.current?.focus();
    const next = new URLSearchParams(params);
    next.delete("newWorkspace");
    if (next.get("section") && next.get("section") !== "workspace") {
      next.set("section", "workspace");
    }
    setParams(next, { replace: true });
  }, [params, setParams]);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<ProductTelemetryStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    cloudApi
      .getTelemetryStatus(controller.signal)
      .then((status) => setTelemetry(status))
      .catch(() => setTelemetry(null));
    return () => controller.abort();
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setNameError("Workspace name is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setNameError(null);
    try {
      const workspace = await createWorkspace(name.trim());
      setName("");
      setNotice(`Created ${workspace.name}`);
      await refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Settings</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>

      <SettingsTabs serverId={serverId} />

      <Tabs value={activeSection} onValueChange={setSection}>
        <TabsList aria-label="Settings categories">
          <TabsTrigger value="workspace">Workspace</TabsTrigger>
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
        </TabsList>

        <TabsContent value="workspace">
          <div className="cloud-settings-section">
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  New workspace
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form className="cloud-form" onSubmit={submit}>
                  <TextField
                    ref={nameInput}
                    id="new-workspace-name"
                    label="Workspace name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (nameError) setNameError(null);
                    }}
                    placeholder="Acme Support"
                    maxLength={80}
                    error={nameError ?? undefined}
                  />
                  {error ? <Notice tone="error">{error}</Notice> : null}
                  {notice ? <Notice tone="success">{notice}</Notice> : null}
                  <div>
                    <Button
                      type="submit"
                      loading={submitting}
                      loadingLabel="Creating…"
                      disabled={submitting}
                    >
                      <Icon name="Plus" size={14} />
                      Create workspace
                    </Button>
                  </div>
                </form>
                {activeWorkspace ? (
                  <p className="cloud-muted cloud-top-gap">
                    Active: {activeWorkspace.name} ({activeWorkspace.slug})
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Telemetry &amp; privacy
                </CardTitle>
              </CardHeader>
              <CardContent className="cloud-form">
                {telemetry ? (
                  <DescriptionList>
                    <DescriptionListItem term="Status">
                      {telemetry.active
                        ? telemetry.debug
                          ? "Active (debug mode — local stderr only)"
                          : "Active"
                        : telemetry.enabled
                          ? "Inactive (no endpoint configured)"
                          : `Disabled (${telemetry.reason ?? "opt-out"})`}
                    </DescriptionListItem>
                    <DescriptionListItem term="Opt-out">
                      {telemetry.optOutEnvVars.join(", ")}
                    </DescriptionListItem>
                  </DescriptionList>
                ) : null}
                <Disclosure summary="Privacy details">
                  <p className="cloud-muted cloud-top-gap">
                    Anonymous product telemetry collects only coarse usage, feature flags, token/cost
                    totals, and scrubbed error diagnostics — never prompts, outputs, secrets, workspace
                    names, raw local paths, or IP addresses. Self-hosted operators can audit payloads
                    locally with <code className="font-mono">KASITEK_TELEMETRY_DEBUG=1</code> or opt out
                    with <code className="font-mono">KASITEK_TELEMETRY=0</code> /{" "}
                    <code className="font-mono">DO_NOT_TRACK=1</code>.{" "}
                    <a
                      className="cloud-link"
                      href={telemetry?.docsUrl ?? "https://docs.kasitek.co.za/platform/telemetry/"}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Schema &amp; privacy docs
                    </a>
                  </p>
                </Disclosure>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="account">
          <div className="cloud-settings-section">
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Account
                </CardTitle>
              </CardHeader>
              <CardContent className="cloud-form">
                <DescriptionList>
                  <DescriptionListItem term="Name">
                    {account?.displayName ?? "Unknown"}
                  </DescriptionListItem>
                  <DescriptionListItem term="Email">
                    {account?.email ?? "Unknown"}
                  </DescriptionListItem>
                  <DescriptionListItem term="Workspaces">
                    {workspaces.length}
                  </DescriptionListItem>
                </DescriptionList>
                <Notice tone="info">Signed in with KasiTek Identity.</Notice>
                <div className="cloud-inline-actions">
                  <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                    Sign out
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="appearance">
          <div className="cloud-settings-section">
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Appearance
                </CardTitle>
                <CardDescription>
                  Theme, accent, density, text size and motion.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <AppearanceSettings />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
