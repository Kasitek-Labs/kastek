import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@kasitek-labs/ui/card";
import { EmptyState, ErrorBanner, Loading, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import type { CloudHostView } from "@/app/pairingTypes";
import { cloudApi, errorMessage } from "@/app/api";
import { routingLabel } from "@/app/nav";
import { useCloud } from "@/app/session";
import { formatDate, hostStatusLabel, hostStatusTone } from "./common";

export function HostsPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const [hosts, setHosts] = useState<CloudHostView[] | null>(null);
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!activeWorkspace) return;
    setError(null);
    cloudApi
      .listHosts(activeWorkspace.id)
      .then((result) => setHosts(result.hosts))
      .catch((cause) => setError(errorMessage(cause)));
    cloudApi
      .getSelection(activeWorkspace.id)
      .then((result) => setSelectedHostId(result.hostId))
      .catch(() => setSelectedHostId(null));
  };

  useEffect(() => {
    setHosts(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace?.id, refreshVersion]);

  if (error) {
    return (
      <div className="cloud-stack">
        <ErrorBanner error={error} onRetry={load} />
      </div>
    );
  }

  const connected = hosts?.filter((host) => host.status === "connected").length ?? 0;

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Servers</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button type="button" variant="outline" onClick={load}>
            <Icon name="RefreshCw" size={14} />
            Refresh
          </Button>
          <Button asChild>
            <Link to="/settings/connections/connect">
              <Icon name="Plus" size={15} />
              Connect Agent Server
            </Link>
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {hosts === null ? (
        <div className="cloud-loading">
          <Loading label="Loading connections…" />
        </div>
      ) : hosts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Icon name="Server" size={22} />}
            title="No connections yet"
            description="Connect an Agent Server."
            actions={
              <Button asChild>
                <Link to="/settings/connections/connect">
                  <Icon name="Plus" size={15} />
                  Connect Agent Server
                </Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Servers
            </CardTitle>
            <CardDescription>
              {connected} connected · {hosts.length} total
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="cloud-list">
              {hosts.map((host) => {
                const rePair =
                  host.kind === "external" && host.pairingStatus !== "active";
                return (
                  <div key={host.id} className="cloud-list-row">
                    <Link
                      to={`/settings/connections/${host.id}`}
                      className="cloud-list-main"
                    >
                      <span className="cloud-row-title">
                        <span className="cloud-row-name">{host.name}</span>
                        {selectedHostId === host.id ? (
                          <StatusPill
                            status="info"
                            tone="info"
                            label="Last used on this device"
                          />
                        ) : null}
                      </span>
                      <span className="cloud-row-meta">
                        {host.endpointUrl ?? "No endpoint assigned"}
                        {host.version ? ` · v${host.version}` : ""}
                      </span>
                      <span className="cloud-row-meta">
                        Last checked {formatDate(host.lastCheckedAt)}
                        {host.lastCheck
                          ? ` · ${host.lastCheck.ok ? "OK" : host.lastCheck.category}`
                          : ""}
                      </span>
                    </Link>
                    <div className="cloud-row-side">
                      <Badge variant="secondary">
                        {host.kind === "external" ? "External" : "Managed"}
                      </Badge>
                      <Badge variant="secondary">{routingLabel(host.routingMode)}</Badge>
                      <StatusPill
                        status={host.status}
                        tone={hostStatusTone(host.status)}
                        label={hostStatusLabel(host.status)}
                      />
                      {rePair ? (
                        <StatusPill
                          status="warning"
                          tone="warning"
                          label="Re-pair required"
                        />
                      ) : null}
                      {host.endpointUrl ? (
                        <Button variant="outline" size="sm" asChild>
                          <Link
                            to={
                              rePair
                                ? `/settings/connections/connect?endpoint=${encodeURIComponent(host.endpointUrl)}&name=${encodeURIComponent(host.name)}`
                                : `/settings/connections/${host.id}/workspace`
                            }
                          >
                            {rePair ? "Re-pair" : "Open workspace"}
                            <Icon name="ArrowUpRight" size={13} />
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
