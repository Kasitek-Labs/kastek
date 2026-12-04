import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AgencyPortalView } from "@/components/agency-portal-view";
import { openAgencyWorkspace, TenantApiError } from "@/lib/api";
import Link from "@/lib/link";
import { loadPublishedAgencyPortal, usePublishedAgencyPortal } from "@/lib/use-published-agency-portal";

function workspaceSlugFromLink(value: string) {
  try {
    const url = new URL(value.trim(), window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname.match(/^\/portal\/([a-z0-9][a-z0-9-]{0,70})\/?$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export default function AgencyPublicPortal() {
  const [search] = useSearchParams();
  const page = search.get("screen") === "sign-in" ? "sign-in" : "welcome";
  const portal = usePublishedAgencyPortal();
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspacePending, setWorkspacePending] = useState(false);

  async function openWorkspaceLink(value: string) {
    if (workspacePending) return;
    const slug = workspaceSlugFromLink(value);
    if (!slug) {
      setWorkspaceError("Enter a workspace link on this portal domain.");
      return;
    }
    setWorkspaceError("");
    setWorkspacePending(true);
    try {
      await loadPublishedAgencyPortal(slug);
      openAgencyWorkspace(slug, "/login?audience=tenant");
    } catch (error) {
      setWorkspaceError(error instanceof TenantApiError && error.status === 404
        ? "That workspace link is unavailable on this portal."
        : "Could not open this workspace. Try again.");
      setWorkspacePending(false);
    }
  }

  if (portal.isPending) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-2xl place-items-center p-6 text-muted-foreground">
        <p role="status">Loading portal…</p>
      </main>
    );
  }

  if (!portal.data) {
    const notFound = portal.error instanceof TenantApiError && portal.error.status === 404;
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center gap-4 p-6">
        <h1 className="text-2xl font-semibold">{notFound ? "Portal unavailable" : "Could not load the portal"}</h1>
        {notFound ? (
          <Link href="/login" className="text-sm font-medium underline">Agency sign-in</Link>
        ) : (
          <button type="button" className="text-sm font-medium underline" onClick={() => void portal.refetch()}>
            Try again
          </button>
        )}
      </main>
    );
  }

  return (
    <AgencyPortalView
      design={portal.data}
      page={page}
      signInHref="/portal?screen=sign-in"
      onWorkspaceLink={openWorkspaceLink}
      workspaceError={workspaceError}
      workspacePending={workspacePending}
    />
  );
}
