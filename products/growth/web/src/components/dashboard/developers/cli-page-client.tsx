import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDevelopersData } from "./developers-data";
import { CliScreen } from "@kasitek-labs/ui/screens/developers";

/**
 * Production CLI adapter (Plan 03 C7): shared CliScreen with the real
 * REST base URL from bootstrap config.
 */
export function CliPageClient() {
  const { config } = useDevelopersData();

  return (
    <CliScreen
      code={`export KASITEK_API_KEY="<developer-api-key>"\ncurl ${config.restBaseUrl}/capabilities \\\n  -H "Authorization: Bearer $KASITEK_API_KEY"`}
      action={
        <Button asChild variant="outline">
          <Link to="/developers/api-keys">
            Create an API key <ExternalLink className="ml-2 size-4" />
          </Link>
        </Button>
      }
    />
  );
}
