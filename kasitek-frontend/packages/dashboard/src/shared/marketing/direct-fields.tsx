import { useState } from "react";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { mapping, variables, type SendConfig } from "./delivery-engine";
import type { MarketingDeliverable } from "./marketing-types";
import type { directPreview } from "./direct-preview";

const EMPTY_VALUE = "__empty__";

export function RecipientFields({ item, config, change, preview, selected, select }: {
  item: MarketingDeliverable;
  config: SendConfig;
  change: (next: SendConfig) => void;
  preview: NonNullable<ReturnType<typeof directPreview>>;
  selected: string;
  select: (id: string) => void;
}) {
  return (
    <section className="grid min-w-0 gap-3 rounded-lg border p-3 text-sm" aria-label="Recipient preview">
      {variables(item).map(key => {
        const value = mapping(config, key);
        const update = (partial: Partial<typeof value>) =>
          change({ ...config, fields: { ...config.fields, [key]: { ...value, ...partial } } });
        return <div className="grid min-w-0 gap-2 sm:grid-cols-2" key={key}>
          <label className="grid gap-1 break-all">{'{{' + key + '}}'}
            <Select value={value.field}
              onValueChange={(next) => update({ field: next as typeof value.field })}>
              <SelectTrigger className="w-full" aria-label={key + " source"}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["name", "email", "phone", "city", "literal"].map(field =>
                  <SelectItem key={field} value={field}>{field === "literal" ? "Fixed text" : field}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1">{value.field === "literal" ? "Fixed text" : "Fallback"}
            <Input aria-label={key + " fallback"} value={value.fallback}
              onChange={ev => update({ fallback: ev.target.value })} />
          </label>
        </div>;
      })}
      <label className="grid gap-1">Preview recipient
        <Select
          value={selected || EMPTY_VALUE}
          disabled={!preview.samples.length}
          onValueChange={(next) => select(next === EMPTY_VALUE ? "" : next)}
        >
          <SelectTrigger className="w-full" aria-label="Preview recipient">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {!preview.samples.length && (
              <SelectItem value={EMPTY_VALUE}>No eligible recipients</SelectItem>
            )}
            {preview.samples.map(sample => (
              <SelectItem value={sample.id} key={sample.id}>{sample.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <details>
        <summary className="cursor-pointer">{preview.samples.length} eligible · {preview.total - preview.samples.length} excluded · {preview.reviewed ? "Reviewed audience" : "Audience estimate"}</summary>
        {[...preview.reasons].map(([reason, count]) => <p key={reason}>{reason} · {count}</p>)}
        {preview.optedOutAfterReview.length > 0 && (
          <p className="text-amber-700 dark:text-amber-300">
            Opted out after review · {preview.optedOutAfterReview.join(", ")}
          </p>
        )}
      </details>
      {preview.optedOutAfterReview.length > 0 && (
        <p role="alert" className="text-amber-700 dark:text-amber-300">
          Opted out after review · {preview.optedOutAfterReview.length}
        </p>
      )}
      {preview.blockedReasons.length > 0 && (
        <div role="alert" className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-destructive">
          {preview.blockedReasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </div>
      )}
      {preview.missing.length > 0 && <p role="alert" className="text-destructive">Missing values · {preview.missing.join(", ")}</p>}
      <p className="text-xs text-muted-foreground">{preview.fallbackPolicy}</p>
    </section>
  );
}

export function EmailSections({body, change}: {body: string; change: (next: string) => void}) {
  const [draft, setDraft] = useState(() => body.split("\n\n"));
  const sections = draft.join("\n\n") === body ? draft : body.split("\n\n");
  function update(next: string[]) {
    setDraft(next);
    change(next.join("\n\n"));
  }
  return <div className="grid gap-2">
    {sections.map((section,index) =>
      <div key={index} className="grid gap-1">
        <label>{index ? "Section " + (index + 1) : "Body"}
          <Textarea className="min-h-24" value={section}
            onChange={ev => update(sections.map((part,i) => i === index ? ev.target.value : part))} />
        </label>
        {index > 0 && !section && <Button size="sm" variant="ghost" onClick={() => update(sections.filter((_, i) => i !== index))}>Remove empty section</Button>}
        {index > 0 && <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => {
          const next = [...sections];
          [next[index - 1], next[index]] = [section, sections[index - 1]];
          update(next);
        }}>Move up</Button>}
      </div>)}
    <Button size="sm" variant="outline" className="justify-self-start" onClick={() => update([...sections, ""])}>Add section</Button>
  </div>;
}
