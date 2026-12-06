import { useMemo, useState } from "react";
import { ContentStudio } from "@kasitek-labs/ui/content";
import { useAppearance } from "@/lib/appearance";
import {
  GROWTH_COMPOSER_DRAFT_STORAGE_KEY,
  createGrowthContentStudioAdapter,
} from "@/lib/content-studio-adapter";
import { ContentWorkspaceNavigation } from "@/components/social/content-workspace-navigation";
import { buildGrowthContentSlots } from "@/components/social/growth-content-slots";

export function CalendarView() {
  const { interface: interfacePreferences } = useAppearance();
  const weekStartsMonday = interfacePreferences.weekStartsMonday;
  const [refreshTick, setRefreshTick] = useState(0);

  const adapter = useMemo(
    () =>
      createGrowthContentStudioAdapter({
        title: "Calendar",
        defaultSection: "calendar",
        weekStartsMonday,
        renderSectionNav: () => <ContentWorkspaceNavigation active="calendar" />,
        onBeforeConnect: (_platform, draft) => {
          if (!draft) return;
          try {
            window.sessionStorage.setItem(
              GROWTH_COMPOSER_DRAFT_STORAGE_KEY,
              JSON.stringify(draft),
            );
          } catch {
            // Ignore storage quota errors
          }
        },
        slots: buildGrowthContentSlots({
          onMutated: () => setRefreshTick((n) => n + 1),
        }),
      }),
    [weekStartsMonday],
  );

  return (
    <div className="min-h-[100dvh] p-4 sm:p-6">
      <div className="mx-auto max-w-[1440px]">
        <ContentStudio
          key={refreshTick}
          adapter={adapter}
          headingLevel="h1"
          initialSection="calendar"
          initialView="calendar"
        />
      </div>
    </div>
  );
}
