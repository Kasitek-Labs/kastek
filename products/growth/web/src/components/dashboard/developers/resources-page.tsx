import { useNavigate } from "react-router";
import { Cable, ShieldCheck } from "lucide-react";
import { ResourcesScreen } from "@kasitek-labs/ui/screens/developers";

/**
 * Production resources adapter (Plan 03 C7): shared ResourcesScreen
 * with prod resource links (Connections stays the system of record
 * for provider accounts).
 */
export default function ResourcesPage() {
  const navigate = useNavigate();

  return (
    <ResourcesScreen
      resources={[
        {
          icon: <Cable className="size-5" />,
          title: "Connections",
          description: "Connected provider accounts and their account identifiers live here.",
          onOpen: () => navigate("/connections"),
        },
        {
          icon: <ShieldCheck className="size-5" />,
          title: "Capabilities",
          description: "Use the public API capability catalog to discover supported reads and actions.",
          onOpen: () => navigate("/developers/api"),
        },
      ]}
    />
  );
}
