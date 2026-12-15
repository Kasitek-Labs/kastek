import { useState } from "react";
import { oauthPermissionLabels } from "./permission-labels";
import type { DeveloperApiKey, DevelopersBootstrap } from "@/lib/developers";
import { createDeveloperApiKey, revokeDeveloperApiKey, rotateDeveloperApiKey } from "@/lib/developers";
import { DevelopersDataProvider, useDevelopersData } from "./developers-data";
import { ApiKeysScreen } from "@kasitek-labs/ui/screens/developers";

/**
 * Production API keys adapter (Plan 03 C7): real workspace keys via
 * the developers APIs (create/rotate/revoke with server-side scope
 * enforcement); create/reveal/use/table chrome from the shared
 * ApiKeysScreen.
 */
function ApiKeysPageContent() {
  const { apiKeys: initialKeys, config } = useDevelopersData();
  const [keys, setKeys] = useState<DeveloperApiKey[]>(initialKeys);

  return (
    <ApiKeysScreen
      keys={keys.map((key) => ({
        id: key.id,
        name: key.name,
        prefix: key.prefix,
        scopes: key.scopes,
        status: key.status,
        lastUsedAt: key.lastUsedAt,
        createdAt: key.createdAt,
      }))}
      scopeOptions={Object.entries(oauthPermissionLabels).map(([value, label]) => ({ value, label }))}
      defaultScopes={["growth:read", "growth:draft"]}
      restBaseUrl={config.restBaseUrl}
      onCreate={async ({ name, scopes }) => {
        const created = await createDeveloperApiKey(name, scopes);
        setKeys((current) => [created.key, ...current]);
        return { secret: created.secret };
      }}
      onRotate={async (key) => {
        const created = await rotateDeveloperApiKey(key.id);
        setKeys((current) =>
          [created.key, ...current.map((item) => (item.id === key.id ? { ...item, status: "REVOKED", revokedAt: new Date().toISOString() } : item))],
        );
        return { secret: created.secret };
      }}
      onRevoke={async (key) => {
        await revokeDeveloperApiKey(key.id);
        setKeys((current) =>
          current.map((item) => (item.id === key.id ? { ...item, status: "REVOKED", revokedAt: new Date().toISOString() } : item)),
        );
      }}
    />
  );
}

export function ApiKeysPageClient({
  initial,
}: {
  embedded?: boolean;
  initial?: DevelopersBootstrap;
} = {}) {
  if (initial) {
    return (
      <DevelopersDataProvider value={initial}>
        <ApiKeysPageContent />
      </DevelopersDataProvider>
    );
  }
  return <ApiKeysPageContent />;
}
