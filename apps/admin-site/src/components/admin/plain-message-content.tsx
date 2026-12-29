import * as React from "react";

const citationPattern = /\[(E(?:[a-f0-9]{32}|[0-9]+))\]/g;

/** Citation labels are stable evidence handles; number them for display only. */
export function numberedCitations(text: string): string {
  const numbers = new Map<string, number>();
  for (const match of text.matchAll(citationPattern)) if (!numbers.has(match[1]!)) numbers.set(match[1]!, numbers.size + 1);
  return text.replace(citationPattern, (_match, label: string) => `[${numbers.get(label)}]`);
}

/** Local plain-text renderer for Admin conversation messages; keeps evidence citations stable. */
export function PlainMessageContent({ text }: { text: string }) {
  return React.createElement(
    "p",
    { className: "whitespace-pre-wrap break-words text-sm leading-7 [overflow-wrap:anywhere]" },
    numberedCitations(text),
  );
}
