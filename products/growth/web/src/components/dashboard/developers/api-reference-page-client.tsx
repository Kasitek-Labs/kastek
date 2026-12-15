import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDevelopersData } from "./developers-data";
import { ApiReferenceScreen } from "@kasitek-labs/ui/screens/developers";

/**
 * Production API reference adapter (Plan 03 C7): shared
 * ApiReferenceScreen fed by the real REST base URL from bootstrap config.
 */
export function ApiReferencePageClient() {
  const { config } = useDevelopersData();

  return (
    <ApiReferenceScreen
      restBaseUrl={config.restBaseUrl}
      topics={[
        {
          title: "Accounts and resources",
          body: "Provider account identity remains in Connections. Use the resource references returned by the API.",
        },
        {
          title: "Errors and retries",
          body: "Use stable error codes, correlation IDs, and idempotency keys for safe mutation retries.",
        },
        {
          title: "OpenAPI",
          body: "The core-owned OpenAPI document describes the public v1 contract and supported principals.",
        },
      ]}
      actions={
        <>
          <Button asChild>
            <Link to="/developers/api-keys">
              Create API key <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/developers/resources">
              View resources <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
        </>
      }
    />
  );
}
