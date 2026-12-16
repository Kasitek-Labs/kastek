import * as React from "react";
import { LabPill } from "@/shared/components/lab-page";
import { automationActionLabel, previewJourney, type AutomationRule } from "./automation";
import { wallTime } from "./delivery-engine";
import { useMarketingStore } from "./marketing-store";

function formatEntryTime(at: number, zone: string) {
  return wallTime(at, zone).replace("T", " ");
}

export function JourneyPreview({
  rule,
  zone,
}: {
  rule: AutomationRule;
  zone: string;
}) {
  const { state } = useMarketingStore();
  const previews = [
    { hours: 24, preview: previewJourney(state, rule, 24) },
    { hours: 48, preview: previewJourney(state, rule, 48) },
  ];
  const branches = previews[0].preview.branches;
  return (
    <div className="space-y-3 text-xs">
      <div className="grid gap-3 sm:grid-cols-2">
        {previews.map(({ hours, preview }) => {
          const checkpoint24 = preview.checkpoints.find((point) => point.hours === 24);
          const checkpoint48 = preview.checkpoints.find((point) => point.hours === 48);
          const checkpoint = hours === 24 ? checkpoint24 : checkpoint48;
          return (
            <div key={hours} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {hours}h wait preview
                </span>
                <LabPill tone="info">{automationActionLabel(rule.action)}</LabPill>
              </div>
              <p className="mt-1 text-muted-foreground">
                Rechecks conditions after {hours}h before applying the action.
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div className="rounded-md bg-muted/40 p-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Enters</div>
                  <div className="text-sm font-semibold text-foreground">
                    {checkpoint?.enters ?? 0}
                  </div>
                </div>
                <div className="rounded-md bg-muted/40 p-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Exits</div>
                  <div className="text-sm font-semibold text-foreground">
                    {checkpoint?.exits ?? 0}
                  </div>
                </div>
                <div className="rounded-md bg-muted/40 p-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Skipped</div>
                  <div className="text-sm font-semibold text-foreground">
                    {checkpoint?.skipped ?? 0}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border p-3">
        <div className="font-semibold text-foreground">Branches</div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {branches.map((branch) => (
            <div key={branch.id} className="rounded-md bg-muted/30 p-2">
              <div className="font-medium text-foreground">{branch.label}</div>
              <p className="mt-0.5 text-muted-foreground">{branch.explanation}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-foreground">Affected records</span>
          <span className="text-muted-foreground">
            {previews[0].preview.entries.length} matching event
            {previews[0].preview.entries.length === 1 ? "" : "s"}
          </span>
        </div>
        {previews[0].preview.entries.length ? (
          <div className="mt-2 divide-y">
            {previews[0].preview.entries.slice(0, 12).map((entry) => (
              <div key={entry.outcomeId} className="space-y-1 py-2 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{entry.contactName}</span>
                  <LabPill
                    tone={
                      entry.result.startsWith("Skipped")
                        ? "warning"
                        : entry.result === "Exited"
                          ? "danger"
                          : "info"
                    }
                  >
                    {entry.result}
                  </LabPill>
                </div>
                <div className="text-muted-foreground">
                  Event {formatEntryTime(entry.enteredAt, zone)} · {zone}
                </div>
                <ol className="list-decimal space-y-0.5 pl-4 text-muted-foreground">
                  {entry.steps.map((step, index) => (
                    <li key={index}>{step}</li>
                  ))}
                </ol>
              </div>
            ))}
            {previews[0].preview.entries.length > 12 ? (
              <p className="pt-2 text-muted-foreground">
                +{previews[0].preview.entries.length - 12} more matching records
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-muted-foreground">
            No matching events yet. Record a {rule.trigger} outcome in Simulation to preview the
            journey.
          </p>
        )}
      </div>
    </div>
  );
}
