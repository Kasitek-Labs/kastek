import * as React from "react";

import {
  seedNotifications,
  seedTasks,
  seedWorkItems,
  type WorkNotification,
  type WorkTask,
} from "@/shared/data/work";

type WorkStoreValue = {
  tasks: WorkTask[];
  notifications: WorkNotification[];
  workItems: typeof seedWorkItems;
  unreadCount: number;
  addTask: (input: {
    title: string;
    dueKey: WorkTask["dueKey"];
    priority: WorkTask["priority"];
    linkedTo?: string;
    href?: string;
  }) => void;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
};

const WorkContext = React.createContext<WorkStoreValue | null>(null);

const dueLabels: Record<WorkTask["dueKey"], string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  week: "This week",
  later: "Later",
};

export function WorkStoreProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = React.useState<WorkTask[]>(seedTasks);
  const [notifications, setNotifications] =
    React.useState<WorkNotification[]>(seedNotifications);

  const value = React.useMemo<WorkStoreValue>(
    () => ({
      tasks,
      notifications,
      workItems: seedWorkItems,
      unreadCount: notifications.filter((notification) => !notification.read).length,
      addTask: ({ title, dueKey, priority, linkedTo, href }) => {
        const created: WorkTask = {
          id: `task_${Date.now()}`,
          title,
          due: dueLabels[dueKey],
          dueKey,
          priority,
          linkedTo,
          href,
          done: false,
          createdBy: "you",
        };
        setTasks((current) => [created, ...current]);
      },
      toggleTask: (id) => {
        setTasks((current) =>
          current.map((task) =>
            task.id === id ? { ...task, done: !task.done } : task,
          ),
        );
      },
      deleteTask: (id) => {
        setTasks((current) => current.filter((task) => task.id !== id));
      },
      markNotificationRead: (id) => {
        setNotifications((current) =>
          current.map((notification) =>
            notification.id === id
              ? { ...notification, read: true }
              : notification,
          ),
        );
      },
      markAllNotificationsRead: () => {
        setNotifications((current) =>
          current.map((notification) => ({ ...notification, read: true })),
        );
      },
    }),
    [tasks, notifications],
  );

  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

export function useWorkStore() {
  const value = React.useContext(WorkContext);
  if (!value) {
    throw new Error("useWorkStore must be used inside WorkStoreProvider");
  }
  return value;
}
