import {
  BellIcon,
  CheckCircle2Icon,
  CircleAlertIcon,
  InfoIcon,
  XCircleIcon,
} from "./icons.js";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu.js";
import { cn } from "../utils.js";

export type ShellNotificationTone = "success" | "danger" | "warning" | "info";

export type ShellNotification = {
  id: string;
  title: string;
  description: string;
  time: string;
  href: string;
  tone: ShellNotificationTone;
  group: string;
  read: boolean;
};

function ToneIcon({ tone }: { tone: ShellNotificationTone }) {
  if (tone === "success") return <CheckCircle2Icon className="size-3.5 text-status-success" aria-hidden="true" />;
  if (tone === "danger") return <XCircleIcon className="size-3.5 text-destructive" aria-hidden="true" />;
  if (tone === "warning") return <CircleAlertIcon className="size-3.5 text-status-attention" aria-hidden="true" />;
  return <InfoIcon className="size-3.5 text-primary" aria-hidden="true" />;
}

export function NotificationsMenu({
  notifications,
  unreadCount,
  groupOrder,
  onMarkRead,
  onMarkAllRead,
  onOpenNotification,
  onOpenMyWork,
  onOpenSettings,
}: {
  notifications: ShellNotification[];
  unreadCount: number;
  groupOrder: string[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenNotification: (notification: ShellNotification) => void;
  onOpenMyWork: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          className="lab-icon-button"
        >
          <BellIcon className="size-4" />
          {unreadCount > 0 ? <span className="lab-notification-dot" aria-hidden="true" /> : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(380px,calc(100vw-1.5rem))] overflow-hidden p-0"
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <div className="flex items-center gap-2">
            {unreadCount > 0 ? (
              <span className="rounded-full bg-status-attention-soft px-2 py-1 text-[10px] font-semibold text-status-attention">
                {unreadCount > 99 ? "99+" : unreadCount} new
              </span>
            ) : null}
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              Mark all read
            </button>
          </div>
        </div>

        <div className="max-h-[min(60vh,520px)] overflow-y-auto">
          {groupOrder.map((group) => {
            const items = notifications.filter((notification) => notification.group === group);
            if (!items.length) return null;
            return (
              <div key={group}>
                <p className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {group}
                </p>
                <div className="divide-y divide-border">
                  {items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onMarkRead(item.id);
                        onOpenNotification(item);
                      }}
                      className={cn(
                        "flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        !item.read && "bg-secondary/25",
                      )}
                    >
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary">
                        <ToneIcon tone={item.tone} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start gap-2">
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                            {item.title}
                          </span>
                          {!item.read ? (
                            <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[var(--brand)]" aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="mt-0.5 block line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {item.description}
                        </span>
                        <span className="mt-1 block text-[10px] text-muted-foreground">{item.time}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <DropdownMenuSeparator />
        <div className="flex items-center justify-between px-4 py-2.5">
          <button
            type="button"
            onClick={onOpenMyWork}
            className="text-xs font-medium text-primary hover:underline"
          >
            Open My work
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Settings
          </button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
