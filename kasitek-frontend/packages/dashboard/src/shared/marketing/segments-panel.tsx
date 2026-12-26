import * as React from "react";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { LabPill, LabStatStrip } from "@/shared/components/lab-page";
import { Plus, Trash2 } from "@/shared/icons";
import { useMarketingStore } from "./marketing-store";
import {
  condition,
  defaultSegmentDefinition,
  duplicateSegment,
  evaluateNode,
  evaluateSegment,
  fieldLabel,
  group,
  operatorLabel,
  previewSegmentRecalculation,
  recalculateSegment,
  segmentUsage,
  type MarketingSegment,
  type SegmentCondition,
  type SegmentConditionField,
  type SegmentConditionOperator,
  type SegmentGroup,
  type SegmentNode,
} from "./segments";

const EMPTY_VALUE = "__empty__";

const conditionFields: SegmentConditionField[] = [
  "tag",
  "list",
  "product",
  "purchase_count",
  "spend_minor",
  "recency_days",
  "bookings",
  "lead_stage",
  "previous_campaign",
  "last_contact_days",
];

function operatorsFor(field: SegmentConditionField): SegmentConditionOperator[] {
  if (["tag", "list", "product", "lead_stage", "previous_campaign"].includes(field))
    return ["is", "is_not"];
  if (["purchase_count", "spend_minor", "bookings"].includes(field)) return ["gte", "lte"];
  return ["within_days", "older_than_days"];
}

function defaultOperator(field: SegmentConditionField): SegmentConditionOperator {
  return operatorsFor(field)[0];
}

function fieldInputType(field: SegmentConditionField) {
  return ["purchase_count", "spend_minor", "recency_days", "bookings", "last_contact_days"].includes(
    field,
  )
    ? "number"
    : "text";
}

function ConditionEditor({
  item,
  campaigns,
  products,
  onChange,
  onRemove,
}: {
  item: SegmentCondition;
  campaigns: { id: string; name: string }[];
  products: { id: string; name: string }[];
  onChange: (next: SegmentCondition) => void;
  onRemove: () => void;
}) {
  const operators = operatorsFor(item.field);
  const showWindow = ["purchase_count", "spend_minor", "bookings"].includes(item.field);
  const options =
    item.field === "product"
      ? products.map((product) => ({ value: product.id, label: product.name }))
      : item.field === "previous_campaign"
        ? campaigns.map((campaign) => ({ value: campaign.id, label: campaign.name }))
        : item.field === "lead_stage"
          ? ["Lead", "Qualified", "Customer"].map((stage) => ({ value: stage, label: stage }))
          : null;
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-background/60 p-2 text-xs">
      <label className="grid gap-1">
        Condition
        <Select
          value={item.field}
          onValueChange={(value) => {
            const field = value as SegmentConditionField;
            const operator = defaultOperator(field);
            onChange({
              ...item,
              field,
              operator,
              value: fieldInputType(field) === "number" ? 1 : "",
              windowDays: undefined,
            });
          }}
        >
          <SelectTrigger className="h-9 w-full text-xs" aria-label="Condition field">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {conditionFields.map((field) => (
              <SelectItem key={field} value={field}>
                {fieldLabel(field)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <label className="grid gap-1">
        Operator
        <Select
          value={item.operator}
          onValueChange={(value) =>
            onChange({ ...item, operator: value as SegmentConditionOperator })
          }
        >
          <SelectTrigger className="h-9 w-full text-xs" aria-label="Condition operator">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {operators.map((operator) => (
              <SelectItem key={operator} value={operator}>
                {operatorLabel(operator)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <label className="grid min-w-[140px] flex-1 gap-1">
        Value
        {options ? (
          <Select
            value={String(item.value) === "" ? EMPTY_VALUE : String(item.value)}
            onValueChange={(value) =>
              onChange({ ...item, value: value === EMPTY_VALUE ? "" : value })
            }
          >
            <SelectTrigger className="h-9 w-full text-xs" aria-label="Value">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EMPTY_VALUE}>Choose…</SelectItem>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            aria-label="Condition value"
            className="h-9 text-xs"
            type={fieldInputType(item.field)}
            step={item.field === "spend_minor" ? "0.01" : "1"}
            min={fieldInputType(item.field) === "number" ? 0 : undefined}
            value={
              item.field === "spend_minor" && typeof item.value === "number"
                ? item.value / 100
                : String(item.value)
            }
            placeholder={
              item.field === "spend_minor"
                ? "Amount in rand"
                : item.field === "tag"
                  ? "customer"
                  : item.field === "list"
                    ? "Workshop attendees"
                    : "Value"
            }
            onChange={(event) => {
              if (fieldInputType(item.field) === "number") {
                const raw = Number(event.target.value);
                onChange({
                  ...item,
                  value: item.field === "spend_minor" ? Math.round(raw * 100) : raw,
                });
              } else {
                onChange({ ...item, value: event.target.value });
              }
            }}
          />
        )}
      </label>
      {showWindow && (
        <label className="grid w-24 gap-1">
          In days
          <Input
            className="h-9 text-xs"
            type="number"
            min={0}
            placeholder="Any"
            value={item.windowDays ?? ""}
            onChange={(event) =>
              onChange({
                ...item,
                windowDays: event.target.value === "" ? undefined : Number(event.target.value),
              })
            }
          />
        </label>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label="Remove condition"
        onClick={onRemove}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}

function GroupEditor({
  group: current,
  depth,
  campaigns,
  products,
  onChange,
}: {
  group: SegmentGroup;
  depth: number;
  campaigns: { id: string; name: string }[];
  products: { id: string; name: string }[];
  onChange: (next: SegmentGroup) => void;
}) {
  const setChild = (index: number, node: SegmentNode) => {
    const children = [...current.children];
    children[index] = node;
    onChange({ ...current, children });
  };
  const setExclusion = (index: number, node: SegmentNode) => {
    const exclude = [...(current.exclude ?? [])];
    exclude[index] = node;
    onChange({ ...current, exclude });
  };
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <label className="flex items-center gap-2">
          Match
          <Select
            value={current.match}
            onValueChange={(value) =>
              onChange({ ...current, match: value as "all" | "any" })
            }
          >
            <SelectTrigger className="h-8" aria-label="Match">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All conditions</SelectItem>
              <SelectItem value="any">Any condition</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({
                ...current,
                children: [
                  ...current.children,
                  condition(depth === 0 ? "tag" : "purchase_count", depth === 0 ? "is" : "gte", depth === 0 ? "vip" : 1),
                ],
              })
            }
          >
            Add condition
          </Button>
          {depth < 2 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                onChange({
                  ...current,
                  children: [...current.children, group("any", [condition("tag", "is", "customer")])],
                })
              }
            >
              Add subgroup
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              onChange({
                ...current,
                exclude: [...(current.exclude ?? []), condition("tag", "is", "vip")],
              })
            }
          >
            Add exclusion
          </Button>
        </div>
      </div>
      {current.children.map((node, index) =>
        node.kind === "condition" ? (
          <ConditionEditor
            key={node.id}
            item={node}
            campaigns={campaigns}
            products={products}
            onChange={(next) => setChild(index, next)}
            onRemove={() =>
              onChange({ ...current, children: current.children.filter((_, i) => i !== index) })
            }
          />
        ) : (
          <div key={node.id ?? index} className="space-y-2">
            <GroupEditor
              group={node}
              depth={depth + 1}
              campaigns={campaigns}
              products={products}
              onChange={(next) => setChild(index, next)}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange({ ...current, children: current.children.filter((_, i) => i !== index) })
              }
            >
              Remove subgroup
            </Button>
          </div>
        ),
      )}
      {current.children.length === 0 && (
        <p className="text-xs text-muted-foreground">No include conditions yet.</p>
      )}
      {(current.exclude ?? []).length > 0 && (
        <div className="space-y-2 border-t pt-2">
          <p className="text-xs font-medium">Exclusions · must not match</p>
          {(current.exclude ?? []).map((node, index) =>
            node.kind === "condition" ? (
              <ConditionEditor
                key={node.id}
                item={node}
                campaigns={campaigns}
                products={products}
                onChange={(next) => setExclusion(index, next)}
                onRemove={() =>
                  onChange({
                    ...current,
                    exclude: (current.exclude ?? []).filter((_, i) => i !== index),
                  })
                }
              />
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

type EditorState = {
  id?: string;
  name: string;
  description: string;
  owner: string;
  mode: "fixed" | "dynamic";
  definition: SegmentGroup;
  lastEvaluatedAt?: number;
  createdAt?: number;
  fixedContactIds?: string[];
  lastSnapshotIds?: string[];
};

function newEditor(owner: string): EditorState {
  return {
    name: "",
    description: "",
    owner,
    mode: "dynamic",
    definition: defaultSegmentDefinition(),
  };
}

export function SegmentsPanel() {
  const { state, mutate, now } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [editor, setEditor] = React.useState<EditorState | null>(null);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const segments = state.segments;
  const previewSegment = segments.find((segment) => segment.id === previewId) ?? null;
  const preview = previewSegment ? evaluateSegment(state, previewSegment) : null;
  const recalculation = previewSegment
    ? previewSegmentRecalculation(state, previewSegment)
    : null;
  const campaigns = state.campaigns.map((campaign) => ({ id: campaign.id, name: campaign.name }));
  const products = state.products.map((product) => ({ id: product.id, name: product.name }));

  function saveEditor() {
    if (!editor) return;
    const name = editor.name.trim();
    if (!name) {
      toast.error("Enter a segment name.");
      return;
    }
    if (!editor.definition.children.length) {
      toast.error("Add at least one condition or subgroup.");
      return;
    }
    const saved = mutate(editor.id ? "Updated segment · " + name : "Created segment · " + name, (d) => {
      if (editor.id) {
        const existing = d.segments.find((segment) => segment.id === editor.id);
        if (!existing) throw Error("Segment no longer available.");
        Object.assign(existing, {
          name,
          description: editor.description.trim(),
          owner: editor.owner.trim() || "You",
          mode: editor.mode,
          definition: editor.definition,
        });
        return;
      }
      const created: MarketingSegment = {
        id: `segment_${crypto.randomUUID()}`,
        name,
        description: editor.description.trim(),
        owner: editor.owner.trim() || "You",
        mode: editor.mode,
        definition: editor.definition,
        createdAt: d.now,
        lastSnapshotIds: [],
      };
      const matchingIds = d.delivery.contacts
        .filter((contact) => evaluateNode(d, contact, created.definition).matched)
        .map((contact) => contact.id);
      if (created.mode === "fixed") created.fixedContactIds = matchingIds;
      created.lastSnapshotIds = matchingIds;
      d.segments.unshift(created);
    });
    if (saved) {
      toast.success(editor.id ? "Segment updated." : "Segment created.");
      setEditor(null);
    }
  }

  async function archive(segment: MarketingSegment) {
    const usage = segmentUsage(state, segment.id);
    if (usage > 0) {
      toast.error(
        `Remove ${segment.name} from ${usage} audience${usage === 1 ? "" : "s"} before archiving.`,
      );
      return;
    }
    if (
      !(await confirm({
        title: segment.archived ? "Restore segment?" : "Archive segment?",
        description: segment.name,
        confirmLabel: segment.archived ? "Restore" : "Archive",
        variant: segment.archived ? "default" : "destructive",
      }))
    )
      return;
    if (
      mutate((segment.archived ? "Restored segment · " : "Archived segment · ") + segment.name, (d) => {
        const target = d.segments.find((item) => item.id === segment.id);
        if (target) target.archived = !segment.archived;
      })
    )
      toast.success(segment.archived ? "Segment restored." : "Segment archived.");
  }

  function duplicate(segment: MarketingSegment) {
    if (
      mutate("Duplicated segment · " + segment.name, (d) => {
        const copy = duplicateSegment(segment, segment.name + " copy");
        copy.createdAt = d.now;
        copy.lastEvaluatedAt = d.now;
        const current = d.delivery.contacts
          .filter((contact) => evaluateNode(d, contact, copy.definition).matched)
          .map((contact) => contact.id);
        copy.lastSnapshotIds = current;
        if (copy.mode === "fixed") copy.fixedContactIds = current;
        d.segments.unshift(copy);
      })
    )
      toast.success("Segment duplicated.");
  }

  return (
    <section className="lab-section-stack" aria-label="Saved segments">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Saved segments</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Reusable audience definitions. Fixed membership never expands until an explicit
            recalculation; current consent and eligibility still apply at send time.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditor(newEditor("You"))}>
          <Plus className="size-4" />
          New segment
        </Button>
      </div>

      {segments.length === 0 ? (
        <div className="lab-glass-card text-sm text-muted-foreground">No segments yet.</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {segments.map((segment) => {
            const evaluation = evaluateSegment(state, segment);
            const usage = segmentUsage(state, segment.id);
            return (
              <article
                key={segment.id}
                className="lab-glass-card flex flex-col justify-between gap-3"
                data-segment={segment.id}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm text-foreground">{segment.name}</strong>
                    <div className="flex flex-wrap gap-1">
                      <LabPill tone={segment.mode === "fixed" ? "info" : "success"}>
                        {segment.mode === "fixed" ? "Fixed membership" : "Dynamic"}
                      </LabPill>
                      {segment.archived && <LabPill tone="neutral">Archived</LabPill>}
                    </div>
                  </div>
                  {segment.description && (
                    <p className="text-xs text-muted-foreground">{segment.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {evaluation.matchedCount} matched · {evaluation.suppressedCount} suppressed · Owner{" "}
                    {segment.owner} · Used by {usage} audience{usage === 1 ? "" : "s"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {segment.lastEvaluatedAt
                      ? `Last evaluated ${new Date(segment.lastEvaluatedAt).toLocaleString()}`
                      : "Not evaluated yet"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" onClick={() => setPreviewId(segment.id)}>
                    Preview matches
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditor({
                        ...segment,
                        description: segment.description ?? "",
                      })
                    }
                  >
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => duplicate(segment)}>
                    Duplicate
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void archive(segment)}>
                    {segment.archived ? "Restore" : "Archive"}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(editor)} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editor?.id ? "Edit segment" : "New segment"}</DialogTitle>
            <DialogDescription>
              Build nested all/any rules and exclusions. Preview matched contacts and why they match.
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <div className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  Name
                  <Input
                    value={editor.name}
                    onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                    placeholder="VIP customers"
                  />
                </label>
                <label className="grid gap-1">
                  Owner
                  <Input
                    value={editor.owner}
                    onChange={(event) => setEditor({ ...editor, owner: event.target.value })}
                    placeholder="Maya"
                  />
                </label>
                <label className="grid gap-1 sm:col-span-2">
                  Description
                  <Input
                    value={editor.description}
                    onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                    placeholder="Who belongs in this segment"
                  />
                </label>
                <label className="grid gap-1">
                  Membership
                  <Select
                    value={editor.mode}
                    onValueChange={(value) =>
                      setEditor({
                        ...editor,
                        mode: value as "fixed" | "dynamic",
                      })
                    }
                  >
                    <SelectTrigger className="h-9 w-full" aria-label="Membership">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dynamic">Dynamic · explicitly recalculated</SelectItem>
                      <SelectItem value="fixed">Fixed reviewed membership</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <GroupEditor
                group={editor.definition}
                depth={0}
                campaigns={campaigns}
                products={products}
                onChange={(definition) => setEditor({ ...editor, definition })}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditor(null)}>
              Cancel
            </Button>
            <Button onClick={saveEditor}>Save segment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(previewSegment)} onOpenChange={(open) => !open && setPreviewId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{previewSegment?.name ?? "Segment preview"}</DialogTitle>
            <DialogDescription>
              {previewSegment?.mode === "fixed"
                ? "Fixed membership includes only reviewed contacts until recalculated."
                : "Dynamic segment recalculates against shared contact records."}{" "}
              Consent and channel eligibility are applied again at send time.
            </DialogDescription>
          </DialogHeader>
          {preview && previewSegment && recalculation && (
            <div className="space-y-4 text-xs">
              <LabStatStrip
                items={[
                  { label: "Matched", value: preview.matchedCount },
                  { label: "Suppressed", value: preview.suppressedCount },
                  {
                    label: "Last evaluated",
                    value: previewSegment.lastEvaluatedAt
                      ? new Date(previewSegment.lastEvaluatedAt).toLocaleDateString()
                      : "Never",
                  },
                ]}
              />
              <div className="rounded-lg border p-3">
                <p className="font-medium">Recalculation preview</p>
                <p className="mt-1 text-muted-foreground">
                  Added {recalculation.added.length} · Removed {recalculation.removed.length} ·
                  Unchanged {recalculation.unchanged.length} · Suppressed{" "}
                  {recalculation.suppressed.length}
                </p>
                {recalculation.suppressed.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    Suppressed contacts remain in membership metadata but are excluded from sends.
                  </p>
                )}
                <Button
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    if (
                      mutate("Recalculated segment · " + previewSegment.name, (d) => {
                        recalculateSegment(d, previewSegment.id);
                      })
                    )
                      toast.success(
                        previewSegment.mode === "fixed"
                          ? "Fixed membership updated."
                          : "Dynamic segment recalculated.",
                      );
                  }}
                >
                  {previewSegment.mode === "fixed"
                    ? "Apply fixed membership"
                    : "Apply dynamic recalculation"}
                </Button>
              </div>
              <div className="max-h-80 divide-y overflow-auto rounded-lg border">
                {preview.rows.map((row) => (
                  <div key={row.contact.id} className="space-y-1 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <strong>
                        {row.contact.name}
                        {!row.contact.consent ? " · opted out" : ""}
                      </strong>
                      <LabPill tone={row.matched ? "success" : "neutral"}>
                        {row.matched ? "Matched" : "Not matched"}
                      </LabPill>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                      {row.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                {!preview.rows.length && (
                  <p className="p-3 text-sm text-muted-foreground">No contacts in this workspace.</p>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
