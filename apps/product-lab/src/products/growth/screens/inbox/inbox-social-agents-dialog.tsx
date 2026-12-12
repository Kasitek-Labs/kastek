import * as React from "react";
import { Link } from "react-router";
import { Sparkles } from "@/shared/icons";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { Textarea } from "@kasitek-labs/ui/textarea";

type SocialProvider = "instagram" | "facebook";
type AgentScope = "messages" | "comments" | "both";

type Account = {
  id: string;
  provider: SocialProvider;
  label: string;
  name: string;
};

type SocialAgent = {
  id: string;
  name: string;
  provider: SocialProvider;
  account: string;
  scope: AgentScope;
  state: "active" | "needs_attention";
};

const accounts: Account[] = [
  {
    id: "ig_studio",
    provider: "instagram",
    label: "@kasi.studio",
    name: "KasiTek Studio",
  },
  {
    id: "ig_workshops",
    provider: "instagram",
    label: "@kasi.workshops",
    name: "Kasi Workshops",
  },
  {
    id: "fb_studio",
    provider: "facebook",
    label: "KasiTek Studio Page",
    name: "KasiTek Studio",
  },
];

const initialAgents: SocialAgent[] = [
  {
    id: "social_agent_studio",
    name: "Studio concierge",
    provider: "instagram",
    account: "@kasi.studio",
    scope: "both",
    state: "active",
  },
  {
    id: "social_agent_workshops",
    name: "Workshop helper",
    provider: "facebook",
    account: "KasiTek Studio Page",
    scope: "comments",
    state: "active",
  },
  {
    id: "social_agent_orders",
    name: "Orders assistant",
    provider: "instagram",
    account: "@kasi.workshops",
    scope: "messages",
    state: "needs_attention",
  },
];

const scopeLabels: Record<AgentScope, string> = {
  messages: "Messages",
  comments: "Comments",
  both: "Messages and comments",
};

const providerLabels: Record<SocialProvider, string> = {
  instagram: "Instagram",
  facebook: "Facebook Page",
};

export function InboxSocialAgentsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { confirm } = useConfirmationDialog();
  const [agents, setAgents] = React.useState(initialAgents);
  const [accountId, setAccountId] = React.useState(accounts[0]?.id ?? "");
  const [name, setName] = React.useState("");
  const [instructions, setInstructions] = React.useState("");
  const [scope, setScope] = React.useState<AgentScope>("both");

  const account = accounts.find((item) => item.id === accountId) ?? accounts[0];

  function createAgent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || !name.trim() || !instructions.trim()) return;
    const agent: SocialAgent = {
      id: `social_agent_${Date.now()}`,
      name: name.trim(),
      provider: account.provider,
      account: account.label,
      scope,
      state: "active",
    };
    setAgents((current) => [agent, ...current]);
    setName("");
    setInstructions("");
    toast.success(`${agent.name} connected.`);
  }

  async function unlinkAgent(agent: SocialAgent) {
    const confirmed = await confirm({
      title: `Unlink ${agent.name}?`,
      description:
        "The agent stops replying to this account. Its agent and history are kept.",
      confirmLabel: "Unlink",
      variant: "destructive",
    });
    if (!confirmed) return;
    setAgents((current) => current.filter((item) => item.id !== agent.id));
    toast.success(`${agent.name} unlinked.`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Connect agent</DialogTitle>
          <DialogDescription className="sr-only">
            Delegate messages and comments on a social account to an agent.
          </DialogDescription>
        </DialogHeader>

        {agents.length ? (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Social agents</h3>
            <ul className="divide-y rounded-lg border">
              {agents.map((agent) => (
                <li
                  key={agent.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{agent.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {providerLabels[agent.provider]} · {agent.account} ·{" "}
                      {scopeLabels[agent.scope]}
                      {agent.state === "needs_attention"
                        ? " · Needs attention"
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/agents">Open in Agents</Link>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void unlinkAgent(agent)}
                    >
                      Unlink
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <form onSubmit={createAgent} className="space-y-3 border-t pt-4">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-md bg-[var(--brand-soft)] text-[var(--brand)]">
              <Sparkles className="size-3.5" />
            </span>
            <h3 className="text-sm font-semibold">New social agent</h3>
          </div>

          <label className="block space-y-1 text-sm">
            <span>Account</span>
            <select
              className="lab-native-select w-full"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {providerLabels[item.provider]} · {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-sm">
            <span>Agent name</span>
            <Input
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              placeholder="Studio concierge"
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span>Instructions</span>
            <Textarea
              value={instructions}
              rows={3}
              maxLength={4000}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="Help customers with orders, delivery and opening hours."
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span>Handles</span>
            <select
              className="lab-native-select w-full"
              value={scope}
              onChange={(event) => setScope(event.target.value as AgentScope)}
            >
              <option value="both">Messages and comments</option>
              <option value="comments">Comments only</option>
              <option value="messages">Messages only</option>
            </select>
          </label>

          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {account ? account.label : "Select an account"}
            </p>
            <Button
              type="submit"
              size="sm"
              disabled={!name.trim() || !instructions.trim()}
            >
              Create agent
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
