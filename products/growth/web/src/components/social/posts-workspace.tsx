import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { ContentDraft } from "@kasitek-labs/contracts/content";
import { ContentStudio } from "@kasitek-labs/ui/content";
import { toast } from "sonner";
import { useAppearance } from "@/lib/appearance";
import { contentOperation, type MediaAsset } from "@/lib/content-library";
import {
  GROWTH_COMPOSER_DRAFT_STORAGE_KEY,
  createGrowthContentStudioAdapter,
  mediaAssetToSummary,
} from "@/lib/content-studio-adapter";
import { ContentWorkspaceNavigation } from "@/components/social/content-workspace-navigation";
import { buildGrowthContentSlots } from "@/components/social/growth-content-slots";

type PostsWorkspaceProps = { view?: "posts" | "history" };

export function PostsWorkspace({ view = "posts" }: PostsWorkspaceProps) {
  const [searchParams] = useSearchParams();
  const { interface: interfacePreferences } = useAppearance();
  const weekStartsMonday = interfacePreferences.weekStartsMonday;

  const editPostId = searchParams.get("edit");
  const scheduleDateParam = searchParams.get("scheduleDate");
  const assetIdParam = searchParams.get("asset");
  const newParam = searchParams.get("new");

  const [initialNewDraft, setInitialNewDraft] = useState<Partial<ContentDraft> | null>(() => {
    if (typeof window !== "undefined") {
      const saved = window.sessionStorage.getItem(GROWTH_COMPOSER_DRAFT_STORAGE_KEY);
      if (saved) {
        window.sessionStorage.removeItem(GROWTH_COMPOSER_DRAFT_STORAGE_KEY);
        try {
          const parsed = JSON.parse(saved) as Partial<ContentDraft>;
          if (parsed && typeof parsed === "object") return parsed;
        } catch {
          // Ignore malformed persisted draft
        }
      }
    }
    if (scheduleDateParam && /^\d{4}-\d{2}-\d{2}$/.test(scheduleDateParam)) {
      const [year, month, day] = scheduleDateParam.split("-").map(Number);
      const target = new Date(year, month - 1, day, 9, 0, 0, 0);
      if (
        target.getFullYear() === year &&
        target.getMonth() === month - 1 &&
        target.getDate() === day
      ) {
        return {
          type: "social_post",
          status: "scheduled",
          publishAt: target.toISOString(),
        };
      }
    }
    if (newParam) {
      return { type: "social_post" };
    }
    return null;
  });

  useEffect(() => {
    if (!assetIdParam) return;
    let active = true;
    void contentOperation<{ asset: MediaAsset }>("content.media.get", {
      assetId: assetIdParam,
    })
      .then(({ asset }) => {
        if (!active) return;
        const summary = mediaAssetToSummary(asset);
        setInitialNewDraft({
          type: "social_post",
          media: [
            {
              assetId: summary.id,
              kind: summary.kind,
              mimeType: summary.mimeType,
              fileName: summary.fileName ?? summary.displayName ?? null,
              url: summary.url ?? null,
              previewUrl: summary.previewUrl ?? null,
              byteSize:
                typeof summary.byteSize === "number"
                  ? summary.byteSize
                  : Number(summary.byteSize) || null,
              width: summary.width ?? null,
              height: summary.height ?? null,
              durationMs: summary.durationMs ?? null,
              sortOrder: 0,
              altText: summary.defaultAltText ?? null,
              isCover: true,
            },
          ],
        });
      })
      .catch((reason) => {
        toast.error(reason instanceof Error ? reason.message : "Could not load media");
      });
    return () => {
      active = false;
    };
  }, [assetIdParam]);

  const [refreshTick, setRefreshTick] = useState(0);

  const adapter = useMemo(() => {
    const activeView = view === "history" ? "history" : "posts";
    return createGrowthContentStudioAdapter({
      title: "Posts",
      defaultSection: "content",
      weekStartsMonday,
      defaultStatuses: view === "history" ? ["published"] : undefined,
      renderSectionNav: () => <ContentWorkspaceNavigation active={activeView} />,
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
        onCreatePost: () => setInitialNewDraft({ type: "social_post" }),
      }),
    });
  }, [view, weekStartsMonday]);

  return (
    <div className="min-h-[100dvh] p-4 sm:p-6">
      <div className="mx-auto max-w-[1440px]">
        <ContentStudio
          key={`${view}-${refreshTick}`}
          adapter={adapter}
          headingLevel="h1"
          initialEditId={editPostId}
          initialNewDraft={initialNewDraft}
          initialQuery={
            view === "history"
              ? {
                  search: "",
                  filters: { type: "all", status: "published", platform: "all" },
                }
              : undefined
          }
          onDraftOpened={() => {
            if (typeof window !== "undefined" && window.location.search) {
              window.history.replaceState(
                null,
                "",
                view === "history" ? "/content/posts" : "/content",
              );
            }
          }}
        />
      </div>
    </div>
  );
}
