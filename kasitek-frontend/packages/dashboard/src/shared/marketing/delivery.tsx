import * as React from "react";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { LabPill, LabStatStrip } from "@/shared/components/lab-page";
import { awaitChange, useMarketingStore } from "./marketing-store";
import { dayLabel, reviewKey } from "./editorial";
import { isDemoLabMode } from "../lab-mode";
import type { MarketingDeliverable as Item } from "./marketing-types";
import {
  assessAudience,
  attributes,
  importRecipients,
  isDirect,
  recipientKey,
  reviewedAudience,
  rulesFor,
  scopeKey,
  type DirectChannel,
} from "./delivery-audience";
import {
  batchPreview,
  completed,
  defaultConfig,
  enqueue,
  localInstant,
  mapping,
  personalise,
  recover,
  requireOwner,
  stoppable,
  variables,
  wallTime,
  zoneFor,
  type Attempt,
  type Recovery,
  type SendConfig,
} from "./delivery-engine";
import { availableTimeZones, resolveTimeZone } from "../lib/timezone";

type Scope = { campaignId?: string; deliverableId?: string };
const EMPTY_VALUE = "__empty__";
const row = "flex flex-wrap items-center justify-between gap-3";
const card = "lab-glass-card space-y-4 text-sm [overflow-wrap:anywhere]";
const quiet = "text-xs text-muted-foreground";
const money = (minor: number) => "R" + (minor / 100).toFixed(2);
const date = (at: number, zone = "Africa/Johannesburg") => wallTime(at, zone).replace("T", " ");

export function Audience({ campaignId }: Scope) {
  const {
    state: s,
    mutate,
    simulate,
    workspaceTimeZone,
    isLiveMode,
    liveContacts,
    liveCreateContact,
    liveUpdateContact,
    liveCreateAudienceSnapshot,
    liveRecheckAudienceSnapshot,
    refreshLiveOperations,
  } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const lab = isDemoLabMode("demo");
  const campaign = s.campaigns.find((c) => c.id === campaignId);
  const zone = campaign ? zoneFor(campaign) : resolveTimeZone(workspaceTimeZone);
  const directChannels = campaign
    ? campaign.channels.filter(isDirect)
    : (["whatsapp", "email"] as DirectChannel[]);
  const availableChannels: DirectChannel[] = directChannels.length ? directChannels : ["whatsapp"];
  const [channel, setChannel] = React.useState<DirectChannel>(
    availableChannels.includes("email") && !availableChannels.includes("whatsapp")
      ? "email"
      : "whatsapp",
  );
  const [csv, setCsv] = React.useState("");
  const [error, setError] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [liveSnapshot, setLiveSnapshot] = React.useState<{
    id: string;
    summary?: Record<string, unknown>;
    channel: string;
  } | null>(null);
  const liveSnapshotSummary = liveSnapshot?.summary;
  const liveSnapshotReasons =
    liveSnapshotSummary && typeof liveSnapshotSummary.reasons === "object" && liveSnapshotSummary.reasons
      ? (liveSnapshotSummary.reasons as Record<string, unknown>)
      : null;
  const [liveRecheck, setLiveRecheck] = React.useState<Record<string, unknown> | null>(null);
  const key = scopeKey(campaignId);
  const rules = rulesFor(s, campaignId);
  const labels = [...new Set(s.delivery.contacts.flatMap((c) => attributes(s, c)))].sort();
  const rows = assessAudience(s, campaignId, channel);
  const eligible = rows.filter((r) => !r.reason);
  const approved = rules.review?.[channel] ?? [];
  const additions = eligible.filter(
    (r) => !approved.includes(recipientKey(r.contact, channel)),
  ).length;
  const removed = approved.length - eligible.length + additions;
  const counts = new Map<string, number>();
  for (const { reason } of rows) if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const owner = s.actor === "owner";
  if (s.actor === "client" || s.actor === "reviewer")
    return <div className={card}>Audience details restricted</div>;
  if (!directChannels.length)
    return (
      <div className={card}>
        This campaign uses organic or paid channels. Direct recipient rules do not apply.
      </div>
    );
  function change(patch: Partial<typeof rules>) {
    mutate("Edited audience rules", (d) => {
      d.delivery.audiences[key] = { ...rules, ...patch };
    });
  }
  function toggle(name: "include" | "exclude" | "omitted", value: string) {
    const list = rules[name];
    change({ [name]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] });
  }
  async function upload() {
    try {
      const recipients = importRecipients(csv, s.delivery.contacts);
      if (isLiveMode) {
        if (!liveCreateContact) {
          setError("Contacts are unavailable.");
          return;
        }
        setBusy(true);
        try {
          for (const person of recipients) {
            const result = await liveCreateContact({
              fullName: person.name,
              ...(person.email ? { email: person.email } : {}),
              ...(person.phone ? { phone: person.phone } : {}),
              lists: person.tags,
              consentStatus: person.consent ? "OPTED_IN" : "OPTED_OUT",
              excluded: false,
            });
            if (!result.ok) throw Error(result.error ?? "Could not import contact.");
          }
          await refreshLiveOperations?.();
          setCsv("");
          setError("");
          toast.success("Contacts imported");
        } catch (e) {
          setError(String(e instanceof Error ? e.message : e));
        } finally {
          setBusy(false);
        }
        return;
      }
      if (
        mutate("Imported " + recipients.length + " fictional contacts", (d) => {
          d.delivery.contacts.push(...recipients);
          for (const person of recipients)
            d.contacts.push({
              id: person.id,
              name: person.name,
              email: person.email,
              phone: person.phone,
              tags: person.tags,
              location: person.city,
              list: "Imported",
              optIn: person.consent,
              excluded: false,
              notes: "",
              lastActivity: "Imported",
              createdAt: new Date(d.now).toISOString(),
            });
        })
      ) {
        setCsv("");
        setError("");
        toast.success("Contacts imported");
      }
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  }
  return (
    <div className="lab-section-stack">
      <section className={card}>
        <div className={row}>
          <h2 className="font-semibold">Direct recipients</h2>
          <Select
            value={channel}
            onValueChange={(value) => setChannel(value as DirectChannel)}
          >
            <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Audience channel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {availableChannels.map((value) => (
                <SelectItem key={value} value={value}>
                  {value === "whatsapp" ? "WhatsApp" : "Email"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className={quiet}>
          Organic posts use account followers. Paid audiences use ad targeting.
        </p>
        {rules.ids && (
          <div className={row}>
            <span>{rules.ids.length} selected contacts</span>
            <Button size="sm" variant="outline" onClick={() => change({ ids: undefined })}>
              Use all contacts
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={EMPTY_VALUE}
            onValueChange={(value) => {
              const id = value === EMPTY_VALUE ? "" : value;
              if (!id) return;
              const current = rules.segmentIds ?? [];
              if (!current.includes(id)) change({ ids: undefined, segmentIds: [...current, id] });
            }}
          >
            <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Saved segment">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY_VALUE} disabled>
                Filter by saved segment · All contacts by default
              </SelectItem>
              {s.segments
                .filter((segment) => !segment.archived && !(rules.segmentIds ?? []).includes(segment.id))
                .map((segment) => (
                  <SelectItem key={segment.id} value={segment.id}>
                    {segment.name} · {segment.mode === "fixed" ? "Fixed" : "Dynamic"}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          {(rules.segmentIds ?? []).map((segmentId) => {
            const segment = s.segments.find((item) => item.id === segmentId);
            return (
              <Button
                key={segmentId}
                size="sm"
                variant="secondary"
                onClick={() =>
                  change({
                    segmentIds: (rules.segmentIds ?? []).filter((id) => id !== segmentId),
                  })
                }
              >
                {segment?.name ?? "Missing segment"} ×
              </Button>
            );
          })}
          {(rules.segmentIds ?? []).length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => change({ segmentIds: undefined })}>
              Use all contacts
            </Button>
          )}
        </div>
        {(["include", "exclude"] as const).map((name) => (
          <div key={name} className="flex flex-wrap items-center gap-2">
            <Select
              value={EMPTY_VALUE}
              onValueChange={(value) => {
                if (value === EMPTY_VALUE) return;
                toggle(name, value);
              }}
            >
              <SelectTrigger className="h-9 max-w-full min-w-0" aria-label={name}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE} disabled>
                  {name === "include" ? "Include any · All by default" : "Exclude any"}
                </SelectItem>
                {labels
                  .filter((label) => !rules[name].includes(label))
                  .map((label) => (
                    <SelectItem key={label} value={label}>
                      {label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {rules[name].map((value) => (
              <Button key={value} size="sm" variant="secondary" onClick={() => toggle(name, value)}>
                {value} ×
              </Button>
            ))}
          </div>
        ))}
        <LabStatStrip
          items={[
            { label: "Raw selected", value: rows.length },
            { label: "Unique eligible", value: eligible.length },
            { label: "Skipped", value: rows.length - eligible.length },
            { label: "Duplicates removed", value: counts.get("Duplicate address") ?? 0 },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {[...counts].map(([label, n]) => (
            <LabPill key={label} tone="warning">
              {label} · {n}
            </LabPill>
          ))}
        </div>
        <div className={row}>
          <p className={quiet}>
            {rules.review
              ? "Reviewed " +
                date(rules.review.at, zone) +
                " " +
                zone +
                " · " +
                additions +
                " added · " +
                removed +
                " removed"
              : "Audience not reviewed"}
          </p>
          <Button
            size="sm"
            disabled={!owner || busy}
            onClick={async () => {
              if (isLiveMode) {
                if (!liveCreateAudienceSnapshot) {
                  toast.error("Audience snapshots are unavailable.");
                  return;
                }
                const lists = rules.include
                  .filter((label) => label.startsWith("List · "))
                  .map((label) => label.slice("List · ".length));
                const hasNonListInclude = rules.include.some(
                  (label) => !label.startsWith("List · "),
                );
                const criteria: Record<string, unknown> = {};
                if (lists.length) criteria.lists = lists;
                // Non-list labels are not persisted in the API, so pin those rows by ID.
                // List and unfiltered audiences stay criteria-based to allow dynamic growth.
                if (hasNonListInclude) {
                  criteria.contactIds = rows.map((row) => row.contact.id);
                }
                setBusy(true);
                try {
                  const result = await liveCreateAudienceSnapshot({
                    channel,
                    mode: "FIXED",
                    criteria,
                  });
                  if (!result.ok || !result.snapshot) {
                    toast.error(result.error ?? "Could not confirm audience.");
                    return;
                  }
                  setLiveSnapshot({
                    id: result.snapshot.id,
                    summary: result.summary,
                    channel,
                  });
                  setLiveRecheck(null);
                  toast.success("Audience confirmed");
                } finally {
                  setBusy(false);
                }
                return;
              }
              if (
                mutate("Confirmed audience", (d) => {
                  requireOwner(d);
                  d.delivery.audiences[key] = reviewedAudience(d, campaignId, rules);
                })
              )
                toast.success("Audience confirmed");
            }}
          >
            Confirm audience
          </Button>
        </div>
        {isLiveMode && liveSnapshot && (
          <div className="space-y-2 rounded-lg border bg-secondary/15 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-foreground">Reviewed snapshot</strong> · {liveSnapshot.id}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    if (!liveRecheckAudienceSnapshot) return;
                    setBusy(true);
                    try {
                      const result = await liveRecheckAudienceSnapshot(liveSnapshot.id, false);
                      if (!result.ok) {
                        toast.error(result.error ?? "Could not recheck audience.");
                        return;
                      }
                      setLiveRecheck(result.recheck ?? null);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Recheck
                </Button>
                {Boolean(liveRecheck?.requiresConfirmation) && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      if (!liveRecheckAudienceSnapshot) return;
                      const agreed = await confirm({
                        title: "Add new eligible recipients?",
                        description:
                          "New eligible contacts are outside the reviewed snapshot. Confirm to add them.",
                        confirmLabel: "Add recipients",
                      });
                      if (!agreed) return;
                      setBusy(true);
                      try {
                        const result = await liveRecheckAudienceSnapshot(liveSnapshot.id, true);
                        if (!result.ok) {
                          toast.error(result.error ?? "Could not update audience.");
                          return;
                        }
                        setLiveRecheck(result.recheck ?? null);
                        toast.success("Audience updated");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Confirm added recipients
                  </Button>
                )}
              </div>
            </div>
            {liveSnapshotSummary && (
              <p className="text-muted-foreground">
                Eligible: {String(liveSnapshotSummary.eligibleCount ?? 0)} · Skipped:{" "}
                {String(liveSnapshotSummary.skippedCount ?? 0)}
                {liveSnapshotReasons
                  ? Object.entries(liveSnapshotReasons)
                      .filter(([, count]) => Number(count) > 0)
                      .map(([reason, count]) => ` · ${reason}: ${String(count)}`)
                      .join("")
                  : ""}
              </p>
            )}
            {liveRecheck && (
              <p className="text-muted-foreground">
                Changed:{" "}
                {Array.isArray(liveRecheck.changed) ? liveRecheck.changed.length : 0} · Outside
                snapshot:{" "}
                {Array.isArray(liveRecheck.outsideSnapshot)
                  ? liveRecheck.outsideSnapshot.length
                  : 0}{" "}
                · Added: {String(liveRecheck.added ?? 0)}
                {liveRecheck.requiresConfirmation ? " · Confirmation required" : ""}
              </p>
            )}
          </div>
        )}
        <p className={quiet}>
          {availableChannels
            .map(
              (value) =>
                (value === "whatsapp" ? "WhatsApp" : "Email") +
                " · " +
                assessAudience(s, campaignId, value).filter((r) => !r.reason).length +
                " eligible",
            )
            .join(" · ")}
        </p>
        <label className="flex items-start gap-2 rounded-lg border p-3 text-xs">
          <Checkbox
            aria-label="Allow dynamic growth after review"
            checked={rules.dynamicGrowth === true}
            disabled={!owner}
            onCheckedChange={async (checked) => {
              const next = checked === true;
              if (next) {
                const agreed = await confirm({
                  title: "Allow dynamic growth after review?",
                  description:
                    "Fixed reviewed membership stays the default. Enabling this records explicit agreement for dynamic growth, but new eligible contacts still require a fresh audience confirmation before any expansion. Consent is rechecked immediately before every simulated send.",
                  confirmLabel: "Allow dynamic growth",
                });
                if (!agreed) return;
              }
              change({ dynamicGrowth: next });
            }}
          />
          <span>
            <strong className="block text-foreground">
              Allow dynamic growth after review
            </strong>
            <span className="mt-0.5 block text-muted-foreground">
              {rules.dynamicGrowth
                ? "Explicitly allowed · new eligible contacts still need fresh confirmation before recipients expand."
                : "Off · fixed reviewed membership. New eligible contacts stay outside the snapshot until confirmed."}
            </span>
          </span>
        </label>
      </section>
      <section className={card}>
        <div className={row}>
          <Input
            className="w-full max-w-xs"
            aria-label="Search recipients"
            placeholder="Search recipients"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select
            value={filter || EMPTY_VALUE}
            onValueChange={(value) => setFilter(value === EMPTY_VALUE ? "" : value)}
          >
            <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Eligibility">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY_VALUE}>All recipients</SelectItem>
              <SelectItem value="eligible">Eligible</SelectItem>
              {[...counts.keys()].map((label) => (
                <SelectItem key={label} value={label}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="max-h-96 divide-y overflow-auto">
          {rows
            .filter(
              (r) =>
                (!filter || filter === (r.reason || "eligible")) &&
                (r.contact.name + " " + r.destination).toLowerCase().includes(query.toLowerCase()),
            )
            .map(({ contact: c, reason, destination }) => (
              <div key={c.id} className={row + " py-3"}>
                <div className="min-w-0 break-all">
                  <b>{c.name}</b>
                  <p className={quiet}>{destination || "Missing destination"}</p>
                  <p className={quiet}>
                    {c.city} · {c.tags.join(", ")}
                  </p>
                </div>
                <LabPill tone={reason ? "warning" : "success"}>{reason || "Eligible"}</LabPill>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isLiveMode && busy}
                    onClick={async () => {
                      if (isLiveMode) {
                        if (!liveUpdateContact) return;
                        const revision = liveContacts.find((entry) => entry.id === c.id)?.revision;
                        setBusy(true);
                        try {
                          const result = await liveUpdateContact(
                            c.id,
                            { excluded: !c.excluded },
                            revision,
                          );
                          if (!result.ok) {
                            toast.error(result.error ?? "Could not update contact.");
                            return;
                          }
                          await refreshLiveOperations?.();
                        } finally {
                          setBusy(false);
                        }
                        return;
                      }
                      toggle("omitted", c.id);
                    }}
                  >
                    {(isLiveMode ? c.excluded : rules.omitted.includes(c.id))
                      ? "Include"
                      : "Exclude"}
                  </Button>
                  {isLiveMode && owner && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={async () => {
                        if (!liveUpdateContact) return;
                        const revision = liveContacts.find((entry) => entry.id === c.id)?.revision;
                        setBusy(true);
                        try {
                          const result = await liveUpdateContact(
                            c.id,
                            { consentStatus: c.consent ? "OPTED_OUT" : "OPTED_IN" },
                            revision,
                          );
                          if (!result.ok) {
                            toast.error(result.error ?? "Could not update consent.");
                            return;
                          }
                          await refreshLiveOperations?.();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {c.consent ? "Opt out" : "Opt in"}
                    </Button>
                  )}
                  {!isLiveMode && lab && owner && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        mutate("Recorded consent change · " + c.name, (d) => {
                          requireOwner(d);
                          const person = d.contacts.find((person) => person.id === c.id);
                          if (person) person.optIn = !c.consent;
                          d.delivery.contacts.find((x) => x.id === c.id)!.consent =
                            !c.consent && !person?.excluded;
                        })
                      }
                    >
                      {c.consent ? "Simulate opt-out" : "Simulate opt-in"}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          {!rows.length && <p>No matching contacts</p>}
        </div>
        <details>
          <summary className="cursor-pointer font-medium">Import fictional contacts</summary>
          <p className={quiet + " my-2"}>
            CSV · Name and phone or email required. Consent defaults to no.
          </p>
          <Textarea
            className="h-28 max-w-full min-w-0 p-2"
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            aria-label="CSV contacts"
            placeholder="name,email,phone,city,stage,tag,consent"
          />
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button size="sm" onClick={() => void upload()} disabled={!csv.trim() || busy}>
            {busy ? "Importing..." : "Import"}
          </Button>
        </details>
      </section>
    </div>
  );
}

function MessageSetup({ item }: { item: Item }) {
  const { state: s, mutate, workspaceTimeZone } = useMarketingStore();
  const campaign = s.campaigns.find((c) => c.id === item.campaignId);
  const zone = campaign ? zoneFor(campaign) : resolveTimeZone(workspaceTimeZone);
  const config = s.delivery.config[item.id] ?? defaultConfig();
  const [selected, setSelected] = React.useState("");
  if (!isDirect(item.format)) return null;
  const recipients = assessAudience(
    s,
    item.campaignId,
    item.format,
    rulesFor(s, item.campaignId),
    item,
  ).filter((r) => !r.reason);
  const preview = recipients.find((r) => r.contact.id === selected) ?? recipients[0];
  const last = s.delivery.tests.find((t) => t.deliverableId === item.id);
  const message = preview ? personalise(item, config, preview.contact) : "";
  function patch(next: Partial<SendConfig>) {
    mutate("Updated message settings", (d) => {
      requireOwner(d);
      d.delivery.config[item.id] = { ...config, ...next };
    });
  }
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Message preview & test</summary>
      <div className="mt-3 space-y-3">
        {item.format === "whatsapp" ? (
          <div className="flex flex-wrap gap-2">
            <Select value={config.sender} onValueChange={(value) => patch({ sender: value })}>
              <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="WhatsApp sender">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Business +27 00 000 0000">Business +27 00 000 0000</SelectItem>
                <SelectItem value="Bookings +27 00 000 0001">Bookings +27 00 000 0001</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={config.language}
              onValueChange={(value) => patch({ language: value })}
            >
              <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Template language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="English (ZA)">English (ZA)</SelectItem>
                <SelectItem value="English (UK)">English (UK)</SelectItem>
              </SelectContent>
            </Select>
            <span className={quiet}>{item.templateName}</span>
          </div>
        ) : (
          <p>
            {item.editorial?.sender} · {item.editorial?.replyTo}
          </p>
        )}
        {variables(item).map((key) => {
          const value = mapping(config, key);
          const set = (change: Partial<typeof value>) =>
            patch({ fields: { ...config.fields, [key]: { ...value, ...change } } });
          return (
            <div key={key} className="flex flex-wrap items-center gap-2">
              <b>{key}</b>
              <Select
                value={value.field}
                onValueChange={(next) => set({ field: next as typeof value.field })}
              >
                <SelectTrigger
                  className="h-9 max-w-full min-w-0"
                  aria-label={key + " source"}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["name", "phone", "email", "city", "literal"].map((field) => (
                    <SelectItem key={field} value={field}>
                      {field}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="max-w-48"
                aria-label={key + " fallback"}
                placeholder="Fallback or fixed text"
                value={value.fallback}
                onChange={(e) => set({ fallback: e.target.value })}
              />
            </div>
          );
        })}
        <Select value={preview?.contact.id ?? ""} onValueChange={setSelected}>
          <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Preview contact">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {recipients.map((r) => (
              <SelectItem key={r.contact.id} value={r.contact.id}>
                {r.contact.name} · {r.destination}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="whitespace-pre-wrap break-words rounded-md bg-muted p-3">
          {message || "No eligible preview"}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={!preview || !message.trim() || message.includes("{{") || s.actor !== "owner"}
          onClick={() => {
            if (
              mutate("Send test · " + item.title, (d) => {
                requireOwner(d);
                d.delivery.tests.unshift({
                  at: d.now,
                  deliverableId: item.id,
                  destination: preview.destination,
                  message,
                });
                d.delivery.tests.length = Math.min(d.delivery.tests.length, 50);
              })
            )
              toast.success("Test sent");
          }}
        >
          Send test
        </Button>
        {last && (
          <p className={quiet}>
            Last test · {date(last.at, zone)} {zone} · {last.destination}
          </p>
        )}
      </div>
    </details>
  );
}

export function Activity({
  item,
  coordinated,
  selectable = false,
  selected = false,
  onSelect,
  onOpen,
  highlight = false,
}: {
  item: Item;
  coordinated: boolean;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (checked: boolean) => void;
  onOpen?: () => void;
  highlight?: boolean;
}) {
  const {
    state: s,
    mutate,
    simulate,
    workspaceTimeZone,
    isLiveMode,
    liveOccurrences,
    liveOccurrenceAction,
    liveDispatchOccurrence,
    liveRetryDeliveryJob,
    liveReconcileDeliveryJob,
    schedule: storeSchedule,
    savePostDraftLive,
  } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const lab = isDemoLabMode("demo");
  const [busy, setBusy] = React.useState(false);
  const [batch, setBatch] = React.useState("");
  const [time, setTime] = React.useState(
    item.scheduledDate && item.scheduledTime ? item.scheduledDate + "T" + item.scheduledTime : "",
  );
  const [filter, setFilter] = React.useState("");
  const campaign = s.campaigns.find((c) => c.id === item.campaignId);
  const defaultZone = campaign
    ? zoneFor(campaign)
    : resolveTimeZone(workspaceTimeZone);
  const [zone, setZone] = React.useState(defaultZone);
  const due = localInstant(time, zone);
  const attempts = s.delivery.attempts.filter((a) => a.deliverableId === item.id);
  const owner = s.actor === "owner";
  const limit = batch ? Math.max(1, Math.floor(Number(batch))) : Number.MAX_SAFE_INTEGER;
  const preview = batchPreview(s, item, s.now, limit);
  const later = batchPreview(s, item, Number.isFinite(due) ? due : s.now, limit);
  const counts = [...new Set(attempts.map((a) => a.status))];
  const validBatch = !batch || (Number.isSafeInteger(Number(batch)) && Number(batch) > 0);
  const ready = preview.issues.length === 0 && validBatch;
  const timeValid = Number.isFinite(due) && due > s.now;
  const target =
    item.format === "whatsapp"
      ? (s.delivery.config[item.id] ?? defaultConfig()).sender
      : item.editorial?.account || item.channelLabel;
  const approvalExpired =
    !!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign);
  const approvalLabel = approvalExpired
    ? "Approval expired"
    : item.status === "needs_review"
      ? "Awaiting review"
      : item.status === "changes_requested"
        ? "Changes requested"
        : item.status === "published" || item.status === "live"
          ? `Approved · v${item.version}`
          : ["approved", "preloaded", "scheduled", "paused"].includes(item.status)
            ? `Approved · v${item.version}`
            : "Draft";
  const acceptedCount = attempts.filter(
    (a) => !!a.providerRef || ["accepted", "delivered", "published", "completed", "exported", "manual"].includes(a.status),
  ).length;
  const confirmedCount = attempts.filter(completed).length;
  async function launch(schedule: boolean) {
    const info = schedule ? later : preview;
    if (
      !(await confirm({
        title: schedule ? "Schedule activity?" : "Launch now?",
        description: [
          item.title,
          target,
          schedule ? time.replace("T", " ") + " " + zone : "Immediately",
          isDirect(item.format)
            ? info.targets.length + " recipients · " + money(info.cost) + " estimated"
            : `${info.targets.length} destination${info.targets.length === 1 ? "" : "s"} · Local simulation`,
          item.format === "ad" ? "Paused creative export only" : "No external delivery",
        ].join(" · "),
        confirmLabel: schedule ? "Schedule" : "Launch",
      }))
    )
      return;
    if (isLiveMode) {
      if (!savePostDraftLive || !storeSchedule) {
        toast.error("Scheduling is unavailable.");
        return;
      }
      const stamp = schedule ? time : wallTime(Date.now() + 60_000, zone);
      if (!stamp || !Number.isFinite(localInstant(stamp, zone))) {
        toast.error("Choose a future date and time.");
        return;
      }
      setBusy(true);
      try {
        const date = stamp.slice(0, 10);
        const clock = stamp.slice(11, 16);
        const saved = await savePostDraftLive({
          ...item,
          scheduledDate: date,
          scheduledTime: clock,
          scheduledDayLabel: dayLabel(date),
        });
        if (!saved.ok) {
          toast.error(saved.error ?? "Could not save content before scheduling.");
          return;
        }
        const result = await awaitChange(storeSchedule(item.id));
        if (!result.ok) {
          toast.error(result.error ?? "Could not schedule activity.");
          return;
        }
        if (!schedule && result.occurrenceId && liveDispatchOccurrence) {
          const dispatched = await liveDispatchOccurrence(result.occurrenceId);
          if (!dispatched.ok) {
            toast.error(dispatched.error ?? "Scheduled, but dispatch failed.");
            return;
          }
          toast.success("Activity dispatched");
          return;
        }
        toast.success("Activity scheduled");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (
      mutate("Confirmed launch · " + item.title, (d) => {
        const current = d.deliverables.find((x) => x.id === item.id);
        if (!current || d.revision !== s.revision) throw Error("Activity changed. Review again.");
        enqueue(d, current, schedule ? due : d.now, limit);
      })
    )
      toast.success(schedule ? "Activity scheduled" : "Activity queued");
  }
  function occurrenceIdFor(attemptId: string) {
    const attempt = attempts.find((entry) => entry.id === attemptId);
    if (attempt?.occurrenceId) return attempt.occurrenceId;
    return liveOccurrences.find((occurrence) =>
      (occurrence.jobs ?? []).some((job) => job.id === attemptId),
    )?.id;
  }
  async function change(action: Recovery, ids: string[], beforeRecover?: (d: typeof s) => void) {
    if (
      !(await confirm({
        title: action + "?",
        description:
          item.title +
          " · " +
          ids.length +
          " targets" +
          (action === "Reschedule" ? " · " + time.replace("T", " ") + " " + zone : "") +
          " · Accepted work cannot be recalled.",
        confirmLabel: action,
        ...(action === "Cancel" ? { variant: "destructive" as const } : {}),
      }))
    )
      return;
    if (isLiveMode) {
      const errors: string[] = [];
      setBusy(true);
      try {
        for (const id of ids) {
          if (action === "Pause" || action === "Resume" || action === "Cancel") {
            const occurrenceId = occurrenceIdFor(id);
            if (!occurrenceId || !liveOccurrenceAction) {
              errors.push("Scheduled occurrence unavailable.");
              continue;
            }
            const result = await liveOccurrenceAction(
              occurrenceId,
              action === "Pause" ? "hold" : action === "Resume" ? "resume" : "cancel",
            );
            if (!result.ok) errors.push(result.error ?? `${action} failed.`);
          } else if (action === "Retry failed") {
            if (!liveRetryDeliveryJob) {
              errors.push("Retry unavailable.");
              continue;
            }
            const result = await liveRetryDeliveryJob(id);
            if (!result.ok) errors.push(result.error ?? "Retry failed.");
          } else if (action === "Confirm delivery" || action === "Confirm failed") {
            if (!liveReconcileDeliveryJob) {
              errors.push("Reconciliation unavailable.");
              continue;
            }
            const result = await liveReconcileDeliveryJob(
              id,
              action === "Confirm delivery" ? "confirmed" : "failed",
            );
            if (!result.ok) errors.push(result.error ?? "Reconciliation failed.");
          } else {
            errors.push(`${action} is not available for scheduled occurrences.`);
          }
        }
      } finally {
        setBusy(false);
      }
      if (errors.length) toast.error([...new Set(errors)].join(" · "));
      else toast.success(action + " completed");
      return;
    }
    mutate(action + " · " + item.title, (d) => {
      if (d.revision !== s.revision) throw Error("Activity changed. Review again.");
      beforeRecover?.(d);
      recover(d, ids, action, due);
    });
  }
  const actions: [Recovery, typeof attempts][] = [
    ["Pause", attempts.filter(stoppable)],
    ["Resume", attempts.filter((a) => a.status === "held")],
    ["Reschedule", attempts.filter((a) => ["held", "queued"].includes(a.status))],
    ["Retry failed", attempts.filter((a) => a.status === "failed")],
    ["Cancel", attempts.filter((a) => stoppable(a) || ["failed", "held"].includes(a.status))],
  ];
  function nextActionLabel(attempt: { status: string }) {
    if (attempt.status === "failed") return "Retry this confirmed failed target";
    if (attempt.status === "unknown") return "Reconcile the provider receipt before retrying";
    if (attempt.status === "held") return "Resolve the blocker, then resume";
    if (attempt.status === "queued" || attempt.status === "processing")
      return "Awaiting simulated send";
    if (attempt.status === "accepted") return "Awaiting simulated confirmation";
    if (completed(attempt as Attempt)) return "None";
    if (attempt.status === "cancelled" || attempt.status === "skipped") return "No further action";
    return "Review readiness";
  }
  return (
    <section className={card + (highlight ? " ring-1 ring-primary" : "")}>
      <div className={row}>
        <div className="flex min-w-0 items-start gap-2 break-words">
          {selectable && (
            <Checkbox
              className="mt-1 shrink-0"
              aria-label={"Select " + item.title}
              checked={selected}
              onCheckedChange={(checked) => onSelect?.(checked === true)}
            />
          )}
          <div className="min-w-0">
            <h3 className="font-semibold">{item.title}</h3>
            <p className={quiet}>
              {item.channelLabel} · {target} · v{item.version}
            </p>
            <p className={quiet}>
              {dayLabel(item.scheduledDate)} {item.scheduledDate && item.scheduledTime} · {item.owner}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onOpen && (
            <Button size="sm" variant="outline" onClick={onOpen}>
              Open
            </Button>
          )}
          <LabPill
          tone={
            attempts.some((a) => ["failed", "unknown"].includes(a.status))
              ? "danger"
              : attempts.some((a) => a.status === "held")
                ? "warning"
                : ready
                  ? "success"
                  : "neutral"
          }
        >
          {attempts.some((a) => completed(a)) &&
          attempts.some((a) => ["failed", "unknown", "held"].includes(a.status))
            ? "Partial · Needs recovery"
            : attempts.some((a) => a.status === "unknown")
              ? "Unknown · Reconcile"
              : attempts.some((a) => a.status === "failed")
                ? "Failed · Retry"
                : ready
                  ? "Ready"
                  : item.status.replaceAll("_", " ")}
          </LabPill>
        </div>
      </div>
      <div className="grid gap-2 rounded-lg border bg-secondary/15 p-3 text-xs sm:grid-cols-3">
        <div>
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Internal approval
          </span>
          <strong className="font-medium text-foreground">{approvalLabel}</strong>
        </div>
        <div>
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Provider acceptance
          </span>
          <strong className="font-medium text-foreground">
            {attempts.length
              ? `${acceptedCount} of ${attempts.length} accepted`
              : preview.total
                ? `${preview.total} target${preview.total === 1 ? "" : "s"} ready`
                : "Not queued"}
          </strong>
        </div>
        <div>
          <span className="block text-[11px] uppercase tracking-[0.03em] text-muted-foreground">
            Confirmed delivery
          </span>
          <strong className="font-medium text-foreground">
            {attempts.length ? `${confirmedCount} of ${attempts.length} confirmed` : "Not delivered"}
          </strong>
        </div>
      </div>
      {isDirect(item.format) && <MessageSetup item={item} />}
      {item.format === "ad" && <p className={quiet}>Paused export only · No advertising spend</p>}
      {item.format === "landing_page" && <p className={quiet}>Manual verification required</p>}
      {!isDirect(item.format) && item.destinations && item.destinations.length > 0 && (
        <div className="space-y-2 rounded-lg border bg-secondary/15 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="font-semibold text-foreground">
              Publication destinations ({item.destinations.length})
            </strong>
            <span className="text-muted-foreground">
              Independent publishing & receipts per account
            </span>
          </div>
          <div className="divide-y">
            {item.destinations.map((dest) => {
              const destAttempt = attempts.find(
                (a) => a.destinationId === dest.id || a.provider === dest.provider,
              );
              const simMode = s.delivery.destinationFailures?.[dest.id] ?? "";
              return (
                <div
                  key={dest.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-foreground">{dest.label}</strong>
                      <span className="text-muted-foreground">{dest.account}</span>
                      <LabPill
                        tone={
                          dest.health === "connected"
                            ? "success"
                            : dest.health === "attention"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {dest.health === "connected"
                          ? "Connected"
                          : dest.health === "attention"
                            ? "Expired access"
                            : "Disconnected"}
                      </LabPill>
                    </div>
                    {destAttempt ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <LabPill
                          tone={
                            completed(destAttempt)
                              ? "success"
                              : destAttempt.status === "failed" || destAttempt.status === "unknown"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {destAttempt.status}
                        </LabPill>
                        {destAttempt.providerRef ? (
                          <span className="font-mono text-foreground">
                            Receipt: {destAttempt.providerRef}
                          </span>
                        ) : null}
                        {destAttempt.history.at(-1)?.reason ? (
                          <span>· {destAttempt.history.at(-1)?.reason}</span>
                        ) : null}
                        <span className="basis-full">
                          Last attempt: {destAttempt.history.at(-1)?.status ?? destAttempt.status} ·
                          Next action: {nextActionLabel(destAttempt)}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {lab && owner && !destAttempt && (
                      <Select
                        value={simMode || EMPTY_VALUE}
                        onValueChange={(value) => {
                          const val = (value === EMPTY_VALUE ? "" : value) as
                            | ""
                            | "fail"
                            | "unknown";
                          simulate(`Simulation for ${dest.label}: ${val || "normal"}`, (d) => {
                            d.delivery.destinationFailures ??= {};
                            if (!val) delete d.delivery.destinationFailures[dest.id];
                            else d.delivery.destinationFailures[dest.id] = val;
                          });
                        }}
                      >
                        <SelectTrigger
                          className="h-7 px-1.5 text-[11px]"
                          aria-label={`Simulate outcome for ${dest.label}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_VALUE}>Normal publish</SelectItem>
                          <SelectItem value="fail">Simulate failure</SelectItem>
                          <SelectItem value="unknown">Simulate unknown</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    {owner && destAttempt?.status === "failed" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void change("Retry failed", [destAttempt.id], (d) => {
                            if (d.delivery.destinationFailures) {
                              delete d.delivery.destinationFailures[dest.id];
                              delete d.delivery.destinationFailures[dest.provider];
                            }
                            delete d.delivery.failures[item.format];
                          });
                        }}
                      >
                        Retry {dest.label}
                      </Button>
                    )}
                    {owner && destAttempt?.status === "unknown" && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => void change("Confirm delivery", [destAttempt.id])}
                        >
                          Confirm delivery
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void change("Confirm failed", [destAttempt.id])}
                        >
                          Confirm failed
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {attempts.some((a) => a.status === "unknown") && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Outcome unknown: reconcile provider receipt before retrying to avoid duplicate posts.
            </p>
          )}
        </div>
      )}
      {(!attempts.length || preview.total > 0) && (
        <>
          <div className="flex flex-wrap gap-3">
            <label className="grid min-w-0 gap-1 text-xs">
              Schedule · {zone}
              <Input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">
              Timezone
              <Select
                value={zone}
                onValueChange={(nextZone) => {
                  const instant = localInstant(time, zone);
                  setZone(nextZone);
                  if (Number.isFinite(instant)) setTime(wallTime(instant, nextZone));
                }}
              >
                <SelectTrigger
                  className="h-9 max-w-full min-w-0"
                  aria-label="Schedule timezone"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableTimeZones(workspaceTimeZone, defaultZone, zone).map((z) => (
                    <SelectItem key={z} value={z}>
                      {z}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {isDirect(item.format) && (
              <label className="grid gap-1 text-xs">
                Batch size
                <Input
                  className="w-32"
                  type="number"
                  min={1}
                  step={1}
                  value={batch}
                  placeholder="All remaining"
                  onChange={(e) => setBatch(e.target.value)}
                />
              </label>
            )}
          </div>
          {isDirect(item.format) && (
            <p>
              {preview.targets.length} of {preview.total} remaining · {money(preview.cost)}{" "}
              estimated
            </p>
          )}
          {!validBatch && (
            <p role="alert" className="text-destructive">
              Enter a positive whole number.
            </p>
          )}
          {preview.issues.length > 0 && (
            <p className="break-words text-sm text-amber-800 dark:text-amber-300">
              {[...new Set(preview.issues)].join(" · ")}
            </p>
          )}
          {time && !timeValid && (
            <p role="alert" className="text-xs text-destructive">
              Choose a future date to schedule.
            </p>
          )}
          {timeValid && later.issues.some((issue) => !preview.issues.includes(issue)) && (
            <p role="alert">{later.issues.join(" · ")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!owner || !ready || coordinated || busy}
              onClick={() => void launch(false)}
            >
              {attempts.length
                ? "Send more"
                : item.format === "ad"
                  ? "Export paused"
                  : isDirect(item.format)
                    ? "Send now"
                    : "Launch now"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!owner || !timeValid || !validBatch || !!later.issues.length || coordinated || busy}
              onClick={() => void launch(true)}
            >
              Schedule
            </Button>
          </div>
        </>
      )}
      {attempts.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            {counts.map((status) => (
              <LabPill
                key={status}
                tone={
                  status === "failed" || status === "unknown"
                    ? "danger"
                    : status === "held"
                      ? "warning"
                      : "neutral"
                }
              >
                {attempts.filter((a) => a.status === status).length} {status}
              </LabPill>
            ))}
          </div>
          {!preview.total && attempts.some((a) => a.status === "held" || a.status === "queued") && (
            <label className="grid w-fit max-w-full gap-1 text-xs">
              New time · {zone}
              <Input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {actions.map(([action, list]) =>
              list.length ? (
                <Button
                  key={action}
                  size="sm"
                  variant="outline"
                  disabled={
                    !owner ||
                    busy ||
                    (action === "Reschedule" && !timeValid) ||
                    (isLiveMode && action === "Reschedule")
                  }
                  onClick={() =>
                    void change(
                      action,
                      list.map((a) => a.id),
                    )
                  }
                >
                  {action}
                </Button>
              ) : null,
            )}
            {isLiveMode &&
              owner &&
              attempts.some((a) => {
                const occurrence = liveOccurrences.find(
                  (entry) =>
                    entry.id === a.occurrenceId ||
                    (entry.jobs ?? []).some((job) => job.id === a.id),
                );
                return occurrence && !["HELD", "CANCELED", "COMPLETED"].includes(occurrence.status);
              }) && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    if (!liveDispatchOccurrence) return;
                    const occurrenceIds = [
                      ...new Set(
                        attempts
                          .map((a) => occurrenceIdFor(a.id))
                          .filter((id): id is string => {
                            if (!id) return false;
                            const occurrence = liveOccurrences.find((entry) => entry.id === id);
                            return Boolean(
                              occurrence &&
                                !["HELD", "CANCELED", "COMPLETED"].includes(occurrence.status),
                            );
                          }),
                      ),
                    ];
                    setBusy(true);
                    try {
                      for (const occurrenceId of occurrenceIds) {
                        const result = await liveDispatchOccurrence(occurrenceId);
                        if (!result.ok) {
                          toast.error(result.error ?? "Could not dispatch scheduled occurrence.");
                          return;
                        }
                      }
                      toast.success("Dispatch completed");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Dispatch now
                </Button>
              )}
          </div>
          <details open={attempts.some((a) => a.status === "manual" || a.status === "unknown")}>
            <summary className="cursor-pointer">Delivery history · {attempts.length}</summary>
            <Select
              value={filter || EMPTY_VALUE}
              onValueChange={(value) => setFilter(value === EMPTY_VALUE ? "" : value)}
            >
              <SelectTrigger
                className="my-2 h-9 max-w-full min-w-0"
                aria-label="Delivery status"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE}>All statuses</SelectItem>
                {counts.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="max-h-96 divide-y overflow-auto">
              {attempts
                .filter((a) => !filter || a.status === filter)
                .map((a) => (
                  <details
                    key={a.id}
                    className="py-2"
                    open={a.status === "manual" || a.status === "unknown"}
                  >
                    <summary className="cursor-pointer break-words">
                      {a.destination} · {a.status} · {a.history.at(-1)?.reason}
                    </summary>
                    <p className={quiet}>
                      v{a.version} · {date(a.due, zone)} {zone}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Last attempt: {a.history.at(-1)?.status ?? a.status} · Next action:{" "}
                      {nextActionLabel(a)}
                    </p>
                    <div className="my-1 flex flex-wrap gap-1.5">
                      <LabPill tone={approvalExpired ? "danger" : "neutral"}>
                        Internal approval · {approvalLabel}
                      </LabPill>
                      <LabPill
                        tone={
                          a.status === "failed" || a.status === "unknown"
                            ? "danger"
                            : a.providerRef || a.status === "accepted"
                              ? "success"
                              : "neutral"
                        }
                      >
                        Provider acceptance ·{" "}
                        {a.providerRef
                          ? `Accepted (${a.providerRef})`
                          : a.status === "accepted"
                            ? "Accepted · awaiting delivery"
                            : a.status === "failed"
                              ? "Failed"
                              : a.status === "unknown"
                                ? "Unknown · reconcile"
                                : "Not accepted"}
                      </LabPill>
                      <LabPill tone={completed(a) ? "success" : "neutral"}>
                        Confirmed delivery ·{" "}
                        {completed(a)
                          ? "Confirmed"
                          : a.status === "manual"
                            ? "Manual check"
                            : a.status === "failed"
                              ? "Not delivered"
                              : a.status === "unknown"
                                ? "Unknown"
                                : "Pending"}
                      </LabPill>
                    </div>
                    <p className="my-2 break-words">{a.message}</p>
                    {a.history.map((h, index) => (
                      <p className={quiet} key={index}>
                        {date(h.at, zone)} · {h.actor} · {h.status} · {h.reason}
                      </p>
                    ))}
                    {a.status === "unknown" && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={!owner}
                          onClick={() => change("Confirm delivery", [a.id])}
                        >
                          Confirm delivery
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!owner}
                          onClick={() => change("Confirm failed", [a.id])}
                        >
                          Confirm failed
                        </Button>
                      </div>
                    )}
                    {a.status === "manual" && (
                      <Button
                        size="sm"
                        disabled={!owner}
                        onClick={() => change("Mark completed", [a.id])}
                      >
                        Mark completed
                      </Button>
                    )}
                  </details>
                ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export function Launch({ campaignId, deliverableId }: Scope) {
  const {
    state: s,
    mutate,
    isLiveMode,
    schedule: storeSchedule,
    pauseCampaign,
    resumeCampaign,
    closeCampaign,
  } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const { pathname } = useLocation();
  const lab = isDemoLabMode("demo");
  const contentBase = pathname.match(/^\/agency\/clients\/([^/]+)/)
    ? `/agency/clients/${pathname.match(/^\/agency\/clients\/([^/]+)/)![1]}/content`
    : "/growth/content";
  const [phase, setPhase] = React.useState("");
  const [channel, setChannel] = React.useState("");
  const campaign = s.campaigns.find((c) => c.id === campaignId);
  const items = s.deliverables.filter(
    (i) => i.campaignId === (campaignId ?? null) && (!deliverableId || i.id === deliverableId),
  );
  const filtered = items.filter(
    (i) => (!channel || i.format === channel) && (!phase || i.phaseKey === phase),
  );
  const pending = filtered.filter(
    (i) =>
      !["published", "live"].includes(i.status) &&
      !s.delivery.attempts.some((a) => a.deliverableId === i.id),
  );
  const ready = pending.filter((i) => !batchPreview(s, i).issues.length);
  const all = s.delivery.attempts.filter((a) => a.campaignId === (campaignId ?? null));
  const paused = campaign?.emergencyPaused || campaign?.status === "paused";
  const coordinated = !!campaign?.coordinated;
  if (s.actor === "client" || s.actor === "reviewer")
    return <div className={card}>Launch access restricted</div>;
  async function runGroup() {
    if (
      !(await confirm({
        title: "Launch selected activities?",
        description: ready
          .map(
            (i) => i.title + " · " + i.channelLabel + " · " + batchPreview(s, i).total + " targets",
          )
          .join(" / "),
        confirmLabel: "Launch",
      }))
    )
      return;
    if (isLiveMode) {
      const errors: string[] = [];
      for (const item of ready) {
        const result = await awaitChange(storeSchedule(item.id));
        if (!result.ok) errors.push(`${item.title}: ${result.error ?? "Could not schedule."}`);
      }
      if (errors.length) toast.error(errors.join(" · "));
      else toast.success("Activities scheduled");
      return;
    }
    if (
      mutate("Launched " + ready.length + " activities", (d) => {
        if (d.revision !== s.revision) throw Error("Campaign changed. Review again.");
        for (const item of ready)
          enqueue(
            d,
            d.deliverables.find((i) => i.id === item.id)!,
            d.now,
            Number.MAX_SAFE_INTEGER,
          );
      })
    )
      toast.success("Activities queued");
  }
  async function control(cancel: boolean) {
    if (!campaign) return;
    const action = cancel ? "Cancel" : paused ? "Resume" : "Pause";
    const affected = all.filter(
      (a) => stoppable(a) || a.status === "held" || (cancel && a.status === "failed"),
    );
    if (
      !(await confirm({
        title: action + " campaign?",
        description:
          affected.length +
          " pending · " +
          all.filter((a) => a.status === "accepted" || completed(a)).length +
          " accepted or complete · " +
          all.filter((a) => a.status === "manual" || a.status === "unknown").length +
          " need manual review. Accepted work cannot be recalled.",
        confirmLabel: action,
        ...(cancel ? { variant: "destructive" as const } : {}),
      }))
    )
      return;
    if (isLiveMode) {
      const result = cancel
        ? await awaitChange(closeCampaign(campaign.id, "Canceled from launch"))
        : paused
          ? await awaitChange(resumeCampaign(campaign.id, true))
          : await awaitChange(pauseCampaign(campaign.id));
      if (!result.ok) {
        toast.error(result.error ?? `Could not ${action.toLowerCase()} campaign.`);
        return;
      }
      toast.success(`${action} completed`);
      return;
    }
    mutate(action + " campaign", (d) => {
      requireOwner(d);
      if (d.revision !== s.revision) throw Error("Activity changed. Review again.");
      const current = d.campaigns.find((c) => c.id === campaign.id)!;
      current.cancelled = cancel;
      current.emergencyPaused = cancel || !paused;
      current.status = current.emergencyPaused
        ? "paused"
        : affected.length
          ? "scheduled"
          : "planning";
      if (cancel) for (const r of d.schedules) if (r.campaignId === campaign.id) r.active = false;
      recover(
        d,
        affected.map((a) => a.id),
        action,
      );
    });
  }
  return (
    <div className="lab-section-stack">
      {!campaignId && items.some((i) => isDirect(i.format)) && (
        <details className={card}>
          <summary className="cursor-pointer font-semibold">Standalone audience</summary>
          <Audience />
        </details>
      )}
      <section className={card}>
        <div className={row}>
          <h2 className="font-semibold">Launch readiness</h2>
          <div className="flex flex-wrap items-center gap-2">
            {lab && <LabPill tone="info">Simulation</LabPill>}
            {campaign && (
              <Button asChild size="sm" variant="outline">
                <Link
                  to={
                    contentBase +
                    "?view=publish&source=campaign&campaign=" +
                    encodeURIComponent(campaign.id)
                  }
                >
                  Open publishing queue
                </Link>
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {campaign && (
            <Select
              value={phase || EMPTY_VALUE}
              onValueChange={(value) => setPhase(value === EMPTY_VALUE ? "" : value)}
            >
              <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Launch phase">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY_VALUE}>All phases</SelectItem>
                {campaign.phases.map((p) => (
                  <SelectItem key={p.id} value={p.key}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select
            value={channel || EMPTY_VALUE}
            onValueChange={(value) => setChannel(value === EMPTY_VALUE ? "" : value)}
          >
            <SelectTrigger className="h-9 max-w-full min-w-0" aria-label="Launch channel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY_VALUE}>All channels</SelectItem>
              {[...new Set(items.map((i) => i.format))].map((k) => (
                <SelectItem key={k} value={k}>
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={row}>
          <span>
            {ready.length} ready · {pending.length - ready.length} blocked
          </span>
          <div className="flex flex-wrap gap-2">
            {campaign && !campaign.cancelled && campaign.status !== "completed" && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={s.actor !== "owner"}
                  onClick={() => control(false)}
                >
                  {paused ? "Resume campaign" : "Pause campaign"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={s.actor !== "owner"}
                  onClick={() => control(true)}
                >
                  Cancel campaign
                </Button>
              </>
            )}
            {(pending.length > 1 || coordinated) && (
              <Button
                size="sm"
                disabled={
                  s.actor !== "owner" ||
                  !ready.length ||
                  (coordinated && (pending.length !== ready.length || !!phase || !!channel))
                }
                onClick={runGroup}
              >
                Launch ready · {ready.length}
              </Button>
            )}
          </div>
        </div>
        {coordinated && (
          <p className={quiet}>Coordinated launch · All activities must be ready together.</p>
        )}
        {campaign?.cancelled && <p>Campaign cancelled</p>}
        {!filtered.length && <p>No matching content</p>}
      </section>
      {filtered.map((item) => (
        <Activity key={item.id} item={item} coordinated={coordinated} />
      ))}
    </div>
  );
}
