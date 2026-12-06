"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import {
  getWorkspaceNotificationsQueryKey,
  useReadWorkspaceNotification,
  useWorkspaceNotifications,
} from "@workspace/api-client-react";
import { Button } from "@kasitek-labs/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { useRouter } from "@/lib/navigation";
import { formatDateTime } from "@/components/engagement-ui";

export function NotificationBell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const notifications = useWorkspaceNotifications();
  const markRead = useReadWorkspaceNotification();
  const items = notifications.data ?? [];
  const unread = items.filter((item) => !item.readAt);

  async function open(notification: (typeof items)[number]) {
    if (!notification.readAt) {
      await markRead.mutateAsync(notification.id).catch(() => {});
      await queryClient.invalidateQueries({ queryKey: getWorkspaceNotificationsQueryKey() });
    }
    if (notification.entityType === "deliverable") router.push(`/work/${notification.entityId}`);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unread.length ? `Notifications, ${unread.length} unread` : "Notifications"} className="relative">
          <Bell />
          {unread.length ? (
            <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
              {unread.length > 9 ? "9+" : unread.length}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {notifications.isLoading ? (
          <div className="px-2 py-4 text-sm text-muted-foreground">Loading...</div>
        ) : items.length ? (
          items.slice(0, 8).map((notification) => (
            <DropdownMenuItem
              key={notification.id}
              className="flex flex-col items-start gap-1 py-3"
              onSelect={() => void open(notification)}
            >
              <span className={notification.readAt ? "text-sm" : "text-sm font-medium"}>{notification.title}</span>
              {notification.body ? <span className="line-clamp-2 text-xs text-muted-foreground">{notification.body}</span> : null}
              <span className="text-[10px] text-muted-foreground">{formatDateTime(notification.createdAt)}</span>
            </DropdownMenuItem>
          ))
        ) : (
          <div className="px-2 py-4 text-sm text-muted-foreground">No notifications.</div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
