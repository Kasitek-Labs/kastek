import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { endpointHost } from "../../providerConnections";
import {
  connectionAccountLabel,
  defaultDiscoverySelection,
  discoveryDiffSummary,
  discoveryEffectLabel,
  discoveryEffectTone,
  discoveryToolMatchesSearch,
  formatTimestamp,
  reconcileDiscoverySelection,
} from "./helpers";
import type { DiscoveryReviewState } from "./types";

interface DiscoveryReviewDialogProps {
  review: DiscoveryReviewState | null;
  canManage: boolean;
  busy: "accept" | "reject" | null;
  onClose: () => void;
  onRefresh: () => unknown | Promise<unknown>;
  onAccept: (names: string[]) => unknown | Promise<unknown>;
  onReject: () => unknown | Promise<unknown>;
}

export function DiscoveryReviewDialog({
  review,
  canManage,
  busy,
  onClose,
  onRefresh,
  onAccept,
  onReject,
}: DiscoveryReviewDialogProps) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmChanged, setConfirmChanged] = useState(false);

  const pending = review?.state?.pending ?? null;
  const accepted = review?.state?.accepted ?? null;
  const snapshotKey = pending && review ? `${review.connection.id}:${pending.id}:${pending.digest}` : "";
  const previousSnapshotRef = useRef<{ key: string; connectionId: string }>({
    key: "",
    connectionId: "",
  });
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useEffect(() => {
    if (!pending || !review) {
      setSelected([]);
      setConfirmChanged(false);
      setSearch("");
      previousSnapshotRef.current = { key: "", connectionId: "" };
      return;
    }
    if (previousSnapshotRef.current.key === snapshotKey) return;
    const sameConnection =
      previousSnapshotRef.current.connectionId === review.connection.id &&
      previousSnapshotRef.current.key !== "";
    const next = sameConnection
      ? reconcileDiscoverySelection(pending, selectedRef.current, pending.diff)
      : defaultDiscoverySelection(pending, accepted);
    previousSnapshotRef.current = { key: snapshotKey, connectionId: review.connection.id };
    setSelected(next);
    setConfirmChanged(false);
    setSearch("");
  }, [snapshotKey, pending, accepted, review]);

  const diff = pending?.diff ?? review?.state?.diff ?? null;
  const diffSummary = useMemo(() => discoveryDiffSummary(diff), [diff]);
  const addedNames = useMemo(() => new Set(diff?.added.map((entry) => entry.name) ?? []), [diff]);
  const changedEntries = useMemo(
    () => new Map(diff?.changed.map((entry) => [entry.name, entry]) ?? []),
    [diff],
  );
  const tools = pending?.tools ?? accepted?.tools ?? [];
  const filteredTools = useMemo(
    () => tools.filter((tool) => discoveryToolMatchesSearch(tool, search)),
    [tools, search],
  );
  const visibleNames = filteredTools.map((tool) => tool.name);
  const allVisibleSelected =
    visibleNames.length > 0 && visibleNames.every((name) => selected.includes(name));
  const isBusy = busy !== null || Boolean(review?.refreshing);
  const disabled = !canManage || isBusy;

  const toggleTool = (name: string) => {
    if (disabled) return;
    setSelected((current) =>
      current.includes(name) ? current.filter((entry) => entry !== name) : [...current, name],
    );
  };

  const toggleAllVisible = () => {
    if (disabled) return;
    setSelected((current) => {
      if (allVisibleSelected) {
        return current.filter((name) => !visibleNames.includes(name));
      }
      return [...new Set([...current, ...visibleNames])];
    });
  };

  const acceptDisabled =
    !canManage ||
    isBusy ||
    !pending ||
    (pending.tools.length > 0 && selected.length === 0) ||
    (diffSummary.changed > 0 && !confirmChanged);

  const account = review ? connectionAccountLabel(review.connection) : null;
  const host = review ? endpointHost(review.connection.serverUrl) : "";
  const connectionRisk =
    review && typeof review.connection.authConfig.risk === "string"
      ? review.connection.authConfig.risk
      : null;

  return (
    <Dialog
      open={review !== null}
      onOpenChange={(next) => {
        if (!next && !isBusy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {review
              ? pending
                ? `Review tools · ${review.connection.name}`
                : `Tools · ${review.connection.name}`
              : "Tools"}
          </DialogTitle>
          {review ? (
            <DialogDescription>
              {[
                account ? `Account: ${account}` : null,
                host,
                connectionRisk ? `Connection risk: ${connectionRisk}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {review?.error ? (
          <Notice tone="error" role="alert">
            <div className="row-between wrap" style={{ gap: 8 }}>
              <span>{review.error}</span>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRefresh()}
                  disabled={isBusy}
                >
                  <Icon name="RefreshCw" size={12} /> Retry
                </Button>
              ) : null}
            </div>
          </Notice>
        ) : null}

        {review?.loading ? (
          <Loading label="Loading discovery…" />
        ) : review?.state && pending ? (
          <div className="stack" style={{ gap: 10 }}>
            {review.state.affectedDeployments.length > 0 ? (
              <Notice tone="warning" role="status">
                Used by{" "}
                {review.state.affectedDeployments
                  .map((entry) => `${entry.agentName} / ${entry.deploymentName}`)
                  .join(", ")}
                .
              </Notice>
            ) : null}

            <div className="provider-capability-row">
              <StatusPill
                status="added"
                tone="success"
                label={`${diffSummary.added} added`}
              />
              <StatusPill
                status="changed"
                tone={diffSummary.changed > 0 ? "warning" : "neutral"}
                label={`${diffSummary.changed} changed`}
              />
              <StatusPill
                status="removed"
                tone={diffSummary.removed > 0 ? "warning" : "neutral"}
                label={`${diffSummary.removed} removed`}
              />
              <StatusPill
                status="unchanged"
                tone="neutral"
                label={`${diffSummary.unchanged} unchanged`}
              />
            </div>

            {diffSummary.changed > 0 ? (
              <Notice tone={diffSummary.hasBreakingChanges ? "error" : "warning"} role="status">
                {diffSummary.hasBreakingChanges
                  ? "Changed capabilities include breaking input changes. Review each changed tool."
                  : "Capabilities changed. Review each changed tool before accepting."}
              </Notice>
            ) : null}

            {diff && diff.removed.length > 0 ? (
              <div className="muted-box">
                <div className="field-label" style={{ marginBottom: 4 }}>
                  Removed tools
                </div>
                <div className="cell-sub mono">
                  {diff.removed.map((entry) => entry.name).join(", ")}
                </div>
              </div>
            ) : null}

            <div className="tool-discovery-toolbar">
              <div className="search-field">
                <Icon name="Search" size={14} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search tools"
                  aria-label="Search discovered tools"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="cell-sub">
                  {filteredTools.length === tools.length
                    ? `${tools.length} tool${tools.length === 1 ? "" : "s"}`
                    : `${filteredTools.length} of ${tools.length}`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={toggleAllVisible}
                  disabled={disabled || filteredTools.length === 0}
                >
                  {allVisibleSelected ? "Clear" : "Select all"}
                </Button>
              </div>
            </div>

            {tools.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                No tools returned.
              </p>
            ) : filteredTools.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                No matching tools.
              </p>
            ) : (
              <div
                className="tool-discovery-tool-list"
                role="group"
                aria-label="Discovered tools"
              >
                {filteredTools.map((tool) => {
                  const id = `discovery-tool-${tool.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
                  const changed = changedEntries.get(tool.name);
                  const added = addedNames.has(tool.name);
                  return (
                    <label key={tool.name} htmlFor={id} className="tool-discovery-tool-row">
                      <Checkbox
                        id={id}
                        checked={selected.includes(tool.name)}
                        onCheckedChange={() => toggleTool(tool.name)}
                        disabled={disabled}
                      />
                      <span className="tool-discovery-tool-main">
                        <span className="tool-discovery-tool-title">
                          <span className="mono">{tool.name}</span>
                          {tool.title && tool.title !== tool.name ? (
                            <span className="faint">{tool.title}</span>
                          ) : null}
                          {added ? (
                            <StatusPill status="new" tone="success" label="New" />
                          ) : null}
                          {changed ? (
                            <StatusPill
                              status="changed"
                              tone={changed.incompatible ? "danger" : "warning"}
                              label={changed.incompatible ? "Breaking" : "Changed"}
                            />
                          ) : null}
                        </span>
                        {tool.description ? (
                          <span className="cell-sub">{tool.description}</span>
                        ) : null}
                      </span>
                      <StatusPill
                        status={`effect-${tool.effect}`}
                        tone={discoveryEffectTone(tool.effect)}
                        label={discoveryEffectLabel(tool.effect)}
                      />
                    </label>
                  );
                })}
              </div>
            )}

            {diffSummary.changed > 0 ? (
              <div className="row" style={{ gap: 8, alignItems: "center" }}>
                <Checkbox
                  id="discovery-confirm-changed"
                  checked={confirmChanged}
                  onCheckedChange={(checked) => setConfirmChanged(checked === true)}
                  disabled={disabled}
                />
                <Label htmlFor="discovery-confirm-changed">I reviewed changed tools</Label>
              </div>
            ) : null}
          </div>
        ) : review?.state && accepted ? (
          <div className="stack" style={{ gap: 10 }}>
            <Notice tone="info" role="status">
              No pending changes.
              {accepted.acceptedAt ? ` Accepted ${formatTimestamp(accepted.acceptedAt)}.` : ""}
            </Notice>
            <div className="tool-discovery-toolbar">
              <div className="search-field">
                <Icon name="Search" size={14} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search tools"
                  aria-label="Search accepted tools"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <span className="cell-sub">
                {filteredTools.length === tools.length
                  ? `${tools.length} tool${tools.length === 1 ? "" : "s"}`
                  : `${filteredTools.length} of ${tools.length}`}
              </span>
            </div>
            {tools.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                No tools accepted.
              </p>
            ) : filteredTools.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                No matching tools.
              </p>
            ) : (
              <div
                className="tool-discovery-tool-list"
                role="group"
                aria-label="Accepted tools"
              >
                {filteredTools.map((tool) => (
                  <div key={tool.name} className="tool-discovery-tool-row">
                    <span className="tool-discovery-tool-main">
                      <span className="tool-discovery-tool-title">
                        <span className="mono">{tool.name}</span>
                        {tool.title && tool.title !== tool.name ? (
                          <span className="faint">{tool.title}</span>
                        ) : null}
                      </span>
                      {tool.description ? (
                        <span className="cell-sub">{tool.description}</span>
                      ) : null}
                    </span>
                    <StatusPill
                      status={`effect-${tool.effect}`}
                      tone={discoveryEffectTone(tool.effect)}
                      label={discoveryEffectLabel(tool.effect)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : review && !review.loading ? (
          <EmptyState
            title="No tools discovered"
            description="Discover the server's tools before assigning them to agents."
          />
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
            Close
          </Button>
          {pending ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => void onRefresh()}
                disabled={!canManage || isBusy}
              >
                <Icon name="RefreshCw" size={13} />{" "}
                {review?.refreshing ? "Refreshing…" : "Refresh"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void onReject()}
                disabled={!canManage || isBusy}
              >
                {busy === "reject" ? "Rejecting…" : "Reject pending"}
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={() => void onAccept(selected)}
                disabled={acceptDisabled}
              >
                {busy === "accept" ? "Accepting…" : `Accept selected (${selected.length})`}
              </Button>
            </>
          ) : review?.state && accepted ? (
            <Button
              type="button"
              variant="default"
              onClick={() => void onRefresh()}
              disabled={!canManage || isBusy}
            >
              <Icon name="RefreshCw" size={13} />{" "}
              {review?.refreshing ? "Refreshing…" : "Check for changes"}
            </Button>
          ) : review && !review.loading ? (
            <Button
              type="button"
              variant="default"
              onClick={() => void onRefresh()}
              disabled={!canManage || isBusy}
            >
              Discover tools
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
