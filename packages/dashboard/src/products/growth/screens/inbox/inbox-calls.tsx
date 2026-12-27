import * as React from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock3,
  FileText,
  Mic,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  Play,
  Plus,
  Search,
  Sparkles,
  UserRound,
} from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";

import { LabPill } from "@/shared/components/lab-page";
import { BrandIcon } from "@/shared/components/brand-icon";
import { isDemoLabMode } from "@/shared/lab-mode";

type CallStatus = "completed" | "missed" | "voicemail" | "ringing" | "live";
type CallOutcome =
  | "resolved"
  | "callback"
  | "sale"
  | "wrong_number"
  | "abandoned";
type Speaker = "caller" | "agent" | "ai";

type TranscriptTurn = { speaker: Speaker; text: string; at: string };

type CallRecord = {
  id: string;
  caller: string;
  initials: string;
  tone: string;
  channel: "whatsapp" | "phone";
  direction: "inbound" | "outbound";
  handledBy: "human" | "ai";
  status: CallStatus;
  time: string;
  duration: string;
  outcome?: CallOutcome;
  summary: string;
  transcript: TranscriptTurn[];
  tags: string[];
  owner?: string;
};

const OUTCOME_META: Record<
  CallOutcome,
  { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }
> = {
  resolved: { label: "Resolved", tone: "success" },
  callback: { label: "Callback", tone: "warning" },
  sale: { label: "Sale", tone: "info" },
  wrong_number: { label: "Wrong number", tone: "neutral" },
  abandoned: { label: "Abandoned", tone: "danger" },
};

const seedCalls: CallRecord[] = [
  {
    id: "call_1",
    caller: "Sipho Dlamini",
    initials: "SD",
    tone: "#dfe8f4",
    channel: "whatsapp",
    direction: "inbound",
    handledBy: "ai",
    status: "completed",
    time: "Today · 10:52",
    duration: "4:12",
    outcome: "resolved",
    summary:
      "Asked whether the washed Ethiopian was in stock. Agent confirmed 14 bags, quoted R180/bag and held one for Friday collection.",
    transcript: [
      { speaker: "caller", text: "Hi, do you have the washed Ethiopian in stock?", at: "00:04" },
      { speaker: "ai", text: "Let me check today's inventory for you.", at: "00:09" },
      { speaker: "ai", text: "Yes — 14 bags left at R180 each. Would you like me to hold one?", at: "00:18" },
      { speaker: "caller", text: "Please, for Friday.", at: "00:31" },
      { speaker: "ai", text: "Done. It's under your name for Friday. Anything else?", at: "00:38" },
    ],
    tags: ["Inventory", "Reservation"],
  },
  {
    id: "call_2",
    caller: "Thandi Mokoena",
    initials: "TM",
    tone: "#dfe8df",
    channel: "whatsapp",
    direction: "inbound",
    handledBy: "human",
    status: "completed",
    time: "Today · 09:41",
    duration: "2:38",
    outcome: "callback",
    owner: "Maya Dlamini",
    summary:
      "Needs the wholesale price list before Friday. Maya promised a callback once the new tier pricing is signed off.",
    transcript: [
      { speaker: "caller", text: "I need the wholesale list for our café group.", at: "00:06" },
      { speaker: "agent", text: "The new tiers land Thursday. I'll call you before Friday with the sheet.", at: "00:22" },
      { speaker: "caller", text: "Perfect, thanks.", at: "00:35" },
    ],
    tags: ["Wholesale", "Follow-up"],
  },
  {
    id: "call_3",
    caller: "Michael Chen",
    initials: "MC",
    tone: "#e5e0f0",
    channel: "whatsapp",
    direction: "inbound",
    handledBy: "human",
    status: "missed",
    time: "Today · 09:12",
    duration: "—",
    outcome: "callback",
    summary: "Missed inbound call. Caller requested a callback for the afternoon.",
    transcript: [],
    tags: ["Missed", "Callback requested"],
  },
  {
    id: "call_4",
    caller: "Refilwe Dube",
    initials: "RD",
    tone: "#f2dfe1",
    channel: "whatsapp",
    direction: "outbound",
    handledBy: "human",
    status: "completed",
    time: "Yesterday · 16:20",
    duration: "6:05",
    outcome: "sale",
    owner: "Sbu Ndlovu",
    summary:
      "Called back about the festive gift tins. Ordered 40 units for the studio team, invoice sent.",
    transcript: [
      { speaker: "agent", text: "Hi Refilwe — following up on the gift tins you asked about.", at: "00:05" },
      { speaker: "caller", text: "Yes, we'll take forty for the team.", at: "01:10" },
      { speaker: "agent", text: "Great. I'll send the invoice today.", at: "01:20" },
    ],
    tags: ["Outbound", "Order"],
  },
  {
    id: "call_5",
    caller: "Lebo Mahlangu",
    initials: "LM",
    tone: "#ede3d2",
    channel: "whatsapp",
    direction: "inbound",
    handledBy: "ai",
    status: "completed",
    time: "Yesterday · 14:03",
    duration: "1:47",
    outcome: "resolved",
    summary: "Asked about delivery times to Soweto. Agent quoted 2–3 working days and shared the tracking link.",
    transcript: [
      { speaker: "caller", text: "How long does delivery to Soweto take?", at: "00:03" },
      { speaker: "ai", text: "Two to three working days. I've sent the tracking link on WhatsApp.", at: "00:14" },
    ],
    tags: ["Delivery"],
  },
  {
    id: "call_6",
    caller: "Aisha Patel",
    initials: "AP",
    tone: "#dcebe5",
    channel: "whatsapp",
    direction: "inbound",
    handledBy: "human",
    status: "voicemail",
    time: "Yesterday · 11:26",
    duration: "0:34",
    outcome: "callback",
    summary: "Left a voicemail about a venue partnership. No transcript generated for voicemail.",
    transcript: [],
    tags: ["Voicemail", "Partnership"],
  },
];

type CallFilter = "all" | "missed" | "callbacks" | "ai";

const filters: { id: CallFilter; label: string }[] = [
  { id: "all", label: "All calls" },
  { id: "missed", label: "Missed" },
  { id: "callbacks", label: "Callbacks" },
  { id: "ai", label: "AI-handled" },
];

function matchesFilter(call: CallRecord, filter: CallFilter) {
  if (filter === "missed") return call.status === "missed" || call.status === "voicemail";
  if (filter === "callbacks") return call.outcome === "callback";
  if (filter === "ai") return call.handledBy === "ai";
  return true;
}

function CallAvatar({ call, size = 34 }: { call: CallRecord; size?: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-full font-semibold"
      style={{
        width: size,
        height: size,
        background: call.tone,
        color: "#111317",
        fontSize: size <= 28 ? 9.5 : 11,
      }}
      aria-hidden="true"
    >
      {call.initials}
      <span className="absolute -bottom-0.5 -right-0.5 grid size-4 place-items-center rounded-full border border-border bg-background">
        <BrandIcon brand="whatsapp" className="size-2.5" />
      </span>
    </span>
  );
}

function Waveform({ playing }: { playing: boolean }) {
  const bars = [12, 22, 9, 28, 16, 32, 14, 24, 10, 30, 18, 26, 11, 20, 15, 27, 13, 23];
  return (
    <div className="flex h-10 flex-1 items-center gap-1" aria-hidden="true">
      {bars.map((h, i) => (
        <span
          key={i}
          className={`w-1 rounded-full ${playing ? "bg-primary/70" : "bg-muted-foreground/35"}`}
          style={{ height: `${playing ? h * 0.9 + ((i * 7) % 12) : h}px` }}
        />
      ))}
    </div>
  );
}

export function InboxCallsView({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const labMode = isDemoLabMode("demo");
  const [calls, setCalls] = React.useState<CallRecord[]>(seedCalls);
  const [filter, setFilter] = React.useState<CallFilter>("all");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [phase, setPhase] = React.useState<"idle" | "ringing" | "live" | "ended">("idle");
  const [seconds, setSeconds] = React.useState(0);
  const [muted, setMuted] = React.useState(false);
  const [notes, setNotes] = React.useState("");
  const [recording, setRecording] = React.useState(false);
  const [outcome, setOutcome] = React.useState<CallOutcome>("resolved");
  const [lastCallId, setLastCallId] = React.useState<string | null>(null);

  const selected = calls.find((call) => call.id === selectedId) ?? calls[0];

  React.useEffect(() => {
    onCountChange?.(calls.length);
  }, [calls.length, onCountChange]);

  React.useEffect(() => {
    if (phase !== "live") return;
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const visible = calls.filter((call) => {
    if (!matchesFilter(call, filter)) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${call.caller} ${call.tags.join(" ")}`.toLowerCase().includes(needle);
  });

  const missedCount = calls.filter((c) => c.status === "missed" || c.status === "voicemail").length;
  const callbackCount = calls.filter((c) => c.outcome === "callback").length;
  const aiCount = calls.filter((c) => c.handledBy === "ai").length;

  function startIncoming() {
    setPhase("ringing");
    setMuted(false);
    setNotes("");
  }

  function acceptCall() {
    setPhase("live");
  }

  function endCall() {
    const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    const record: CallRecord = {
      id: `call_${Date.now()}`,
      caller: "Nomsa Khumalo",
      initials: "NK",
      tone: "#e5e0f0",
      channel: "whatsapp",
      direction: "inbound",
      handledBy: "human",
      status: "completed",
      time: "Just now",
      duration,
      outcome,
      summary: notes.trim() || "Call handled from the inbox. No notes were added.",
      transcript: [
        { speaker: "caller", text: "Hi — I'm calling about my order.", at: "00:03" },
        { speaker: "agent", text: "Happy to help. Let me pull it up.", at: "00:09" },
      ],
      tags: ["Inbound"],
      owner: "You",
    };
    setCalls((current) => [record, ...current]);
    setSelectedId(record.id);
    setLastCallId(record.id);
    setPhase("ended");
    toast.success(`Call saved · ${duration}`);
  }

  return (
    <div className={selectedId ? "lab-inbox-body has-thread" : "lab-inbox-body"}>
      <div className="lab-section lab-inbox-list" data-mode="chat">
        <div className="lab-inbox-list-main">
          <div className="lab-inbox-list-head">
            <div className="lab-inbox-list-title-row">
              <p>Calls</p>
              <span>{visible.length}</span>
            </div>
            <div className="lab-inbox-search">
              <Search className="size-4 shrink-0" />
              <Input
                className="h-auto min-h-0 rounded-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search calls…"
                aria-label="Search calls"
              />
            </div>
            <div className="lab-inbox-filters" role="tablist" aria-label="Call filters">
              {filters.map((item) => {
                const count =
                  item.id === "missed"
                    ? missedCount
                    : item.id === "callbacks"
                      ? callbackCount
                      : item.id === "ai"
                        ? aiCount
                        : calls.length;
                return (
                  <Button
                    key={item.id}
                    type="button"
                    role="tab"
                    variant="ghost"
                    aria-selected={filter === item.id}
                    className={`lab-inbox-filter h-auto min-h-0 justify-start rounded-none font-normal hover:bg-transparent${filter === item.id ? " is-active" : ""}`}
                    onClick={() => setFilter(item.id)}
                  >
                    {item.label} <span className="lab-inbox-count">{count}</span>
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="lab-inbox-scroll">
            {visible.map((call) => {
              const active = call.id === selected?.id;
              return (
                <Button
                  key={call.id}
                  type="button"
                  variant="ghost"
                  onClick={() => setSelectedId(call.id)}
                  className={`lab-conversation h-auto w-full justify-start whitespace-normal rounded-none bg-transparent p-0 text-left font-normal hover:bg-transparent${active ? " is-active" : ""}`}
                  aria-current={active ? "true" : undefined}
                >
                  <CallAvatar call={call} />
                  <span className="lab-conversation-main">
                    <span className="lab-conversation-top">
                      <span className="lab-conversation-name">{call.caller}</span>
                      <span className="lab-conversation-time">{call.time.split("·")[1]?.trim()}</span>
                    </span>
                    <span className="lab-conversation-preview">
                      <span className="lab-conversation-snippet">
                        {call.status === "missed"
                          ? "Missed call"
                          : call.status === "voicemail"
                            ? "Voicemail"
                            : `${call.direction === "outbound" ? "Outbound" : "Inbound"} · ${call.duration}`}
                        {call.handledBy === "ai" ? " · AI" : ""}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    {call.outcome ? (
                      <LabPill tone={OUTCOME_META[call.outcome].tone}>
                        {OUTCOME_META[call.outcome].label}
                      </LabPill>
                    ) : null}
                    {call.status === "missed" ? (
                      <PhoneMissed className="size-3.5 text-[var(--kt-warning)]" />
                    ) : call.direction === "outbound" ? (
                      <ArrowUpRight className="size-3.5 text-muted-foreground" />
                    ) : (
                      <ArrowDownLeft className="size-3.5 text-muted-foreground" />
                    )}
                  </span>
                </Button>
              );
            })}
            {visible.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                No calls match this filter.
              </p>
            ) : null}
          </div>

          {labMode ? (
            <div className="border-t p-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={startIncoming}
                disabled={phase === "ringing" || phase === "live"}
              >
                <PhoneIncoming className="size-4" />
                Simulate inbound call
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="lab-section lab-inbox-thread">
        {selected ? (
          <>
            <div className="lab-thread-head">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="lab-icon-button lab-thread-back"
                aria-label="Back to calls"
                onClick={() => setSelectedId(null)}
              >
                <ArrowLeft className="size-4" />
              </Button>
              <CallAvatar call={selected} size={38} />
              <div className="lab-thread-identity">
                <div className="lab-thread-name-row">
                  <h2 className="lab-thread-name">{selected.caller}</h2>
                  <span className="lab-thread-channel">
                    <BrandIcon brand="whatsapp" className="size-3" />
                    WhatsApp call
                  </span>
                  {selected.handledBy === "ai" ? (
                    <span className="lab-thread-status">
                      <Sparkles className="size-3" /> Handled by agent
                    </span>
                  ) : null}
                </div>
                <p className="lab-thread-sub">
                  {selected.direction === "inbound" ? "Inbound" : "Outbound"} · {selected.time} ·{" "}
                  {selected.duration}
                  {selected.owner ? ` · ${selected.owner}` : ""}
                </p>
              </div>
              <div className="lab-thread-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast.success(`Calling ${selected.caller}…`)}
                >
                  <Phone className="size-4" />
                  Call back
                </Button>
              </div>
            </div>

            <div className="lab-thread-body lab-section-stack">
              <div className="flex flex-wrap items-center gap-2">
                {selected.outcome ? (
                  <LabPill tone={OUTCOME_META[selected.outcome].tone}>
                    {OUTCOME_META[selected.outcome].label}
                  </LabPill>
                ) : null}
                {selected.tags.map((tag) => (
                  <LabPill key={tag}>{tag}</LabPill>
                ))}
                {selected.status === "missed" ? (
                  <LabPill tone="warning">Callback requested</LabPill>
                ) : null}
              </div>

              <div className="lab-glass-card">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Mic className="size-4 text-muted-foreground" />
                    Recording
                  </div>
                  <span className="text-xs text-muted-foreground">{selected.duration}</span>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <Button
                    type="button"
                    size="icon"
                    onClick={() => setRecording((value) => !value)}
                    className="size-9 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                    aria-label={recording ? "Pause recording" : "Play recording"}
                  >
                    {recording ? <Pause className="size-4" /> : <Play className="size-4" />}
                  </Button>
                  <Waveform playing={recording} />
                </div>
              </div>

              <div className="lab-glass-card">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <FileText className="size-4 text-muted-foreground" />
                  Summary
                </div>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{selected.summary}</p>
              </div>

              {selected.transcript.length ? (
                <div className="lab-glass-card">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <UserRound className="size-4 text-muted-foreground" />
                    Transcript
                  </div>
                  <ol className="mt-3 space-y-3">
                    {selected.transcript.map((turn, index) => (
                      <li key={index} className="flex gap-3 text-sm">
                        <span className="w-14 shrink-0 pt-0.5 font-mono text-[10px] text-muted-foreground">
                          {turn.at}
                        </span>
                        <span className="min-w-0">
                          <span className="font-medium">
                            {turn.speaker === "caller"
                              ? selected.caller
                              : turn.speaker === "ai"
                                ? "AI agent"
                                : (selected.owner ?? "Agent")}
                          </span>
                          <span className="text-muted-foreground"> — {turn.text}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast.success("Follow-up task created.")}
                >
                  <Plus className="size-4" />
                  Create follow-up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast.success("Call marked resolved.")}
                >
                  <Check className="size-4" />
                  Mark resolved
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {phase === "ringing" ? (
        <div className="lab-glass-card lab-inbox-call-banner">
          <div className="flex items-center gap-3">
            <CallAvatar
              call={{ ...seedCalls[0], caller: "Nomsa Khumalo", initials: "NK", tone: "#e5e0f0" }}
              size={40}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Nomsa Khumalo</p>
              <p className="text-xs text-muted-foreground">Incoming WhatsApp call…</p>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Button className="flex-1" onClick={acceptCall}>
              <Phone className="size-4" />
              Accept
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                setPhase("idle");
                toast.info("Call declined.");
              }}
            >
              Decline
            </Button>
          </div>
        </div>
      ) : null}

      {phase === "live" ? (
        <div className="lab-glass-card lab-inbox-call-banner">
          <div className="flex items-center gap-3">
            <CallAvatar
              call={{ ...seedCalls[0], caller: "Nomsa Khumalo", initials: "NK", tone: "#e5e0f0" }}
              size={40}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Nomsa Khumalo</p>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full bg-[var(--kt-green)]" />
                Live · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="size-3.5" />
            Agent listening · live transcript on
          </div>
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Call notes…"
            className="mt-3 min-h-16 w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring"
          />
          <div className="mt-3 flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => setMuted((value) => !value)}
            >
              <Mic className="size-4" />
              {muted ? "Unmute" : "Mute"}
            </Button>
            <Button variant="destructive" size="sm" className="flex-1" onClick={endCall}>
              End call
            </Button>
          </div>
        </div>
      ) : null}

      {phase === "ended" ? (
        <div className="lab-glass-card lab-inbox-call-banner">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 className="size-4 text-muted-foreground" />
            Call ended · saved to thread
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Set the outcome before it disappears.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(Object.keys(OUTCOME_META) as CallOutcome[]).map((key) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                onClick={() => {
                  setOutcome(key);
                  if (lastCallId) {
                    setCalls((current) =>
                      current.map((call) =>
                        call.id === lastCallId ? { ...call, outcome: key } : call,
                      ),
                    );
                  }
                }}
                className={`h-auto min-h-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-transparent ${
                  outcome === key ? "border-primary bg-primary/10 text-primary hover:bg-primary/10" : "text-muted-foreground"
                }`}
              >
                {OUTCOME_META[key].label}
              </Button>
            ))}
          </div>
          <Button className="mt-3 w-full" size="sm" onClick={() => setPhase("idle")}>
            Done
          </Button>
        </div>
      ) : null}
    </div>
  );
}
