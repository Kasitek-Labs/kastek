import { useEffect, useState } from "react";
import { AlertTriangle, Plus, Rocket } from "lucide-react";
import type { CloudDeployment } from "@kasitek-labs/contracts";
import { Badge, Button, EmptyState, Field, Modal } from "@kasitek/agents-ui";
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

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim()) {
      setFormError("Name is required");
      return;
    }
    setSubmitting(true);
    setFormError(null);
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
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Deployments</h1>
          <p className="page-subtitle">KasiTek-managed Agent Server deployments.</p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={load}>
            Refresh
          </Button>
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus size={15} />
            New deployment
          </Button>
        </div>
      </div>

      {error ? (
        <div className="callout callout-danger">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}

      {deployments === null ? (
        <div className="cloud-empty-loading">Loading deployments…</div>
      ) : deployments.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Rocket size={22} />}
            title="No deployments yet"
            description="Create a managed deployment record. Provisioning orchestration lands next."
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                <Plus size={15} />
                New deployment
              </Button>
            }
          />
        </div>
      ) : (
        <div className="list-panel">
          <div className="list-panel-head">Managed deployments</div>
          {deployments.map((deployment) => (
            <div key={deployment.id} className="list-row">
              <div className="list-row-title">
                <span>{deployment.name}</span>
                <Badge tone={deploymentStatusTone(deployment.status)}>{deployment.status}</Badge>
              </div>
              <div className="list-row-meta">
                {deployment.region ?? "No region"} · created {formatDate(deployment.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        title="New deployment"
        description="Request a KasiTek-managed Agent Server deployment."
        onClose={() => setOpen(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="deployment-form" disabled={submitting}>
              {submitting ? "Creating…" : "Create deployment"}
            </Button>
          </>
        }
      >
        <form id="deployment-form" className="cloud-form" onSubmit={submit}>
          <Field label="Name">
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Production" maxLength={80} autoFocus />
          </Field>
          <Field label="Region" optional>
            <input value={region} onChange={(event) => setRegion(event.target.value)} placeholder="af-south-1" maxLength={64} />
          </Field>
          {formError ? (
            <div className="callout callout-danger">
              <AlertTriangle size={16} />
              <div>{formError}</div>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
