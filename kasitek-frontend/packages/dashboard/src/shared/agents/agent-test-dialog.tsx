import * as React from "react";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { LabPill } from "@/shared/components/lab-page";
import { Play, ShieldCheck } from "@/shared/icons";

import { buildTestPreview } from "./policy";
import { planPreviewActions } from "./run-engine";
import { levelLabelFor, templateById } from "./templates";
import type { AgentRecord, AgentTemplate, AgentTestPreview } from "./types";

export function buildPreviewForAgent(
  agent: AgentRecord,
  input: string,
  customTemplates?: AgentTemplate[],
): AgentTestPreview {
  const evidence = agent.knowledge
    .filter((source) => source.enabled && source.state === "connected")
    .slice(0, 5)
    .map((source) => ({
      id: `test_ev_${source.id}`,
      label: source.label,
      source: source.detail,
      detail: source.preview[0] ?? source.detail,
      visibility: source.visibility,
    }));
  const planned = planPreviewActions(agent, input, {
    instruction: input,
    sourceRef: { kind: "manual", label: input },
  });
  return buildTestPreview(agent, input, evidence, planned, { customTemplates });
}

export function AgentTestDialog({
  open,
  onOpenChange,
  agent,
  customTemplates,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: AgentRecord | null;
  customTemplates?: AgentTemplate[];
}) {
  const template = agent ? templateById(agent.templateId, customTemplates) : undefined;
  const [input, setInput] = React.useState("");
  const [preview, setPreview] = React.useState<AgentTestPreview | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open || !agent) return;
    setInput(template?.sampleInput ?? template?.exampleTask ?? "");
    setPreview(null);
    setError("");
  }, [open, agent, template]);

  if (!agent) return null;
  const activeAgent = agent;

  function runPreview() {
    if (!input.trim()) {
      setError("Add a test request to preview the result.");
      return;
    }
    setError("");
    setPreview(buildPreviewForAgent(activeAgent, input.trim(), customTemplates));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Test {agent.name || "draft"}</DialogTitle>
          <DialogDescription>
            Preview input, evidence, proposed actions, restrictions and escalation. Testing
            creates no business effects.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <LabPill tone="info">Test only · no effects</LabPill>
            <LabPill tone="neutral">Version {agent.activeRevision ?? agent.configRevision}</LabPill>
            {template ? <LabPill tone="neutral">{template.name}</LabPill> : null}
          </div>
          <label className="agent-field">
            Test request
            <Textarea
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setError("");
                setPreview(null);
              }}
              placeholder={template?.sampleInput ?? "Describe a request for this agent…"}
              className="min-h-20"
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={runPreview}>
              <Play className="size-3.5" />
              Preview test
            </Button>
            {preview ? (
              <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
                Edit test
              </Button>
            ) : null}
          </div>

          {preview ? (
            <div className="lab-section-stack" aria-label="Test preview">
              <section className="lab-glass-card space-y-2">
                <h3 className="text-sm font-semibold">Preview result</h3>
                <p className="text-xs text-muted-foreground">{preview.input}</p>
                <div className="flex flex-wrap gap-1.5">
                  <LabPill tone="neutral">
                    Est. R{(preview.estimatedCostMinor / 100).toFixed(2)} simulated
                  </LabPill>
                  <LabPill tone="neutral">{preview.estimatedUnits} usage units</LabPill>
                  <LabPill tone={preview.valid ? "success" : "warning"}>
                    {preview.valid ? "Ready to activate" : "Needs configuration"}
                  </LabPill>
                </div>
                {preview.errors.length ? (
                  <ul className="space-y-1 text-xs text-destructive" role="alert">
                    {preview.errors.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>

              <section className="lab-glass-card space-y-2">
                <h3 className="text-sm font-semibold">Evidence used</h3>
                {preview.evidence.length ? (
                  <ul className="agent-evidence-list">
                    {preview.evidence.map((item) => (
                      <li key={item.id}>
                        <span className="font-medium text-foreground">{item.label}</span>
                        <span className="text-muted-foreground"> · {item.source}</span>
                        <span className="block text-[11px] text-muted-foreground">{item.detail}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No connected knowledge sources are enabled. Add one before activation.
                  </p>
                )}
              </section>

              <section className="lab-glass-card space-y-2">
                <h3 className="text-sm font-semibold">Proposed actions</h3>
                {preview.actions.length ? (
                  <div className="grid gap-2">
                    {preview.actions.map((action) => (
                      <div
                        key={action.kind}
                        className="agent-action-block"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-xs text-foreground">{action.label}</strong>
                          <LabPill
                            tone={
                              action.permission === "denied"
                                ? "neutral"
                                : action.permission === "approval"
                                  ? "warning"
                                  : "success"
                            }
                          >
                            {levelLabelFor(action.kind, action.permission)}
                          </LabPill>
                        </div>
                        <p className="text-xs text-muted-foreground">{action.detail}</p>
                        <p className="text-[11px] text-muted-foreground">{action.effect}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    This request returns advice only; no business action is proposed.
                  </p>
                )}
              </section>

              <section className="lab-glass-card space-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldCheck className="size-3.5" /> Restrictions &amp; escalation
                </h3>
                {preview.restrictions.length ? (
                  <ul className="agent-mini-list">
                    {preview.restrictions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No additional restrictions beyond the access settings.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{preview.escalation}</p>
              </section>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
