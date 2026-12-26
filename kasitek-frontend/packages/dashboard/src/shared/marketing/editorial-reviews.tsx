import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsStore } from "../agents/agents-store";
import { useAgentController } from "../agents/agent-controller";
import {
  canAgentRespondToMention,
  extractAgentMentions,
  mentionInstruction,
} from "../agents/mentions";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import { awaitChange, useMarketingStore } from "./marketing-store";
import {
  canReviewItem,
  currentReviewStage,
  reviewKey,
  reviewStageLabel,
  reviewStagesForItem,
  reviewStagesForPolicy,
  revision,
  submissionError,
  targetReviewKey,
  type ReviewPolicy,
} from "./editorial";
import {
  filterAccessibleItems,
  marketingCan,
  marketingDenialReason,
  type MarketingPermissionScope,
} from "./marketing-permissions";
import { Preview } from "./shared-composer";
import type { MarketingDeliverable as Item } from "./marketing-types";
import { STATUS_META } from "./marketing-fixtures";
import { dayAt, type LabState } from "./lab-state";

export { reviewContent } from "./review-engine";
import { issue, reviewContent } from "./review-engine";

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  headline: "Headline / Subject",
  body: "Copy",
  ctaLabel: "Call to action",
  destinationUrl: "Destination URL",
  channelLabel: "Channel / Destinations",
  scheduledDate: "Scheduled date",
  scheduledTime: "Scheduled time",
  templateName: "Template",
};

export function History({ item }: { item: Item }) {
  const { actor } = useMarketingStore();
  const versions = item.editorial?.history ?? [];
  const latest = revision(item);
  const previous = versions.at(-1);
  if (actor === "client") {
    const decisions = (item.editorial?.decisions ?? []).filter(
      (decision) => decision.version === item.version,
    );
    return (
      <div className="space-y-2 text-xs [overflow-wrap:anywhere]">
        <p className="text-muted-foreground">
          Submitted version v{item.version} · only the submitted creative and its review
          decisions are shown. Draft history stays internal.
        </p>
        {decisions.map((decision, index) => (
          <div key={index} className="rounded-lg border p-3">
            <strong>
              v{decision.version} · {decision.result}
              {decision.stage ? ` · ${reviewStageLabel(decision.stage)}` : ""} ·{" "}
              {decision.actor}
            </strong>{" "}
            · {new Date(decision.at).toLocaleString()}
            {decision.reason ? <p className="mt-1 text-foreground">{decision.reason}</p> : null}
          </div>
        ))}
        {!decisions.length && <p className="text-muted-foreground">No decisions on this version yet.</p>}
      </div>
    );
  }
  const latestDiffs = previous
    ? Object.entries(latest).filter(([key, current]) => {
        if (key === "version") return false;
        const past = previous[key as keyof typeof previous];
        return JSON.stringify(past) !== JSON.stringify(current);
      })
    : [];

  return (
    <div className="space-y-3 text-xs [overflow-wrap:anywhere]">
      {previous && (
        <div className="space-y-2 rounded-lg border bg-secondary/15 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="font-semibold text-foreground">
              Changes since v{previous.version} → v{item.version}
            </strong>
            <LabPill tone="info">
              {latestDiffs.length} field{latestDiffs.length === 1 ? "" : "s"} updated
            </LabPill>
          </div>
          {latestDiffs.length ? (
            <div className="space-y-2">
              {latestDiffs.map(([key, current]) => {
                const past = previous[key as keyof typeof previous];
                return (
                  <div key={key} className="grid gap-2 border-t pt-2 sm:grid-cols-2">
                    <strong className="text-[11px] uppercase tracking-[0.03em] text-muted-foreground sm:col-span-2">
                      {FIELD_LABELS[key] ?? key}
                    </strong>
                    <div className="rounded bg-destructive/10 p-2 text-muted-foreground line-through">
                      {String(past ?? "—")}
                    </div>
                    <div className="rounded bg-emerald-500/10 p-2 text-foreground">
                      {String(current ?? "—")}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-muted-foreground">No text or timing changes from v{previous.version}.</p>
          )}
        </div>
      )}

      {item.editorial?.decisions?.map((d, i) => (
        <div key={i} className="rounded-lg border p-3">
          <strong>
            v{d.version} · {d.result} · {d.actor}
          </strong>{" "}
          · {new Date(d.at).toLocaleString()}
          {d.reason ? <p className="mt-1 text-foreground">{d.reason}</p> : null}
        </div>
      ))}

      {versions.length > 1 &&
        versions
          .slice(0, -1)
          .reverse()
          .map((v) => (
            <details key={v.version} className="rounded-lg border p-2.5">
              <summary className="cursor-pointer font-medium">
                Compare earlier v{v.version} with v{item.version}
              </summary>
              {Object.entries(latest).map(([key, current]) => {
                if (key === "version") return null;
                const past = v[key as keyof typeof v];
                return JSON.stringify(past) === JSON.stringify(current) ? null : (
                  <div key={key} className="grid gap-2 border-t py-2 sm:grid-cols-2">
                    <strong className="sm:col-span-2">{FIELD_LABELS[key] ?? key}</strong>
                    <del className="text-muted-foreground">{String(past ?? "—")}</del>
                    <span>{String(current ?? "—")}</span>
                  </div>
                );
              })}
            </details>
          ))}
    </div>
  );
}
function Feedback({ item }: { item: Item }) {
  const { actor, library, mutate } = useMarketingStore();
  const agentsStore = useAgentsStore();
  const controller = useAgentController();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [parent, setParent] = useState("");
  const notes = library.notes.filter(
    (n) => n.itemId === item.id && (actor !== "client" || !n.internal),
  );
  const reply = notes.find((n) => n.id === parent);
  function save() {
    if (!body.trim()) return;
    const noteId = crypto.randomUUID();
    const noteBody = body.trim();
    const noteInternal = actor !== "client" && (internal || !!reply?.internal);
    if (
      mutate("Commented on " + item.title, (d) => {
        if (d.actor === "client" && (internal || reply?.internal))
          throw Error("Internal notes are unavailable.");
        d.library.notes.push({
          id: noteId,
          itemId: item.id,
          version: item.version,
          author: d.actor,
          body: noteBody,
          at: new Date(d.now).toISOString(),
          internal: noteInternal,
          parent: parent || undefined,
        });
      })
    ) {
      setBody("");
      setParent("");
      const mentioned = extractAgentMentions(noteBody, agentsStore.agents).filter(
        canAgentRespondToMention,
      );
      if (mentioned.length && agentsStore.scope.canRun && !agentsStore.scope.isReviewer) {
        for (const agent of mentioned) {
          const result = controller.requestRun(agent.id, {
            instruction: mentionInstruction(agent, noteBody, item.title),
            trigger: "mention",
            sourceEventId: `editorial_note:${noteId}:${agent.id}`,
            sourceRef: { kind: "content", id: item.id, label: item.title },
            context: {
              deliverableId: item.id,
              workspaceName: agentsStore.scope.label,
            },
          });
          if (!result.ok || !result.run || result.duplicate) continue;
          const run = result.run;
          const pending = run.actions.filter(
            (action) => action.status === "pending" && action.requiresApproval,
          ).length;
          const outcome =
            run.status === "awaiting_approval" && pending > 0
              ? `Prepared work awaiting approval (${pending} action${pending === 1 ? "" : "s"}).`
              : run.outcome ?? run.summary ?? run.error ?? "Completed.";
          const outputLabels = run.outputs
            .slice(0, 2)
            .map((output) => output.label)
            .join(" · ");
          mutate(`${agent.name} replied to a mention`, (d) => {
            if (
              d.library.notes.some(
                (note) => note.id === `agent_note_${run.id}_${agent.id}`,
              )
            ) {
              return;
            }
            d.library.notes.push({
              id: `agent_note_${run.id}_${agent.id}`,
              itemId: item.id,
              version: item.version,
              author: `${agent.name} · AI agent`,
              body: outputLabels ? `${outcome} ${outputLabels}` : outcome,
              at: new Date(d.now).toISOString(),
              internal: noteInternal,
              parent: noteId,
            });
          });
        }
      }
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Feedback</h3>
        {actor === "client" && (
          <LabPill tone="neutral">Client-visible notes only</LabPill>
        )}
      </div>
      {actor !== "client" &&
        item.comments.map((n) => (
          <p key={n.id} className="rounded-lg border p-3 text-xs">
            <strong>{n.author}</strong> · {n.body}
          </p>
        ))}
      {notes.map((n) => (
        <div key={n.id} className="rounded-lg border p-3 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <strong className="text-foreground">{n.author}</strong>
            <span>v{n.version}</span>
            {n.internal ? <LabPill tone="warning">Internal only</LabPill> : null}
            <span>{new Date(n.at).toLocaleString()}</span>
          </div>
          {n.parent && (
            <blockquote className="mt-1 border-l-2 pl-2 text-xs text-muted-foreground">
              {notes.find((t) => t.id === n.parent)?.body}
            </blockquote>
          )}
          <p className="mt-1">{n.body}</p>
          <Button size="sm" variant="ghost" onClick={() => setParent(n.id)}>
            Reply
          </Button>
        </div>
      ))}
      {reply && (
        <Button size="sm" variant="outline" onClick={() => setParent("")}>
          Cancel reply
        </Button>
      )}
      <Textarea
        aria-label="Feedback"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Add feedback"
      />
      <div className="flex flex-wrap items-center gap-3">
        {actor !== "client" && (
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox
              disabled={reply?.internal}
              checked={internal || !!reply?.internal}
              aria-label="Internal only (hidden from client)"
              onCheckedChange={(checked) => setInternal(checked === true)}
            />
            Internal only (hidden from client)
          </label>
        )}
        <Button size="sm" disabled={!body.trim()} onClick={save}>
          Add comment
        </Button>
      </div>
    </div>
  );
}
function TargetApprovalTrail({ item, campaign }: { item: Item; campaign?: LabState["campaigns"][number] }) {
  const targets = item.editorial?.targets ?? [];
  const approvals = item.editorial?.targetApprovals;
  if (item.format !== "social" || !targets.length) return null;
  if (!approvals || !Object.keys(approvals).length) return null;
  return (
    <div className="space-y-2 border-t pt-3 text-xs [overflow-wrap:anywhere]">
      <strong className="font-semibold text-foreground">Target approvals</strong>
      <div className="space-y-1.5">
        {targets.map((target) => {
          const record = approvals[target.accountId];
          const changed = Boolean(
            record &&
              record.status !== "reopened" &&
              record.key !== targetReviewKey(item, target, campaign),
          );
          const pillTone = !record
            ? "neutral"
            : record.status === "reopened" || changed
              ? "warning"
              : "success";
          const pillLabel = !record
            ? "Pending"
            : record.status === "reopened"
              ? "Reopened"
              : changed
                ? "Changed"
                : "Approved";
          return (
            <div
              key={target.accountId}
              className="flex flex-wrap items-start justify-between gap-2 rounded-lg border p-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <strong className="font-medium text-foreground">
                  {target.provider} · {target.boundHandle}
                </strong>
                {record ? (
                  <p className="text-muted-foreground">
                    v{record.version} · {record.actor}
                    {record.stage ? ` · ${reviewStageLabel(record.stage)}` : ""} ·{" "}
                    {new Date(record.at).toLocaleString()}
                    {record.reason ? ` · ${record.reason}` : ""}
                  </p>
                ) : (
                  <p className="text-muted-foreground">No target decision yet</p>
                )}
              </div>
              <LabPill tone={pillTone}>{pillLabel}</LabPill>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function defaultReviewScope(
  actor: LabState["actor"],
  policy: ReviewPolicy,
  pathname: string,
  reviewStage?: ReturnType<typeof currentReviewStage>,
): MarketingPermissionScope {
  const clientMatch = pathname.match(/^\/agency\/clients\/([^/]+)/);
  const routeClientId = clientMatch?.[1];
  const isAgency = pathname.startsWith("/agency/");
  if (actor === "client") {
    const clientId = routeClientId ?? "client";
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "reviewer",
      assignedClientId: clientId,
      clientId,
      policy,
      reviewStage: reviewStage ?? null,
    };
  }
  if (actor === "editor" || actor === "reviewer") {
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "member",
      clientId: routeClientId,
      policy,
      reviewStage: reviewStage ?? null,
    };
  }
  return {
    signedIn: true,
    workspaceKind: isAgency ? "organization" : "personal",
    role: "owner",
    clientId: routeClientId,
    policy,
    reviewStage: reviewStage ?? null,
  };
}

export function ReviewQueue({
  campaignId,
  permissionScope,
}: {
  campaignId?: string;
  permissionScope?: MarketingPermissionScope;
}) {
  const {
    state,
    mutate,
    campaigns,
    series,
    library,
    actor,
    now,
    isLiveMode,
    approve: storeApprove,
    requestChanges: storeRequestChanges,
  } = useMarketingStore();
  const { pathname } = useLocation();
  const { confirm, prompt } = useConfirmationDialog();
  const [params, setParams] = useSearchParams();
  const requestedItem = params.get("item") ?? "";
  const [selected, setSelected] = useState<string[]>([]);
  const [focus, setFocus] = useState(requestedItem);
  useEffect(() => {
    if (requestedItem) setFocus(requestedItem);
  }, [requestedItem]);
  const baseScope = permissionScope ?? defaultReviewScope(actor, library.policy, pathname);
  const canViewQueue = marketingCan(baseScope, "view");
  const canManagePolicy = marketingCan(baseScope, "manageReviewPolicy");
  const items = filterAccessibleItems(
    baseScope,
    state.deliverables
      .filter(
        (i) =>
          (!campaignId || i.campaignId === campaignId) &&
          ["needs_review", "changes_requested", "approved"].includes(i.status),
      )
      .filter((i) => {
        if (actor !== "client" && baseScope.role !== "reviewer") return true;
        if (i.status === "approved") return reviewStagesForItem(library.policy, i).includes("client");
        if (i.status === "needs_review")
          return currentReviewStage(library.policy, i) === "client";
        const last = i.editorial?.decisions?.slice(-1)[0];
        return last?.stage === "client" || last?.actor === "client";
      }) as Array<Item & { clientId?: string }>,
  ).sort((a, b) => Number(b.status === "needs_review") - Number(a.status === "needs_review"));
  const active = items.find((i) => i.id === focus) ?? items[0];
  const itemCanReview = (i: Item) => {
    const stage = currentReviewStage(library.policy, i);
    const itemScope: MarketingPermissionScope = {
      ...baseScope,
      policy: library.policy,
      reviewStage: stage,
    };
    if (permissionScope) return marketingCan(itemScope, "review");
    if (actor === "reviewer" && stage === "internal") {
      return marketingCan(itemScope, "view") && canReviewItem(library.policy, actor, i);
    }
    return marketingCan(itemScope, "review") && canReviewItem(library.policy, actor, i);
  };
  const allowed = active ? itemCanReview(active) : false;
  const reviewDeniedReason = active
    ? marketingDenialReason(
        {
          ...baseScope,
          policy: library.policy,
          reviewStage: currentReviewStage(library.policy, active),
        },
        "review",
      )
    : null;
  const canSelectItem = (i: Item) => itemCanReview(i) && !issue(state, i);
  const batch = items.filter((i) => selected.includes(i.id + "-" + i.version) && canSelectItem(i));
  async function approve(rows: Item[]) {
    const deniedRow = rows.find((row) => !itemCanReview(row));
    if (deniedRow) {
      toast.error(
        marketingDenialReason(
          {
            ...baseScope,
            policy: library.policy,
            reviewStage: currentReviewStage(library.policy, deniedRow),
          },
          "review",
        ) ?? "Review permission required.",
      );
      return;
    }
    if (
      !(await confirm({
        title: "Approve exact version?",
        description: rows
          .map((i) => i.title + " · v" + i.version + " · " + i.channelLabel)
          .join(" / "),
        confirmLabel: "Approve",
      }))
    )
      return;
    if (isLiveMode) {
      for (const row of rows) {
        const result = await awaitChange(storeApprove(row.id));
        if (!result.ok) {
          toast.error(result.error ?? "Could not approve content.");
          return;
        }
      }
      setSelected([]);
      return;
    }
    if (
      mutate("Approved " + rows.map((i) => i.title + " v" + i.version).join(", "), (d) =>
        reviewContent(d, rows),
      )
    )
      setSelected([]);
  }
  async function requestChanges() {
    if (!active || !itemCanReview(active)) {
      toast.error(reviewDeniedReason ?? "Review permission required.");
      return;
    }
    const reason = await prompt({
      title: "Request changes",
      label: "Reason",
      multiline: true,
      confirmLabel: "Request changes",
    });
    if (!reason?.trim()) return;
    if (isLiveMode) {
      const result = await awaitChange(storeRequestChanges(active.id, reason.trim()));
      if (!result.ok) toast.error(result.error ?? "Could not request changes.");
      return;
    }
    mutate("Changes requested · " + active.title, (d) =>
      reviewContent(d, [active], reason.trim()),
    );
  }
  const activeCampaign = active ? campaigns.find((c) => c.id === active.campaignId) : undefined;
  const activeSeries = active ? series.find((s) => s.id === active.seriesId) : undefined;
  if (!canViewQueue) {
    return (
      <div className="lab-glass-card text-sm text-muted-foreground">
        {marketingDenialReason(baseScope, "view") ?? "Review access required"}
      </div>
    );
  }
  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
        <strong>Reviews · {items.filter((i) => i.status === "needs_review").length} pending</strong>
        <label className="editorial-select">
          Workspace review
          <Select
            value={library.policy}
            onValueChange={async (value) => {
              if (!canManagePolicy) {
                toast.error(
                  marketingDenialReason(baseScope, "manageReviewPolicy") ?? "Owner only",
                );
                return;
              }
              const policy = value as ReviewPolicy;
              if (
                await confirm({
                  title: "Change review policy?",
                  description:
                    "New submissions use this policy. Pending reviews keep the stages captured when they were submitted.",
                  confirmLabel: "Change policy",
                })
              )
                mutate("Review policy · " + policy, (d) => {
                  if (d.actor !== "owner") throw Error("Owner only");
                  d.library.policy = policy;
                });
            }}
          >
            <SelectTrigger
              className="w-full"
              aria-label="Workspace review"
              disabled={!canManagePolicy}
              title={
                !canManagePolicy
                  ? (marketingDenialReason(baseScope, "manageReviewPolicy") ?? undefined)
                  : undefined
              }
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="solo">Solo</SelectItem>
              <SelectItem value="internal">Internal</SelectItem>
              <SelectItem value="client">Client</SelectItem>
              <SelectItem value="internal_client">Internal → client</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {items.some(canSelectItem) && (
          <Button variant="outline" disabled={!batch.length} onClick={() => approve(batch)}>
            Approve selected ({batch.length})
          </Button>
        )}
      </div>
      {active ? (
        <div className="editorial-columns">
          <div className="lab-glass-card divide-y">
            {items.map((i) => {
              const key = i.id + "-" + i.version;
              const due = i.editorial?.due;
              return (
                <div className="editorial-row" key={i.id}>
                  {canSelectItem(i) && (
                    <Checkbox
                      className="size-4"
                      aria-label={"Select " + i.title}
                      checked={selected.includes(key)}
                      onCheckedChange={(checked) =>
                        setSelected(
                          checked === true
                            ? [...selected, key]
                            : selected.filter((k) => k !== key),
                        )
                      }
                    />
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    aria-pressed={active === i}
                    onClick={() => {
                      setFocus(i.id);
                      const next = new URLSearchParams(params);
                      next.set("item", i.id);
                      setParams(next, { replace: true });
                    }}
                    className={
                      "h-auto min-w-0 flex-1 justify-start whitespace-normal p-0 text-left text-sm font-normal " +
                      (active === i ? "text-primary" : "")
                    }
                  >
                    <strong>
                      {i.title} · v{i.version}
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      {i.channelLabel} · {i.scheduledDayLabel} · {STATUS_META[i.status].label}
                      {i.sourceAgent ? ` · AI draft · ${i.sourceAgent.agentName}` : ""}
                    </span>
                    <span className="text-xs">
                      {i.status === "needs_review"
                        ? reviewStageLabel(currentReviewStage(library.policy, i))
                        : i.status === "approved"
                          ? "Approved"
                          : "Changes requested"}{" "}
                      · {i.editorial?.reviewer || library.policy}
                      {due &&
                        " · " +
                          (due < dayAt(now) && i.status === "needs_review" ? "Overdue " : "Due ") +
                          due}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="lab-section-stack">
            <div className="lab-glass-card space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-foreground">
                  {active.title} · Version v{active.version}
                </strong>
                <LabPill tone={STATUS_META[active.status].tone}>
                  {STATUS_META[active.status].label}
                </LabPill>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                <span>
                  Scope:{" "}
                  <strong className="font-medium text-foreground">
                    {activeCampaign
                      ? `Campaign · ${activeCampaign.name}`
                      : activeSeries
                        ? `Series · ${activeSeries.name}`
                        : "Standalone"}
                  </strong>
                </span>
                <span>
                  Review policy:{" "}
                  <strong className="font-medium text-foreground capitalize">
                    {library.policy.replace("_", " → ")}
                  </strong>
                </span>
                <span>
                  Stages:{" "}
                  <strong className="font-medium text-foreground">
                    {reviewStagesForItem(library.policy, active).length
                      ? reviewStagesForItem(library.policy, active)
                          .map((stage) => reviewStageLabel(stage))
                          .join(" → ")
                      : "Owner approval"}
                    {active.status === "needs_review"
                      ? ` · awaiting ${reviewStageLabel(currentReviewStage(library.policy, active)).toLowerCase()}`
                      : ""}
                  </strong>
                </span>
                {active.destinations?.length ? (
                  <span>
                    Destinations:{" "}
                    <strong className="font-medium text-foreground">
                      {active.destinations.map((d) => `${d.label} (${d.account})`).join(", ")}
                    </strong>
                  </span>
                ) : null}
              </div>
            </div>
            <Preview
              key={active.id}
              item={active}
              brandName={activeCampaign?.name ?? active.owner}
            />
            <div className="lab-glass-card space-y-4">
              {active.status === "needs_review" && (
                <>
                  {issue(state, active) && (
                    <p className="text-sm text-destructive">{issue(state, active)}</p>
                  )}
                  {allowed ? (
                    <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                      <Button
                        className="w-full sm:w-auto"
                        disabled={!!issue(state, active)}
                        onClick={() => approve([active])}
                      >
                        Approve
                      </Button>
                      <Button
                        className="w-full sm:w-auto"
                        variant="outline"
                        onClick={requestChanges}
                      >
                        Request changes
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm">
                      Awaiting{" "}
                      {currentReviewStage(library.policy, active) === "client"
                        ? "client"
                        : currentReviewStage(library.policy, active) === "internal"
                          ? "internal"
                          : "owner"}{" "}
                      review
                    </p>
                  )}
                </>
              )}
              <TargetApprovalTrail item={active} campaign={activeCampaign} />
              <History item={active} />
              <Feedback key={active.id + actor} item={active} />
            </div>
          </div>
        </div>
      ) : (
        <div className="lab-glass-card">No reviews yet</div>
      )}
    </div>
  );
}
