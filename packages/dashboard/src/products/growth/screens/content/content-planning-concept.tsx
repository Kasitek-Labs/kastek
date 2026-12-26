import { ContentStudioViews } from "./content-studio-views";
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, FileText, Image, Mail, Plus, Sparkles } from "@/shared/icons";
import { Button } from "@kasitek-labs/ui/button";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { cn } from "@kasitek-labs/ui/utils";
import { LabPage, LabPageLayout } from "@/shared/components/lab-page";

const entries = [
  { day: "MON", date: "07", title: "A little ritual for warmer days", type: "Social post", channels: "Instagram · Facebook", time: "09:00", status: "Scheduled", icon: Image },
  { day: "TUE", date: "08", title: "Summer, slowly", type: "Email campaign", channels: "Email", time: "11:00", status: "Needs review", icon: Mail },
  { day: "THU", date: "10", title: "Behind the blend", type: "Social post", channels: "LinkedIn", time: "10:00", status: "Draft", icon: Image },
  { day: "FRI", date: "11", title: "Making time for a slower morning", type: "Blog draft", channels: "Website", time: "14:00", status: "Draft", icon: FileText },
];

export function ContentPlanningConcept() {
  const [section, setSection] = useState("Plan");
  const [view, setView] = useState<"agenda" | "week">("agenda");
  const [selected, setSelected] = useState<(typeof entries)[number] | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  return (
    <LabPageLayout>
      <LabPage
        title="Content Studio"
        actions={
          <Button onClick={() => setSection("Create")}>
            <Plus className="size-4" /> Create
          </Button>
        }
      >
        <nav className="lab-content-nav" aria-label="Content Studio">
          {["Plan", "Create", "Review", "Publish", "Library"].map((tab) => (
            <Button
              key={tab}
              type="button"
              variant="ghost"
              onClick={() => setSection(tab)}
              className={cn("h-auto justify-start border-0", section === tab && "is-active")}
              aria-current={section === tab ? "page" : undefined}
            >
              {tab}
            </Button>
          ))}
        </nav>
        {section === "Plan" ? (
          <div className="px-5 pb-8 pt-6 sm:px-7">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
              <div>
                <p className="text-xs text-muted-foreground">Your content, in one place</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Coming up</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-md border bg-background/50 p-1">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setView("agenda")}
                    className={cn(
                      "h-auto min-h-0 rounded border-0 px-3 py-1 text-xs font-normal hover:bg-muted/50",
                      view === "agenda"
                        ? "bg-muted font-medium hover:bg-muted"
                        : "bg-transparent text-muted-foreground",
                    )}
                  >
                    Agenda
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setView("week")}
                    className={cn(
                      "h-auto min-h-0 rounded border-0 px-3 py-1 text-xs font-normal hover:bg-muted/50",
                      view === "week"
                        ? "bg-muted font-medium hover:bg-muted"
                        : "bg-transparent text-muted-foreground",
                    )}
                  >
                    Week
                  </Button>
                </div>
                <Button variant="outline" size="icon" aria-label="Previous week" disabled>
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="px-1 text-xs font-medium">7–13 Dec 2026</span>
                <Button variant="outline" size="icon" aria-label="Next week" disabled>
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
            <div className="grid gap-8 pt-5 lg:grid-cols-[minmax(0,1fr)_230px]">
              <section aria-label="Content schedule">
                {view === "agenda" ? (
                  <div>
                    {entries.map((item) => (
                      <Button
                        key={item.title}
                        type="button"
                        variant="ghost"
                        onClick={() => setSelected(item)}
                        className="flex h-auto min-h-0 w-full items-center justify-start gap-4 whitespace-normal rounded-none border-0 border-b border-border bg-transparent px-0 py-4 text-left text-sm font-normal hover:bg-muted/40"
                      >
                        <div className="w-10 shrink-0 text-center">
                          <div className="text-[10px] font-medium text-muted-foreground">{item.day}</div>
                          <div className="text-lg font-semibold">{item.date}</div>
                        </div>
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/80 text-muted-foreground">
                          <item.icon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.title}</div>
                          <div className="mt-1 text-xs text-muted-foreground">{item.type} · {item.channels}</div>
                        </div>
                        <div className="hidden text-xs text-muted-foreground sm:block">{item.time}</div>
                        <span className="rounded-full bg-muted px-2 py-1 text-[10px] text-muted-foreground">{item.status}</span>
                      </Button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {entries.map((item) => (
                      <Button
                        key={item.title}
                        type="button"
                        variant="ghost"
                        onClick={() => setSelected(item)}
                        className="block h-auto min-h-32 w-full whitespace-normal rounded-lg border border-border bg-background/40 p-3 text-left font-normal hover:bg-muted/40"
                      >
                        <span className="text-xs text-muted-foreground">{item.day} {item.date}</span>
                        <div className="mt-4 text-xs font-medium">{item.title}</div>
                        <div className="mt-2 text-[11px] text-muted-foreground">{item.type} · {item.status}</div>
                      </Button>
                    ))}
                  </div>
                )}
              </section>
              <aside className="space-y-5 lg:border-l lg:pl-6">
                <div>
                  <h3 className="text-sm font-semibold">Needs attention</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setSelected(entries[1])}
                    className="mt-4 flex h-auto min-h-0 w-full items-stretch justify-start gap-3 whitespace-normal rounded-none border-0 bg-transparent p-0 text-left font-normal hover:bg-transparent"
                  >
                    <span className="mt-0.5 rounded-md bg-amber-500/10 p-2 text-amber-600">
                      <Clock3 className="size-4" />
                    </span>
                    <span>
                      <span className="block text-xs font-medium">1 item to review</span>
                      <span className="mt-1 block text-xs text-muted-foreground">Summer, slowly</span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setSelected(entries[2])}
                    className="mt-4 flex h-auto min-h-0 w-full items-stretch justify-start gap-3 whitespace-normal rounded-none border-0 bg-transparent p-0 text-left font-normal hover:bg-transparent"
                  >
                    <span className="mt-0.5 rounded-md bg-muted p-2 text-muted-foreground">
                      <FileText className="size-4" />
                    </span>
                    <span>
                      <span className="block text-xs font-medium">2 drafts to finish</span>
                      <span className="mt-1 block text-xs text-muted-foreground">Before the end of the week</span>
                    </span>
                  </Button>
                </div>
                <div className="border-t pt-5">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Sparkles className="size-4 text-primary" /> Plan with AI
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">Start with an idea and build a content plan.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => setAssistantOpen(true)}>
                    Start a plan
                  </Button>
                </div>
              </aside>
            </div>
          </div>
        ) : (
          <ContentStudioViews section={section} onPlan={() => setSection("Plan")} />
        )}
        {(selected || assistantOpen) && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={() => {
              setSelected(null);
              setAssistantOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={selected ? selected.title : "Start a plan"}
              className="w-full max-w-md rounded-xl border bg-background p-6 shadow-xl"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setSelected(null);
                  setAssistantOpen(false);
                }
              }}
            >
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <CalendarDays className="size-4" /> {selected ? `${selected.day} ${selected.date} December` : "Content Studio"}
              </div>
              <h2 className="mt-3 text-lg font-semibold">{selected ? selected.title : "Start a plan"}</h2>
              {selected ? (
                <p className="mt-2 text-sm text-muted-foreground">{selected.type} · {selected.channels} · {selected.status}</p>
              ) : (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">What would you like to plan?</p>
                  <Textarea
                    className="mt-4 min-h-24 w-full rounded-md border border-border bg-transparent p-3 text-sm"
                    placeholder="A week of content for our summer launch"
                  />
                </>
              )}
              <div className="mt-5 flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelected(null);
                    setAssistantOpen(false);
                  }}
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </LabPage>
    </LabPageLayout>
  );
}
