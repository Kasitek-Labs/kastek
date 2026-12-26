import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogFooter,
  DialogDescription,
} from "@kasitek-labs/ui/dialog";
import { Field, fieldStyle } from "./campaign-brief";
import { useMarketingStore } from "./marketing-store";
import { zoneFor, localInstant, wallTime, processDue } from "./delivery-engine";
import { availableTimeZones, resolveTimeZone } from "../lib/timezone";
import type {
  MarketingCampaign,
  RecurringScheduleItem,
  RecurringScheduleKind,
} from "./marketing-types";

const EMPTY_SELECT_VALUE = "__empty__";

const kinds: Record<RecurringScheduleKind, string> = {
  creative_refresh: "Creative refresh",
  recurring_send: "Recurring send",
  pacing_check: "Pacing check",
  audience_sync: "Audience sync",
};

export function Recurrence({ campaign }: { campaign: MarketingCampaign }) {
  const { confirm } = useConfirmationDialog();
  const { now, schedules, deliverables, actor, mutate, toggleScheduleActive, workspaceTimeZone } =
    useMarketingStore();
  const items = deliverables.filter((d) => d.campaignId === campaign.id);
  const list = schedules.filter((s) => s.campaignId === campaign.id);
  const [draft, setDraft] = React.useState<RecurringScheduleItem>();
  const [time, setTime] = React.useState("");
  const [onlyNext, setOnlyNext] = React.useState(false);
  const [error, setError] = React.useState("");
  const zone = resolveTimeZone(draft?.timezone || zoneFor(campaign), workspaceTimeZone);
  function open(s?: RecurringScheduleItem, one = false) {
    const row = s ?? {
      id: crypto.randomUUID(),
      title: "",
      kind: "creative_refresh",
      campaignId: campaign.id,
      owner: campaign.plan?.owner ?? "You",
      active: true,
      channel: "",
      cadence: "",
      nextRunLabel: "",
    };
    setDraft({
      ...row,
      everyDays: row.everyDays ?? 7,
      timezone: row.timezone || zoneFor(campaign),
    });
    setError("");
    setOnlyNext(one);
    setTime(wallTime(row.nextAt ?? now + 86400000, row.timezone || zoneFor(campaign)));
  }
  function save() {
    if (!draft) return;
    const nextAt = localInstant(time, zone);
    if (!draft.title.trim() || !draft.owner.trim()) return setError("Enter title and owner.");
    if (!Number.isFinite(nextAt) || nextAt <= now) return setError("Choose a valid future time.");
    if (draft.endDate && draft.endDate < time.slice(0, 10))
      return setError("End date precedes next run.");
    if (
      !draft.everyDays ||
      !Number.isInteger(draft.everyDays) ||
      draft.everyDays < 1 ||
      draft.everyDays > 365
    )
      return setError("Choose an interval of 1–365 days.");
    if (draft.kind === "recurring_send" && !items.some((i) => i.id === draft.deliverableId))
      return setError("Select campaign content.");
    if (onlyNext && draft.anchorAt && nextAt >= draft.anchorAt + draft.everyDays * 86400000)
      return setError("Choose a time before the following occurrence.");
    const updated = {
      ...draft,
      nextAt,
      anchorAt: onlyNext ? (draft.anchorAt ?? draft.nextAt) : nextAt,
      cadence: "Every " + draft.everyDays + " days",
      nextRunLabel: time.replace("T", " "),
      channel:
        draft.kind === "recurring_send"
          ? (items.find((i) => i.id === draft.deliverableId)?.channelLabel ?? "")
          : kinds[draft.kind],
    };
    if (
      mutate("Saved schedule · " + updated.title, (s) => {
        if (s.actor !== "owner") throw Error("Owner access required.");
        const row = s.schedules.find((r) => r.id === updated.id);
        if (row) Object.assign(row, updated);
        else s.schedules.push(updated);
      })
    )
      setDraft(undefined);
  }
  async function runNow(schedule: RecurringScheduleItem) {
    if (
      !(await confirm({
        title: "Run now?",
        description: schedule.title + " · This replaces the next occurrence.",
        confirmLabel: "Run now",
      }))
    )
      return;
    mutate("Run now · " + schedule.title, (s) => {
      if (s.actor !== "owner") throw Error("Owner access required.");
      const row = s.schedules.find((r) => r.id === schedule.id);
      if (!row?.active || row.nextAt !== schedule.nextAt || !row.everyDays)
        throw Error("Review the updated schedule.");
      row.nextAt = s.now;
      processDue(s);
    });
  }
  return (
    <section className="lab-section divide-y">
      <div className="flex flex-wrap items-center justify-between gap-2 p-4">
        <h2 className="text-sm font-semibold">Recurring schedules</h2>
        {actor === "owner" && (
          <Button variant="outline" size="sm" onClick={() => open()}>
            New schedule
          </Button>
        )}
      </div>
      {list.map((s) => (
        <div key={s.id} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong>{s.title}</strong>
              <p className="text-xs text-muted-foreground">
                {s.active ? "Active" : "Paused"} · {s.cadence} · {s.nextRunLabel} {s.timezone} ·{" "}
                {s.owner}
              </p>
            </div>
            {actor === "owner" && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => open(s)}>
                  Edit series
                </Button>
                {s.nextAt && (
                  <Button size="sm" variant="outline" onClick={() => open(s, true)}>
                    Edit next
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!s.everyDays && !s.active}
                  onClick={() => toggleScheduleActive(s.id)}
                >
                  {s.active ? "Pause" : "Resume"}
                </Button>
                <Button
                  size="sm"
                  disabled={
                    !s.active ||
                    !s.everyDays ||
                    campaign.emergencyPaused ||
                    campaign.cancelled ||
                    campaign.status === "paused"
                  }
                  onClick={() => runNow(s)}
                >
                  Run now
                </Button>
              </div>
            )}
          </div>
          {s.history?.length ? (
            <details>
              <summary>History ({s.history.length})</summary>
              {s.history.map((h, index) => (
                <p key={index}>
                  {wallTime(h.at, s.timezone || zone).replace("T", " ")} · {h.note}
                </p>
              ))}
            </details>
          ) : null}
        </div>
      ))}
      {draft && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) setDraft(undefined);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{onlyNext ? "Edit next occurrence" : "Recurring schedule"}</DialogTitle>
              <DialogDescription>{campaign.name}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              {!onlyNext && (
                <>
                  <Field title="Title">
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    />
                  </Field>
                  <Field title="Type">
                    <Select
                      value={draft.kind}
                      onValueChange={(value) =>
                        setDraft({ ...draft, kind: value as RecurringScheduleKind })
                      }
                    >
                      <SelectTrigger aria-label="Type" className={fieldStyle}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(kinds).map(([key, name]) => (
                          <SelectItem key={key} value={key}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  {draft.kind === "recurring_send" && (
                    <Field title="Content">
                      <Select
                        value={draft.deliverableId || EMPTY_SELECT_VALUE}
                        onValueChange={(value) =>
                          setDraft({
                            ...draft,
                            deliverableId: value === EMPTY_SELECT_VALUE ? "" : value,
                          })
                        }
                      >
                        <SelectTrigger aria-label="Content" className={fieldStyle}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={EMPTY_SELECT_VALUE}>Select content</SelectItem>
                          {items.map((i) => (
                            <SelectItem key={i.id} value={i.id}>
                              {i.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  <Field title="Owner">
                    <Input
                      value={draft.owner}
                      onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
                    />
                  </Field>
                  <Field title="Every (days)">
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={draft.everyDays || ""}
                      onChange={(e) => setDraft({ ...draft, everyDays: e.target.valueAsNumber })}
                    />
                  </Field>
                  <Field title="Timezone">
                    <Select
                      value={zone}
                      onValueChange={(nextZone) => {
                        const instant = localInstant(time, zone);
                        setDraft({ ...draft, timezone: nextZone });
                        if (Number.isFinite(instant)) setTime(wallTime(instant, nextZone));
                      }}
                    >
                      <SelectTrigger aria-label="Timezone" className={fieldStyle}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {availableTimeZones(workspaceTimeZone, zone).map((z) => (
                          <SelectItem key={z} value={z}>
                            {z}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field title="End date">
                    <Input
                      type="date"
                      value={draft.endDate ?? ""}
                      onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                    />
                  </Field>
                </>
              )}
              <Field title={"Next run · " + zone}>
                <Input
                  type="datetime-local"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </Field>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDraft(undefined)}>
                Cancel
              </Button>
              <Button onClick={save}>Save schedule</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
