export type AgencyClientStatus = "active" | "onboarding" | "paused";

export type AgencyClient = {
  id: string;
  name: string;
  initials: string;
  website: string;
  contactName: string;
  contactEmail: string;
  status: AgencyClientStatus;
  lastActivity: string;
};

export const AGENCY_NAME = "KasiTek Vessel";

export const agencyClients: AgencyClient[] = [
  {
    id: "labs",
    name: "LABS ORG",
    initials: "LO",
    website: "labsorg.co.za",
    contactName: "Thandi Mokoena",
    contactEmail: "thandi@labsorg.co.za",
    status: "active",
    lastActivity: "Today",
  },
  {
    id: "e2e",
    name: "E2E Growth Second Workspace",
    initials: "EG",
    website: "e2e-growth.co.za",
    contactName: "Nomsa Khumalo",
    contactEmail: "nomsa@e2e-growth.co.za",
    status: "active",
    lastActivity: "Today",
  },
  {
    id: "northwind",
    name: "Northwind Studio",
    initials: "NS",
    website: "northwind.studio",
    contactName: "James van der Merwe",
    contactEmail: "james@northwind.studio",
    status: "onboarding",
    lastActivity: "Yesterday",
  },
  {
    id: "harbor",
    name: "Harbor & Co",
    initials: "HC",
    website: "harborandco.co.za",
    contactName: "Aisha Patel",
    contactEmail: "aisha@harborandco.co.za",
    status: "paused",
    lastActivity: "Last week",
  },
];

export function getAgencyClient(id: string | undefined) {
  return agencyClients.find((client) => client.id === id);
}

export function agencyClientStatusLabel(status: AgencyClientStatus) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
