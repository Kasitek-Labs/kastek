import { useSearchParams } from "react-router";

import { InboxScreen } from "@kasitek-labs/ui/screens/inbox";

import { useDemoStore } from "@/shared/store/demo-store";
import { InboxCallsView } from "./inbox-calls";
import { InboxCommentsDialog } from "./inbox-comments-dialog";
import { InboxContactDetails } from "./inbox-contact-details";
import { InboxManageChannelsDialog } from "./inbox-manage-channels-dialog";

/**
 * Lab Inbox adapter: demo-store conversations/messages into the shared
 * @kasitek-labs/ui InboxScreen (same component production Growth will
 * render through its realtime adapter). Lab-only surfaces (comments,
 * calls, contact details, channel management) plug in through slots;
 * reply simulation stays in the shared screen behind `simulateReply`.
 */
export function InboxPage() {
  const { orgConversations, state, dispatch } = useDemoStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("conversation");

  return (
    <InboxScreen
      conversations={orgConversations}
      messages={state.messages}
      dispatch={dispatch}
      selectedId={selectedId}
      onSelectedIdChange={(id) => setSearchParams(id ? { conversation: id } : {})}
      slots={{
        callsView: ({ onCountChange }) => <InboxCallsView onCountChange={onCountChange} />,
        commentsDialog: ({ open, onOpenChange }) => (
          <InboxCommentsDialog open={open} onOpenChange={onOpenChange} />
        ),
        manageChannelsDialog: ({ open, onOpenChange, conversations }) => (
          <InboxManageChannelsDialog
            open={open}
            onOpenChange={onOpenChange}
            conversations={conversations}
          />
        ),
        contactDetails: ({ conversation, messages, onCopy, onToggleStar }) => (
          <InboxContactDetails
            conversation={conversation}
            messages={messages}
            onCopy={onCopy}
            onToggleStar={onToggleStar}
          />
        ),
      }}
    />
  );
}
