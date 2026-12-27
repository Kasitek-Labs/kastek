import * as React from "react";
import { ChevronLeft, ChevronRight, Plus } from "@/shared/icons";
import { useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";

import { LabPage, LabPageLayout } from "@/shared/components/lab-page";
import { growthPosts, type PostStatus } from "../../data/growth-data";
import { ContentNav } from "./content-nav";

const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const statusDot: Record<PostStatus, string> = {
  DRAFT: "color-mix(in srgb, var(--kt-muted) 78%, transparent)",
  SCHEDULED: "var(--kt-info)",
  NEEDS_APPROVAL: "var(--kt-warning)",
  PUBLISHED: "var(--kt-green)",
};

const monthFormatter = new Intl.DateTimeFormat("en-ZA", {
  month: "long",
  year: "numeric",
});

function buildMonthGrid(month: Date) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<{ date: Date; inMonth: boolean }> = [];
  for (let index = 0; index < offset; index += 1) {
    cells.push({
      date: new Date(year, monthIndex, index - offset + 1),
      inMonth: false,
    });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: new Date(year, monthIndex, day), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const next = cells.length - offset - daysInMonth + 1;
    cells.push({ date: new Date(year, monthIndex + 1, next), inMonth: false });
  }
  return cells;
}

export function ContentCalendarPage() {
  const navigate = useNavigate();
  const [month, setMonth] = React.useState(() => new Date(2026, 11, 1));
  const cells = React.useMemo(() => buildMonthGrid(month), [month]);
  const postsByDay = React.useMemo(() => {
    const map = new Map<string, typeof growthPosts>();
    for (const post of growthPosts) {
      if (!post.scheduledAt) continue;
      const key = post.scheduledAt.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), post]);
    }
    return map;
  }, []);

  function shiftMonth(delta: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Calendar"
        description="Plan posts and review the publishing schedule."
        actions={
          <Button onClick={() => navigate("/growth/content?new=1")}>
            <Plus className="size-4" />
            New post
          </Button>
        }
        toolbar={
          <>
            <ContentNav />
            <div className="lab-toolbar">
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                  <ChevronLeft className="size-4" />
                </Button>
                <Button variant="outline" size="icon" aria-label="Next month" onClick={() => shiftMonth(1)}>
                  <ChevronRight className="size-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMonth(new Date(2026, 11, 1))}>
                  Today
                </Button>
              </div>
              <h2 className="text-sm font-semibold">{monthFormatter.format(month)}</h2>
              <div className="ml-auto flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
                {(
                  [
                    ["Draft", "DRAFT"],
                    ["Scheduled", "SCHEDULED"],
                    ["Needs review", "NEEDS_APPROVAL"],
                    ["Published", "PUBLISHED"],
                  ] as const
                ).map(([label, status]) => (
                  <span key={status} className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full"
                      style={{ background: statusDot[status] }}
                    />
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </>
        }
      >
        <div className="lab-section lab-calendar-scroll">
          <div className="lab-calendar-grid">
            {weekDays.map((day) => (
              <div key={day} className="lab-calendar-weekday">
                {day}
              </div>
            ))}
            {cells.map(({ date, inMonth }) => {
              const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
              const posts = postsByDay.get(key) ?? [];
              const isToday = key === "2026-12-07";
              return (
                <div
                  key={key}
                  className={`lab-calendar-day${inMonth ? "" : " is-outside"}${isToday ? " is-today" : ""}`}
                >
                  <span className="lab-calendar-date">{date.getDate()}</span>
                  <div className="space-y-1">
                    {posts.slice(0, 2).map((post) => (
                      <Button
                        key={post.id}
                        type="button"
                        variant="ghost"
                        className="lab-calendar-chip h-auto min-h-0 justify-start border-0 font-normal whitespace-normal"
                        onClick={() => navigate(`/growth/content?edit=${post.id}`)}
                      >
                        <span
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ background: statusDot[post.status] }}
                        />
                        <span className="truncate">{post.content}</span>
                      </Button>
                    ))}
                    {posts.length > 2 ? (
                      <span className="pl-1 text-[10px] text-muted-foreground">
                        +{posts.length - 2} more
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
