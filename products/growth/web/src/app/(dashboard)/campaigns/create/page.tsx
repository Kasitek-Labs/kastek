import { useLoaderData } from "react-router";
import CampaignCreateForm from "@/components/dashboard/campaigns/campaign-create-form";
import { getWorkspaceSession } from "@/lib/core-auth";
import { fetchCoreJson } from "@/lib/core-server-api";
import { redirect } from "react-router";
import { CampaignCreateScreen } from "@kasitek-labs/ui/screens/campaigns";
import "@kasitek-labs/ui/page.css";
import { useNavigate } from "react-router";

export function meta() {
  return [
    { title: "Create Campaign | KasiTek" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export async function clientLoader({ request }: { request: Request }) {
  const session = await getWorkspaceSession(request);
  if (!session?.user?.id) throw redirect("/login");

  const [connectionResponse, templateResponse, contactResponse] =
    await Promise.all([
      fetchCoreJson<{
        connections: Array<{
          id: string;
          phoneDisplayNumber: string | null;
          phoneNumberId: string;
        }>;
      }>("/api/whatsapp/connections"),
      fetchCoreJson<{
        templates: Array<{
          id: string;
          templateName: string;
          language: string;
          category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
          status: "APPROVED" | "PENDING" | "REJECTED" | "DISABLED";
          variablesCount: number;
          body: string | null;
          header?: string | null;
          footer?: string | null;
          buttons?: unknown;
          connectionId?: string | null;
          connectionLabel: string;
        }>;
      }>("/api/whatsapp/templates?status=APPROVED"),
      fetchCoreJson<{
        contacts: Array<{
          id: string;
          fullName?: string | null;
          phone: string;
          tags: string[];
          location?: string | null;
          listLabel: string;
          metadata: Record<string, string> | null;
          excluded?: boolean;
          optIn?: boolean;
        }>;
        lists: Array<{
          label: string;
          totalContacts: number;
          primaryLocation: string | null;
          metadataKeys: string[];
        }>;
      }>("/api/whatsapp/contacts?limit=1"),
    ]);

  return { connectionResponse, templateResponse, contactResponse };
}

export default function ReachCampaignsCreatePage() {
  const navigate = useNavigate();
  const { connectionResponse, templateResponse, contactResponse } =
    useLoaderData<typeof clientLoader>();
  return (
    <CampaignCreateScreen
      title="Create campaign"
      description="Details, audience, message and review — pricing and consent are checked before anything sends."
      backHref="/campaigns"
      backLabel="Campaigns"
      onNavigateItem={(href) => navigate(href)}
    >
      <CampaignCreateForm
        connections={connectionResponse.connections}
        templates={templateResponse.templates}
        lists={contactResponse.lists}
      />
    </CampaignCreateScreen>
  );
}
