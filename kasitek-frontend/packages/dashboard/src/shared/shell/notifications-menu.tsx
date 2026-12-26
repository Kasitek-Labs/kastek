import { Bell, CheckCheck, CheckCircle2, CircleAlert, Info, X, XCircle } from "@/shared/icons";
import { useNavigate } from "react-router";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { cn } from "@kasitek-labs/ui/utils";

import type { WorkNotification } from "@/shared/data/work";
import { useWorkStore } from "@/shared/store/work-store";

function ToneIcon({ tone }: { tone: WorkNotification["tone"] }) {
  if (tone === "success") return <CheckCircle2 className="size-3.5 text-status-success" aria-hidden="true" />;
  if (tone === "danger") return <XCircle className="size-3.5 text-destructive" aria-hidden="true" />;
  if (tone === "warning") return <CircleAlert className="size-3.5 text-status-attention" aria-hidden="true" />;
  return <Info className="size-3.5 text-primary" aria-hidden="true" />;
}

const groupOrder: WorkNotification["group"][] = [
  "Conversations",
  "Requests",
  "Campaigns",
  "Agents",
];

type DesignPilotKit = NonNullable<ReturnType<typeof useDesignPilotKit>>;

export function NotificationsMenu() {
  const kit = useDesignPilotKit();
  if (kit) return <PilotNotificationsMenu kit={kit} />;
  return <LegacyNotificationsMenu />;
}

function PilotNotificationsMenu({ kit }: { kit: DesignPilotKit }) {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    route,
  } = useWorkStore();
  const triggerLabel =
    unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications";
  const openHref = route.product === "growth" ? route.workHref : route.overviewHref;
  const openLabel = route.product === "growth" ? "Open My work" : "Open overview";

  return (
    <kit.Popover
      placement="bottom-end"
      offset={6}
      role="dialog"
      label="Notifications"
      className="kasitek-pilot-notifications"
      trapFocus
      trigger={
        <button
          type="button"
          aria-label={triggerLabel}
          title={triggerLabel}
          className="kt-btn kt-ghost kt-icon kt-notif-trigger"
        >
          <Bell className="size-4" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span className="kt-notif-badge" aria-hidden="true">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>
      }
    >
      {({ close }) => (
        <>
          <header className="kt-notif-head">
            <div className="kt-notif-heading">
              <h2>Notifications</h2>
              <span className="kt-notif-state">
                {unreadCount > 0
                  ? `${unreadCount} unread`
                  : notifications.length
                    ? "All caught up"
                    : "No notifications"}
              </span>
            </div>
            <div className="kt-notif-actions">
              {unreadCount > 0 ? (
                <kit.Badge tone="warning">
                  {unreadCount > 99 ? "99+" : unreadCount} new
                </kit.Badge>
              ) : null}
              <kit.Button
                size="sm"
                variant="ghost"
                onClick={markAllNotificationsRead}
                disabled={unreadCount === 0}
              >
                <CheckCheck aria-hidden="true" />
                Mark all read
              </kit.Button>
              <kit.IconButton size="sm" label="Close notifications" onClick={() => close()}>
                <X aria-hidden="true" />
              </kit.IconButton>
            </div>
          </header>

          <div className="kasitek-pilot-notif-scroll">
            {notifications.length === 0 ? (
              <div className="kt-notif-empty" role="status">
                You&apos;re all caught up.
              </div>
            ) : (
              groupOrder.map((group) => {
                const items = notifications.filter(
                  (notification) => notification.group === group,
                );
                if (!items.length) return null;
                return (
                  <div key={group} className="kasitek-pilot-notif-group">
                    <p className="kasitek-pilot-notif-group-label">{group}</p>
                    <ul className="kt-notif-list kasitek-pilot-notif-list">
                      {items.map((item) => (
                        <li
                          key={item.id}
                          className="kt-notif-item"
                          data-read={item.read ? "true" : "false"}
                          data-tone={item.tone}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              markNotificationRead(item.id);
                              close();
                              navigate(item.href);
                            }}
                            className="kasitek-pilot-notif-item-button"
                          >
                            <span
                              className="kt-notif-item-icon"
                              data-tone={item.tone}
                              aria-hidden="true"
                            >
                              <ToneIcon tone={item.tone} />
                            </span>
                            <span className="kasitek-pilot-notif-item-body">
                              <span className="kasitek-pilot-notif-item-top">
                                <span className="kt-notif-item-title kasitek-pilot-notif-item-title">
                                  {item.title}
                                </span>
                                {!item.read ? (
                                  <span className="kt-notif-unread" aria-hidden="true" />
                                ) : null}
                              </span>
                              <span className="kt-notif-item-desc">{item.description}</span>
                              <span className="kt-notif-item-time">{item.time}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })
            )}
          </div>

          <footer className="kasitek-pilot-notif-footer">
            <kit.Button
              size="sm"
              variant="ghost"
              onClick={() => {
                close();
                navigate(openHref);
              }}
            >
              {openLabel}
            </kit.Button>
            <kit.Button
              size="sm"
              variant="ghost"
              onClick={() => {
                close();
                navigate(route.settingsHref);
              }}
            >
              Settings
            </kit.Button>
          </footer>
        </>
      )}
    </kit.Popover>
  );
}

function LegacyNotificationsMenu() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    route,
  } = useWorkStore();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          className="lab-icon-button"
        >
          <Bell className="size-4" />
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
              onClick={markAllNotificationsRead}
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
                        markNotificationRead(item.id);
                        navigate(item.href);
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
            onClick={() =>
              navigate(route.product === "growth" ? route.workHref : route.overviewHref)
            }
            className="text-xs font-medium text-primary hover:underline"
          >
            {route.product === "growth" ? "Open My work" : "Open overview"}
          </button>
          <button
            type="button"
            onClick={() => navigate(route.settingsHref)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Settings
          </button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
