import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { ChannelPlatform } from "@kasitek-labs/contracts/content";
import { ContentStudio } from "@kasitek-labs/ui/content";
import { toast } from "sonner";
import { useAppearance } from "@/lib/appearance";
import { getEditablePost } from "@/lib/content-library";
import {
  GROWTH_COMPOSER_DRAFT_STORAGE_KEY,
  createGrowthContentStudioAdapter,
  toCanonicalPlatform,
} from "@/lib/content-studio-adapter";
import { ContentWorkspaceNavigation } from "@/components/social/content-workspace-navigation";
import { buildGrowthContentSlots } from "@/components/social/growth-content-slots";

export function ContentTemplateLibrary() {
  const [params] = useSearchParams();
  const sourcePostId = params.get("sourcePostId");
  const templateId = params.get("template");
  const { interface: interfacePreferences } = useAppearance();
  const [refreshTick, setRefreshTick] = useState(0);
  const [initialCreateTemplateDraft, setInitialCreateTemplateDraft] = useState<{
    name?: string;
    category?: string | null;
    content?: string;
    channels?: ChannelPlatform[];
  } | null>(null);

  useEffect(() => {
    if (!sourcePostId) return;
    let active = true;
    void getEditablePost(sourcePostId)
      .then((post) => {
        if (!active) return;
        setInitialCreateTemplateDraft({
          name: post.title || "",
          content: post.content,
          channels: post.channels.map(toCanonicalPlatform),
        });
      })
      .catch((reason) => {
        if (active) {
          toast.error(reason instanceof Error ? reason.message : "Could not load source post");
        }
      });
    return () => {
      active = false;
    };
  }, [sourcePostId]);

  const adapter = useMemo(
    () =>
      createGrowthContentStudioAdapter({
        title: "Templates",
        defaultSection: "templates",
        weekStartsMonday: interfacePreferences.weekStartsMonday,
        renderSectionNav: () => <ContentWorkspaceNavigation active="templates" />,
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
          initialSection="templates"
          initialTemplateId={templateId}
          initialCreateTemplateDraft={initialCreateTemplateDraft}
        />
      </div>
    </div>
  );
}
