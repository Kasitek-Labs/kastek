import { Bell, CheckCheck, CheckCircle2, CircleAlert, Info, X, XCircle } from "@/shared/icons";
import { useNavigate } from "react-router";

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";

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
  if (!kit) return null;
  return <PilotNotificationsMenu kit={kit} />;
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
