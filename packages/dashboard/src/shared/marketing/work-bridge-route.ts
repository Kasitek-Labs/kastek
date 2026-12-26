export type WorkRouteContext = {
  product: "growth" | "agency";
  basePath: string;
  clientId: string | null;
  isPortfolio: boolean;
  campaignsHref: string;
  contentHref: string;
  workHref: string;
  tasksHref: string;
  inboxHref: string | null;
  overviewHref: string;
  settingsHref: string;
};

export function resolveWorkRouteContext(
  scopeKey: string,
  pathname: string,
): WorkRouteContext {
  const pathIsAgency = pathname === "/agency" || pathname.startsWith("/agency/");
  const scopeClientMatch = /:agency:([^:]+)/.exec(scopeKey);
  const scopeIsAgency = Boolean(scopeClientMatch) || scopeKey.includes(":agency:");
  const agency = pathIsAgency || scopeIsAgency;

  if (!agency) {
    return {
      product: "growth",
      basePath: "/growth",
      clientId: null,
      isPortfolio: false,
      campaignsHref: "/growth/campaigns",
      contentHref: "/growth/content",
      workHref: "/growth/work",
      tasksHref: "/growth/tasks",
      inboxHref: "/growth/inbox",
      overviewHref: "/growth/workspace",
      settingsHref: "/growth/workspace/settings?section=notifications",
    };
  }

  const pathClient = /^\/agency\/clients\/([^/]+)/.exec(pathname)?.[1] ?? null;
  const scopeClient =
    scopeClientMatch?.[1] && scopeClientMatch[1] !== "portfolio"
      ? scopeClientMatch[1]
      : null;
  const clientId = pathClient || scopeClient || null;

  if (clientId) {
    const basePath = `/agency/clients/${clientId}`;
    return {
      product: "agency",
      basePath,
      clientId,
      isPortfolio: false,
      campaignsHref: `${basePath}/campaigns`,
      contentHref: `${basePath}/content`,
      workHref: `${basePath}/work`,
      tasksHref: `${basePath}/work`,
      inboxHref: null,
      overviewHref: `${basePath}/overview`,
      settingsHref: `${basePath}/settings`,
    };
  }

  return {
    product: "agency",
    basePath: "/agency",
    clientId: null,
    isPortfolio: true,
    campaignsHref: "/agency/overview",
    contentHref: "/agency/overview",
    workHref: "/agency/overview",
    tasksHref: "/agency/overview",
    inboxHref: null,
    overviewHref: "/agency/overview",
    settingsHref: "/agency/settings",
  };
}

export function localizeWorkHref(href: string, route: WorkRouteContext): string {
  if (!href) return route.overviewHref;
  if (route.product === "growth" || href.startsWith("/agency")) return href;
  if (!href.startsWith("/growth")) return href;

  const queryIndex = href.indexOf("?");
  const rawPath = queryIndex >= 0 ? href.slice(0, queryIndex) : href;
  const suffix = queryIndex >= 0 ? href.slice(queryIndex) : "";

  if (rawPath.startsWith("/growth/campaigns/")) {
    if (!route.clientId) return route.overviewHref;
    const rest = rawPath.slice("/growth/campaigns/".length);
    return `${route.basePath}/campaigns/${rest}${suffix}`;
  }
  if (rawPath === "/growth/campaigns") {
    return route.clientId
      ? `${route.basePath}/campaigns${suffix}`
      : route.overviewHref;
  }
  if (rawPath === "/growth/content" || rawPath.startsWith("/growth/content/")) {
    return route.clientId
      ? `${route.basePath}/content${suffix}`
      : route.overviewHref;
  }
  if (rawPath === "/growth/work" || rawPath.startsWith("/growth/work/")) {
    return route.workHref;
  }
  if (rawPath === "/growth/tasks" || rawPath.startsWith("/growth/tasks/")) {
    return route.tasksHref;
  }
  if (rawPath === "/growth/analytics" || rawPath.startsWith("/growth/analytics/")) {
    return route.clientId
      ? `${route.basePath}/analytics${suffix}`
      : route.overviewHref;
  }
  if (rawPath === "/growth/templates" || rawPath.startsWith("/growth/templates/")) {
    return route.clientId
      ? `${route.basePath}/templates${suffix}`
      : route.overviewHref;
  }
  return route.overviewHref;
}

export function campaignHref(
  route: WorkRouteContext,
  campaignId: string,
  stage?: "Overview" | "Plan" | "Results" | string,
): string {
  if (route.product !== "growth" && !route.clientId) return route.overviewHref;
  const path = `${route.basePath}/campaigns/${campaignId}`;
  return stage ? `${path}?stage=${encodeURIComponent(stage)}` : path;
}
