import * as React from "react";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  ChatMessageContent,
  ConversationComposer,
  ConversationLayout,
  MessageBubble,
  type ConversationSuggestion,
} from "@kasitek-labs/ui/chat";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { LabPill } from "@/shared/components/lab-page";
import { useDemoStore } from "@/shared/store/demo-store";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { useWorkStore } from "@/shared/store/work-store";
import {
  ArrowRight,
  Bot,
  Copy,
  FileText,
  Send,
  Sparkles,
} from "@/shared/icons";

import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import {
  answerAssistantQuestion,
  assistantContextLabel,
  assistantSuggestedPrompts,
  type AssistantAnswer,
} from "./assistant-engine";
import { agentDetailPath, agentNewPath } from "./routes";
import { pendingApprovals } from "./selectors";

type AssistantOpenState = {
  open: boolean;
  campaignId?: string;
  prompt?: string;
};

type AssistantContextValue = AssistantOpenState & {
  openAssistant: (options?: { campaignId?: string; prompt?: string }) => void;
  closeAssistant: () => void;
};

const AssistantContext = React.createContext<AssistantContextValue | null>(null);

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const store = useAgentsStore();
  const [state, setState] = React.useState<AssistantOpenState>({ open: false });
  const scopeKeyRef = React.useRef(store.scope.key);

  React.useEffect(() => {
    if (scopeKeyRef.current === store.scope.key) return;
    scopeKeyRef.current = store.scope.key;
    setState({ open: false });
  }, [store.scope.key]);

  const value = React.useMemo<AssistantContextValue>(
    () => ({
      ...state,
      openAssistant: (options) =>
        setState({
          open: true,
          campaignId: options?.campaignId,
          prompt: options?.prompt,
        }),
      closeAssistant: () => setState({ open: false }),
    }),
    [state],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant() {
  const value = React.useContext(AssistantContext);
  if (!value) throw new Error("useAssistant must be used inside AssistantProvider");
  return value;
}

function AssistantPanel() {
  const assistant = useAssistant();
  const store = useAgentsStore();
  const marketing = useMarketingStore();
  const work = useWorkStore();
  const demo = useDemoStore();
  const controller = useAgentController();
  const { pathname } = useLocation();
  const { confirm } = useConfirmationDialog();
  const [question, setQuestion] = React.useState("");
  const [askedQuestion, setAskedQuestion] = React.useState(assistant.prompt ?? "");
  const [answer, setAnswer] = React.useState<AssistantAnswer | null>(null);
  const [draft, setDraft] = React.useState("");
  const [handoffAgentId, setHandoffAgentId] = React.useState("");
  const [handoffResult, setHandoffResult] = React.useState<{ agentId: string; runId: string; name: string } | null>(null);

  const pathCampaignId = pathname.match(/\/campaigns\/([^/]+)/)?.[1];
  const campaignId = assistant.campaignId ?? (pathCampaignId ? decodeURIComponent(pathCampaignId) : undefined);
  const campaign = campaignId
    ? marketing.campaigns.find((item) => item.id === campaignId)
    : undefined;
  const activeAgents = store.agents.filter((agent) => agent.status === "active");
  const canCreateAgent = store.scope.canCreate && !store.scope.isReviewer;

  const computeAnswer = React.useCallback(
    (inputQuestion: string): AssistantAnswer => {
      return answerAssistantQuestion({
        question: inputQuestion,
        pathname,
        isAgency: store.scope.product === "agency",
        scopeLabel: store.scope.label,
        campaigns: marketing.campaigns,
        deliverables: marketing.deliverables,
        gates: marketing.state.gates,
        delivery: { attempts: marketing.state.delivery.attempts },
        conversations: demo.state.conversations.map((conversation) => ({
          id: conversation.id,
          customerName: conversation.customerName,
          channel: conversation.channel,
          unreadCount: conversation.unreadCount,
          lastMessageAt: conversation.lastMessageAt,
        })),
        taskTitles: work.tasks
          .filter((task) => !task.done)
          .slice(0, 8)
          .map((task) => task.title),
        agentRuns: store.runs,
        pendingApprovals: pendingApprovals(store.runs, store.agents, store.scope).map((item) => ({
          runId: item.run.id,
          title: item.run.title,
          actionLabel: item.action.label,
          agentName: item.agent?.name ?? item.run.agentName,
        })),
        campaignId,
        now: store.now,
        timezone: store.scope.timezone,
      });
    },
    [
      campaignId,
      demo.state.conversations,
      marketing.campaigns,
      marketing.deliverables,
      marketing.state.delivery.attempts,
      marketing.state.gates,
      pathname,
      store,
      work.tasks,
    ],
  );

  function ask(input?: string) {
    const value = (input ?? question).trim();
    if (!value) {
      toast.error("Ask a question or request a draft first.");
      return;
    }
    setAskedQuestion(value);
    setQuestion("");
    const next = computeAnswer(value);
    setAnswer(next);
    setDraft(next.draft ?? "");
    setHandoffResult(null);
  }

  const promptKey = assistant.prompt ?? "";
  React.useEffect(() => {
    if (!assistant.open) return;
    if (promptKey) {
      setAskedQuestion(promptKey);
      setQuestion("");
      const next = computeAnswer(promptKey);
      setAnswer(next);
      setDraft(next.draft ?? "");
    }
    // Only react to opening or a new contextual prompt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistant.open, promptKey]);

  async function copyDraft() {
    if (!draft.trim()) return;
    try {
      await navigator.clipboard.writeText(draft);
      toast.success("Draft copied.");
    } catch {
      toast.error("Clipboard unavailable. Select and copy the draft manually.");
    }
  }

  function createTaskFromProposal() {
    const text =
      draft.trim() ||
      askedQuestion.trim() ||
      question.trim() ||
      answer?.answer.slice(0, 120) ||
      "Assistant follow-up";
    const title = text.split("\n")[0].slice(0, 120) || "Assistant follow-up";
    work.addTask({
      title,
      dueKey: "today",
      priority: "normal",
      linkedTo: campaign?.name ?? store.scope.label,
      href: campaignId && store.scope.product === "growth" ? `/growth/campaigns/${campaignId}` : undefined,
      assignee: store.scope.accountName,
      assigneeType: "human",
      requester: store.scope.accountName,
      createdBy: "you",
    });
    toast.success("Task created from the proposal.");
  }

  async function handoff() {
    const agent = activeAgents.find((item) => item.id === handoffAgentId);
    if (!agent) {
      toast.error("Choose an active agent to hand off to.");
      return;
    }
    const instruction = draft.trim()
      ? `Continue from this edited draft for ${store.scope.label}:\n\n${draft.trim()}`
      : askedQuestion.trim() ||
        question.trim() ||
        "Review what needs attention and prepare the next steps.";
    const confirmed = await confirm({
      title: `Hand off to ${agent.name}?`,
      description: `Creates one explicit agent run in ${store.scope.label} using your ${draft.trim() ? "edited draft" : "request"}. The agent's permissions and approvals still apply.`,
      confirmLabel: "Hand off",
    });
    if (!confirmed) return;
    const result = controller.requestRun(agent.id, {
      instruction,
      trigger: "assignment",
      sourceRef: campaign
        ? { kind: "campaign", id: campaign.id, label: campaign.name }
        : { kind: "manual", label: "Assistant handoff" },
      context: {
        campaignId: campaign?.id,
        workspaceName: store.scope.label,
      },
    });
    if (!result.ok || !result.run) {
      toast.error(result.error ?? "Could not hand off the request.");
      return;
    }
    setHandoffResult({ agentId: agent.id, runId: result.run.id, name: agent.name });
    toast.success(`Handed off to ${agent.name}.`);
  }

  const contextLabel = assistantContextLabel({
    pathname,
    scopeLabel: store.scope.label,
    campaignName: campaign?.name,
  });
  const prompts = assistantSuggestedPrompts({
    pathname,
    hasCampaign: Boolean(campaign),
    isAgency: store.scope.product === "agency",
  });
  const suggestions: ConversationSuggestion[] = prompts.map((prompt) => ({
    id: prompt.label,
    label: prompt.label,
  }));
  const promptByLabel = new Map(prompts.map((prompt) => [prompt.label, prompt.question]));

  return (
    <Sheet open={assistant.open} onOpenChange={(open) => (open ? undefined : assistant.closeAssistant())}>
      <SheetContent
        side="right"
        className="flex w-[min(460px,96vw)] flex-col gap-0 overflow-y-auto p-0"
      >
        <div className="shrink-0 border-b px-5 py-4">
          <SheetHeader className="p-0">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-[var(--kt-accent)]" />
              Assistant
            </SheetTitle>
            <SheetDescription>
              Use the current page without losing edits. Proposals stay editable and nothing is sent
              or published.
            </SheetDescription>
          </SheetHeader>
        </div>
        <div className="agent-assistant-panel">
          <ConversationLayout
            embedded
            scrollAnchor={false}
            active={Boolean(answer)}
            className="agent-assistant-conversation"
            label="Assistant conversation"
            heading="Ask about this page"
            description={contextLabel}
            icon={<Sparkles className="size-5" />}
            suggestions={suggestions}
            onSuggestionSelect={(suggestion) => {
              const prompt = suggestion.id ? promptByLabel.get(suggestion.id) : undefined;
              if (prompt) ask(prompt);
            }}
            header={
              answer ? (
                <div className="space-y-2.5 px-5 pt-4">
                  <p className="agent-assistant-context">
                    <strong className="text-foreground">Context:</strong> {contextLabel}
                  </p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggestions">
                    {prompts.map((prompt) => (
                      <button
                        key={prompt.label}
                        type="button"
                        className="rounded-full border border-[var(--lab-line)] px-2.5 py-1 text-[11px] text-muted-foreground hover:border-[var(--kt-accent)] hover:text-foreground"
                        onClick={() => ask(prompt.question)}
                      >
                        {prompt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : undefined
            }
            composer={
              <ConversationComposer
                variant="minimal"
                value={question}
                onChange={setQuestion}
                onSend={(text) => ask(text)}
                label="Assistant request"
                placeholder="e.g. Why is this campaign blocked? Draft two captions. What needs attention?"
              />
            }
          >
            {answer ? (
              <>
                {askedQuestion ? (
                  <MessageBubble role="user" author="You">
                    <ChatMessageContent content={askedQuestion} format="plain" />
                  </MessageBubble>
                ) : null}
                <MessageBubble
                  role="assistant"
                  badge={<LabPill tone="info">Assistant</LabPill>}
                >
                  <div className="space-y-2">
                    <ChatMessageContent content={answer.answer} format="plain" />
                    {answer.sources.length ? (
                      <div className="agent-assistant-sources">
                        <strong className="block text-foreground">Sources</strong>
                        <ul className="agent-mini-list">
                          {answer.sources.map((source) => (
                            <li key={`${source.label}_${source.detail}`}>
                              {source.href ? (
                                <Link to={source.href} className="font-medium text-primary hover:underline">
                                  {source.label}
                                </Link>
                              ) : (
                                <span className="font-medium text-foreground">{source.label}</span>
                              )}
                              <span> · {source.detail}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {answer.affected.length ? (
                      <div className="agent-assistant-sources">
                        <strong className="block text-foreground">Affected records</strong>
                        <ul className="agent-mini-list">
                          {answer.affected.map((item) => (
                            <li key={`${item.label}_${item.detail}`}>
                              {item.href ? (
                                <Link to={item.href} className="font-medium text-primary hover:underline">
                                  {item.label}
                                </Link>
                              ) : (
                                <span className="font-medium text-foreground">{item.label}</span>
                              )}
                              <span> · {item.detail}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </MessageBubble>
              </>
            ) : null}
          </ConversationLayout>

          {answer ? (
            <section className="space-y-3 border-t px-5 pb-5 pt-4" aria-label="Assistant proposal and handoff">
              {draft ? (
                <div className="space-y-2">
                  <label className="agent-field">
                    Editable draft / proposal
                    <Textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      className="min-h-32"
                      aria-label="Editable assistant draft"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => void copyDraft()}>
                      <Copy className="size-3.5" />
                      Copy draft
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => createTaskFromProposal()}>
                      <FileText className="size-3.5" />
                      Create task
                    </Button>
                    <span className="text-[11px] text-muted-foreground">
                      Edits stay here until you copy, create a task or hand off.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => createTaskFromProposal()}>
                    <FileText className="size-3.5" />
                    Create task
                  </Button>
                </div>
              )}

              <div className={draft ? "space-y-2 border-t pt-3" : "space-y-2"}>
                <strong className="flex items-center gap-1.5 text-sm text-foreground">
                  <Bot className="size-3.5" />
                  Hand off to a named agent
                </strong>
                {activeAgents.length ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Handoff agent"
                      className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2.5 text-xs"
                      value={handoffAgentId}
                      onChange={(event) => setHandoffAgentId(event.target.value)}
                    >
                      <option value="">Choose an active agent…</option>
                      {activeAgents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name} · {agent.role}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="outline" onClick={() => void handoff()}>
                      Hand off
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No active agents in this workspace.{" "}
                    {canCreateAgent ? (
                      <Link to={agentNewPath(store.scope)} className="font-medium text-primary hover:underline">
                        Create an agent
                      </Link>
                    ) : null}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Handoff requires confirmation. The agent gets exactly this request or edited draft
                  in {store.scope.label}.
                </p>
                {handoffResult ? (
                  <Link
                    to={`${agentDetailPath(store.scope, handoffResult.agentId)}?tab=activity&run=${encodeURIComponent(handoffResult.runId)}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Send className="size-3.5" />
                    Open {handoffResult.name} run →
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AssistantTopbarButton() {
  const assistant = useAssistant();
  const store = useAgentsStore();
  if (store.scope.actor === "client" || store.scope.isReviewer) return null;
  return (
    <button
      type="button"
      className="lab-icon-button"
      onClick={() => assistant.openAssistant()}
      aria-label="Ask AI"
      title="Ask AI"
    >
      <Sparkles className="size-4 text-[var(--kt-accent)]" />
    </button>
  );
}

export function ContextualAssistant() {
  const assistant = useAssistant();
  const store = useAgentsStore();
  if (store.scope.actor === "client" || store.scope.isReviewer) return null;
  return assistant.open ? <AssistantPanel key={store.scope.key} /> : null;
}
