import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { toast } from "sonner";
import { ChannelFormatIcon } from "./shared-composer";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { awaitChange, useMarketingStore } from "./marketing-store";
import type {
  CampaignPhaseKey,
  MarketingCampaign,
  MarketingDeliverable,
} from "./marketing-types";

const EMPTY_SELECT_VALUE = "__empty__";

type LinkItem = {
  id?: string;
  title?: string;
  format?: MarketingDeliverable["format"];
  status?: MarketingDeliverable["status"];
  scheduledDate?: string;
  scheduledTime?: string;
  thumbnail?: string;
  campaignId?: string | null;
};

function activeWorkForItem(
  state: ReturnType<typeof useMarketingStore>["state"],
  itemId: string | undefined,
  item: LinkItem,
) {
  if (!itemId) return false;
  const row = state.deliverables.find((entry) => entry.id === itemId);
  const status = row?.status ?? item.status;
  if (status && ["scheduled", "preloaded", "live", "published"].includes(status)) return true;
  return state.delivery.attempts.some(
    (attempt) =>
      attempt.deliverableId === itemId &&
      ["queued", "processing", "accepted", "held", "unknown", "failed"].includes(attempt.status),
  );
}

function WorkWarning({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs" role="alert">
      <strong className="block text-foreground">Active work blocks this change</strong>
      <p className="mt-1 text-muted-foreground">
        This creative has scheduled or active delivery work. Resolve or complete that work before
        changing its campaign link. Accepted work and receipts stay unchanged.
      </p>
    </div>
  );
}

export function CampaignLinkDialog({
  open,
  item,
  currentCampaignId,
  targetCampaignId,
  onClose,
  onConfirm,
  onCopy,
}: {
  open: boolean;
  item: LinkItem;
  currentCampaignId?: string | null;
  targetCampaignId: string | null;
  onClose: () => void;
  onConfirm: (campaignId: string | null, phaseKey?: CampaignPhaseKey) => void | Promise<void>;
  onCopy?: (campaignId: string) => void | Promise<void>;
}) {
  const store = useMarketingStore();
  const { campaigns, state } = store;
  const current = campaigns.find((entry) => entry.id === currentCampaignId);
  const target = campaigns.find((entry) => entry.id === targetCampaignId);
  const [phaseKey, setPhaseKey] = React.useState<CampaignPhaseKey | undefined>(
    () => target?.phases[0]?.key,
  );
  React.useEffect(() => {
    setPhaseKey(target?.phases[0]?.key);
  }, [targetCampaignId, target?.id]);
  const active = activeWorkForItem(state, item.id, item);
  const moving = !!current && !!target && current.id !== target.id;
  const linking = !current && !!target;
  const unlinking = !!current && !target;
  const attempts = item.id
    ? state.delivery.attempts.filter((attempt) => attempt.deliverableId === item.id)
    : [];
  const activeAttempts = attempts.filter((attempt) =>
    ["queued", "processing", "accepted", "held", "unknown"].includes(attempt.status),
  ).length;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {moving
              ? "Move content to another campaign?"
              : linking
                ? "Link content to campaign?"
                : unlinking
                  ? "Unlink content from campaign?"
                  : "Campaign link"}
          </DialogTitle>
          <DialogDescription>
            {item.title || "Untitled draft"}
            {item.format && CHANNEL_META[item.format] ? ` · ${CHANNEL_META[item.format].label}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          {moving ? (
            <>
              <div className="rounded-lg border bg-secondary/20 p-3">
                <strong className="block text-foreground">
                  One campaign per creative
                </strong>
                <p className="mt-1 text-muted-foreground">
                  This item is already linked to <strong>{current!.name}</strong>. Moving it to{" "}
                  <strong>{target!.name}</strong> would change its campaign history and active work.
                  Create an independent copy instead.
                </p>
              </div>
              <p className="text-muted-foreground">
                A copy gets a fresh ID, its own draft status, and no approvals, recipients,
                attempts, schedule or published status. The original stays linked to{" "}
                {current!.name}.
              </p>
            </>
          ) : linking ? (
            <>
              <div className="rounded-lg border bg-secondary/20 p-3">
                <strong className="block text-foreground">
                  Links to {target!.name}
                </strong>
                <p className="mt-1 text-muted-foreground">
                  Keeps the same ID, edit history, comments and existing schedule. Nothing is
                  copied or moved and existing delivery history is unchanged.
                </p>
              </div>
              {target!.phases.length > 1 ? (
                <label className="grid gap-1.5 font-medium text-foreground">
                  Campaign phase
                  <Select
                    value={phaseKey ?? target!.phases[0]?.key}
                    onValueChange={(value) => setPhaseKey(value as CampaignPhaseKey)}
                  >
                    <SelectTrigger aria-label="Campaign phase" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {target!.phases.map((phase) => (
                        <SelectItem key={phase.id} value={phase.key}>
                          {phase.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              ) : null}
            </>
          ) : unlinking ? (
            <div className="rounded-lg border bg-secondary/20 p-3">
              <strong className="block text-foreground">Unlink from {current!.name}</strong>
              <p className="mt-1 text-muted-foreground">
                The creative is kept and becomes standalone with the same ID, edit history,
                comments and existing schedule. It disappears from this campaign’s linked work.
                Unlinking never deletes the creative.
              </p>
              {attempts.length ? (
                <p className="mt-2 text-muted-foreground">
                  Delivery history retained · {attempts.length} existing attempt
                  {attempts.length === 1 ? "" : "s"}
                  {activeAttempts ? ` · ${activeAttempts} still active` : ""}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">No campaign link change.</p>
          )}
          {!moving ? <WorkWarning active={active} /> : null}
          {item.scheduledDate && !moving ? (
            <p className="text-muted-foreground">
              Existing schedule: {item.scheduledDate} {item.scheduledTime} · retained
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {moving ? (
            onCopy ? (
              <Button onClick={() => target && onCopy(target.id)}>
                Copy to campaign
              </Button>
            ) : null
          ) : (
            <Button
              disabled={active}
              onClick={() => {
                if (active) return;
                onConfirm(targetCampaignId, phaseKey);
              }}
            >
              {linking ? "Link to campaign" : unlinking ? "Unlink" : "Confirm"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CampaignLinkSelect({
  id,
  label = "Campaign",
  campaignId,
  item,
  disabled,
  noneLabel = "Standalone",
  className,
  showLabel = true,
  onApply,
  onCopy,
}: {
  id?: string;
  label?: string;
  campaignId?: string | null;
  item: LinkItem;
  disabled?: boolean;
  noneLabel?: string;
  className?: string;
  showLabel?: boolean;
  onApply: (campaignId: string | null, phaseKey?: CampaignPhaseKey) => void | Promise<void>;
  onCopy?: (campaignId: string) => void | Promise<void>;
}) {
  const { campaigns, state } = useMarketingStore();
  const [pending, setPending] = React.useState<{ open: boolean; target: string | null }>({
    open: false,
    target: null,
  });
  const value = campaignId ?? "";
  const selectId = id ?? React.useId();
  const saved = !!item.id && state.deliverables.some((entry) => entry.id === item.id);
  return (
    <>
      <div className={className ?? "grid gap-1.5"}>
        {showLabel ? (
          <label htmlFor={selectId} className="text-[11px] font-medium text-muted-foreground">
            {label}
          </label>
        ) : null}
        <Select
          value={value || EMPTY_SELECT_VALUE}
          disabled={disabled}
          onValueChange={(nextValue) => {
            const next = nextValue === EMPTY_SELECT_VALUE ? null : nextValue;
            if (next === (campaignId ?? null)) return;
            setPending({ open: true, target: next });
          }}
        >
          <SelectTrigger id={selectId} aria-label={label} className="cs-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EMPTY_SELECT_VALUE}>{noneLabel}</SelectItem>
            {campaigns
              .filter((entry) => entry.id === campaignId || entry.status !== "completed")
              .map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
      <CampaignLinkDialog
        open={pending.open}
        item={item}
        currentCampaignId={campaignId}
        targetCampaignId={pending.target}
        onClose={() => setPending({ open: false, target: null })}
        onConfirm={(target, phaseKey) => {
          setPending({ open: false, target: null });
          onApply(target, phaseKey);
        }}
        onCopy={
          saved && onCopy
            ? (target) => {
                setPending({ open: false, target: null });
                onCopy(target);
              }
            : undefined
        }
      />
    </>
  );
}

function formatLabel(format?: MarketingDeliverable["format"]) {
  if (!format) return "Content";
  return CHANNEL_META[format]?.label ?? format;
}

export function AddExistingToCampaignDialog({
  campaign,
  open,
  onClose,
}: {
  campaign: MarketingCampaign;
  open: boolean;
  onClose: () => void;
}) {
  const store = useMarketingStore();
  const { deliverables, state, linkItemToCampaign, copyItemToCampaign } = store;
  const [query, setQuery] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [phaseKey, setPhaseKey] = React.useState<CampaignPhaseKey | undefined>(
    () => campaign.phases[0]?.key,
  );
  React.useEffect(() => {
    if (open) {
      setSelectedId(null);
      setError("");
      setQuery("");
      setPhaseKey(campaign.phases[0]?.key);
    }
  }, [open, campaign.id, campaign.phases]);
  const needle = query.trim().toLowerCase();
  const standalone = deliverables.filter((item) => {
    if (item.campaignId) return false;
    if (!needle) return true;
    return [item.title, formatLabel(item.format), STATUS_META[item.status]?.label ?? item.status]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
  const selected = deliverables.find((item) => item.id === selectedId);
  const active = selected
    ? activeWorkForItem(state, selected.id, selected)
    : false;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add existing content</DialogTitle>
          <DialogDescription>
            Link a standalone draft to {campaign.name}. Linking keeps its ID, history, notes and
            schedule.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            type="search"
            aria-label="Search standalone content"
            placeholder="Search title, format or status"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setError("");
            }}
          />
          {standalone.length ? (
            <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
              {standalone.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  variant="ghost"
                  aria-pressed={selectedId === item.id}
                  onClick={() => {
                    setSelectedId(item.id);
                    setError("");
                  }}
                  className={
                    "flex h-auto w-full items-center justify-start gap-3 whitespace-normal rounded-none p-3 text-left text-xs font-normal transition-colors hover:bg-transparent " +
                    (selectedId === item.id
                      ? "bg-primary/10 hover:bg-primary/10"
                      : "hover:bg-muted/40")
                  }
                >
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted/40 text-muted-foreground">
                    {item.thumbnail ? (
                      <img src={item.thumbnail} alt="" className="size-full object-cover" />
                    ) : (
                      <ChannelFormatIcon format={item.format} className="size-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-foreground">
                      {item.title || "Untitled draft"}
                    </span>
                    <span className="mt-0.5 block text-muted-foreground">
                      {formatLabel(item.format)} · {STATUS_META[item.status]?.label ?? item.status}
                      {item.scheduledDate
                        ? ` · ${item.scheduledDate} ${item.scheduledTime}`
                        : " · Unscheduled"}
                    </span>
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
              {needle ? "No matching standalone drafts." : "No standalone drafts available."}
            </div>
          )}
          {selected ? (
            <div className="space-y-3 rounded-lg border bg-secondary/15 p-3 text-xs">
              <div>
                <strong className="block text-foreground">{selected.title || "Untitled draft"}</strong>
                <p className="mt-1 text-muted-foreground">
                  Keeps one ID, edit history, notes and existing schedule. Nothing is copied or
                  moved. Repeating the link is a no-op.
                </p>
              </div>
              {campaign.phases.length > 1 ? (
                <label className="grid gap-1.5 font-medium text-foreground">
                  Campaign phase
                  <Select
                    value={phaseKey ?? campaign.phases[0]?.key}
                    onValueChange={(value) => setPhaseKey(value as CampaignPhaseKey)}
                  >
                    <SelectTrigger aria-label="Link phase" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {campaign.phases.map((phase) => (
                        <SelectItem key={phase.id} value={phase.key}>
                          {phase.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              ) : null}
              <WorkWarning active={active} />
              {error ? (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              ) : null}
            </div>
          ) : null}
          {error && !selected ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!selected || active}
            onClick={async () => {
              if (!selected) return;
              const result = await awaitChange(linkItemToCampaign(selected.id, campaign.id, phaseKey));
              if (!result.ok) {
                setError(result.error ?? "Could not link content.");
                return;
              }
              toast.success("Linked to " + campaign.name);
              onClose();
            }}
          >
            Link to campaign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
