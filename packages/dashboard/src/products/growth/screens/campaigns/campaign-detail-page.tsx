import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Eye,
  Megaphone,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserMinus,
  Users,
} from "@/shared/icons";
import { Link, useNavigate, useParams } from "react-router";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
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

import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import type { Campaign, CampaignStatus } from "@/shared/data/types";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabSearch,
  LabStatCard,
  LabStatGrid,
  LabTableSurface,
} from "@/shared/components/lab-page";
import {
  campaignStatusLabel,
  formatDate,
  formatNumber,
  formatShortDateTime,
} from "@/shared/lib/format";
import { useDemoStore } from "@/shared/store/demo-store";
import { makeCampaignId } from "./campaign-data";
import { CampaignEditDialog } from "./campaign-edit-dialog";
import { CampaignLaunchDialog } from "./campaign-launch-dialog";
import {
  RecipientStatusBadge,
  CampaignRecipientDetails,
} from "./campaign-recipient-details";
import {
  buildCampaignRecipients,
  type CampaignRecipient,
  type CampaignRecipientStatus,
} from "./campaign-recipients";
import {
  CampaignTemplatePreview,
  templateForCampaign,
} from "./campaign-template-preview";

type DetailTab = "overview" | "recipients" | "template";
type RecipientGroup = "all" | "failed" | "skipped";

const PAGE_SIZE = 20;

const recipientStatuses: CampaignRecipientStatus[] = [
  "PENDING",
  "QUEUED",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "BLOCKED",
  "SKIPPED",
  "UNSUBSCRIBED",
];

function emptyStatusCounts(): Record<CampaignRecipientStatus, number> {
  return {
    PENDING: 0,
    QUEUED: 0,
    PROCESSING: 0,
    SENT: 0,
    DELIVERED: 0,
    READ: 0,
    FAILED: 0,
    BLOCKED: 0,
    SKIPPED: 0,
    UNSUBSCRIBED: 0,
  };
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function CampaignDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { orgCampaigns, dispatch } = useDemoStore();
  const { confirm } = useConfirmationDialog();

  const campaign = orgCampaigns.find((item) => item.id === id) ?? null;

  const [tab, setTab] = React.useState<DetailTab>("overview");
  const [recipientGroup, setRecipientGroup] = React.useState<RecipientGroup>("all");
  const [recipientSearch, setRecipientSearch] = React.useState("");
  const [recipientStatus, setRecipientStatus] = React.useState("ALL");
  const [page, setPage] = React.useState(0);
  const [statusOverrides, setStatusOverrides] = React.useState<
    Record<string, CampaignRecipientStatus>
  >({});
  const [selectedRecipientId, setSelectedRecipientId] = React.useState<string | null>(null);
  const [messageRecipientId, setMessageRecipientId] = React.useState<string | null>(null);
  const [errorRecipientId, setErrorRecipientId] = React.useState<string | null>(null);
  const [previewRecipientId, setPreviewRecipientId] = React.useState("");
  const [editOpen, setEditOpen] = React.useState(false);
  const [launchOpen, setLaunchOpen] = React.useState(false);

  const baseRecipients = React.useMemo(
    () => (campaign ? buildCampaignRecipients(campaign) : []),
    [campaign],
  );

  const recipients = React.useMemo(
    () =>
      baseRecipients.map((recipient) =>
        statusOverrides[recipient.id]
          ? {
              ...recipient,
              status: statusOverrides[recipient.id],
              failedAt: null,
              errorMessage: null,
            }
          : recipient,
      ),
    [baseRecipients, statusOverrides],
  );

  React.useEffect(() => {
    setTab("overview");
    setRecipientGroup("all");
    setRecipientSearch("");
    setRecipientStatus("ALL");
    setPage(0);
    setStatusOverrides({});
    setSelectedRecipientId(null);
    setMessageRecipientId(null);
    setErrorRecipientId(null);
    setPreviewRecipientId("");
    setEditOpen(false);
    setLaunchOpen(false);
  }, [campaign?.id]);

  React.useEffect(() => {
    setPage(0);
  }, [recipientGroup, recipientSearch, recipientStatus]);

  const statusCounts = React.useMemo(() => {
    const counts = emptyStatusCounts();
    for (const recipient of recipients) counts[recipient.status] += 1;
    return counts;
  }, [recipients]);

  const total = recipients.length;
  const delivered = statusCounts.DELIVERED + statusCounts.READ;
  const read = statusCounts.READ;
  const failed = statusCounts.FAILED;
  const blocked = statusCounts.BLOCKED;
  const skipped = statusCounts.SKIPPED + statusCounts.UNSUBSCRIBED;
  const failedGroup = statusCounts.FAILED + statusCounts.BLOCKED;
  const activeCount = statusCounts.QUEUED + statusCounts.PROCESSING;
  const pending = statusCounts.PENDING;
  const remaining = pending + activeCount;
  const processed = Math.max(0, total - remaining);
  const progress = total ? Math.round((processed / total) * 100) : 0;
  const deliveryRate = total ? Math.round((delivered / total) * 100) : 0;
  const readRate = delivered ? Math.round((read / delivered) * 100) : 0;

  const groupFiltered = React.useMemo(() => {
    if (recipientGroup === "failed") {
      return recipients.filter(
        (recipient) =>
          recipient.status === "FAILED" || recipient.status === "BLOCKED",
      );
    }
    if (recipientGroup === "skipped") {
      return recipients.filter(
        (recipient) =>
          recipient.status === "SKIPPED" ||
          recipient.status === "UNSUBSCRIBED",
      );
    }
    return recipients;
  }, [recipientGroup, recipients]);

  const filteredRecipients = React.useMemo(() => {
    const needle = recipientSearch.trim().toLowerCase();
    return groupFiltered.filter((recipient) => {
      if (recipientStatus !== "ALL" && recipient.status !== recipientStatus) {
        return false;
      }
      if (!needle) return true;
      return [recipient.name, recipient.phone, recipient.list, recipient.location]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [groupFiltered, recipientSearch, recipientStatus]);

  const pageCount = Math.max(1, Math.ceil(filteredRecipients.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filteredRecipients.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE,
  );
  const start = filteredRecipients.length ? safePage * PAGE_SIZE + 1 : 0;
  const end = Math.min(filteredRecipients.length, (safePage + 1) * PAGE_SIZE);

  const selectedRecipient =
    recipients.find((recipient) => recipient.id === selectedRecipientId) ?? null;
  const messageRecipient =
    recipients.find((recipient) => recipient.id === messageRecipientId) ?? null;
  const errorRecipient =
    recipients.find((recipient) => recipient.id === errorRecipientId) ?? null;
  const previewRecipient =
    recipients.find((recipient) => recipient.id === previewRecipientId) ??
    selectedRecipient ??
    recipients.find((recipient) => recipient.status === "READ") ??
    recipients[0] ??
    null;

  if (!campaign) {
    return (
      <LabPageLayout>
        <LabPage
          title="Campaign not found"
          backHref="/growth/campaigns"
          backLabel="Campaigns"
        >
          <LabEmptyState
            icon={Megaphone}
            title="Campaign not found"
            description="It may belong to another workspace, or it may have been deleted."
            action={
              <Button asChild>
                <Link to="/growth/campaigns">Back to campaigns</Link>
              </Button>
            }
          />
        </LabPage>
      </LabPageLayout>
    );
  }

  const campaignId = campaign.id;
  const campaignName = campaign.name;
  const template = templateForCampaign(campaign);
  const canLaunch = campaign.status === "DRAFT" || campaign.status === "SCHEDULED";
  const canPause = campaign.status === "SENDING";
  const canResume = campaign.status === "PAUSED";
  const retryPrimary = !canLaunch && !canPause && !canResume && failedGroup > 0;

  function changeStatus(status: CampaignStatus) {
    dispatch({ type: "setCampaignStatus", id: campaignId, status });
    toast.success(`Campaign moved to ${campaignStatusLabel(status).toLowerCase()}.`);
  }

  function retryFailed() {
    const retryable = recipients.filter(
      (recipient) =>
        recipient.status === "FAILED" || recipient.status === "BLOCKED",
    );
    if (!retryable.length) return;
    setStatusOverrides((current) => {
      const next = { ...current };
      for (const recipient of retryable) next[recipient.id] = "QUEUED";
      return next;
    });
    toast.success(`${formatNumber(retryable.length)} recipients queued again.`);
  }

  function duplicateCampaign() {
    const newId = makeCampaignId();
    dispatch({
      type: "duplicateCampaign",
      id: campaignId,
      newId,
      now: new Date().toISOString(),
    });
    toast.success("Campaign duplicated as a draft.");
    navigate(`/growth/campaigns/${newId}`);
  }

  async function deleteCampaign() {
    const confirmed = await confirm({
      title: `Delete “${campaignName}”?`,
      description: "The campaign is removed from this demo workspace.",
      confirmLabel: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    dispatch({ type: "deleteCampaign", id: campaignId });
    toast.success("Campaign deleted.");
    navigate("/growth/campaigns");
  }

  const tabs: { id: DetailTab; label: string; count?: number }[] = [
    { id: "overview", label: "Overview" },
    { id: "recipients", label: "Recipients", count: total },
    { id: "template", label: "Template" },
  ];

  return (
    <LabPageLayout>
      <LabPage
        title={campaign.name}
        backHref="/growth/campaigns"
        backLabel="Campaigns"
        description={`${campaign.templateName} · ${campaign.connectionLabel ?? "No connection"} · ${campaign.audience}`}
        actions={
          <div className="lab-detail-actions">
            <CampaignStatusBadge status={campaign.status} />
            {canLaunch ? (
              <Button size="sm" onClick={() => setLaunchOpen(true)}>
                <Send className="size-4" />
                Launch campaign
              </Button>
            ) : null}
            {canPause ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => changeStatus("PAUSED")}
              >
                <Pause className="size-4" />
                Pause
              </Button>
            ) : null}
            {canResume ? (
              <Button size="sm" onClick={() => changeStatus("SENDING")}>
                <Play className="size-4" />
                Resume
              </Button>
            ) : null}
            {retryPrimary ? (
              <Button size="sm" variant="outline" onClick={retryFailed}>
                <RotateCcw className="size-4" />
                Retry failed
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Campaign actions"
                >
                  <MoreVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                  <Pencil className="mr-2 size-4" />
                  Edit campaign
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={duplicateCampaign}>
                  <Copy className="mr-2 size-4" />
                  Duplicate
                </DropdownMenuItem>
                {failedGroup > 0 && !retryPrimary ? (
                  <DropdownMenuItem onSelect={retryFailed}>
                    <RotateCcw className="mr-2 size-4" />
                    Retry failed
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => void deleteCampaign()}
                >
                  <Trash2 className="mr-2 size-4" />
                  Delete campaign
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
        toolbar={
          <nav className="lab-tabs" aria-label="Campaign detail views">
            {tabs.map((item) => (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                aria-current={tab === item.id ? "page" : undefined}
                className={`lab-tab h-auto justify-start rounded-none font-normal hover:bg-transparent${tab === item.id ? " is-active" : ""}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {item.count !== undefined ? (
                  <span className="lab-tab-count">{formatNumber(item.count)}</span>
                ) : null}
              </Button>
            ))}
          </nav>
        }
      >
        {tab === "overview" ? (
          <>
            <LabStatGrid>
              <LabStatCard
                label="Recipients"
                value={formatNumber(total)}
                hint={campaign.audience}
                icon={Users}
              />
              <LabStatCard
                label="Processed"
                value={formatNumber(processed)}
                hint={`${progress}% of audience`}
                icon={Send}
              />
              <LabStatCard
                label="Delivered"
                value={formatNumber(delivered)}
                hint={`${deliveryRate}% of audience`}
                icon={CheckCheck}
              />
              <LabStatCard
                label="Read"
                value={formatNumber(read)}
                hint={`${readRate}% of delivered`}
                icon={Eye}
              />
              <LabStatCard
                label="Failed"
                value={formatNumber(failed)}
                hint="Delivery attempts that failed"
                icon={AlertTriangle}
              />
              <LabStatCard
                label="Blocked"
                value={formatNumber(blocked)}
                hint="Blocked by the recipient"
                icon={Ban}
              />
              <LabStatCard
                label="Unsubscribed"
                value={formatNumber(statusCounts.UNSUBSCRIBED)}
                hint="Removed from this audience"
                icon={UserMinus}
              />
              <LabStatCard
                label="Remaining"
                value={formatNumber(remaining)}
                hint={`${formatNumber(activeCount)} queued or processing`}
                icon={Clock3}
              />
            </LabStatGrid>

            <div className="lab-campaign-detail-body">
              <section className="lab-campaign-progress">
                <div className="lab-campaign-progress-head">
                  <span>
                    {formatNumber(processed)} of {formatNumber(total)} processed
                  </span>
                  <span>{progress}%</span>
                </div>
                <Progress value={progress} className="h-2" />
                <div className="lab-campaign-progress-foot">
                  <span>
                    {formatNumber(activeCount)} queued or processing ·{" "}
                    {formatNumber(pending)} pending
                  </span>
                  <span>Synced just now</span>
                </div>
              </section>

              <div className="lab-panel-grid">
                <section className="lab-panel">
                  <header className="lab-panel-header">
                    <h2>Campaign details</h2>
                  </header>
                  <dl className="lab-detail-list px-4 pb-4">
                    <DetailRow
                      label="Connection"
                      value={campaign.connectionLabel ?? "No connection"}
                    />
                    <DetailRow label="Template" value={campaign.templateName} />
                    <DetailRow label="Language" value={template?.language ?? "en"} />
                    <DetailRow
                      label="Template status"
                      value={template?.status ?? "Unknown"}
                    />
                    <DetailRow label="Audience" value={campaign.audience} />
                    <DetailRow label="Created" value={formatDate(campaign.createdAt)} />
                    <DetailRow label="Scheduled" value={formatDate(campaign.scheduledAt)} />
                    <DetailRow label="Launched" value={formatDate(campaign.launchedAt)} />
                    <DetailRow label="Completed" value={formatDate(campaign.completedAt)} />
                  </dl>
                </section>

                <section className="lab-panel">
                  <header className="lab-panel-header">
                    <h2>Template preview</h2>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-mr-2"
                      onClick={() => setTab("template")}
                    >
                      Open
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </header>
                  <div className="flex justify-center px-4 pb-4">
                    <CampaignTemplatePreview
                      campaign={campaign}
                      recipientName={
                        previewRecipient?.name.split(" ")[0] ?? "Thandi"
                      }
                      compact
                    />
                  </div>
                </section>
              </div>
            </div>
          </>
        ) : null}

        {tab === "template" ? (
          <div className="lab-campaign-detail-body">
            <div className="lab-panel-grid">
              <section className="lab-panel">
                <header className="lab-panel-header">
                  <h2>Message preview</h2>
                  <Select
                    value={previewRecipient?.id ?? ""}
                    onValueChange={setPreviewRecipientId}
                  >
                    <SelectTrigger
                      className="lab-native-select min-h-0 shadow-none"
                      aria-label="Preview recipient"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {recipients.slice(0, 30).map((recipient) => (
                        <SelectItem key={recipient.id} value={recipient.id}>
                          {recipient.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </header>
                <div className="flex justify-center px-4 pb-5">
                  <CampaignTemplatePreview
                    campaign={campaign}
                    recipientName={
                      previewRecipient?.name.split(" ")[0] ?? "Thandi"
                    }
                  />
                </div>
              </section>

              <section className="lab-panel">
                <header className="lab-panel-header">
                  <h2>Template</h2>
                </header>
                <div className="space-y-4 px-4 pb-4">
                  <dl className="lab-detail-list">
                    <DetailRow label="Name" value={campaign.templateName} />
                    <DetailRow label="Category" value={template?.category ?? "MARKETING"} />
                    <DetailRow label="Language" value={template?.language ?? "en"} />
                    <DetailRow label="Status" value={template?.status ?? "Unknown"} />
                    <DetailRow label="Variables" value="{{1}} · contact first name" />
                  </dl>
                  <div className="lab-detail-note">
                    Variables are filled from each recipient before the message is
                    sent.
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/growth/templates">Open templates</Link>
                  </Button>
                </div>
              </section>
            </div>
          </div>
        ) : null}

        {tab === "recipients" ? (
          <div className="lab-recipient-controls">
            <nav className="lab-detail-subtabs" aria-label="Recipient groups">
              {(
                [
                  ["all", "Recipients", total],
                  ["failed", "Failed", failedGroup],
                  ["skipped", "Skipped", skipped],
                ] as const
              ).map(([value, label, count]) => (
                <Button
                  key={value}
                  type="button"
                  variant="ghost"
                  className="h-auto justify-start rounded-none font-normal hover:bg-transparent"
                  aria-current={recipientGroup === value ? "page" : undefined}
                  onClick={() => {
                    setRecipientGroup(value);
                    setRecipientStatus("ALL");
                  }}
                >
                  {label}
                  <span>{formatNumber(count)}</span>
                </Button>
              ))}
            </nav>
            <div className="lab-recipient-toolbar">
              <LabSearch
                value={recipientSearch}
                onChange={setRecipientSearch}
                placeholder="Search recipients…"
                ariaLabel="Search recipients"
              />
              <Select value={recipientStatus} onValueChange={setRecipientStatus}>
                <SelectTrigger
                  className="lab-native-select min-h-0 shadow-none"
                  aria-label="Recipient status"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  {recipientStatuses.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status.charAt(0) + status.slice(1).toLowerCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}
      </LabPage>

      {tab === "recipients" ? (
        <LabTableSurface
          footer={
            <div className="lab-pagination">
              <span>
                {filteredRecipients.length
                  ? `${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(filteredRecipients.length)}`
                  : "0 recipients"}
              </span>
              <div className="lab-pagination-actions">
                <Button
                  variant="outline"
                  size="icon"
                  className="size-7"
                  aria-label="Previous page"
                  disabled={safePage === 0}
                  onClick={() => setPage(safePage - 1)}
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span>
                  Page {safePage + 1} of {pageCount}
                </span>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-7"
                  aria-label="Next page"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage(safePage + 1)}
                >
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          }
        >
          {filteredRecipients.length ? (
            <>
              <div className="lab-data-table-wrap">
                <Table className="lab-data-table lab-recipient-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Sent</TableHead>
                      <TableHead>Delivered</TableHead>
                      <TableHead>
                        <span className="sr-only">Recipient actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((recipient) => (
                      <TableRow
                        key={recipient.id}
                        className="is-clickable"
                        onClick={() => setSelectedRecipientId(recipient.id)}
                      >
                        <TableCell className="whitespace-normal">
                          <span className="lab-cell-title">{recipient.name}</span>
                          <div className="lab-secondary">{recipient.list}</div>
                        </TableCell>
                        <TableCell className="whitespace-normal text-xs text-muted-foreground">
                          {recipient.phone}
                        </TableCell>
                        <TableCell>
                          <RecipientStatusBadge status={recipient.status} />
                        </TableCell>
                        <TableCell className="whitespace-normal text-xs text-muted-foreground">
                          {recipient.sentAt
                            ? formatShortDateTime(recipient.sentAt)
                            : "—"}
                        </TableCell>
                        <TableCell className="whitespace-normal text-xs text-muted-foreground">
                          {recipient.deliveredAt
                            ? formatShortDateTime(recipient.deliveredAt)
                            : "—"}
                        </TableCell>
                        <TableCell onClick={(event) => event.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                aria-label={`Actions for ${recipient.name}`}
                              >
                                <MoreVertical className="size-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem
                                onSelect={() => setSelectedRecipientId(recipient.id)}
                              >
                                <Eye className="mr-2 size-4" />
                                View details
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => setMessageRecipientId(recipient.id)}
                              >
                                <Send className="mr-2 size-4" />
                                View message
                              </DropdownMenuItem>
                              {recipient.errorMessage ? (
                                <DropdownMenuItem
                                  onSelect={() => setErrorRecipientId(recipient.id)}
                                >
                                  <AlertTriangle className="mr-2 size-4" />
                                  View error
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onSelect={() => {
                                  void navigator.clipboard?.writeText(recipient.phone);
                                  toast.success("Phone number copied.");
                                }}
                              >
                                <Copy className="mr-2 size-4" />
                                Copy phone
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="lab-recipient-mobile">
                {pageRows.map((recipient) => (
                  <Button
                    key={recipient.id}
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-between whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent"
                    onClick={() => setSelectedRecipientId(recipient.id)}
                  >
                    <div className="min-w-0">
                      <strong>{recipient.name}</strong>
                      <span>{recipient.phone}</span>
                    </div>
                    <RecipientStatusBadge status={recipient.status} />
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <LabEmptyState
              icon={Search}
              title="No matching recipients"
              description="Try a different search, group or status."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRecipientGroup("all");
                    setRecipientSearch("");
                    setRecipientStatus("ALL");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )}
        </LabTableSurface>
      ) : null}

      <LabDetailSheet
        open={Boolean(selectedRecipient)}
        onOpenChange={(open) => {
          if (!open) setSelectedRecipientId(null);
        }}
        title={selectedRecipient?.name ?? "Recipient"}
        description={selectedRecipient?.phone}
        footer={
          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={() => setSelectedRecipientId(null)}
            >
              Close
            </Button>
          </div>
        }
      >
        {selectedRecipient ? (
          <CampaignRecipientDetails
            campaign={campaign}
            recipient={selectedRecipient}
          />
        ) : null}
      </LabDetailSheet>

      <CampaignEditDialog
        campaign={campaign}
        open={editOpen}
        onOpenChange={setEditOpen}
      />

      <CampaignLaunchDialog
        campaign={campaign}
        open={launchOpen}
        onOpenChange={setLaunchOpen}
      />

      <Dialog
        open={Boolean(messageRecipient)}
        onOpenChange={(open) => {
          if (!open) setMessageRecipientId(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Message preview</DialogTitle>
            <DialogDescription>
              {messageRecipient
                ? `${messageRecipient.name} · ${messageRecipient.phone}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {messageRecipient ? (
            <CampaignTemplatePreview
              campaign={campaign}
              recipientName={messageRecipient.name.split(" ")[0]}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(errorRecipient)}
        onOpenChange={(open) => {
          if (!open) setErrorRecipientId(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delivery error</DialogTitle>
            <DialogDescription>
              {errorRecipient
                ? `${errorRecipient.name} · ${errorRecipient.phone}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              {errorRecipient?.errorMessage ?? "The message could not be delivered."}
            </span>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setErrorRecipientId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </LabPageLayout>
  );
}
