import { useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { useMarketingStore } from "./marketing-store";
import { canEdit, editPatch, dayLabel } from "./editorial";
import { dayAt } from "./lab-state";
import { assessAudience, isDirect } from "./delivery-audience";
import { localInstant, zoneFor } from "./delivery-engine";
import type { MarketingDeliverable as Item } from "./marketing-types";

const step = 86400000;
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
export function EditorialCalendar({
  items,
  open,
  create,
}: {
  items: Item[];
  open: (item: Item) => void;
  create: (day: string) => void;
}) {
  const { state, actor, mutate, now, campaigns, schedules } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const today = dayAt(now);
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState("Month");
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState(today);
  const [time, setTime] = useState("09:00");
  const editable = actor === "owner" || actor === "editor";
  const start = Date.parse(mode === "Month" ? date.slice(0, 7) + "-01" : date);
  const monday = start - ((new Date(start).getUTCDay() + 6) % 7) * step;
  const days = Array.from({ length: mode === "Week" ? 7 : 42 }, (_, i) => iso(monday + i * step));
  const campaign = (item: Item) => campaigns.find((c) => c.id === item.campaignId);
  const zone = (item: Item) => zoneFor(campaign(item));
  const coords = (item: Item) => item.scheduledDate + "T" + item.scheduledTime;
  const instant = (item: Item) => localInstant(coords(item), zone(item));
  function overlap(a: Item, b: Item) {
    if (
      a.id === b.id ||
      !a.scheduledDate ||
      !b.scheduledDate ||
      a.format !== b.format ||
      (a.editorial?.account ?? "") !== (b.editorial?.account ?? "") ||
      a.scheduledTime.length !== 5 ||
      b.scheduledTime.length !== 5
    )
      return false;
    if (!isDirect(a.format) && a.channelLabel !== b.channelLabel) return false;
    if (instant(a) !== instant(b)) return false;
    if (!isDirect(a.format)) return true;
    const contacts = (i: Item) =>
      assessAudience(state, i.campaignId, a.format === "email" ? "email" : "whatsapp", undefined, i)
        .filter((r) => !r.reason)
        .map((r) => r.contact.id);
    const ids = new Set(contacts(a));
    return contacts(b).some((id) => ids.has(id));
  }
  const movable = items.filter((i) => canEdit(i) && selected.includes(i.id));
  async function move(rows: Item[], day: string, at?: string) {
    if (!editable || !rows.length) return;
    const proposed = rows.map((i) => ({
      ...i,
      scheduledDate: day,
      scheduledTime: at || i.scheduledTime || "09:00",
    }));
    const others = state.deliverables.filter((i) => !rows.some((r) => i.id === r.id));
    const collisions = proposed.filter((a) => [...others, ...proposed].some((b) => overlap(a, b)));
    if (
      !(await confirm({
        title: day ? "Move content?" : "Remove planned date?",
        description:
          rows.map((i) => i.title).join(", ") +
          " · " +
          dayLabel(day) +
          ". Changes return to draft." +
          (collisions.length
            ? " Timing conflict: " + collisions.map((i) => i.title).join(", ")
            : ""),
        confirmLabel: "Move",
      }))
    )
      return;
    if (
      mutate("Moved " + rows.length + " content items", (d) => {
        for (const row of proposed) {
          const i = d.deliverables.find((i) => i.id === row.id);
          if (!i || i.version !== row.version || !canEdit(i))
            throw Error("Content changed. Try again.");
          Object.assign(i, editPatch(i), {
            scheduledDate: day,
            scheduledDayLabel: dayLabel(day),
            scheduledTime: row.scheduledTime,
          });
        }
      })
    )
      setSelected([]);
  }
  function chip(item: Item) {
    const picked = selected.includes(item.id);
    return (
      <button
        key={item.id}
        title={item.title + " · " + zone(item)}
        draggable={editable && canEdit(item)}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
        onClick={() => open(item)}
      >
        {picked ? "✓ " : ""}
        {item.scheduledDate && item.scheduledTime} {item.title}
      </button>
    );
  }
  const sorted = items.slice().sort((a, b) => coords(a).localeCompare(coords(b)));
  const agenda = sorted.filter(
    (i) => mode === "List" || !i.scheduledDate || days.includes(i.scheduledDate),
  );
  return (
    <div className="lab-glass-card editorial-panel space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {["Month", "Week", "List"].map((m) => (
          <Button
            key={m}
            variant={m === mode ? "default" : "outline"}
            size="sm"
            onClick={() => setMode(m)}
          >
            {m}
          </Button>
        ))}
        {mode !== "List" && (
          <>
            <Button
              variant="ghost"
              aria-label="Previous period"
              onClick={() => setDate(mode === "Week" ? iso(start - 7 * step) : iso(start - step))}
            >
              ‹
            </Button>
            <Input
              type="date"
              className="w-auto"
              aria-label="Calendar date"
              value={date}
              onChange={(e) => setDate(e.target.value || today)}
            />
            <Button
              variant="ghost"
              aria-label="Next period"
              onClick={() =>
                setDate(mode === "Week" ? iso(start + 7 * step) : iso(start + 32 * step))
              }
            >
              ›
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDate(today)}>
              Today
            </Button>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Local campaign times · Standalone in SAST</p>
      {editable && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
          <strong className="text-xs">{movable.length} selected</strong>
          <Input
            type="date"
            aria-label="Move to date"
            className="w-auto"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
          <Input
            type="time"
            aria-label="Move to time"
            className="w-auto"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!movable.length || !target || !time}
            onClick={() => move(movable, target, time)}
          >
            Move selected
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!movable.length}
            onClick={() => move(movable, "")}
          >
            Clear dates
          </Button>
        </div>
      )}
      {mode !== "List" && (
        <>
          <div className="editorial-day">
            <strong className="text-xs">Unscheduled</strong>
            {items.filter((i) => !i.scheduledDate).map(chip)}
          </div>
          <div className="editorial-grid">
            {days.map((day) => (
              <div
                className={"editorial-day " + (day === today ? "ring-1 ring-primary" : "")}
                key={day}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const item = items.find((i) => i.id === e.dataTransfer.getData("text/plain"));
                  if (item && canEdit(item)) void move([item], day);
                }}
              >
                <span className="text-xs font-medium">
                  {new Date(day).toLocaleDateString("en-GB", {
                    day: "numeric",
                    weekday: "short",
                    month: "short",
                    timeZone: "UTC",
                  })}
                </span>
                {sorted.filter((i) => i.scheduledDate === day).map(chip)}
                {schedules
                  .filter(
                    (s) =>
                      s.active &&
                      s.nextAt &&
                      dayAt(s.nextAt, s.timezone || "Africa/Johannesburg") === day,
                  )
                  .map((s) => (
                    <p className="text-xs break-words" key={s.id}>
                      ↻ {s.title}
                    </p>
                  ))}
                {editable && (
                  <button aria-label={"Create on " + day} onClick={() => create(day)}>
                    +
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <h3 className="text-sm font-semibold">Agenda</h3>
      <div className="divide-y">
        {agenda.map((item) => (
          <div className="editorial-row text-sm" key={item.id}>
            {editable && canEdit(item) && (
              <input
                type="checkbox"
                className="size-4"
                checked={selected.includes(item.id)}
                aria-label={"Move " + item.title}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  )
                }
              />
            )}
            <button className="min-w-0 flex-1 text-left" onClick={() => open(item)}>
              {item.title}
              <span className="block text-xs text-muted-foreground">
                {item.channelLabel} · {dayLabel(item.scheduledDate)}{" "}
                {item.scheduledDate && item.scheduledTime} · {zone(item)}
              </span>
            </button>
            {state.deliverables.some((other) => overlap(item, other)) && (
              <strong className="text-xs text-amber-700 dark:text-amber-300">
                Timing conflict
              </strong>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
