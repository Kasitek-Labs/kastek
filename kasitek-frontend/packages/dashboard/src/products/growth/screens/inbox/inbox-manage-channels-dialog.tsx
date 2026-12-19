import { ArrowUpRight } from "@/shared/icons";
import { useNavigate } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";

import type { Conversation, ConversationChannel } from "@/shared/data/types";
import { ChannelIcon, channelMeta } from "./inbox-meta";

const channelOrder: ConversationChannel[] = [
  "whatsapp",
  "email",
  "instagram",
  "facebook",
  "sms",
];

export function InboxManageChannelsDialog({
  open,
  onOpenChange,
  conversations,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversations: Conversation[];
}) {
  const navigate = useNavigate();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Channels</DialogTitle>
          <DialogDescription className="sr-only">
            Inbox channels and connected accounts.
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y rounded-lg border">
          {channelOrder.map((channel) => {
            const items = conversations.filter(
              (conversation) => conversation.channel === channel,
            );
            const connections = [
              ...new Set(items.map((conversation) => conversation.connectionLabel)),
            ];
            const connected = channel !== "sms";
            return (
              <div key={channel} className="flex items-start gap-3 p-4">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-secondary">
                  <ChannelIcon channel={channel} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">
                      {channelMeta[channel].label}
                    </p>
                    <span
                      className="lab-pill"
                      data-tone={connected ? "success" : undefined}
                    >
                      {connected ? "Connected" : "Coming soon"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {connected
                      ? connections.length
                        ? connections.join(" · ")
                        : "No accounts connected"
                      : "Text-message conversations"}
                  </p>
                  {connected ? (
                    <p className="mt-1 text-[10px] tabular-nums text-muted-foreground">
                      {items.length}{" "}
                      {items.length === 1 ? "conversation" : "conversations"}
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              navigate("/growth/connections");
            }}
          >
            Manage connections
            <ArrowUpRight className="size-4" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
