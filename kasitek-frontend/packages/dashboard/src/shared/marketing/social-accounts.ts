import type { SocialAccount, WorkspaceConnection } from "./marketing-types";

export const coffeeSocialAccounts: SocialAccount[] = [
  {
    id: "acct_ig_fieldwork",
    connectionId: "conn_ig_fieldwork",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400001",
    handle: "@fieldwork.coffee",
    displayName: "Fieldwork Coffee",
    status: "connected",
    initials: "FC",
    reconnectable: true,
  },
  {
    id: "acct_ig_roastery",
    connectionId: "conn_ig_roastery",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400002",
    handle: "@fieldwork.roastery",
    displayName: "Fieldwork Roastery",
    status: "connected",
    initials: "FR",
    reconnectable: true,
  },
  {
    id: "acct_fb_fieldwork",
    connectionId: "conn_fb_fieldwork",
    workspaceId: "ws_fieldwork",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000001",
    handle: "Fieldwork Coffee Page",
    displayName: "Fieldwork Coffee",
    status: "connected",
    initials: "FC",
    reconnectable: true,
  },
  {
    id: "acct_ig_archive",
    connectionId: "conn_ig_archive",
    workspaceId: "ws_fieldwork",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17841400003",
    handle: "@fieldwork.archive",
    displayName: "Fieldwork Archive",
    status: "expired",
    statusReason: "Access expired · Reconnect to publish",
    initials: "FA",
    reconnectable: true,
  },
  {
    id: "acct_li_fieldwork",
    connectionId: "conn_linkedin",
    workspaceId: "ws_fieldwork",
    provider: "linkedin",
    providerLabel: "LinkedIn",
    externalId: "li_fieldwork_coffee",
    handle: "Fieldwork Coffee Co.",
    displayName: "Fieldwork Coffee",
    status: "connected",
    initials: "FC",
    reconnectable: true,
  },
];

export const harborSocialAccounts: SocialAccount[] = [
  {
    id: "acct_harbor_ig",
    connectionId: "conn_harbor_ig",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17842000001",
    handle: "@harborandco",
    displayName: "Harbor & Co",
    status: "connected",
    initials: "HC",
    reconnectable: true,
  },
  {
    id: "acct_harbor_fb",
    connectionId: "conn_harbor_fb",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000011",
    handle: "Harbor & Co Page",
    displayName: "Harbor & Co",
    status: "connected",
    initials: "HC",
    reconnectable: true,
  },
  {
    id: "acct_harbor_ig_events",
    connectionId: "conn_harbor_ig_events",
    workspaceId: "ws_harbor",
    clientId: "harbor",
    clientName: "Harbor & Co",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17842000002",
    handle: "@harbor.events",
    displayName: "Harbor Events",
    status: "connected",
    initials: "HE",
    reconnectable: true,
  },
];

export const atelierSocialAccounts: SocialAccount[] = [
  {
    id: "acct_atelier_ig",
    connectionId: "conn_atelier_ig",
    workspaceId: "ws_atelier",
    clientId: "atelier",
    clientName: "Harbor Atelier",
    provider: "instagram",
    providerLabel: "Instagram",
    externalId: "ig_17843000001",
    handle: "@harbor.atelier",
    displayName: "Harbor Atelier",
    status: "connected",
    initials: "HA",
    reconnectable: true,
  },
  {
    id: "acct_atelier_fb",
    connectionId: "conn_atelier_fb",
    workspaceId: "ws_atelier",
    clientId: "atelier",
    clientName: "Harbor Atelier",
    provider: "facebook",
    providerLabel: "Facebook Page",
    externalId: "fb_10240000021",
    handle: "Harbor Atelier Studio",
    displayName: "Harbor Atelier",
    status: "connected",
    initials: "HA",
    reconnectable: true,
  },
];

function initialsFor(value: string) {
  const parts = value.replace(/^@/, "").split(/[\s._-]+/).filter(Boolean);
  return (parts[0]?.[0] ?? "W").toUpperCase() + (parts[1]?.[0] ?? parts[0]?.[1] ?? "").toUpperCase();
}

function slugFor(scopeKey: string) {
  const suffix = scopeKey.replace(/^[^:]+:/, "").replace(/^agency:/, "");
  return suffix.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "workspace";
}

function displayFor(scopeKey: string) {
  if (scopeKey === "growth:labs" || scopeKey.endsWith(":labs")) return "Fieldwork Coffee";
  if (scopeKey.includes("harbor") && !scopeKey.includes("atelier")) return "Harbor & Co";
  if (scopeKey.includes("atelier")) return "Harbor Atelier";
  if (scopeKey.includes("northwind")) return "Northwind Studio";
  if (scopeKey.includes("e2e")) return "E2E Studio";
  const suffix = scopeKey.replace(/^[^:]+:/, "").replace(/^agency:/, "");
  if (!suffix || suffix === "labs" || suffix === "portfolio") return "Fieldwork Coffee";
  return suffix
    .split(/[-_:]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function seedSocialAccounts(
  scopeKey: string,
  connections: WorkspaceConnection[] = [],
): SocialAccount[] {
  if (scopeKey === "growth:labs") return structuredClone(coffeeSocialAccounts);
  if (scopeKey.includes("atelier")) return structuredClone(atelierSocialAccounts);
  if (scopeKey.includes("harbor")) return structuredClone(harborSocialAccounts);
  if (scopeKey.includes("empty")) return [];
  const slug = slugFor(scopeKey);
  const workspaceId = "ws_" + slug;
  const clientId = scopeKey.startsWith("agency:") ? scopeKey.slice("agency:".length) : undefined;
  const clientName = clientId && clientId !== "portfolio" ? displayFor(scopeKey) : undefined;
  const accounts: SocialAccount[] = [];
  for (const conn of connections.filter(
    (entry) => entry.format === "social" && (entry.provider === "instagram" || entry.provider === "facebook" || entry.provider === "linkedin"),
  )) {
    const handles = conn.availableAccounts.length ? conn.availableAccounts : [conn.selectedAccount];
    handles.forEach((handle, index) => {
      const provider = conn.provider as SocialAccount["provider"];
      const providerLabel = provider === "linkedin" ? "LinkedIn" : provider === "facebook" ? "Facebook Page" : "Instagram";
      const displayName = handle.replace(/^@/, "").split(/[._]/)[0] ?? handle;
      const status =
        (provider === "linkedin" || index === 0) && conn.status !== "connected"
          ? conn.status
          : conn.status === "expired" && index === 0
            ? "expired"
            : "connected";
      accounts.push({
        id: `acct_${slug}_${provider}_${index + 1}`,
        connectionId: conn.id,
        workspaceId,
        clientId,
        clientName,
        provider,
        providerLabel,
        externalId: `${provider}_${slug}_${index + 1}`,
        handle,
        displayName: displayName.charAt(0).toUpperCase() + displayName.slice(1),
        status,
        statusReason:
          status === "expired"
            ? "Access expired · Reconnect to publish"
            : status === "disconnected"
              ? "Account disconnected"
              : undefined,
        initials: initialsFor(handle),
        reconnectable: true,
      });
    });
  }
  return accounts;
}

export function workspaceReviewer(scopeKey: string) {
  if (scopeKey.includes("atelier"))
    return { reviewerName: "Naledi Mokoena", reviewerEmail: "naledi@harboratelier.co.za" };
  if (scopeKey.includes("harbor"))
    return { reviewerName: "Aisha Patel", reviewerEmail: "aisha@harborandco.co.za" };
  if (scopeKey.includes("northwind"))
    return { reviewerName: "James van der Merwe", reviewerEmail: "james@northwind.studio" };
  if (scopeKey.includes("e2e"))
    return { reviewerName: "Nomsa Khumalo", reviewerEmail: "nomsa@e2e-growth.co.za" };
  return { reviewerName: "Maya Dlamini", reviewerEmail: "maya@fieldwork.coffee" };
}
