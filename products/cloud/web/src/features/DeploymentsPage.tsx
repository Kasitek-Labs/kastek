import { useEffect, useState } from "react";
import type { CloudDeployment } from "@kasitek-labs/contracts";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import { cloudApi, errorMessage } from "@/app/api";
import { useCloud } from "@/app/session";
import { deploymentStatusTone, formatDate } from "./common";

export function DeploymentsPage() {
  const { activeWorkspace, refreshVersion } = useCloud();
  const [deployments, setDeployments] = useState<CloudDeployment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const load = () => {
    if (!activeWorkspace) return;
    setError(null);
    cloudApi
      .listDeployments(activeWorkspace.id)
      .then((result) => setDeployments(result.deployments))
      .catch((cause) => setError(errorMessage(cause)));
  };

  useEffect(() => {
    setDeployments(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace?.id, refreshVersion]);

  const openForm = () => {
    setFormError(null);
    setNameError(null);
    setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim()) {
      setNameError("Name is required");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setNameError(null);
    try {
      await cloudApi.createDeployment(activeWorkspace.id, {
        name: name.trim(),
        ...(region.trim() ? { region: region.trim() } : {}),
      });
      setName("");
      setRegion("");
      setOpen(false);
      load();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cloud-stack">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Deployments</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button type="button" variant="outline" onClick={load}>
            Refresh
          </Button>
          <Button type="button" onClick={openForm}>
            <Icon name="Plus" size={15} />
            New deployment
          </Button>
        </PageHeaderActions>
      </PageHeader>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {deployments === null ? (
        <div className="cloud-loading">
          <Loading label="Loading deployments…" />
        </div>
      ) : deployments.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Icon name="Rocket" size={22} />}
            title="No deployments yet"
            description="Managed deployments appear here."
            actions={
              <Button type="button" onClick={openForm}>
                <Icon name="Plus" size={15} />
                New deployment
              </Button>
            }
          />
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>
              Managed deployments
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="cloud-list">
              {deployments.map((deployment) => (
                <div key={deployment.id} className="cloud-list-row">
                  <div className="cloud-list-main">
                    <div className="cloud-row-title">
                      <span className="cloud-row-name">{deployment.name}</span>
                      <StatusPill
                        status={deployment.status}
                        tone={deploymentStatusTone(deployment.status)}
                        label={deployment.status}
                      />
                    </div>
                    <span className="cloud-row-meta">
                      {deployment.region ?? "No region"} · created{" "}
                      {formatDate(deployment.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && submitting) return;
          setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New deployment</DialogTitle>
            <DialogDescription>Managed Agent Server.</DialogDescription>
          </DialogHeader>
          <form id="deployment-form" className="cloud-form" onSubmit={submit}>
            <TextField
              id="deployment-name"
              label="Name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder="Production"
              maxLength={80}
              autoFocus
              error={nameError ?? undefined}
            />
            <TextField
              id="deployment-region"
              label="Region"
              hint="Optional"
              value={region}
              onChange={(event) => setRegion(event.target.value)}
              placeholder="af-south-1"
              maxLength={64}
            />
            {formError ? <Notice tone="error">{formError}</Notice> : null}
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="deployment-form"
              loading={submitting}
              loadingLabel="Creating…"
              disabled={submitting}
            >
              Create deployment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
