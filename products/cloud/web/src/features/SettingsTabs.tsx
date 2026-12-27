import { Link, useLocation } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";

export function SettingsTabs({ serverId }: { serverId?: string }) {
  const location = useLocation();
  const pathname = location.pathname;
  const serverSettingsPath = serverId
    ? `/settings/connections/${serverId}/workspace/settings`
    : null;
  const active =
    pathname === "/settings"
      ? "/settings"
      : pathname === "/usage" || pathname.startsWith("/usage/")
        ? "/usage"
        : serverSettingsPath && pathname.startsWith(serverSettingsPath)
          ? serverSettingsPath
          : "/settings";

  return (
    <Tabs value={active}>
      <TabsList aria-label="Settings sections">
        <TabsTrigger value="/settings" asChild>
          <Link to="/settings">Workspace</Link>
        </TabsTrigger>
        <TabsTrigger value="/usage" asChild>
          <Link to="/usage">Billing &amp; usage</Link>
        </TabsTrigger>
        {serverSettingsPath ? (
          <TabsTrigger value={serverSettingsPath} asChild>
            <Link to={serverSettingsPath}>Server settings</Link>
          </TabsTrigger>
        ) : null}
      </TabsList>
    </Tabs>
  );
}
