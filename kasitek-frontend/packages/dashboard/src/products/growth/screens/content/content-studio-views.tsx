import { useState } from "react";
import { ArrowLeft, Check, FileText, Image, Mail, Megaphone, MessageSquare, Plus, Sparkles } from "@/shared/icons";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { cn } from "@kasitek-labs/ui/utils";

const formats = [{ name: "Social post", detail: "Posts and videos", icon: Image }, { name: "Ad creative", detail: "Creative for paid campaigns", icon: Megaphone }, { name: "Email campaign", detail: "A message to your audience", icon: Mail }, { name: "Newsletter", detail: "A recurring update", icon: Mail }, { name: "Blog draft", detail: "Long-form content", icon: FileText }];
const initial = [{ title: "Summer, slowly", type: "Email campaign", channel: "Email", status: "Needs review", date: "8 Dec · 11:00", body: "A little more time for the moments that matter. Discover our summer collection." }, { title: "Behind the blend", type: "Social post", channel: "LinkedIn", status: "Draft", date: "10 Dec · 10:00", body: "Good coffee starts with the people behind it. Meet the team and the care behind every blend." }, { title: "A little ritual for warmer days", type: "Social post", channel: "Instagram · Facebook", status: "Scheduled", date: "7 Dec · 09:00", body: "Make space for a slower morning. Our summer favourites are here." }, { title: "The Sunday pour", type: "Newsletter", channel: "Email", status: "Published", date: "29 Nov · 08:00", body: "Notes from the roastery, new arrivals, and a little inspiration for your week." }];
type Item = (typeof initial)[number];
type Props = { section: string; onPlan: () => void };
const input = "w-full rounded-md border border-border bg-background/70 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40";
const channels = ["Instagram", "Facebook", "LinkedIn", "TikTok", "X", "Threads", "Bluesky", "Email", "Website"];

export function ContentStudioViews({ section, onPlan }: Props) {
  const [items, setItems] = useState(initial);
  const [selected, setSelected] = useState<Item | null>(null);
  const [format, setFormat] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [channel, setChannel] = useState("Instagram");
  const [library, setLibrary] = useState("Media");
  const [comment, setComment] = useState("");
  const [feedback, setFeedback] = useState<string[]>(["Could we make the opening a little warmer?"]);
  const [ai, setAi] = useState(false);
  const [suggestion, setSuggestion] = useState(false);
  const [filter, setFilter] = useState("All");
  const update = (item: Item, status: string) => { const next = { ...item, status }; setItems(current => current.map(entry => entry.title === item.title ? next : entry)); setSelected(next); };
  const panel = "rounded-lg border bg-background/40";
  const back = (
    <Button
      type="button"
      variant="ghost"
      className="mb-5 flex h-auto min-h-0 items-center justify-start gap-2 border-0 bg-transparent p-0 text-xs font-normal text-muted-foreground hover:bg-transparent hover:text-foreground"
      onClick={() => { setSelected(null); setFormat(""); }}
    >
      <ArrowLeft className="size-3.5" /> Back
    </Button>
  );
  if (section === "Create") return (
    <div className="p-5 sm:p-7">
      {format ? (
        <>
          {back}
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div>
              <div className="text-xs text-muted-foreground">New {format.toLowerCase()}</div>
              <h2 className="mt-1 text-xl font-semibold">Create content</h2>
              <div className="mt-6 space-y-4">
                <label className="block text-xs font-medium">
                  Title
                  <Input className={`${input} mt-2`} value={title} onChange={e => setTitle(e.target.value)} placeholder="Give this content a title" />
                </label>
                <label className="block text-xs font-medium">
                  Channel
                  <Select value={channel} onValueChange={setChannel}>
                    <SelectTrigger className={`${input} mt-2`} aria-label="Channel">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {channels.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>
                <label className="block text-xs font-medium">
                  Content
                  <Textarea className={`${input} mt-2 min-h-40`} value={body} onChange={e => setBody(e.target.value)} placeholder="Start writing..." />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setAi(!ai)}><Sparkles className="size-4" /> Ask AI</Button>
                  <Button type="button" size="sm" disabled={!title.trim()} onClick={() => { setItems(current => [{ title, body, type: format, channel, status: "Draft", date: "Unscheduled" }, ...current]); setTitle(""); setBody(""); setFormat(""); }}>Save draft</Button>
                </div>
                {ai && (
                  <div className={`${panel} p-4`}>
                    <div className="text-sm font-medium">Draft with AI</div>
                    <p className="mt-1 text-xs text-muted-foreground">Context: Fieldwork Coffee · brand voice · {channel}</p>
                    <Textarea className={`${input} mt-3`} placeholder="What should this say?" />
                    <Button type="button" className="mt-2" size="sm" variant="outline" onClick={() => setSuggestion(true)}>Generate suggestion</Button>
                    {suggestion && (
                      <div className="mt-3 border-t pt-3 text-sm">
                        Make a little room for the moments that matter.
                        <div>
                          <Button type="button" className="mt-2" size="sm" onClick={() => { setBody("Make a little room for the moments that matter."); setSuggestion(false); setAi(false); }}>Apply</Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <aside>
              <h3 className="text-sm font-semibold">Preview</h3>
              <div className={`${panel} mt-4 overflow-hidden`}>
                <div className="border-b p-4 text-xs font-medium">Fieldwork Coffee <span className="float-right text-muted-foreground">{channel}</span></div>
                <div className="flex aspect-[4/3] items-center justify-center bg-muted/60 text-muted-foreground"><Image className="size-8" /></div>
                <div className="p-4 text-sm">
                  <strong>{title || "Your title"}</strong>
                  <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{body || "Your content will appear here."}</p>
                </div>
              </div>
            </aside>
          </div>
        </>
      ) : (
        <>
          <h2 className="text-lg font-semibold">What would you like to create?</h2>
          <p className="mt-1 text-xs text-muted-foreground">Choose a format to get started.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {formats.map(f => (
              <Button
                key={f.name}
                type="button"
                variant="ghost"
                onClick={() => setFormat(f.name)}
                className={`${panel} flex h-auto min-h-0 w-full items-start justify-start gap-3 whitespace-normal border-border p-4 text-left font-normal transition-colors hover:bg-muted/50`}
              >
                <span className="rounded-lg bg-muted p-2.5"><f.icon className="size-4" /></span>
                <span>
                  <span className="block text-sm font-medium">{f.name}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{f.detail}</span>
                </span>
              </Button>
            ))}
          </div>
          <div className="mt-8 border-t pt-5">
            <h3 className="text-sm font-semibold">Recent drafts</h3>
            {items.filter(i => i.status === "Draft").map(item => (
              <Button
                key={item.title}
                type="button"
                variant="ghost"
                className="flex h-auto min-h-0 w-full items-center justify-between gap-0 whitespace-normal rounded-none border-0 border-b border-border bg-transparent px-0 py-3 text-left text-sm font-normal hover:bg-transparent"
                onClick={() => { setFormat(item.type); setTitle(item.title); setBody(item.body); }}
              >
                {item.title}
                <span className="text-xs text-muted-foreground">{item.type} →</span>
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  );
  if (section === "Review") {
    const review = items.filter(i => ["Needs review", "Approved", "Changes requested"].includes(i.status));
    const active = selected && review.find(i => i.title === selected.title) || review[0];
    return (
      <div className="grid min-h-[520px] lg:grid-cols-[240px_minmax(0,1fr)_280px]">
        <aside className="border-b p-5 lg:border-b-0 lg:border-r">
          <h2 className="text-sm font-semibold">Review queue <span className="text-muted-foreground">{review.length}</span></h2>
          <div className="mt-4 space-y-1">
            {review.map(i => (
              <Button
                key={i.title}
                type="button"
                variant="ghost"
                onClick={() => setSelected(i)}
                className={cn(
                  "block h-auto min-h-0 w-full whitespace-normal rounded-md border-0 p-3 text-left font-normal",
                  active?.title === i.title ? "bg-muted hover:bg-muted" : "bg-transparent hover:bg-muted/50",
                )}
              >
                <span className="block text-sm font-medium">{i.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{i.type} · {i.status}</span>
              </Button>
            ))}
          </div>
        </aside>
        {active ? (
          <>
            <section className="p-6">
              <div className="text-xs text-muted-foreground">{active.type} · {active.channel}</div>
              <h2 className="mt-2 text-xl font-semibold">{active.title}</h2>
              <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded-full bg-muted px-2 py-1">{active.status}</span> Version 3
              </div>
              <div className={`${panel} mx-auto mt-8 max-w-md overflow-hidden`}>
                <div className="border-b p-4 text-xs font-medium">Fieldwork Coffee <span className="float-right text-muted-foreground">{active.channel}</span></div>
                <div className="p-6">
                  <h3 className="text-lg font-semibold">{active.title}</h3>
                  <p className="mt-4 text-sm leading-6 text-muted-foreground">{active.body}</p>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => update(active, "Approved")}><Check className="size-4" /> Approve</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => update(active, "Changes requested")}><MessageSquare className="size-4" /> Request changes</Button>
              </div>
            </section>
            <aside className="border-t p-5 lg:border-l lg:border-t-0">
              <h3 className="text-sm font-semibold">Feedback</h3>
              <div className="mt-4 space-y-4">
                {feedback.map((f, index) => (
                  <div key={index} className="text-xs">
                    <span className="font-medium">{index ? "You" : "Maya · Client"}</span>
                    <p className="mt-1 leading-5 text-muted-foreground">{f}</p>
                  </div>
                ))}
              </div>
              <Textarea value={comment} onChange={e => setComment(e.target.value)} className={`${input} mt-5 min-h-20`} placeholder="Add a comment..." />
              <Button type="button" className="mt-2" size="sm" variant="outline" disabled={!comment.trim()} onClick={() => { setFeedback([...feedback, comment]); setComment(""); }}>Add comment</Button>
            </aside>
          </>
        ) : (
          <div className="p-6 text-sm text-muted-foreground">No content to review</div>
        )}
      </div>
    );
  }
  if (section === "Publish") {
    const list = items.filter(i => ["Scheduled", "Published", "Failed"].includes(i.status) && (filter === "All" || i.status === filter));
    return (
      <div className="p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Publishing</h2>
            <p className="mt-1 text-xs text-muted-foreground">Scheduled and published content</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onPlan}>View plan</Button>
        </div>
        <div className="mt-6 flex gap-2">
          {["All", "Scheduled", "Published", "Failed"].map(f => (
            <Button
              key={f}
              type="button"
              variant="ghost"
              onClick={() => setFilter(f)}
              className={cn(
                "h-auto min-h-0 rounded-md border-0 px-3 py-1.5 text-xs font-normal hover:bg-muted/50",
                filter === f ? "bg-muted font-medium hover:bg-muted" : "bg-transparent text-muted-foreground",
              )}
            >
              {f}
            </Button>
          ))}
        </div>
        <div className="mt-3 border-t">
          {list.map(i => (
            <div key={i.title} className="flex flex-wrap items-center gap-4 border-b py-4">
              <span className="rounded-lg bg-muted p-2"><FileText className="size-4 text-muted-foreground" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{i.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{i.type} · {i.channel}</span>
              </span>
              <span className="text-xs text-muted-foreground">{i.date}</span>
              <span className="rounded-full bg-muted px-2 py-1 text-xs">{i.status}</span>
            </div>
          ))}
          {!list.length && <p className="py-8 text-sm text-muted-foreground">No {filter.toLowerCase()} content</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="p-5 sm:p-7">
      <h2 className="text-lg font-semibold">Library</h2>
      <div className="mt-5 flex gap-5 border-b">
        {["Media", "Templates", "Past content"].map(tab => (
          <Button
            key={tab}
            type="button"
            variant="ghost"
            onClick={() => setLibrary(tab)}
            className={cn(
              "h-auto min-h-0 rounded-none border-0 px-0 pb-3 pt-0 text-sm font-normal hover:bg-transparent",
              library === tab ? "border-b-2 border-primary font-medium text-foreground" : "bg-transparent text-muted-foreground",
            )}
          >
            {tab}
          </Button>
        ))}
      </div>
      {library === "Media" ? (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {["Summer collection", "Coffee in the morning", "Brand photography", "New arrivals"].map((name, i) => (
            <div className={`${panel} overflow-hidden`} key={name}>
              <div className={`flex aspect-square items-center justify-center ${["bg-stone-200/60", "bg-amber-100/50", "bg-emerald-100/40", "bg-slate-200/50"][i]}`}><Image className="size-7 text-muted-foreground/50" /></div>
              <div className="p-3 text-xs font-medium">{name}</div>
            </div>
          ))}
        </div>
      ) : library === "Templates" ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {["Weekly update", "New product", "Upcoming event"].map(name => (
            <div key={name} className={`${panel} p-4`}>
              <FileText className="size-4 text-muted-foreground" />
              <div className="mt-4 text-sm font-medium">{name}</div>
              <div className="mt-1 text-xs text-muted-foreground">Content template</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-5">
          {items.filter(i => i.status === "Published").map(i => (
            <div key={i.title} className="flex justify-between border-b py-4 text-sm">
              {i.title}
              <span className="text-xs text-muted-foreground">{i.date}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
