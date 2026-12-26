import * as React from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { capabilities, reuseFields, type ReuseField } from "./channel-capabilities";
import type { MarketingDeliverable as Item } from "./marketing-types";

export function ChannelGuide() {
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Format requirements</summary>
      <p className="my-3 text-xs text-muted-foreground">
        Editors draft and submit. Owners schedule approved work. Previews are approximate.
      </p>
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.values(capabilities).map((row) => (
          <div key={row.account} className="border-t pt-2">
            <dt className="font-medium">
              {row.account} · {row.formats}
            </dt>
            <dd>
              {row.requirements} · {row.media}
            </dd>
            <dd className="text-xs text-muted-foreground">
              {row.preview} → {row.outcome}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function ReuseOptions({
  source,
  selected,
  change,
}: {
  source: Item;
  selected: readonly ReuseField[];
  change: (next: ReuseField[]) => void;
}) {
  const available = [
    source.body,
    source.headline,
    source.ctaLabel,
    source.destinationUrl,
    source.editorial?.mediaIds?.length,
  ];
  return (
    <fieldset className="flex flex-wrap gap-3 text-sm">
      <legend className="mb-2 font-medium">
        Reuse from {source.title} · v{source.version}
      </legend>
      {reuseFields.map((key, i) =>
        available[i] ? (
          <label key={key} className="flex min-h-10 items-center gap-2">
            <Checkbox
              aria-label={key}
              checked={selected.includes(key)}
              onCheckedChange={(checked) =>
                change(checked ? [...selected, key] : selected.filter((k) => k !== key))
              }
            />
            {key}
          </label>
        ) : null,
      )}
    </fieldset>
  );
}

export function ArticleEditor({ body, change }: { body: string; change: (next: string) => void }) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  function wrap(prefix: string, suffix: string, fallback: string) {
    const input = ref.current!;
    const { selectionStart: start, selectionEnd: end } = input;
    const text = body.slice(start, end) || fallback;
    const before = body.slice(0, start);
    const left = prefix === "## " && before && !before.endsWith("\n") ? "\n" + prefix : prefix;
    change(before + left + text + suffix + body.slice(end));
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + left.length, start + left.length + text.length);
    });
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => wrap("## ", "\n", "Heading")}
        >
          Heading
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => wrap("**", "**", "Bold")}>
          Bold
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => wrap("_", "_", "Italic")}>
          Italic
        </Button>
      </div>
      <label className="grid gap-2 text-sm">
        Body
        <Textarea ref={ref} rows={10} value={body} onChange={(e) => change(e.target.value)} />
      </label>
    </div>
  );
}

export function ArticleBody({ body }: { body: string }) {
  return (
    <article className="space-y-2">
      {body.split("\n").map((line, i) => {
        const heading = line.startsWith("## ");
        const Block = heading ? "h3" : "p";
        return (
          <Block key={i} className={heading ? "text-lg font-semibold" : ""}>
            {(heading ? line.slice(3) : line)
              .split(/(\*\*[^*]+\*\*|_[^_]+_)/g)
              .map((part, j) =>
                j % 2 === 0 ? (
                  part
                ) : part.startsWith("**") ? (
                  <strong key={j}>{part.slice(2, -2)}</strong>
                ) : (
                  <em key={j}>{part.slice(1, -1)}</em>
                ),
              )}
            {!line && <br />}
          </Block>
        );
      })}
    </article>
  );
}
