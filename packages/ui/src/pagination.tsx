"use client";

import * as React from "react";

import { useDesignKit } from "./pilot-kit.js";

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

/**
 * Shared Pagination adapter. Delegates to the design system's tokenized
 * Pagination through the shared design provider.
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
  const kit = useDesignKit();
  const resolvedCount =
    pageCount !== undefined
      ? pageCount
      : total !== undefined && pageSize !== undefined && pageSize > 0
        ? Math.max(1, Math.ceil(total / pageSize))
        : 1;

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
