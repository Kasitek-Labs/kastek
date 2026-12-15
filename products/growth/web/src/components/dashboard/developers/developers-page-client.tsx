import { useNavigate } from "react-router";
import { Code2, KeyRound, Cable, Terminal } from "lucide-react";
import { DevelopersOverview } from "@kasitek-labs/ui/screens/developers";

/**
 * Production developers overview adapter (Plan 03 C7): shared
 * DevelopersOverview with prod path cards.
 */
export function DevelopersPageClient() {
  const navigate = useNavigate();

  return (
    <DevelopersOverview
      heading="Choose a path"
      intro="Use the public REST API from your code or terminal."
      footnote="Create a Developer API key, then test a read request."
      cards={[
        {
          icon: <Code2 className="size-5" />,
          title: "Build with the API or SDK",
          description: "Schedule and publish from your own code using the public REST API.",
          ctaLabel: "Create a key",
          onOpen: () => navigate("/developers/api"),
        },
        {
          icon: <Terminal className="size-5" />,
          title: "Use the command line",
          description: "Use cURL from your terminal and scripts.",
          ctaLabel: "CLI setup",
          onOpen: () => navigate("/developers/cli"),
        },
        {
          icon: <KeyRound className="size-5" />,
          title: "Developer API keys",
          description: "Use a workspace API key for REST and scripts. Permissions and approvals still apply.",
          ctaLabel: "Manage API keys",
          onOpen: () => navigate("/developers/api-keys"),
        },
        {
          icon: <Cable className="size-5" />,
          title: "Connected accounts",
          description: "Provider accounts and account identifiers are managed in Connections, not duplicated here.",
          ctaLabel: "Open Connections",
          onOpen: () => navigate("/connections"),
        },
      ]}
    />
  );
}
