import { Link, useSearchParams } from "react-router";

import { LabPage, LabPageLayout } from "@/shared/components/lab-page";
import { ContentStudio, type ContentStudioSection } from "@kasitek-labs/ui/content";

import { useLabContentAdapter } from "./lab-content-adapter";
import { ContentWorkspace } from "./content-workspace";
import { useMarketingStore } from "./marketing-store";
import type { MarketingWorkspaceContext } from "./marketing-types";

/**
 * Lab content page (Plan 02 whole-frontend extraction): the shared
 * @kasitek-labs/ui/content studio serves content/library/templates/editing
 * views through the Lab adapter, while Lab-only concepts (editorial
 * series, review queue, overview, publish/delivery, calendar moves)
 * remain in the Lab ContentWorkspace. Production renders the same studio
 * through real API adapters.
 */
export function LabContentPage({ context }: { context: MarketingWorkspaceContext }) {
  const [params] = useSearchParams();
  const { actor } = useMarketingStore();
  const adapter = useLabContentAdapter();

  const view = params.get("view");
  const labOnly =
    view === "series" ||
    view === "reviews" ||
    view === "overview" ||
    view === "publish" ||
    view === "calendar" ||
    params.has("variant") ||
    params.has("template") ||
    params.has("series");

  if (labOnly) return <ContentWorkspace context={context} />;

  const section: ContentStudioSection =
    view === "library" ? "media" : view === "templates" ? "templates" : "content";
  const href = (name: string) => `${context.contentHref}?view=${name}`;
  const tab = (name: string, label: string) => (
    <Link
      key={name}
      className={view === name || (!view && name === "content") ? "is-active" : ""}
      to={href(name)}
    >
      {label}
    </Link>
  );

  return (
    <LabPageLayout>
      <LabPage
        title="Content"
        description={
          context.product === "agency" ? `${context.workspaceName} · Retainer content` : undefined
        }
      >
        <nav className="lab-content-nav">
          {tab("overview", "Overview")}
          {tab("calendar", "Calendar")}
          {tab("content", "Content")}
          {tab("series", "Series")}
          {tab("reviews", "Reviews")}
          {tab("library", "Library")}
          {["owner", "editor"].includes(actor) ? tab("publish", "Publish") : null}
          {tab("templates", "Templates")}
        </nav>
        <ContentStudio
          adapter={adapter}
          initialSection={section}
          initialEditId={params.get("edit") ?? undefined}
          headingLevel="h1"
        />
      </LabPage>
    </LabPageLayout>
  );
}
