import * as React from "react";
import { Bot, Play, Plus, SendHorizontal } from "@/shared/icons";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { Textarea } from "@kasitek-labs/ui/textarea";

import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatStrip,
} from "@/shared/components/lab-page";
import {
  growthAgentFeatures,
  type GrowthAgentFeature,
} from "../../data/growth-data";

type AgentMessage = {
  id: string;
  role: "user" | "agent";
  content: string;
};

const replies = [
  "I checked the workspace. Three conversations need a reply, and the workshop follow-up is still sending.",
  "The spring renewal campaign delivered to 1,196 of 1,231 sent messages. The remaining failures are mostly blocked numbers.",
  "I found two posts waiting for review. Both are ready to schedule once approved.",
];

export function AgentsPage() {
  const [agents, setAgents] = React.useState<GrowthAgentFeature[]>(growthAgentFeatures);
  const [selected, setSelected] = React.useState<GrowthAgentFeature | null>(null);
  const [messages, setMessages] = React.useState<AgentMessage[]>([]);
  const [draft, setDraft] = React.useState("");
  const [running, setRunning] = React.useState(false);
  const timer = React.useRef<number | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const totalRuns = agents.reduce((total, agent) => total + agent.runs, 0);
  const ready = agents.filter((agent) => agent.status === "Ready").length;

  function openAgent(agent: GrowthAgentFeature) {
    setSelected(agent);
    setDraft("");
    setMessages([
      {
        id: "welcome",
        role: "agent",
        content: `Hi, I'm the ${agent.name}. What should I look into?`,
      },
    ]);
  }

  React.useEffect(() => {
    const agentId = searchParams.get("agent");
    if (!agentId) return;
    const agent = agents.find((item) => item.id === agentId);
    if (agent) openAgent(agent);
    setSearchParams({}, { replace: true });
  }, [agents, searchParams, setSearchParams]);

  function runAgent() {
    const content = draft.trim();
    if (!content || !selected) return;
    const userMessage: AgentMessage = {
      id: `user_${Date.now()}`,
      role: "user",
      content,
    };
    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setRunning(true);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setMessages((current) => [
        ...current,
        {
          id: `agent_${Date.now()}`,
          role: "agent",
          content: replies[Math.floor(Math.random() * replies.length)],
        },
      ]);
      setRunning(false);
    }, 900);
  }

  function toggleAgent(agent: GrowthAgentFeature) {
    const next = agent.status === "Paused" ? "Ready" : "Paused";
    setAgents((current) =>
      current.map((item) => (item.id === agent.id ? { ...item, status: next } : item)),
    );
    setSelected((current) => (current ? { ...current, status: next } : current));
    toast.success(next === "Paused" ? "Agent paused." : "Agent resumed.");
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Agents"
        description="AI agents that research, draft and summarise work in this workspace."
        actions={
          <Button onClick={() => toast.info("Agent creation is next.")}>
            <Plus className="size-4" />
            New agent
          </Button>
        }
        summary={
          <LabStatStrip
          items={[
            { label: "Available agents", value: agents.length, hint: `${ready} ready` },
            { label: "Completed runs", value: totalRuns.toLocaleString("en-US"), hint: "All time" },
            { label: "Success rate", value: "98.4%", hint: "Last 30 days" },
            { label: "Average run time", value: "12s", hint: "Last 30 days" },
          ]}
        />
        }
      >

        <div className="lab-card-grid">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className="lab-card text-left"
              onClick={() => openAgent(agent)}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="grid size-10 place-items-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                  <Bot className="size-5" />
                </span>
                <LabPill
                  tone={
                    agent.status === "Ready"
                      ? "success"
                      : agent.status === "Beta"
                        ? "info"
                        : "warning"
                  }
                >
                  {agent.status}
                </LabPill>
              </div>
              <p className="mt-4 text-sm font-semibold">{agent.name}</p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                {agent.description}
              </p>
              <div className="mt-4 flex items-center justify-between border-t border-[var(--lab-line)] pt-3 text-[11px] text-muted-foreground">
                <span>{agent.runs} runs</span>
                <span>{agent.lastRun}</span>
              </div>
            </button>
          ))}
        </div>
      </LabPage>

      <LabDetailSheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.name ?? "Agent"}
        description={selected?.description}
        footer={
          selected ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                onClick={() => toggleAgent(selected)}
              >
                {selected.status === "Paused" ? "Resume agent" : "Pause agent"}
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {selected.capabilities.map((capability) => (
                <span key={capability} className="lab-pill">
                  {capability}
                </span>
              ))}
            </div>

            <div className="flex min-h-[280px] flex-col gap-3 rounded-xl border bg-secondary/20 p-3">
              <div className="flex-1 space-y-3 overflow-y-auto">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-5 ${
                        message.role === "user"
                          ? "bg-[var(--brand)] text-white"
                          : "border bg-[var(--surface)] text-foreground"
                      }`}
                    >
                      {message.content}
                    </div>
                  </div>
                ))}
                {running ? (
                  <p className="text-[11px] text-muted-foreground">Agent is thinking…</p>
                ) : null}
              </div>
              <div className="flex items-end gap-2">
                <Textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      runAgent();
                    }
                  }}
                  placeholder="Ask this agent…"
                  aria-label="Agent message"
                  rows={1}
                  className="min-h-[38px] flex-1 resize-none"
                />
                <Button
                  size="icon"
                  aria-label="Run agent"
                  disabled={!draft.trim() || running}
                  onClick={runAgent}
                >
                  <SendHorizontal className="size-4" />
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
