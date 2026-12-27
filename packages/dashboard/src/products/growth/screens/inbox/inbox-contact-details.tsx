import { Copy, MessageCircle, Star } from "@/shared/icons";

import { Button } from "@kasitek-labs/ui/button";

import type { Conversation, Message } from "@/shared/data/types";
import { formatConversationTime, formatTime } from "@/shared/lib/format";
import {
  ChannelIcon,
  ConversationAvatar,
  channelLabel,
} from "./inbox-meta";

export function InboxContactDetails({
  conversation,
  messages,
  onCopy,
  onToggleStar,
}: {
  conversation: Conversation;
  messages: Message[];
  onCopy: () => void;
  onToggleStar: () => void;
}) {
  const recent = [...messages].slice(-3).reverse();

  return (
    <div className="lab-contact-details">
      <section>
        <p className="lab-contact-label">Contact</p>
        <ConversationAvatar
          name={conversation.customerName}
          tone={conversation.avatarTone}
          channel={conversation.channel}
          provider={conversation.connectionProvider}
          online={conversation.online}
          size="lg"
        />
        <p className="lab-contact-name">{conversation.customerName}</p>
        <p className="lab-contact-handle">{conversation.handle}</p>
        {conversation.tags.length ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {conversation.tags.map((tag) => (
              <span key={tag} className="lab-pill">
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      <section>
        <p className="lab-contact-label">Details</p>
        <dl className="lab-contact-list">
          <div>
            <dt>Channel</dt>
            <dd>
              <span className="inline-flex items-center gap-1.5">
                <ChannelIcon
                  channel={conversation.channel}
                  provider={conversation.connectionProvider}
                  className="size-3.5"
                />
                {channelLabel(
                  conversation.channel,
                  conversation.connectionProvider,
                )}
              </span>
            </dd>
          </div>
          <div>
            <dt>Connected account</dt>
            <dd>{conversation.connectionLabel}</dd>
          </div>
          <div>
            <dt>Assigned to</dt>
            <dd>{conversation.assignedTo ?? "Unassigned"}</dd>
          </div>
          <div>
            <dt>Last activity</dt>
            <dd>{formatConversationTime(conversation.lastMessageAt)}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd className="capitalize">{conversation.status}</dd>
          </div>
        </dl>
      </section>

      {recent.length ? (
        <section>
          <p className="lab-contact-label">Recent activity</p>
          <ol className="lab-contact-activity">
            {recent.map((message) => {
              const attachment = message.attachments?.[0];
              return (
                <li key={message.id}>
                  <MessageCircle className="mt-0.5 size-3.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span>{message.sender === "customer" ? "Message received" : "Reply"}</span>
                      <time>{formatTime(message.timestamp)}</time>
                    </div>
                    <p>
                      {message.content.trim() ||
                        attachment?.fileName ||
                        "Attachment"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      <div className="lab-contact-actions">
        <Button variant="outline" size="sm" onClick={onCopy}>
          <Copy className="size-3.5" />
          Copy handle
        </Button>
        <Button variant="outline" size="sm" onClick={onToggleStar}>
          <Star className="size-3.5" />
          {conversation.starred ? "Unstar" : "Star"}
        </Button>
      </div>
    </div>
  );
}
