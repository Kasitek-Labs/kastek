import * as React from "react";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@kasitek-labs/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import { useMarketingStore } from "./marketing-store";
import { assetUrl, canEdit, dayLabel, editPatch, reviewKey, submissionError } from "./editorial";
import { completed, type Attempt } from "./delivery-engine";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { resolveTimeZone } from "../lib/timezone";
import type { MarketingDeliverable as Item } from "./marketing-types";

export function ideaKey(item: Item) {
  return item.editorial?.ideaId || item.id;
}

export function variantsForIdea(item: Item, deliverables: Item[]) {
  const key = ideaKey(item);
  return deliverables.filter((other) => ideaKey(other) === key);
}

type FieldKey = "headline" | "body" | "ctaLabel" | "destinationUrl";

const FIELDS: { key: FieldKey; label: string; multiline?: boolean }[] = [
  { key: "headline", label: "Headline / Subject" },
  { key: "body", label: "Copy", multiline: true },
  { key: "ctaLabel", label: "Call to action" },
  { key: "destinationUrl", label: "Destination URL" },
];

function fieldValue(item: Item, field: FieldKey) {
  if (field === "headline") return item.headline ?? "";
  if (field === "body") return item.body;
  if (field === "ctaLabel") return item.ctaLabel ?? "";
  return item.destinationUrl ?? "";
}

function isPublishedCopy(item: Item, attempts: Attempt[]) {
  return (
    ["published", "live"].includes(item.status) ||
    attempts.some((attempt) => completed(attempt))
  );
}

function isLockedTemplate(item: Item, field: FieldKey) {
  return field === "body" && item.format === "whatsapp" && !!item.templateName;
}

function statusTone(status: Item["status"]) {
  return STATUS_META[status]?.tone ?? "neutral";
}

function VariantCard({
  item,
  active,
  onSelect,
  onEdit,
}: {
  item: Item;
  active: boolean;
  onSelect: () => void;
  onEdit?: (item: Item) => void;
}) {
  const { state, media, library, campaigns, series, workspaceTimeZone } = useMarketingStore();
  const attempts = state.delivery.attempts.filter((a) => a.deliverableId === item.id);
  const outcomes = state.outcomes.filter((o) => o.deliverableId === item.id);
  const campaign = campaigns.find((c) => c.id === item.campaignId);
  const itemSeries = series.find((s) => s.id === item.seriesId);
  const zone = itemSeries
    ? resolveTimeZone(itemSeries.timezone, workspaceTimeZone)
    : campaign
      ? resolveTimeZone(campaign.brief.timezone, "Africa/Johannesburg")
      : resolveTimeZone(workspaceTimeZone);
  const attachments = item.editorial?.mediaIds ?? [];
  const cover = media.find((m) => m.id === attachments[0]);
  const coverUrl = cover ? assetUrl(cover, library) : item.thumbnail;
  const staleApproval =
    !!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign);
  const delivered = attempts.filter((a) => completed(a)).length;
  const failed = attempts.filter((a) => ["failed", "unknown"].includes(a.status)).length;
  const revenueMinor = outcomes
    .filter((o) => !o.refundedAt && ["purchase", "booking"].includes(o.kind))
    .reduce((sum, o) => sum + o.amountMinor, 0);
  const conversions = outcomes.filter(
    (o) => !o.refundedAt && ["purchase", "booking", "lead"].includes(o.kind),
  ).length;
  return (
    <article
      className={
        "space-y-3 rounded-xl border p-3 text-sm [overflow-wrap:anywhere] " +
        (active ? "border-primary bg-primary/[0.04] ring-1 ring-primary/25" : "bg-background/40")
      }
    >
      <Button
        type="button"
        variant="ghost"
        className="h-auto w-full justify-start whitespace-normal p-0 text-left font-normal"
        onClick={onSelect}
        aria-pressed={active}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <strong className="block text-foreground">{item.title}</strong>
            <span className="block text-xs text-muted-foreground">
              {item.channelLabel} · {item.editorial?.account ?? item.owner}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <LabPill tone={statusTone(item.status)}>{STATUS_META[item.status].label}</LabPill>
            <LabPill tone={item.editorial?.ideaId ? "info" : "neutral"}>
              {item.editorial?.ideaId ? "Linked variant" : "Original idea"}
            </LabPill>
          </div>
        </div>
      </Button>
      {staleApproval && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
          Approval expired · resubmit this version
        </p>
      )}
      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-[11px] uppercase tracking-[0.03em] text-muted-foreground">Account</dt>
          <dd>{item.editorial?.account || item.channelLabel}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Schedule
          </dt>
          <dd>
            {dayLabel(item.scheduledDate)} {item.scheduledDate && item.scheduledTime} {zone}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.03em] text-muted-foreground">Review</dt>
          <dd>
            v{item.version} · {item.editorial?.reviewer || library.policy}
            {item.editorial?.due ? ` · due ${item.editorial.due}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Destination
          </dt>
          <dd>{item.destinationUrl || "Not set"}</dd>
        </div>
      </dl>
      {item.headline && (
        <div className="rounded-lg border bg-background/60 p-2">
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            {item.format === "email" ? "Subject" : "Headline"}
          </span>
          <strong className="block text-sm font-medium">{item.headline}</strong>
        </div>
      )}
      <div className="rounded-lg border bg-background/60 p-2">
        <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
          Copy
        </span>
        <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-xs leading-5">
          {item.body || "—"}
        </p>
      </div>
      {coverUrl && !coverUrl.startsWith("data:video") ? (
        <img
          src={coverUrl}
          alt={cover?.name ?? item.title}
          className="h-28 w-full rounded-lg object-cover"
        />
      ) : null}
      {attachments.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Media · {attachments.length} item{attachments.length === 1 ? "" : "s"}
          {attachments.length > 1 ? " · " + (item.editorial?.placement ?? "Order") : ""}
        </p>
      )}
      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Call to action
          </span>
          <span>{item.ctaLabel || "—"}</span>
        </div>
        <div>
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Results
          </span>
          <span>
            {attempts.length
              ? `${delivered} delivered${failed ? ` · ${failed} issue${failed === 1 ? "" : "s"}` : ""}`
              : "No deliveries"}
            {conversions ? ` · ${conversions} conversion${conversions === 1 ? "" : "s"}` : ""}
            {revenueMinor ? ` · R${(revenueMinor / 100).toFixed(2)}` : ""}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
        <span className="text-muted-foreground">
          {attempts.length
            ? `${attempts.length} delivery attempt${attempts.length === 1 ? "" : "s"}${
                attempts.find((a) => a.providerRef)
                  ? " · Receipt " + attempts.find((a) => a.providerRef)?.providerRef
                  : ""
              }`
            : "Not queued"}
        </span>
        {onEdit && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onSelect();
              onEdit(item);
            }}
          >
            {canEdit(item) ? "Edit independently" : "Open preview"}
          </Button>
        )}
      </div>
      {item.format === "whatsapp" && item.templateName && (
        <p className="text-[11px] text-muted-foreground">
          Locked template · {item.templateName}
        </p>
      )}
      <p className="text-[11px] text-muted-foreground">
        {item.editorial?.ideaId
          ? "Linked idea · shared edits can sync; overrides stay per channel."
          : "Idea original · independent copies keep their own edits."}
      </p>
      {item.deliveryStats && (
        <p className="text-[11px] text-muted-foreground">
          Sent {item.deliveryStats.sent ?? 0} · Delivered {item.deliveryStats.delivered ?? 0} ·
          Clicks {item.deliveryStats.clicks ?? 0} · Conversions{" "}
          {item.deliveryStats.conversions ?? 0}
        </p>
      )}
    </article>
  );
}

function LinkedVariantEditor({
  group,
  activeId,
  baseItem,
}: {
  group: Item[];
  activeId: string;
  baseItem: Item;
}) {
  const { state, templates, mutate } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [mode, setMode] = React.useState<"linked" | "independent">(
    group.length > 1 ? "linked" : "independent",
  );
  const [independentId, setIndependentId] = React.useState(activeId);
  const [selectedFields, setSelectedFields] = React.useState<FieldKey[]>([]);
  const [values, setValues] = React.useState<Record<FieldKey, string>>(() => ({
    headline: fieldValue(baseItem, "headline"),
    body: fieldValue(baseItem, "body"),
    ctaLabel: fieldValue(baseItem, "ctaLabel"),
    destinationUrl: fieldValue(baseItem, "destinationUrl"),
  }));
  const [includeOverrides, setIncludeOverrides] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => {
    setIncludeOverrides({});
  }, [mode, independentId]);
  React.useEffect(() => {
    if (mode === "independent") setIndependentId(activeId);
  }, [activeId, mode]);
  const targetId = mode === "independent" ? independentId : "";
  const independentItem = group.find((item) => item.id === independentId) ?? group[0];
  const attemptsFor = (item: Item) =>
    state.delivery.attempts.filter((a) => a.deliverableId === item.id);
  function linkedInclude(variant: Item, field: FieldKey) {
    const key = variant.id + ":" + field;
    if (key in includeOverrides) return includeOverrides[key];
    if (isLockedTemplate(variant, field)) return false;
    if (isPublishedCopy(variant, attemptsFor(variant))) return false;
    if (mode === "independent") return variant.id === (targetId || activeId);
    return fieldValue(variant, field) === fieldValue(baseItem, field);
  }
  function toggleField(field: FieldKey, checked: boolean) {
    setSelectedFields((current) =>
      checked ? [...new Set([...current, field])] : current.filter((f) => f !== field),
    );
    if (checked) setValues((current) => ({ ...current, [field]: fieldValue(baseItem, field) }));
    else
      setIncludeOverrides((current) => {
        const next = { ...current };
        for (const variant of group) delete next[variant.id + ":" + field];
        return next;
      });
  }
  const planned = group.map((variant) => {
    const changes = selectedFields.filter(
      (field) =>
        linkedInclude(variant, field) &&
        !isLockedTemplate(variant, field) &&
        values[field] !== fieldValue(variant, field),
    );
    return { variant, changes };
  });
  const applied = planned.filter((row) => row.changes.length > 0);
  const overridesKept = group.reduce(
    (count, variant) =>
      count +
      selectedFields.filter(
        (field) =>
          !linkedInclude(variant, field) &&
          fieldValue(variant, field) !== fieldValue(baseItem, field),
      ).length,
    0,
  );
  const lockedSkipped = group.reduce(
    (count, variant) =>
      count +
      selectedFields.filter((field) => isLockedTemplate(variant, field)).length,
    0,
  );
  const staleApprovals = applied.filter(
    ({ variant }) =>
      ["approved", "scheduled", "preloaded"].includes(variant.status) ||
      (!!variant.editorial?.reviewKey &&
        !["draft", "needs_review", "changes_requested"].includes(variant.status)),
  ).length;
  const publishedCorrections = applied.filter(({ variant }) =>
    isPublishedCopy(variant, attemptsFor(variant)),
  ).length;
  const bodyInvalid =
    selectedFields.includes("body") &&
    applied.some((row) => row.changes.includes("body")) &&
    !values.body.trim();

  async function apply() {
    if (!applied.length) return;
    if (bodyInvalid) {
      toast.error("Copy cannot be empty.");
      return;
    }
    const fieldLabels = selectedFields
      .filter((field) => applied.some((row) => row.changes.includes(field)))
      .map((field) => FIELDS.find((f) => f.key === field)?.label ?? field);
    if (
      !(await confirm({
        title: "Apply selected changes?",
        description: [
          `${applied.length} variant${applied.length === 1 ? "" : "s"} · ${fieldLabels.join(", ")}`,
          overridesKept ? `${overridesKept} channel override${overridesKept === 1 ? "" : "s"} kept` : null,
          staleApprovals ? `${staleApprovals} approval${staleApprovals === 1 ? "" : "s"} reset to draft` : null,
          publishedCorrections
            ? `${publishedCorrections} published copy creates a correction draft`
            : null,
          "Review keys are invalidated.",
        ]
          .filter(Boolean)
          .join(" · "),
        confirmLabel: "Apply",
      }))
    )
      return;
    const ok = mutate("Updated linked variants · " + fieldLabels.join(", "), (draft) => {
      if (!["owner", "editor"].includes(draft.actor)) throw Error("Editing unavailable.");
      for (const row of applied) {
        const current = draft.deliverables.find((item) => item.id === row.variant.id);
        if (!current || current.version !== row.variant.version)
          throw Error("Content changed. Reload before applying.");
        const patch = editPatch(current);
        const fieldChanges: Partial<Item> = {};
        for (const field of row.changes) {
          if (field === "headline") fieldChanges.headline = values.headline;
          else if (field === "body") fieldChanges.body = values.body;
          else if (field === "ctaLabel") fieldChanges.ctaLabel = values.ctaLabel;
          else if (field === "destinationUrl") fieldChanges.destinationUrl = values.destinationUrl;
        }
        Object.assign(current, patch, fieldChanges);
      }
    });
    if (ok) {
      toast.success(
        `${applied.length} variant${applied.length === 1 ? "" : "s"} updated${
          overridesKept ? ` · ${overridesKept} override${overridesKept === 1 ? "" : "s"} kept` : ""
        }`,
      );
      setSelectedFields([]);
      setIncludeOverrides({});
    }
  }

  return (
    <section className="lab-glass-card space-y-4" aria-label="Variant editing">
      <div>
        <h3 className="text-sm font-semibold">Edit variants</h3>
        <p className="text-xs text-muted-foreground">
          Choose whether changes apply across the linked idea or just one independent copy.
        </p>
      </div>
      <RadioGroup
        name="variant-edit-mode"
        className="grid gap-2 sm:grid-cols-2"
        value={mode}
        onValueChange={(value) => setMode(value as "linked" | "independent")}
      >
        <label className="flex items-start gap-2 rounded-lg border p-3 text-xs">
          <RadioGroupItem
            value="linked"
            className="mt-0.5"
            aria-label="Linked edits"
          />
          <span>
            <strong className="block text-foreground">Linked edits</strong>
            <span className="text-muted-foreground">
              Apply shared fields across selected variants. Per-channel overrides stay unless you
              include them.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-lg border p-3 text-xs">
          <RadioGroupItem
            value="independent"
            className="mt-0.5"
            aria-label="Independent copy"
          />
          <span>
            <strong className="block text-foreground">Independent copy</strong>
            <span className="text-muted-foreground">
              Change one variant only. Other variants keep their copy, schedule and approvals.
            </span>
          </span>
        </label>
      </RadioGroup>
      {mode === "independent" && independentItem && (
        <label className="editorial-select max-w-md">
          Copy to edit
          <Select value={independentId} onValueChange={setIndependentId}>
            <SelectTrigger className="w-full" aria-label="Independent copy to edit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {group.map((variant) => (
                <SelectItem key={variant.id} value={variant.id}>
                  {variant.title} · {variant.channelLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}
      <div className="space-y-2">
        <span className="block text-xs font-medium">Shared fields to change</span>
        <div className="flex flex-wrap gap-3">
          {FIELDS.map((field) => (
            <label key={field.key} className="flex items-center gap-1.5 text-xs">
              <Checkbox
                aria-label={field.label}
                checked={selectedFields.includes(field.key)}
                onCheckedChange={(checked) => toggleField(field.key, checked === true)}
              />
              {field.label}
            </label>
          ))}
        </div>
      </div>
      {selectedFields.length > 0 && (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
          {FIELDS.filter((field) => selectedFields.includes(field.key)).map((field) => (
            <label key={field.key} className="grid gap-1 text-xs">
              New shared {field.label.toLowerCase()}
              {field.multiline ? (
                <Textarea
                  rows={4}
                  value={values[field.key]}
                  onChange={(e) =>
                    setValues((current) => ({ ...current, [field.key]: e.target.value }))
                  }
                />
              ) : (
                <Input
                  value={values[field.key]}
                  onChange={(e) =>
                    setValues((current) => ({ ...current, [field.key]: e.target.value }))
                  }
                />
              )}
            </label>
          ))}
        </div>
      )}
      {selectedFields.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <strong>Before / after across variants</strong>
            {overridesKept > 0 && (
              <LabPill tone="info">
                {overridesKept} override{overridesKept === 1 ? "" : "s"} kept
              </LabPill>
            )}
            {staleApprovals > 0 && (
              <LabPill tone="warning">
                {staleApprovals} approval{staleApprovals === 1 ? "" : "s"} reset to draft
              </LabPill>
            )}
            {publishedCorrections > 0 && (
              <LabPill tone="warning">
                {publishedCorrections} published correction
                {publishedCorrections === 1 ? "" : "s"}
              </LabPill>
            )}
            {lockedSkipped > 0 && (
              <LabPill tone="neutral">
                {lockedSkipped} locked template field{lockedSkipped === 1 ? "" : "s"} skipped
              </LabPill>
            )}
          </div>
          <div className="space-y-2">
            {group.map((variant) => {
              const attempts = attemptsFor(variant);
              const published = isPublishedCopy(variant, attempts);
              const stale =
                ["approved", "scheduled", "preloaded"].includes(variant.status) ||
                (!!variant.editorial?.reviewKey &&
                  !["draft", "needs_review", "changes_requested"].includes(variant.status));
              const validation = applied.length
                ? submissionError(
                    {
                      ...variant,
                      ...Object.fromEntries(
                        selectedFields.map((field) => [field, values[field]]),
                      ),
                    },
                    templates,
                  )
                : undefined;
              return (
                <div key={variant.id} className="space-y-2 rounded-lg border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-foreground">
                      {variant.title} · {variant.channelLabel}
                    </strong>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {variant.id === (mode === "independent" ? independentId : "") && (
                        <LabPill tone="info">This copy only</LabPill>
                      )}
                      {published && <LabPill tone="warning">Published correction</LabPill>}
                      {stale && <LabPill tone="warning">Stale approval</LabPill>}
                      {variant.format === "whatsapp" && variant.templateName && (
                        <LabPill tone="neutral">Locked template</LabPill>
                      )}
                    </div>
                  </div>
                  {selectedFields.map((field) => {
                    const locked = isLockedTemplate(variant, field);
                    const included = linkedInclude(variant, field);
                    const current = fieldValue(variant, field);
                    const proposed = locked || !included ? current : values[field];
                    const changed = proposed !== current;
                    const fieldLabel = FIELDS.find((f) => f.key === field)?.label ?? field;
                    return (
                      <div
                        key={field}
                        className="grid gap-2 rounded-md border bg-background/60 p-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong>{fieldLabel}</strong>
                            <label className="flex items-center gap-1.5">
                              <Checkbox
                                disabled={locked}
                                checked={included}
                                aria-label={`Apply ${fieldLabel} to ${variant.title}`}
                                onCheckedChange={(checked) =>
                                  setIncludeOverrides((currentOverrides) => ({
                                    ...currentOverrides,
                                    [variant.id + ":" + field]: checked === true,
                                  }))
                                }
                              />
                              {locked
                                ? "Locked template"
                                : included
                                  ? changed
                                    ? "Apply"
                                    : "No change"
                                  : current !== fieldValue(baseItem, field)
                                    ? "Override kept"
                                    : "Keep current"}
                            </label>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div className="rounded bg-destructive/10 p-2 text-muted-foreground">
                              <span className="block text-[10px] uppercase tracking-[0.03em]">
                                Before
                              </span>
                              <span className="line-clamp-4 whitespace-pre-wrap break-words">
                                {current || "—"}
                              </span>
                            </div>
                            <div
                              className={
                                "rounded p-2 " +
                                (changed
                                  ? "bg-emerald-500/10 text-foreground"
                                  : "bg-muted/40 text-muted-foreground")
                              }
                            >
                              <span className="block text-[10px] uppercase tracking-[0.03em]">
                                After
                              </span>
                              <span className="line-clamp-4 whitespace-pre-wrap break-words">
                                {proposed || "—"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {published && (
                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      Published copy requires a correction draft and fresh approval.
                    </p>
                  )}
                  {lockedSkipped > 0 &&
                    selectedFields.some((field) => isLockedTemplate(variant, field)) && (
                      <p className="text-[11px] text-muted-foreground">
                        WhatsApp template copy is locked ·{" "}
                        {variant.templateName || "approved template"}
                      </p>
                    )}
                  {validation && applied.some((row) => row.variant.id === variant.id) && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      Check before submission: {validation}
                    </p>
                  )}
                  {!canEdit(variant) && (
                    <p className="text-[11px] text-muted-foreground">
                      Saving creates a new draft version and clears review approval.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {bodyInvalid && (
        <p role="alert" className="text-xs text-destructive">
          Copy cannot be empty.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <Button
          size="sm"
          disabled={!selectedFields.length || !applied.length || bodyInvalid}
          onClick={() => void apply()}
        >
          {mode === "linked"
            ? `Apply to ${applied.length} variant${applied.length === 1 ? "" : "s"}`
            : "Apply to this copy"}
        </Button>
        {selectedFields.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {applied.length
              ? `${applied.length} variant${applied.length === 1 ? "" : "s"} will change`
              : "Choose a new value to update a copy"}
          </span>
        )}
      </div>
    </section>
  );
}

export function VariantComparison({
  ideaId,
  activeId,
  onBack,
  onEdit,
}: {
  ideaId: string;
  activeId?: string;
  onBack?: () => void;
  onEdit?: (item: Item) => void;
}) {
  const { deliverables, actor } = useMarketingStore();
  const scoped = deliverables.filter((item) => actor !== "client" || item.status !== "draft");
  const seed = scoped.find((item) => item.id === ideaId || item.editorial?.ideaId === ideaId);
  const group = seed ? scoped.filter((item) => ideaKey(item) === ideaKey(seed)) : [];
  const [selectedId, setSelectedId] = React.useState(activeId ?? seed?.id ?? group[0]?.id ?? "");
  React.useEffect(() => {
    if (activeId) setSelectedId(activeId);
  }, [activeId]);
  const active = group.find((item) => item.id === selectedId) ?? group[0];
  if (!group.length) {
    return (
      <div className="lab-glass-card space-y-2">
        <p className="text-sm text-muted-foreground">Variants are no longer available.</p>
        {onBack && (
          <Button size="sm" variant="outline" onClick={onBack}>
            Back
          </Button>
        )}
      </div>
    );
  }
  const baseItem = group.find((item) => !item.editorial?.ideaId) ?? group[0];
  return (
    <div className="lab-section-stack">
      <section className="lab-glass-card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Compare variants</h2>
            <p className="text-xs text-muted-foreground">
              {group.length} linked variants · {CHANNEL_META[group[0].format].shortLabel} idea
            </p>
          </div>
          {onBack && (
            <Button size="sm" variant="outline" onClick={onBack}>
              Back
            </Button>
          )}
        </div>
        <label className="editorial-select max-w-md">
          Destination switcher
          <Select value={active?.id ?? ""} onValueChange={setSelectedId}>
            <SelectTrigger className="w-full" aria-label="Destination switcher">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {group.map((variant) => (
                <SelectItem key={variant.id} value={variant.id}>
                  {variant.channelLabel} · {variant.editorial?.account ?? variant.owner} · v
                  {variant.version}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {group.map((variant) => (
            <Button
              key={variant.id}
              size="sm"
              variant={variant.id === active?.id ? "default" : "outline"}
              aria-pressed={variant.id === active?.id}
              onClick={() => setSelectedId(variant.id)}
            >
              {variant.channelLabel}
            </Button>
          ))}
        </div>
      </section>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))]">
        {group.map((variant) => (
          <VariantCard
            key={variant.id}
            item={variant}
            active={variant.id === active?.id}
            onSelect={() => setSelectedId(variant.id)}
            onEdit={onEdit}
          />
        ))}
      </div>
      <LinkedVariantEditor
        key={ideaKey(baseItem)}
        group={group}
        activeId={active?.id ?? group[0].id}
        baseItem={baseItem}
      />
    </div>
  );
}
