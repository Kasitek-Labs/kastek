import { useState, type ReactNode } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CodeBlock } from "@kasitek-labs/ui/code";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { DescriptionList, DescriptionListItem } from "@kasitek-labs/ui/description-list";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, } from "@kasitek-labs/ui/dialog";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { EmptyState, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "@kasitek-labs/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from "@kasitek-labs/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@kasitek-labs/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, } from "@kasitek-labs/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import type { ApiKeyFixture, DeliveryFixture } from "../types";
export type DeveloperTab = "quickstart" | "api-keys" | "webhooks" | "documentation";
const developerTabs: Array<{
    id: DeveloperTab;
    label: string;
}> = [
    { id: "quickstart", label: "Quickstart" },
    { id: "api-keys", label: "API keys" },
    { id: "webhooks", label: "Webhooks" },
    { id: "documentation", label: "Documentation" },
];
const quickstartSnippet = `import { AgentServerClient } from "@kasitek/agents-client";

const client = new AgentServerClient({
  baseUrl: "https://agents.example.com",
  apiKey: process.env.KASITEK_API_KEY!,
});

// Create a draft-only agent with minimal fields. Projects are optional.
const agent = await client.createAgent("Renewal Specialist", {
  instructions: "Draft renewal outreach. Never send without approval.",
  model: { model: "openai/gpt-4.1-mini" },
  tools: [],
});

// Read the workspace detail; test and deploy explicitly from here or the console.
const detail = await client.getWorkspaceAgent(agent.id);
console.log(detail.agent.id, detail.agent.changeStatus, detail.agent.live);`;
const authSnippet = `curl https://agents.example.com/v1/agents \\
  -H "Authorization: Bearer $KASITEK_API_KEY"`;
const verifySnippet = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyWebhook(rawBody: Buffer, signature: string, secret: string) {
  // Verify the exact raw body before parsing JSON.
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const received = Buffer.from(signature, "hex");
  const computed = Buffer.from(expected, "hex");
  return received.length === computed.length && timingSafeEqual(received, computed);
}`;
function DeveloperTabs({ active }: {
    active: DeveloperTab;
}) {
    const { navigate } = useAgentsUi();
    return (<Tabs value={active} onValueChange={(value) => navigate(`/developers/${value}`)}>
        <TabsList aria-label="Developer sections">
          {developerTabs.map((tab) => (<TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>))}
        </TabsList>
      </Tabs>);
}
export function DevelopersScreen({ tab }: {
    tab: DeveloperTab;
}) {
    return (<>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Developers</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
      <DeveloperTabs active={tab}/>
      {tab === "quickstart" && <QuickstartView />}
      {tab === "api-keys" && <ApiKeysView />}
      {tab === "webhooks" && <WebhooksView />}
      {tab === "documentation" && <DocumentationView />}
    </>);
}
function CopyButton({ value, label = "Copy", toastMessage = "Copied to clipboard.", }: {
    value: string;
    label?: string;
    toastMessage?: string;
}) {
    const { pushToast } = useAgentsUi();
    return (<Button type="button" size="sm" variant="outline" onClick={async () => {
            try {
                await navigator.clipboard.writeText(value);
                pushToast(toastMessage);
            }
            catch {
                pushToast("Clipboard is unavailable in this browser context.", "danger");
            }
        }}>
      <Icon name="Copy" size={13}/> {label}
    </Button>);
}
function SectionHeader({ title, description, actions, }: {
    title: string;
    description?: string;
    actions?: ReactNode;
}) {
    return (<div className="flex items-center justify-between gap-2" style={{ alignItems: "flex-start", marginBottom: 14, flexWrap: "wrap" }}>
      <div>
        <h2 className="text-base font-semibold leading-tight">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>);
}
function QuickstartView() {
    const { navigate } = useAgentsUi();
    return (<div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Card className="p-4">
          <ol className="flex flex-col gap-4" style={{ gap: 0 }}>
            <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
              <span className="flex size-7 items-center justify-center rounded-full border border-success/40 bg-success/10 text-xs font-semibold text-success">
                <span className="font-mono text-xs" style={{ fontSize: 11, fontWeight: 700 }}>1</span>
              </span>
              <div className="rounded-md border p-3">
                <h4>Create a scoped API key</h4>
                <p>Shown once. Store it server-side.</p>
                <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
                  <Button type="button" size="sm" onClick={() => navigate("/developers/api-keys")}>
                    <Icon name="KeyRound" size={14}/> Open API keys
                  </Button>
                </div>
              </div>
            </li>
            <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
              <span className="flex size-7 items-center justify-center rounded-full border border-success/40 bg-success/10 text-xs font-semibold text-success">
                <span className="font-mono text-xs" style={{ fontSize: 11, fontWeight: 700 }}>2</span>
              </span>
              <div className="rounded-md border p-3">
                <h4>Install the TypeScript SDK</h4>
                <div className="flex items-center gap-2" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>
                  <CodeBlock code={"npm install @kasitek/agents-client"}/>
                  <CopyButton value="npm install @kasitek/agents-client" toastMessage="Install command copied."/>
                </div>
              </div>
            </li>
            <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
              <span className="flex size-7 items-center justify-center rounded-full border border-success/40 bg-success/10 text-xs font-semibold text-success">
                <span className="font-mono text-xs" style={{ fontSize: 11, fontWeight: 700 }}>3</span>
              </span>
              <div className="rounded-md border p-3">
                <h4>Make your first request</h4>
                <div style={{ marginTop: 10 }}>
                  <CodeBlock code={quickstartSnippet} title="TypeScript quickstart"/>
                  <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 8 }}>
                    <CopyButton value={quickstartSnippet} label="Copy snippet" toastMessage="Quickstart snippet copied."/>
                  </div>
                </div>
              </div>
            </li>
            <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3" style={{ paddingBottom: 0 }}>
              <span className="flex size-7 items-center justify-center rounded-full border border-warning/40 bg-warning/10 text-xs font-semibold text-warning">
                <span className="font-mono text-xs" style={{ fontSize: 11, fontWeight: 700 }}>4</span>
              </span>
              <div className="rounded-md border p-3">
                <h4>Test, then deploy in the console</h4>
                <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate("/agents")}>
                    Open Agents <Icon name="ChevronRight" size={14}/>
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => navigate("/developers/documentation")}>
                    Read documentation
                  </Button>
                </div>
              </div>
            </li>
          </ol>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Connection details</h2>
            </div>
            <Icon name="Terminal" size={17}/>
          </div>
          <DescriptionList>
            <DescriptionListItem term="Base URL">
              <span className="font-mono text-xs">https://agents.example.com/v1</span>
            </DescriptionListItem>
            <DescriptionListItem term="Auth header">
              <span className="font-mono text-xs">Authorization: Bearer &lt;key&gt;</span>
            </DescriptionListItem>
            <DescriptionListItem term="Format">JSON · UTF-8</DescriptionListItem>
          </DescriptionList>
          <div style={{ marginTop: 12 }}>
            <CopyButton value={authSnippet} label="Copy cURL" toastMessage="Authentication example copied."/>
          </div>
        </Card>

        <Notice tone="info"><div>
            <strong>Keep keys server-side.</strong> Never embed workspace keys in client code.
          </div></Notice>
      </div>
    </div>);
}
const apiKeyPermissions = [
    { id: "agents:read", label: "Read workspace inventory and agent details" },
    { id: "agents:author", label: "Create agents and edit drafts" },
    { id: "agents:test", label: "Run sandbox draft tests in Playground" },
    { id: "agents:deploy", label: "Deploy, roll back and pause Live versions" },
    { id: "agents:invoke", label: "Start sessions and invoke Live runs" },
    { id: "evaluations:run", label: "Run evaluations and read evidence" },
];
function defaultKeyPermissions(): Record<string, boolean> {
    return {
        "agents:read": true,
        "agents:author": true,
        "agents:test": false,
        "agents:deploy": false,
        "agents:invoke": false,
        "evaluations:run": false,
    };
}
function ApiKeysView() {
    const { apiKeys, projects, role, addApiKey, revokeApiKey, pushToast, runtimeMode, isAdmin, refresh } = useAgentsUi();
    const [createOpen, setCreateOpen] = useState(false);
    const [label, setLabel] = useState("");
    const [projectChoice, setProjectChoice] = useState("all");
    const [permissions, setPermissions] = useState<Record<string, boolean>>(() => defaultKeyPermissions());
    const [labelError, setLabelError] = useState("");
    const [permissionError, setPermissionError] = useState("");
    const [createError, setCreateError] = useState("");
    const [creating, setCreating] = useState(false);
    const [createdSecret, setCreatedSecret] = useState<{
        label: string;
        secret: string;
    } | null>(null);
    const [revokeTarget, setRevokeTarget] = useState<ApiKeyFixture | null>(null);
    const [revoking, setRevoking] = useState(false);
    const [rotateTarget, setRotateTarget] = useState<ApiKeyFixture | null>(null);
    const [rotating, setRotating] = useState(false);
    const [rotateError, setRotateError] = useState<string | null>(null);
    const canManage = runtimeMode === "fixture" ? role !== "member" : isAdmin;
    const openCreate = () => {
        if (!canManage) {
            pushToast("Owner or admin access is required to create API keys.", "info");
            return;
        }
        setLabel("");
        setProjectChoice("all");
        setPermissions(defaultKeyPermissions());
        setLabelError("");
        setPermissionError("");
        setCreateError("");
        setCreateOpen(true);
    };
    const submitCreate = async () => {
        if (creating)
            return;
        const selected = apiKeyPermissions.filter((permission) => permissions[permission.id]);
        if (!label.trim()) {
            setLabelError("Give this key a label so you can recognize it later.");
            return;
        }
        if (selected.length === 0) {
            setPermissionError("Choose at least one permission.");
            return;
        }
        setCreating(true);
        setCreateError("");
        try {
            const projectId = projectChoice === "all" ? null : projects.find((project) => project.name === projectChoice)?.id ?? null;
            const result = await addApiKey({
                label: label.trim(),
                grants: selected.map((permission) => permission.id),
                projectId,
            });
            setCreatedSecret({ label: result.key.label, secret: result.secret });
            setCreateOpen(false);
            pushToast("API key created. Copy the secret now — it will not be shown again.");
        }
        catch (error) {
            setCreateError(errorMessage(error));
        }
        finally {
            setCreating(false);
        }
    };
    return (<div className="flex flex-col gap-4">
      {createdSecret ? (<div className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-accent/40 p-4" role="status">
          <div>
            <strong>Copy your secret key now</strong>
            <div className="text-xs text-muted-foreground">
              “{createdSecret.label}” · shown once. Only the prefix is stored after dismissal.
            </div>
          </div>
          <CopyField value={createdSecret.secret} label="API key" copyLabel="Copy key" onCopy={() => pushToast("API key copied.")}/>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setCreatedSecret(null)}>
              I&apos;ve stored this key
            </Button>
          </div>
        </div>) : null}

      <Card className="p-4">
        <SectionHeader title="API keys" actions={<Button type="button" onClick={openCreate} disabled={!canManage} title={!canManage ? "Owner or admin access is required to create keys" : undefined}>
              <Icon name="Plus" size={15}/> Create API key
            </Button>}/>
        {apiKeys.length === 0 ? (<EmptyState icon={<Icon name="KeyRound" size={20}/>} title="No API keys yet" description="Create a scoped key for server-to-server calls." actions={<>{<Button type="button" onClick={openCreate} disabled={!canManage}>
                <Icon name="Plus" size={15}/> Create API key
              </Button>}</>}/>) : (<div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Label</TableHead>
                  <TableHead className="hidden md:table-cell">Prefix</TableHead>
                  <TableHead className="hidden md:table-cell">Scope</TableHead>
                  <TableHead className="hidden md:table-cell">Created</TableHead>
                  <TableHead className="hidden md:table-cell">Last used</TableHead>
                  <TableHead aria-label="Actions"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apiKeys.map((key) => (<TableRow key={key.id}>
                    <TableCell>
                      <div className="text-sm font-medium">{key.label}</div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{key.prefix}</TableCell>
                    <TableCell className="hidden md:table-cell">{key.scope}</TableCell>
                    <TableCell className="hidden md:table-cell">{key.created}</TableCell>
                    <TableCell className="hidden md:table-cell">{key.lastUsed}</TableCell>
                    <TableCell style={{ textAlign: "right" }}>
                      <Button type="button" size="sm" variant="ghost" disabled={!canManage} onClick={() => {
                    setRotateError(null);
                    setRotateTarget(key);
                }}>
                        <Icon name="RefreshCw" size={14}/> Rotate
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={!canManage} onClick={() => setRevokeTarget(key)}>
                        <Icon name="Trash2" size={14}/> Revoke
                      </Button>
                    </TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>)}
      </Card>

      <Dialog open={createOpen} onOpenChange={next => {
            if (!next) {
                (() => setCreateOpen(false))();
            }
        }}><DialogContent><DialogHeader><DialogTitle>{"Create API key"}</DialogTitle><DialogDescription>{"The secret is shown once."}</DialogDescription></DialogHeader>
        {createError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{createError}</div></Notice>) : null}
        <Field label="Label" error={labelError}>
          <Input aria-label="Label" value={label} onChange={(event) => {
            setLabel(event.target.value);
            if (labelError)
                setLabelError("");
        }} placeholder="e.g. Growth backend" autoFocus/>
        </Field>
        <Field label="Project scope">
          <Select value={projectChoice} onValueChange={setProjectChoice}>
            <SelectTrigger id="api-key-project-scope" aria-label="Project scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accessible projects</SelectItem>
              {projects.map((project) => (<SelectItem key={project.id} value={project.name}>{project.name} only</SelectItem>))}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex flex-col gap-1.5" style={{ marginBottom: 6 }}>
          <span className="text-sm font-medium">Permissions</span>
          <div className="rounded-md border bg-muted/40 p-3" style={{ padding: "6px 12px" }}>
            {apiKeyPermissions.map((permission) => {
            const id = `api-key-permission-${permission.id.replace(/[^a-z0-9]+/gi, "-")}`;
            return (<div key={permission.id} className="flex items-start gap-2 text-sm">
                  <Checkbox id={id} checked={Boolean(permissions[permission.id])} onCheckedChange={(checked) => {
                    setPermissions((current) => ({ ...current, [permission.id]: checked === true }));
                    if (permissionError)
                        setPermissionError("");
                }}/>
                  <Label htmlFor={id} className="font-normal">
                    <span className="font-mono text-xs">{permission.id}</span>
                    <span className="block text-xs text-muted-foreground">{permission.label}</span>
                  </Label>
                </div>);
        })}
          </div>
          {permissionError ? <span className="text-xs text-destructive" role="alert">{permissionError}</span> : null}
        </div>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void submitCreate()} disabled={creating}>
              {creating ? "Creating…" : "Create key"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>

      <ConfirmDialog open={revokeTarget !== null} onOpenChange={(open) => {
            if (!open && !revoking)
                setRevokeTarget(null);
        }} title={`Revoke “${revokeTarget?.label ?? ""}”?`} description="Requests using this key will fail immediately. This cannot be undone." confirmLabel="Revoke key" busyLabel="Revoking…" danger busy={revoking} onConfirm={() => {
            if (!revokeTarget || revoking)
                return;
            const target = revokeTarget;
            setRevoking(true);
            return revokeApiKey(target.id).then((result) => {
                setRevoking(false);
                if (result.ok) {
                    pushToast(`“${target.label}” revoked.`);
                    setRevokeTarget(null);
                    return;
                }
                pushToast(result.message, "danger");
                throw new Error(result.message);
            }, (error) => {
                setRevoking(false);
                const message = errorMessage(error);
                pushToast(message, "danger");
                throw error;
            });
        }}>
        <Notice tone="error">
          <div>
            <strong>Immediate impact.</strong> Requests using{" "}
            <span className="font-mono text-xs">{revokeTarget?.prefix}</span> will fail.
          </div>
        </Notice>
      </ConfirmDialog>

      <Dialog open={rotateTarget !== null} onOpenChange={next => {
            if (!next) {
                (() => {
                    if (!rotating)
                        setRotateTarget(null);
                })();
            }
        }}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{`Rotate “${rotateTarget?.label ?? ""}”?`}</DialogTitle><DialogDescription>{"Issues a replacement key and revokes the old one."}</DialogDescription></DialogHeader>
        {rotateError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{rotateError}</div></Notice>) : null}
        <Notice tone="warning"><div>
            <strong>Immediate cutover.</strong> <span className="font-mono text-xs">{rotateTarget?.prefix}</span> stops working now.
          </div></Notice>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setRotateTarget(null)} disabled={rotating}>
              Cancel
            </Button>
            <Button type="button" disabled={rotating || runtimeMode !== "live"} onClick={() => {
                if (!rotateTarget || rotating || runtimeMode !== "live")
                    return;
                const target = rotateTarget;
                const keyHash = encodeURIComponent(target.hash ?? target.id);
                setRotating(true);
                setRotateError(null);
                void apiV1<{
                    key?: string;
                    label?: string;
                }>("POST", `/v1/api-keys/${keyHash}/rotate`, {})
                    .then(async (response) => {
                    const secret = String(response.key ?? "");
                    if (!secret)
                        throw new Error("The server did not return the replacement key.");
                    setCreatedSecret({ label: `${target.label} (rotated)`, secret });
                    setRotateTarget(null);
                    pushToast(`“${target.label}” rotated. Copy the replacement key now.`);
                    await refresh();
                })
                    .catch((error) => setRotateError(errorMessage(error)))
                    .finally(() => setRotating(false));
            }}>
              <Icon name="RefreshCw" size={14}/> {rotating ? "Rotating…" : "Rotate key"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>
    </div>);
}
function WebhooksView() {
    const { webhooks, deliveries, webhookEventTypes, role, session, runtimeMode, isAdmin, addWebhook, toggleWebhookStatus, replayDelivery, pushToast, refresh, } = useAgentsUi();
    const eventLabels: Record<string, string> = {
        "run.completed": "Run completed",
        "run.failed": "Run failed",
        "approval.requested": "Approval requested",
        "approval.resolved": "Approval resolved",
        "workflow.run.completed": "Workflow run completed",
        "workflow.run.failed": "Workflow run failed",
        "workflow.run.cancelled": "Workflow run cancelled",
        "workflow.approval.decided": "Workflow approval decided",
        "workflow.approval.invalidated": "Workflow approval invalidated",
        "tool_effect.resolved": "Tool effect resolved",
        "webhook.test": "Webhook test event",
    };
    const eventOptions = webhookEventTypes.map((id) => ({ id, label: eventLabels[id] ?? id }));
    const [section, setSection] = useState<"endpoints" | "deliveries">("endpoints");
    const [addOpen, setAddOpen] = useState(false);
    const [url, setUrl] = useState("");
    const [description, setDescription] = useState("");
    const [events, setEvents] = useState<Record<string, boolean>>({});
    const [urlError, setUrlError] = useState("");
    const [eventError, setEventError] = useState("");
    const [addError, setAddError] = useState("");
    const [addBusy, setAddBusy] = useState(false);
    const [createdWebhook, setCreatedWebhook] = useState<{
        name: string;
        secret: string;
    } | null>(null);
    const [selectedDeliveryId, setSelectedDeliveryId] = useState<string | null>(null);
    const [replayTarget, setReplayTarget] = useState<DeliveryFixture | null>(null);
    const [dispatchNow, setDispatchNow] = useState("");
    const [dispatchBusy, setDispatchBusy] = useState(false);
    const [dispatchStatus, setDispatchStatus] = useState<string | null>(null);
    const canManage = runtimeMode === "fixture" ? role !== "member" : isAdmin || Boolean(session?.grants.includes("webhooks:manage"));
    const endpointName = (endpointId: string) => webhooks.find((endpoint) => endpoint.id === endpointId)?.name ?? "Unknown endpoint";
    const selectedDelivery = selectedDeliveryId
        ? deliveries.find((delivery) => delivery.id === selectedDeliveryId) ?? null
        : null;
    const openAdd = () => {
        if (!canManage) {
            pushToast("Owner or webhook manage access is required to add endpoints.", "info");
            return;
        }
        setUrl("");
        setDescription("");
        const defaultEvent = eventOptions.find((event) => event.id === "workflow.run.failed")?.id ??
            eventOptions.find((event) => event.id === "run.failed")?.id ??
            eventOptions[0]?.id;
        setEvents(defaultEvent ? { [defaultEvent]: true } : {});
        setUrlError("");
        setEventError("");
        setAddError("");
        setAddOpen(true);
    };
    const submitAdd = async () => {
        if (addBusy)
            return;
        const trimmed = url.trim();
        let parsed: URL | null;
        try {
            parsed = new URL(trimmed);
        }
        catch {
            parsed = null;
        }
        if (!parsed || !["http:", "https:"].includes(parsed.protocol)) {
            setUrlError("Enter a complete http(s) URL, for example https://hooks.example.com/agents.");
            return;
        }
        const chosen = eventOptions.filter((event) => events[event.id]);
        if (chosen.length === 0) {
            setEventError("Choose at least one event to deliver.");
            return;
        }
        const name = description.trim() || parsed.hostname || "Webhook endpoint";
        setAddBusy(true);
        setAddError("");
        try {
            const result = await addWebhook({
                name,
                url: trimmed,
                events: chosen.map((event) => event.id),
            });
            setCreatedWebhook({ name: result.endpoint.name, secret: result.signingSecret });
            setAddOpen(false);
            setSection("endpoints");
            pushToast(`Endpoint “${result.endpoint.name}” added. Copy its signing secret now.`);
        }
        catch (error) {
            setAddError(errorMessage(error));
        }
        finally {
            setAddBusy(false);
        }
    };
    return (<div className="flex flex-col gap-4">
      {createdWebhook ? (<div className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-accent/40 p-4" role="status">
          <div>
            <strong>Signing secret for “{createdWebhook.name}”</strong>
            <div className="text-xs text-muted-foreground">Shown once.</div>
          </div>
          <CopyField value={createdWebhook.secret} label="signing secret" copyLabel="Copy secret" onCopy={() => pushToast("Signing secret copied.")}/>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setCreatedWebhook(null)}>
              I&apos;ve stored the signing secret
            </Button>
          </div>
        </div>) : null}

      <Card className="p-4">
        <SectionHeader title="Webhooks" actions={<>
              <Tabs value={section} onValueChange={(value) => setSection(value as "endpoints" | "deliveries")}>
                <TabsList aria-label="Webhook views">
                  <TabsTrigger value="endpoints">
                    Endpoints <span className="text-muted-foreground/80">{webhooks.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="deliveries">
                    Delivery logs <span className="text-muted-foreground/80">{deliveries.length}</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Button type="button" onClick={openAdd} disabled={!canManage} title={!canManage ? "Owner or webhook manage access is required" : undefined}>
                <Icon name="Plus" size={15}/> Add endpoint
              </Button>
            </>}/>

        {runtimeMode === "live" ? (<section className="rounded-md border bg-muted/40 p-3" style={{ marginBottom: 16 }}>
            <div className="flex flex-wrap items-center justify-between gap-2" style={{ alignItems: "flex-start", marginBottom: 10 }}>
              <div>
                <div className="text-sm font-medium">Delivery diagnostics</div>
              </div>
              <StatusPill status={canManage ? "info" : "neutral"} tone={canManage ? "info" : "neutral"} label={canManage ? "Webhook manager" : "Read only"}/>
            </div>
            {dispatchStatus ? (<Notice tone="info" style={{ marginBottom: 10 }}><div>{dispatchStatus}</div></Notice>) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Controlled clock" hint="ISO 8601; optional.">
                <Input aria-label="Controlled clock" value={dispatchNow} onChange={(event) => setDispatchNow(event.target.value)} placeholder="e.g. 2026-12-18T00:00:00Z" disabled={dispatchBusy}/>
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Actions</span>
                <div className="flex flex-wrap items-center gap-2" style={{ paddingTop: 4 }}>
                  <Button type="button" variant="outline" disabled={!canManage || dispatchBusy} onClick={() => {
                setDispatchBusy(true);
                setDispatchStatus(null);
                void apiV1<{
                    now?: string;
                    processed?: unknown[];
                    failed?: unknown[];
                }>("POST", "/v1/webhook-deliveries/dispatch", { ...(dispatchNow.trim() ? { now: dispatchNow.trim() } : {}) })
                    .then(async (result) => {
                    const summary = `Dispatched ${result.processed?.length ?? 0} due delivery attempt(s) at ${result.now ?? "server time"}.`;
                    setDispatchStatus(summary);
                    await refresh();
                    pushToast(summary);
                })
                    .catch((error) => {
                    setDispatchStatus(null);
                    pushToast(errorMessage(error), "danger");
                })
                    .finally(() => setDispatchBusy(false));
            }}>
                    <Icon name="RefreshCw" size={13}/> {dispatchBusy ? "Dispatching…" : "Dispatch due deliveries"}
                  </Button>
                  <Button type="button" variant="ghost" disabled={dispatchBusy} onClick={() => {
                setDispatchNow("");
                setDispatchStatus(null);
            }}>
                    Clear clock
                  </Button>
                </div>
              </div>
            </div>
          </section>) : null}

        {section === "endpoints" ? (webhooks.length === 0 ? (<EmptyState icon={<Icon name="Link2" size={20}/>} title="No webhook endpoints" description="Register an HTTPS endpoint to receive signed events." actions={<>{<Button type="button" onClick={openAdd} disabled={!canManage}>
                  <Icon name="Plus" size={15}/> Add endpoint
                </Button>}{<Button type="button" variant="ghost" onClick={() => setSection("deliveries")}>
                  View delivery logs
                </Button>}</>}/>) : (<div className="flex flex-col gap-4">
              {webhooks.map((endpoint) => (<div key={endpoint.id} className="flex flex-col gap-2 rounded-md border bg-muted/40 p-3" style={{ gap: 10 }}>
                  <div className="flex items-center justify-between gap-2" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="flex flex-wrap items-center gap-2" style={{ gap: 8 }}>
                        <span className="text-sm font-medium">{endpoint.name}</span>
                        <StatusPill status={endpoint.status === "active" ? "success" : "warning"} tone={endpoint.status === "active" ? "success" : "warning"} label={endpoint.status === "active" ? "Active" : "Paused"}/>
                      </div>
                      <div className="font-mono text-xs" style={{ marginTop: 4, color: "var(--muted-foreground)", wordBreak: "break-all" }}>
                        {endpoint.url}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => {
                    if (runtimeMode === "live") {
                        void apiV1<{
                            signingSecret?: string;
                            signingKeyId?: string;
                        }>("POST", `/v1/webhook-endpoints/${encodeURIComponent(endpoint.id)}/rotate-key`, {})
                            .then(async (result) => {
                            if (result.signingSecret) {
                                setCreatedWebhook({ name: endpoint.name, secret: result.signingSecret });
                            }
                            await refresh();
                            pushToast(`Signing key rotated for ${endpoint.name}. Copy the new secret now.`);
                        })
                            .catch((cause) => pushToast(errorMessage(cause), "danger"));
                    }
                    else {
                        setCreatedWebhook({
                            name: endpoint.name,
                            secret: `whsec_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 20)}`,
                        });
                        pushToast(`Signing key rotated for ${endpoint.name}. Copy the new secret now.`);
                    }
                }}>
                        <Icon name="RefreshCw" size={13}/> Rotate signing key
                      </Button>
                      <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => {
                    const wasActive = endpoint.status === "active";
                    void toggleWebhookStatus(endpoint.id).then((result) => {
                        if (result.ok) {
                            pushToast(wasActive ? `${endpoint.name} paused.` : `${endpoint.name} resumed.`);
                        }
                        else {
                            pushToast(result.message, "danger");
                        }
                    });
                }}>
                        {endpoint.status === "active" ? <Icon name="Pause" size={13}/> : <Icon name="Play" size={13}/>}
                        {endpoint.status === "active" ? "Pause" : "Resume"}
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2" style={{ gap: 6 }}>
                    {endpoint.events.map((event) => (<StatusPill key={event} status={"neutral"} tone={"neutral"} label={<><span className="font-mono text-xs">{event}</span></>}/>))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2" style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
                    <span>
                      Signing secret <span className="font-mono text-xs">{endpoint.signingKey}</span> · Created {endpoint.createdAt}
                    </span>
                  </div>
                  <Disclosure summary={"Endpoint diagnostics"}>

                    <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 8 }}>
                      <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => {
                    if (runtimeMode === "live") {
                        void apiV1<{
                            delivery?: {
                                status?: string;
                            };
                        }>("POST", `/v1/webhook-endpoints/${encodeURIComponent(endpoint.id)}/test`, { ...(dispatchNow.trim() ? { now: dispatchNow.trim() } : {}) })
                            .then(async (result) => {
                            await refresh();
                            pushToast(`Test delivery ${result.delivery?.status ?? "queued"} for ${endpoint.name}.`);
                        })
                            .catch((cause) => pushToast(errorMessage(cause), "danger"));
                    }
                    else {
                        pushToast(`Test event queued for ${endpoint.name}. Delivery appears in logs.`);
                    }
                }}>
                        <Icon name="RefreshCw" size={13}/> Send test event
                      </Button>
                    </div>
                  </Disclosure>
                </div>))}
            </div>)) : deliveries.length === 0 ? (<EmptyState icon={<Icon name="Link2" size={20}/>} title="No deliveries yet" description="Delivery attempts appear here." actions={<>{<Button type="button" variant="outline" onClick={() => setSection("endpoints")}>
                View endpoints
              </Button>}</>}/>) : (<div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead className="hidden md:table-cell">Endpoint</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Attempts</TableHead>
                  <TableHead className="hidden md:table-cell">Time</TableHead>
                  <TableHead className="hidden md:table-cell" aria-label="Inspect"/>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((delivery) => (<TableRow key={delivery.id} className="cursor-pointer" onClick={() => setSelectedDeliveryId(delivery.id)}>
                    <TableCell>
                      <div className="font-mono text-sm font-medium">{delivery.event}</div>
                      <div className="font-mono text-xs text-muted-foreground">{delivery.id}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{endpointName(delivery.endpointId)}</TableCell>
                    <TableCell>
                      <StatusPill status={delivery.status === "failed"
                    ? "danger"
                    : delivery.status === "replayed"
                        ? "info"
                        : "success"} tone={delivery.status === "failed"
                    ? "danger"
                    : delivery.status === "replayed"
                        ? "info"
                        : "success"} label={delivery.status === "failed"
                    ? "Failed"
                    : delivery.status === "replayed"
                        ? "Replayed"
                        : "Delivered"}/>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{delivery.attempts}</TableCell>
                    <TableCell className="hidden md:table-cell">{delivery.at}</TableCell>
                    <TableCell className="hidden md:table-cell" style={{ textAlign: "right" }}>
                      <Button type="button" size="sm" variant="ghost" onClick={(event) => {
                    event.stopPropagation();
                    setSelectedDeliveryId(delivery.id);
                }}>
                        Inspect <Icon name="ChevronRight" size={14}/>
                      </Button>
                    </TableCell>
                  </TableRow>))}
              </TableBody>
            </Table>
          </div>)}
      </Card>

      <Dialog open={addOpen} onOpenChange={next => {
            if (!next) {
                (() => setAddOpen(false))();
            }
        }}><DialogContent><DialogHeader><DialogTitle>{"Add webhook endpoint"}</DialogTitle><DialogDescription>{"Uses server defaults for retries, timeouts and signing."}</DialogDescription></DialogHeader>
        {addError ? (<Notice tone="error" style={{ marginBottom: 12 }}><div>{addError}</div></Notice>) : null}
        <Field label="Endpoint URL" error={urlError} hint="Private destinations require server allow-listing.">
          <Input aria-label="Endpoint URL" value={url} onChange={(event) => {
            setUrl(event.target.value);
            if (urlError)
                setUrlError("");
        }} placeholder="https://hooks.example.com/agents" autoFocus/>
        </Field>
        <Field label="Description (optional)" hint="Defaults to the URL hostname.">
          <Input aria-label="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Growth production events"/>
        </Field>
        <div className="flex flex-col gap-1.5" style={{ marginBottom: 6 }}>
          <span className="text-sm font-medium">Events</span>
          <div className="rounded-md border bg-muted/40 p-3" style={{ padding: "6px 12px" }}>
            {eventOptions.map((event) => {
            const id = `webhook-event-${event.id.replace(/[^a-z0-9]+/gi, "-")}`;
            return (<div key={event.id} className="flex items-start gap-2 text-sm">
                  <Checkbox id={id} checked={Boolean(events[event.id])} onCheckedChange={(checked) => {
                    setEvents((current) => ({ ...current, [event.id]: checked === true }));
                    if (eventError)
                        setEventError("");
                }}/>
                  <Label htmlFor={id} className="font-normal">
                    <span className="font-mono text-xs">{event.id}</span>
                    <span className="block text-xs text-muted-foreground">{event.label}</span>
                  </Label>
                </div>);
        })}
          </div>
          {eventError ? <span className="text-xs text-destructive" role="alert">{eventError}</span> : null}
        </div>
      <DialogFooter>{<>
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)} disabled={addBusy}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void submitAdd()} disabled={addBusy}>
              {addBusy ? "Adding…" : "Add endpoint"}
            </Button>
          </>}</DialogFooter></DialogContent></Dialog>

      <Sheet open={selectedDelivery !== null} onOpenChange={next => {
            if (!next) {
                (() => setSelectedDeliveryId(null))();
            }
        }}><SheetContent side="right" className="sm:max-w-2xl"><SheetHeader><SheetTitle>{"Delivery detail"}</SheetTitle></SheetHeader>
        {selectedDelivery ? (<div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2" style={{ gap: 8 }}>
              <StatusPill status={selectedDelivery.status === "failed"
                ? "danger"
                : selectedDelivery.status === "replayed"
                    ? "info"
                    : "success"} tone={selectedDelivery.status === "failed"
                ? "danger"
                : selectedDelivery.status === "replayed"
                    ? "info"
                    : "success"} label={selectedDelivery.status === "failed"
                ? "Failed"
                : selectedDelivery.status === "replayed"
                    ? "Replayed"
                    : "Delivered"}/>
              <span className="font-mono text-xs">{selectedDelivery.id}</span>
              <span className="text-muted-foreground">· {selectedDelivery.event}</span>
            </div>

            <DescriptionList>
              <DescriptionListItem term="Endpoint">{endpointName(selectedDelivery.endpointId)}</DescriptionListItem>
              <DescriptionListItem term="Attempts">{selectedDelivery.attempts}</DescriptionListItem>
              <DescriptionListItem term="Last attempt">{selectedDelivery.at}</DescriptionListItem>
            </DescriptionList>

            <Notice tone={selectedDelivery.status === "failed" ? "error" : "success"}>
              <div>{selectedDelivery.detail}</div>
            </Notice>

            <div>
              <div className="text-sm font-medium" style={{ marginBottom: 6 }}>Stored delivery preview (redacted)</div>
              <CodeBlock code={`POST ${endpointName(selectedDelivery.endpointId)} (${webhooks.find((item) => item.id === selectedDelivery.endpointId)?.url ?? "endpoint URL"})
x-kasitek-signature: <computed over raw body>
x-kasitek-signature-key: ${webhooks.find((item) => item.id === selectedDelivery.endpointId)?.activeKeyId ?? "active signing key"}
content-type: application/json

${JSON.stringify({
                id: selectedDelivery.eventId ?? selectedDelivery.id,
                type: selectedDelivery.eventType ?? selectedDelivery.event.split(" · ")[0],
                payload: selectedDelivery.eventPayload ?? { deliveryId: selectedDelivery.id, redacted: true },
            }, null, 2)}`}/>
            </div>

            {selectedDelivery.status === "failed" ? (<Notice tone="warning"><div>Replay resends the same event ID without re-running the agent.</div></Notice>) : (<Notice tone="info"><div>
                  {selectedDelivery.status === "replayed" ? "Already replayed." : "Read-only."}
                </div></Notice>)}

            <div className="flex flex-wrap items-center gap-2">
              {selectedDelivery.status === "failed" ? (<Button type="button" onClick={() => {
                    setReplayTarget(selectedDelivery);
                }} disabled={!canManage} title={!canManage ? "Owner or webhook manage access is required to replay" : undefined}>
                  <Icon name="RefreshCw" size={14}/> Replay delivery
                </Button>) : null}
              <Button type="button" variant="outline" onClick={() => setSelectedDeliveryId(null)}>
                Close
              </Button>
            </div>
          </div>) : null}
      </SheetContent></Sheet>

      <ConfirmDialog open={replayTarget !== null} onOpenChange={(open) => {
            if (!open)
                setReplayTarget(null);
        }} title={`Replay ${replayTarget?.id ?? ""}?`} description="Confirm the receiver can handle a duplicate." confirmLabel="Replay delivery" busyLabel="Replaying…" onConfirm={async () => {
            if (!replayTarget)
                return;
            const target = replayTarget;
            const result = await replayDelivery(target.id, {
                ...(dispatchNow.trim() ? { now: dispatchNow.trim() } : {}),
            });
            if (result.ok) {
                pushToast(`${target.id} queued for replay.`);
                setReplayTarget(null);
                return;
            }
            throw new Error(result.message);
        }}>
        <Notice tone="warning">
          <div>
            <strong>Possible duplicate.</strong> Same event ID is reused.
          </div>
        </Notice>
      </ConfirmDialog>
    </div>);
}
function DocumentationView() {
    const { navigate } = useAgentsUi();
    return (<div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Authentication</h2>
            </div>
            <Icon name="CodeXml" size={17}/>
          </div>
          <CodeBlock code={authSnippet}/>
          <p style={{ fontSize: 12.5, color: "var(--muted-foreground)", marginTop: 10 }}>Send keys only from a backend.</p>
          <div style={{ marginTop: 10 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => navigate("/developers/api-keys")}>
              <Icon name="KeyRound" size={14}/> Manage API keys
            </Button>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Agents and lifecycle</h2>
            </div>
            <Icon name="Rocket" size={17}/>
          </div>
          <ul className="flex flex-col gap-2 text-sm">
            <li className="text-warning">Edits autosave to Draft.</li>
            <li className="text-success">Deployment is explicit per agent.</li>
            <li className="text-warning">Rollback changes only Live; conversations stay pinned.</li>
            <li>Projects are optional filters.</li>
          </ul>
          <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 12 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => navigate("/agents")}>
              Open Agents
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => navigate("/developers/quickstart")}>
              Quickstart
            </Button>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Webhooks and signatures</h2>
            </div>
            <Icon name="Link2" size={17}/>
          </div>
          <CodeBlock code={verifySnippet}/>
          <p style={{ fontSize: 12.5, color: "var(--muted-foreground)", marginTop: 10 }}>
            Verify <span className="font-mono text-xs">x-kasitek-signature</span> on the raw body. Accept{" "}
            <span className="font-mono text-xs">x-kasitek-signature-previous</span> during rotation.
          </p>
          <div style={{ marginTop: 10 }}>
            <Button type="button" size="sm" variant="outline" onClick={() => navigate("/developers/webhooks")}>
              Open webhooks
            </Button>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-tight">Errors and redaction</h2>
            </div>
            <Icon name="ShieldCheck" size={17}/>
          </div>
          <ul className="flex flex-col gap-2 text-sm">
            <li>
              <Icon name="CheckCircle2" size={14}/>
              <span>Stable error codes with a next step.</span>
            </li>
            <li>
              <Icon name="CheckCircle2" size={14}/>
              <span>Tool arguments and payloads are redacted in traces.</span>
            </li>
            <li>
              <Icon name="CheckCircle2" size={14}/>
              <span>Replay is audited and never invokes business tools.</span>
            </li>
            <li>
              <Icon name="CheckCircle2" size={14}/>
              <span>Mutating calls accept an idempotency key.</span>
            </li>
          </ul>
          <div style={{ marginTop: 12 }}>
            <Button type="button" size="sm" variant="ghost" onClick={() => navigate("/activity")}>
              <Icon name="ArrowLeft" size={14}/> See Activity examples
            </Button>
          </div>
        </Card>
      </div>
    </div>);
}
