"use client";

import * as React from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export interface PaginationProps {
  /** Current page, one-based. */
  page: number;
  /** Total number of pages. Optional when `total` and `pageSize` are provided. */
  pageCount?: number;
  total?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  siblingCount?: number;
  label?: string;
  showStatus?: boolean;
  disabled?: boolean;
  className?: string;
}

type PageEntry = number | "ellipsis-start" | "ellipsis-end";

function paginationEntries(
  current: number,
  count: number,
  sibling: number,
): PageEntry[] {
  const pages = new Set<number>([1, count, current]);
  for (let offset = 1; offset <= sibling; offset += 1) {
    if (current - offset >= 1) pages.add(current - offset);
    if (current + offset <= count) pages.add(current + offset);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const entries: PageEntry[] = [];
  let previous = 0;
  for (const value of sorted) {
    if (previous && value - previous > 1) {
      entries.push(previous === 1 ? "ellipsis-start" : "ellipsis-end");
    }
    entries.push(value);
    previous = value;
  }
  return entries;
}

/**
 * Shared Pagination adapter. Delegates to the design system's tokenized
 * Pagination inside the pilot scope and keeps an accessible fallback outside.
 */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  onPageChange,
  siblingCount = 1,
  label = "Pagination",
  showStatus = true,
  disabled = false,
  className,
}: PaginationProps) {
  const kit = useDesignPilotKit();
  const resolvedCount =
    pageCount !== undefined
      ? pageCount
      : total !== undefined && pageSize !== undefined && pageSize > 0
        ? Math.max(1, Math.ceil(total / pageSize))
        : 1;

  if (kit) {
    return (
      <div data-slot="pagination">
        <kit.Pagination
          page={page}
          pageCount={resolvedCount}
          onPageChange={onPageChange}
          siblingCount={siblingCount}
          label={label}
          showStatus={showStatus}
          disabled={disabled}
          className={className}
        />
      </div>
    );
  }

  const count = Math.max(1, Math.floor(resolvedCount) || 1);
  const current = Math.min(Math.max(1, Math.floor(page) || 1), count);
  const sibling = Math.max(0, Math.floor(siblingCount) || 0);
  const entries = paginationEntries(current, count, sibling);
  const change = (next: number) => {
    if (disabled || next < 1 || next > count || next === current) return;
    onPageChange?.(next);
  };

  return (
    <div
      data-slot="pagination"
      className={cn("flex flex-wrap items-center justify-between gap-2", className)}
    >
      {showStatus ? (
        <span role="status" className="text-sm text-muted-foreground">
          Page {current} of {count}
        </span>
      ) : null}
      <nav aria-label={label}>
        <ul className="flex items-center gap-1">
          <li>
            <button
              type="button"
              className="rounded border px-2 py-1 text-sm"
              aria-label="Previous page"
              disabled={disabled || current <= 1}
              onClick={() => change(current - 1)}
            >
              Previous
            </button>
          </li>
          {entries.map((entry, index) =>
            typeof entry === "number" ? (
              <li key={`page-${entry}`}>
                <button
                  type="button"
                  className="rounded border px-2 py-1 text-sm"
                  aria-label={`Page ${entry}`}
                  aria-current={entry === current ? "page" : undefined}
                  disabled={disabled}
                  onClick={() => change(entry)}
                >
                  {entry}
                </button>
              </li>
            ) : (
              <li key={`${entry}-${index}`} aria-hidden="true" className="px-1">
                …
              </li>
            ),
          )}
          <li>
            <button
              type="button"
              className="rounded border px-2 py-1 text-sm"
              aria-label="Next page"
              disabled={disabled || current >= count}
              onClick={() => change(current + 1)}
            >
              Next
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
