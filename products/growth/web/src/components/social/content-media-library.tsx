import { useMemo, useState } from "react";
import { ContentStudio } from "@kasitek-labs/ui/content";
import { useAppearance } from "@/lib/appearance";
import {
  GROWTH_COMPOSER_DRAFT_STORAGE_KEY,
  createGrowthContentStudioAdapter,
} from "@/lib/content-studio-adapter";
import { ContentWorkspaceNavigation } from "@/components/social/content-workspace-navigation";
import { buildGrowthContentSlots } from "@/components/social/growth-content-slots";

export function ContentMediaLibrary() {
  const { interface: interfacePreferences } = useAppearance();
  const [refreshTick, setRefreshTick] = useState(0);

  const adapter = useMemo(
    () =>
      createGrowthContentStudioAdapter({
        title: "Media",
        defaultSection: "media",
        weekStartsMonday: interfacePreferences.weekStartsMonday,
        renderSectionNav: () => <ContentWorkspaceNavigation active="media" />,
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
    [interfacePreferences.weekStartsMonday],
  );

  return (
    <div className="min-h-[100dvh] p-4 sm:p-6">
      <div className="mx-auto max-w-[1440px]">
        <ContentStudio
          key={refreshTick}
          adapter={adapter}
          headingLevel="h1"
          initialSection="media"
        />
      </div>
    </div>
  );
}
