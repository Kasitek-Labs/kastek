import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@kasitek-labs/ui/dialog";
import { defaultDestinations } from "./lab-state";
import { useMarketingStore } from "./marketing-store";
import { CHANNEL_META, CAMPAIGN_MODE_LABEL } from "./marketing-fixtures";
import type {
  CampaignBrief,
  CampaignPlaybook,
  MarketingCampaign,
  ChannelFormat,
  MarketingDeliverable,
  CampaignMode,
} from "./marketing-types";
import {
  objectives,
  applyPlan,
  blankBrief,
  blankPlan,
  buildPhases,
  planError,
  planFor,
  type CampaignPlan,
} from "./campaign-planning";
import { editPatch } from "./editorial";

export const fieldStyle =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm font-normal text-foreground focus-visible:ring-2 focus-visible:ring-primary/40";

export function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground">
      {title}
      {children}
    </label>
  );
}

function Numeric({
  title,
  value,
  change,
  money = false,
}: {
  title: string;
  value?: number;
  change: (n?: number) => void;
  money?: boolean;
}) {
  return (
    <Field title={title}>
      <Input
        type="number"
        min={0}
        step={money ? "0.01" : "any"}
        value={value == null ? "" : value / (money ? 100 : 1)}
        onChange={(e) =>
          change(
            e.target.value === ""
              ? undefined
              : money
                ? Math.round(e.target.valueAsNumber * 100)
                : e.target.valueAsNumber,
          )
        }
      />
    </Field>
  );
}

export function newCampaign(
  mode: CampaignMode = "quick_send",
  pb?: CampaignPlaybook,
): MarketingCampaign {
  return {
    id: crypto.randomUUID(),
    name: pb?.name ?? "",
    subtitle: "",
    mode,
    status: "planning",
    duration: mode === "ongoing" ? "open" : "fixed",
    startMonth: "",
    dateRange: "Undated",
    nextActionLabel: "Plan campaign",
    channels: pb?.channels ?? [],
    phases: buildPhases(mode, pb?.id === "pb_bfcm"),
    plan: blankPlan(),
    brief: {
      ...blankBrief(),
      offerSummary: pb?.defaultOffer ?? "",
      promoCode: pb?.defaultCode ?? "",
    },
    suppressRecentBuyers: false,
    emergencyPaused: false,
  };
}

function duplicateWork(item: MarketingDeliverable, c: MarketingCampaign): MarketingDeliverable {
  return {
    id: crypto.randomUUID(),
    campaignId: c.id,
    title: item.title,
    owner: planFor(c).owner,
    format: item.format,
    phaseKey: c.phases.find((p) => p.key === item.phaseKey)?.key ?? c.phases[0].key,
    body: item.body,
    headline: item.headline,
    channelLabel: item.channelLabel,
    thumbnail: item.thumbnail,
    editorial: { mediaIds: item.editorial?.mediaIds, placement: item.editorial?.placement },
    ctaLabel: item.ctaLabel,
    version: 1,
    comments: [],
    status: "draft",
    scheduledDate: "",
    scheduledTime: "",
    scheduledDayLabel: "Unscheduled",
  };
}

function patchCopy(value: string, from: CampaignBrief, to: CampaignBrief) {
  return (
    ["offerSummary", "promoCode", "landingUrl", "windowLabel", "utmCampaign", "exclusions"] as const
  ).reduce(
    (copy, key) =>
      from[key] && from[key] !== to[key] ? copy.replaceAll(from[key], () => to[key]) : copy,
    value,
  );
}

export function CampaignBriefDialog({
  campaign,
  playbook,
  onClose,
  onCreated,
  duplicateId,
  templateId,
}: {
  duplicateId?: string | null;
  templateId?: string | null;
  campaign?: MarketingCampaign;
  playbook?: CampaignPlaybook;
  onClose: () => void;
  onCreated?: (c: MarketingCampaign) => void;
}) {
  const { campaigns, deliverables, playbooks, offline, connections, mutate, now, actor, templates } =
    useMarketingStore();
  const template = templates.find((t) => t.id === templateId && t.status === "APPROVED");
  const [draft, setDraft] = React.useState<MarketingCampaign>(() =>
    campaign
      ? {
          ...campaign,
          plan: planFor(campaign),
          brief: {
            ...campaign.brief,
            timezone: campaign.brief.timezone.includes("/")
              ? campaign.brief.timezone
              : "Africa/Johannesburg",
          },
        }
      : newCampaign(playbook?.mode, playbook),
  );
  const [origin, setOrigin] = React.useState(playbook?.id ?? "blank");
  const [error, setError] = React.useState("");
  const [step, setStep] = React.useState(0);
  const [checked, setChecked] = React.useState<string[]>([]);
  const [reconfirmed, setReconfirmed] = React.useState(false);
  const lock = React.useRef(false);
  const plan = draft.plan!;
  const brief = draft.brief;
  const from = campaigns.find((c) => c.id === origin);
  const blueprint = playbooks.find((pb) => pb.id === origin);
  const copied = from
    ? deliverables.filter(
        (item) => item.campaignId === from.id && draft.channels.includes(item.format),
      )
    : [];
  const edit = (patch: Partial<MarketingCampaign>) => {
    setDraft((old) => ({ ...old, ...patch }));
    setError("");
  };
  const updatePlan = (patch: Partial<CampaignPlan>) => edit({ plan: { ...plan, ...patch } });
  const updateBrief = (patch: Partial<CampaignBrief>) => edit({ brief: { ...brief, ...patch } });
  const quick = draft.mode === "quick_send";
  const steps = quick
    ? ["Details", "Confirm"]
    : ["Details", "Channels", "Offer & timing", "Review plan"];
  const last = step === steps.length - 1;
  const next = applyPlan({ ...draft, name: draft.name.trim() }, plan, brief);
  const impacts =
    campaign &&
    JSON.stringify([campaign.brief, campaign.plan, campaign.channels]) !==
      JSON.stringify([next.brief, next.plan, next.channels])
      ? deliverables.filter((i) => i.campaignId === campaign.id)
      : [];
  const canChange = (item: MarketingDeliverable) =>
    !item.templateName && item.status !== "published" && item.status !== "live";
  function choose(value: string) {
    const pb = playbooks.find((item) => item.id === value);
    const source = campaigns.find((item) => item.id === value);
    const next = newCampaign(
      source?.mode ?? pb?.mode ?? (value === "agent" ? "multi_phase" : "quick_send"),
      pb,
    );
    if (source) {
      next.name = source.name + " · Copy";
      next.channels = [...source.channels];
      next.phases = source.phases.map((p) => ({
        ...p,
        id: crypto.randomUUID(),
        start: undefined,
        end: undefined,
        window: "Undated",
      }));
      next.plan = {
        ...blankPlan(),
        objective: planFor(source).objective,
        metric: planFor(source).metric,
      };
    }
    if (value === "agent") {
      next.name = "Bring customers back";
      next.channels = ["social", "whatsapp"];
      next.plan = { ...blankPlan(), objective: "Retention", metric: objectives.Retention };
      next.brief.goal = "Bring back past customers with a follow-up offer";
    }
    setOrigin(value);
    setDraft(next);
    setReconfirmed(false);
    setError("");
  }
  React.useEffect(() => {
    if (duplicateId && campaigns.some((c) => c.id === duplicateId)) choose(duplicateId);
    if (template) edit({ name: template.name });
  }, []);
  function save(asDraft = false) {
    if (lock.current) return;
    if (!next.name) return setError("Enter a campaign name.");
    const problem = planError(plan, brief);
    if (problem) return setError(problem);
    if (!asDraft && (!plan.owner.trim() || !plan.metric.trim()))
      return setError("Enter an owner and success metric.");
    if (!asDraft && (step > 0 || quick) && !draft.channels.length)
      return setError("Choose at least one channel.");
    if (last && draft.phases.some((p) => !p.title.trim()))
      return setError("Enter a title for each phase.");
    if (!asDraft && !last) {
      setStep(step + 1);
      return;
    }
    if (from && !reconfirmed && copied.length)
      return setError("Review the copied prices, offers and dates before continuing.");
    lock.current = true;
    const ok = mutate(
      campaign ? "Updated campaign brief · " + next.name : "Created campaign · " + next.name,
      (s) => {
        if (!["owner", "editor"].includes(s.actor)) throw Error("Editing access required.");
        if (campaign) {
          const c = s.campaigns.find((entry) => entry.id === campaign.id);
          if (
            !c ||
            JSON.stringify(c.brief) !== JSON.stringify(campaign.brief) ||
            c.plan?.revision !== campaign.plan?.revision
          )
            throw Error("The brief changed. Reopen it to review the latest version.");
          const updated = {
            ...plan,
            revision: plan.revision + 1,
            history: [...plan.history, { at: now, actor, revision: plan.revision, brief: c.brief }],
          };
          for (const item of s.deliverables.filter((i) => impacts.some((d) => d.id === i.id))) {
            if (["published", "live"].includes(item.status)) {
              if (checked.includes(item.id))
                s.deliverables.unshift({
                  ...duplicateWork(item, c),
                  title: "Correction · " + item.title,
                  body: patchCopy(item.body, c.brief, next.brief),
                });
              continue;
            }
            Object.assign(item, editPatch(item));
            if (!canChange(item) || !checked.includes(item.id)) continue;
            item.body = patchCopy(item.body, c.brief, next.brief);
            if (item.headline) item.headline = patchCopy(item.headline, c.brief, next.brief);
            if (item.destinationUrl === c.brief.landingUrl) item.destinationUrl = brief.landingUrl;
            if (item.utmTag) item.utmTag = patchCopy(item.utmTag, c.brief, next.brief);
          }
          Object.assign(c, {
            name: next.name,
            channels: next.channels,
            duration: next.duration,
            channelMarks: undefined,
            plan: updated,
            brief: next.brief,
            dateRange: next.dateRange,
            startMonth: next.startMonth,
          });
        } else {
          if (s.campaigns.some((i) => i.id === next.id)) throw Error("Campaign already created.");
          s.campaigns.unshift(next);
          if (template && next.channels.includes("whatsapp") && !from) {
            s.deliverables.unshift({
              id: crypto.randomUUID(),
              campaignId: next.id,
              phaseKey: next.phases[0].key,
              title: template.name,
              body: template.body,
              templateName: template.name,
              owner: plan.owner,
              format: "whatsapp",
              channelLabel: CHANNEL_META.whatsapp.defaultChannel,
              version: 1,
              comments: [],
              status: "draft",
              scheduledDate: "",
              scheduledTime: "",
              scheduledDayLabel: "Unscheduled",
            });
          }
          for (const item of copied) s.deliverables.unshift(duplicateWork(item, next));
          if (!template && !from && !copied.length && next.mode === "quick_send") {
            for (const format of next.channels) {
              const baseItem: MarketingDeliverable = {
                id: crypto.randomUUID(),
                campaignId: next.id,
                phaseKey: next.phases[0].key,
                title:
                  next.name +
                  (format === "whatsapp"
                    ? " message"
                    : format === "email"
                      ? " email"
                      : format === "social"
                        ? " social post"
                        : " · " + CHANNEL_META[format].shortLabel),
                body: "",
                owner: plan.owner,
                format,
                channelLabel: CHANNEL_META[format].defaultChannel,
                version: 1,
                comments: [],
                status: "draft",
                scheduledDate: "",
                scheduledTime: "",
                scheduledDayLabel: "Unscheduled",
              };
              if (format !== "whatsapp" && format !== "email") {
                baseItem.destinations = defaultDestinations(
                  baseItem,
                  connections.find((c) => c.format === "social")?.selectedAccount || "Workspace",
                  s.connections,
                );
              }
              s.deliverables.unshift(baseItem);
            }
          }
          if (blueprint || origin === "agent") {
            for (const phase of next.phases) {
              s.gates.push({
                id: crypto.randomUUID(),
                campaignId: next.id,
                phaseKey: phase.key,
                title:
                  phase.key === "rollback"
                    ? "Remove expired promotions"
                    : phase.key === "launch"
                      ? "Confirm offer and audience"
                      : "Review " + phase.title.toLowerCase(),
                category: phase.key === "rollback" ? "rollback" : "qa",
                owner: plan.owner,
                detail: "",
                dueLabel: phase.start ?? "",
                done: false,
                blocking: true,
              });
            }
          }
        }
      },
    );
    if (!ok) {
      lock.current = false;
      return;
    }
    onClose();
    if (!campaign && !asDraft) onCreated?.(next);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{campaign ? "Edit brief" : "New campaign"}</DialogTitle>
          <DialogDescription>
            {steps[step]} · {step + 1} of {steps.length}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-1">
          {steps.map((label, i) => (
            <span
              key={label}
              className={"h-1 flex-1 rounded-full " + (i <= step ? "bg-primary" : "bg-muted")}
            />
          ))}
        </div>
        {step === 0 && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            {!campaign && (
              <>
                <Field title="Start from">
                  <select
                    className={fieldStyle}
                    value={origin}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="blank">Blank campaign</option>
                    <option value="agent">Agent proposal · simulation</option>
                    <optgroup label="Blueprints">
                      {playbooks.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Duplicate">
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </Field>
                <Field title="Approach">
                  <select
                    className={fieldStyle}
                    value={draft.mode}
                    onChange={(e) => {
                      const mode = e.target.value as CampaignMode;
                      edit({
                        mode,
                        phases: buildPhases(mode),
                        duration: mode === "ongoing" ? "open" : draft.duration,
                        channels: draft.channels,
                      });
                    }}
                  >
                    {Object.entries(CAMPAIGN_MODE_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <Field title="Duration">
              <select
                className={fieldStyle}
                value={draft.duration ?? "fixed"}
                onChange={(e) => edit({ duration: e.target.value as "fixed" | "open" })}
              >
                <option value="fixed">Fixed window</option>
                <option value="open">Open-ended</option>
              </select>
            </Field>
            <Field title="Campaign name">
              <Input value={draft.name} onChange={(e) => edit({ name: e.target.value })} />
            </Field>
            <Field title="Owner">
              <Input value={plan.owner} onChange={(e) => updatePlan({ owner: e.target.value })} />
            </Field>
            <Field title="Objective">
              <select
                className={fieldStyle}
                value={plan.objective}
                onChange={(e) => {
                  const objective = e.target.value as CampaignPlan["objective"];
                  updatePlan({ objective, metric: objectives[objective] });
                }}
              >
                {Object.keys(objectives).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Field>
            <Field title="Primary metric">
              <Input value={plan.metric} onChange={(e) => updatePlan({ metric: e.target.value })} />
            </Field>
            <Numeric
              title="Target"
              value={plan.target}
              change={(target) => updatePlan({ target })}
            />
            <Field title="Conversion source">
              <Input value={plan.source} onChange={(e) => updatePlan({ source: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <Field title="Goal">
                <Input value={brief.goal} onChange={(e) => updateBrief({ goal: e.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field title="Intended audience">
                <Input
                  value={brief.intendedAudience ?? ""}
                  onChange={(e) => updateBrief({ intendedAudience: e.target.value })}
                />
              </Field>
            </div>
            {from && (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={reconfirmed}
                  onChange={(e) => setReconfirmed(e.target.checked)}
                />
                Copy {copied.length} drafts. I’ll verify dates, prices and offers before launch.
              </label>
            )}
          </div>
        )}
        {((quick && step === 0) || (!quick && step === 1)) && (
          <div className="grid gap-2">
            <div className="text-sm font-semibold">Channels</div>
            {(Object.keys(CHANNEL_META) as ChannelFormat[]).map((format) => {
              const selected = draft.channels.includes(format);
              const matchingConns = connections.filter((c) => c.format === format);
              const connectedAccounts = matchingConns
                .filter((c) => c.status === "connected")
                .map((c) => c.selectedAccount);
              const expiredConns = matchingConns.filter((c) => c.status === "expired");
              const blocked =
                offline.includes(format) ||
                (matchingConns.length > 0 && connectedAccounts.length === 0);
              return (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                  key={format}
                >
                  <label className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      name={"format_" + format}
                      checked={selected}
                      disabled={
                        selected &&
                        !!campaign &&
                        deliverables.some(
                          (i) => i.campaignId === campaign.id && i.format === format,
                        )
                      }
                      onChange={() => {
                        const channels = selected
                          ? draft.channels.filter((f) => f !== format)
                          : [...draft.channels, format];
                        const allocation = { ...plan.allocation };
                        if (!channels.includes(format)) delete allocation[format];
                        edit({ channels, plan: { ...plan, allocation } });
                      }}
                    />
                    <span>
                      <strong>{CHANNEL_META[format].label}</strong>
                      <span className="block text-muted-foreground">
                        {connectedAccounts.length > 0
                          ? connectedAccounts.join(" · ")
                          : expiredConns.length > 0
                            ? expiredConns.map((c) => c.name + " access expired").join(" · ")
                            : CHANNEL_META[format].defaultChannel}
                      </span>
                    </span>
                  </label>
                  {blocked ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        mutate("Reconnect " + format, (s) => {
                          if (s.actor !== "owner") throw Error("Owner access required.");
                          s.offline = s.offline.filter((f) => f !== format);
                          for (const c of s.connections) {
                            if (c.format === format) {
                              c.status = "connected";
                              c.reason = undefined;
                              c.lastChecked = "just now";
                            }
                          }
                        })
                      }
                    >
                      Reconnect
                    </Button>
                  ) : (
                    <span className="text-muted-foreground">
                      {format === "ad"
                        ? "Paused export"
                        : format === "landing_page"
                          ? "Manual"
                          : connectedAccounts.length
                            ? `${connectedAccounts.length} connected`
                            : "Ready"}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {((quick && step === 0) || (!quick && step === 2)) && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field title="Product or service">
              <Input
                value={plan.product}
                onChange={(e) => updatePlan({ product: e.target.value })}
              />
            </Field>
            <Numeric
              title="Available units or slots"
              value={plan.availability}
              change={(availability) => updatePlan({ availability })}
            />
            <Numeric
              title="Price (ZAR)"
              money
              value={plan.priceMinor}
              change={(priceMinor) => updatePlan({ priceMinor })}
            />
            <Numeric
              title="Discount (%)"
              value={plan.discount}
              change={(discount) => updatePlan({ discount })}
            />
            <Field title="How success is measured">
              <Input
                value={brief.measurement ?? ""}
                onChange={(e) => updateBrief({ measurement: e.target.value })}
              />
            </Field>
            <Field title="Offer">
              <Input
                value={brief.offerSummary}
                onChange={(e) => updateBrief({ offerSummary: e.target.value })}
              />
            </Field>
            <Field title="Promo code">
              <Input
                value={brief.promoCode}
                onChange={(e) => updateBrief({ promoCode: e.target.value })}
              />
            </Field>
            <Field title="Exclusions">
              <Input
                value={brief.exclusions}
                onChange={(e) => updateBrief({ exclusions: e.target.value })}
              />
            </Field>
            <Field title="Tracking campaign">
              <Input
                value={brief.utmCampaign}
                onChange={(e) => updateBrief({ utmCampaign: e.target.value })}
              />
            </Field>
            <Field title="Destination URL">
              <Input
                value={brief.landingUrl}
                onChange={(e) => updateBrief({ landingUrl: e.target.value })}
              />
            </Field>
            <Field title="Booking URL">
              <Input
                value={plan.bookingUrl}
                onChange={(e) => updatePlan({ bookingUrl: e.target.value })}
              />
            </Field>
            <Field title="Start date">
              <Input
                type="date"
                value={plan.start}
                onChange={(e) => updatePlan({ start: e.target.value })}
              />
            </Field>
            <Field title="End date">
              <Input
                type="date"
                value={plan.end}
                onChange={(e) => updatePlan({ end: e.target.value })}
              />
            </Field>
            <Field title="Timezone">
              <select
                className={fieldStyle}
                value={brief.timezone}
                onChange={(e) => updateBrief({ timezone: e.target.value })}
              >
                {[
                  "Africa/Johannesburg",
                  "Africa/Nairobi",
                  "Europe/London",
                  "America/New_York",
                  "Asia/Dubai",
                  "UTC",
                ].map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
            </Field>
            <Numeric
              title="Spend cap (ZAR)"
              money
              value={plan.budgetMinor}
              change={(budgetMinor) => updatePlan({ budgetMinor })}
            />
            {!quick &&
              draft.channels.map((format) => (
                <Numeric
                  key={format}
                  title={CHANNEL_META[format].shortLabel + " allocation (ZAR)"}
                  money
                  value={plan.allocation[format]}
                  change={(amount) =>
                    updatePlan({ allocation: { ...plan.allocation, [format]: amount } })
                  }
                />
              ))}
          </div>
        )}
        {last && (
          <div className="grid gap-3 text-sm">
            <h3 className="font-semibold">{next.name}</h3>
            <p>
              {plan.objective} · {plan.target} {plan.metric} · {plan.owner}
            </p>
            <p>
              {next.dateRange} · {brief.timezone} · {next.brief.budgetTotal}
            </p>
            <p>{draft.channels.map((f) => CHANNEL_META[f].label).join(" · ")}</p>
            <p>
              {brief.offerSummary} {brief.promoCode}
            </p>
            {!campaign &&
              !quick &&
              draft.phases.map((p) => (
                <Field key={p.id} title="Phase">
                  <Input
                    value={p.title}
                    onChange={(e) =>
                      edit({
                        phases: draft.phases.map((phase) =>
                          phase === p ? { ...phase, title: e.target.value } : phase,
                        ),
                      })
                    }
                  />
                </Field>
              ))}
            {!!impacts.length && (
              <section className="space-y-2 rounded-lg border p-3">
                <strong>Review impact · {impacts.length}</strong>
                <p className="text-xs text-muted-foreground">
                  Unpublished work returns to draft. Scheduled work will be held. Select copy to
                  update or create a correction.
                </p>
                {impacts.map((i) => (
                  <label key={i.id} className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!!i.templateName}
                      checked={checked.includes(i.id)}
                      onChange={() =>
                        setChecked(
                          checked.includes(i.id)
                            ? checked.filter((id) => id !== i.id)
                            : [...checked, i.id],
                        )
                      }
                    />
                    {i.title} · {i.status.replaceAll("_", " ")}{" "}
                    {i.templateName
                      ? "· Locked template"
                      : ["published", "live"].includes(i.status)
                        ? "· Create correction"
                        : ""}
                  </label>
                ))}
              </section>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="sticky -bottom-6 flex-wrap border-t bg-background py-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {step > 0 && (
            <Button
              variant="outline"
              onClick={() => {
                setStep(step - 1);
                setError("");
              }}
            >
              Back
            </Button>
          )}
          {!campaign && !last && (
            <Button variant="outline" onClick={() => save(true)}>
              Save draft
            </Button>
          )}
          <Button onClick={() => save()}>
            {last ? (campaign ? "Save brief" : "Create campaign") : "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
