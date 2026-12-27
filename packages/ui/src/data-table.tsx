"use client";

import * as React from "react";
import type { CSSProperties, Key, ReactNode } from "react";
import {
  PiArrowClockwise as RefreshCw,
  PiArrowDown as ArrowDown,
  PiArrowUp as ArrowUp,
  PiArrowsDownUp as ArrowUpDown,
  PiMagnifyingGlass as Search,
  PiSlidersHorizontal as SlidersHorizontal,
  PiWarning as AlertTriangle,
  PiX as X,
} from "react-icons/pi";

import { Button } from "./button.js";
import { Checkbox } from "./checkbox.js";
import { ErrorState } from "./feedback.js";
import { Pagination } from "./pagination.js";
import { Popover } from "./popover.js";
import { Progress } from "./progress.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select.js";
import { Skeleton } from "./skeleton.js";
import { cn } from "./utils.js";

export type Sort<KeyName extends string = string> = {
  key: KeyName;
  direction: "asc" | "desc";
};

export type TableDensity = "comfortable" | "compact";
export type TableAlign = "start" | "center" | "end";

export interface Column<Row, KeyName extends string = string> {
  key: KeyName;
  label: string;
  cell: (row: Row) => ReactNode;
  sortable?: boolean;
  /** Set to false to keep a column visible in the visibility menu. Defaults to true. */
  hideable?: boolean;
  /** Minimum width for the header and body cells, e.g. 160 or "12rem". */
  minWidth?: number | string;
  align?: TableAlign;
}

export interface TableSearch {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  clearLabel?: string;
}

export interface TableFilterOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface TableFilter {
  key: string;
  label: string;
  value: string;
  options: readonly TableFilterOption[];
  onChange: (value: string) => void;
  /** When set, an empty-value option is prepended if options does not include one. */
  allLabel?: string;
  disabled?: boolean;
}

export interface TableColumnVisibility<KeyName extends string = string> {
  visible: readonly KeyName[];
  onChange: (visible: KeyName[]) => void;
}

export interface TableSelection<Row> {
  selectedKeys: ReadonlySet<Key>;
  onChange: (selectedKeys: Set<Key>) => void;
  isRowSelectable?: (row: Row) => boolean;
  rowLabel?: (row: Row) => string;
  selectAllLabel?: string;
  clearLabel?: string;
}

export interface TableBulkAction {
  key: string;
  label: string;
  icon?: ReactNode;
  tone?: "default" | "danger";
  disabled?: boolean;
  onClick: (selectedKeys: ReadonlySet<Key>) => void;
}

export interface TableBulkActions {
  label?: string;
  actions: readonly TableBulkAction[];
}

export interface TablePagination {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  /** Total matching rows. Required for mode="server" so the page count is known. */
  total?: number;
  /** Client mode slices rows locally; server mode renders the supplied page as-is. */
  mode?: "client" | "server";
  /** Accessible name for the pagination navigation. Defaults to "<table label> pagination". */
  label?: string;
}

export interface TableErrorInfo {
  title?: ReactNode;
  description?: ReactNode;
  code?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export interface TablePartialFailure {
  title?: ReactNode;
  message?: ReactNode;
  detail?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export type TableDensityControl =
  | TableDensity
  | {
      value: TableDensity;
      onChange: (density: TableDensity) => void;
      label?: string;
    };

export interface DataTableProps<Row, KeyName extends string = string> {
  label: string;
  rows: readonly Row[];
  columns: readonly Column<Row, KeyName>[];
  rowKey: (row: Row) => Key;
  sort?: Sort<KeyName>;
  onSort?: (sort: Sort<KeyName>) => void;
  empty?: ReactNode;
  /** Controlled row selection. Selected keys may span pages in server mode. */
  selection?: TableSelection<Row>;
  /** Controlled search field. Filtering or fetching stays with the consumer. */
  search?: TableSearch;
  /** Controlled filter selects rendered in the toolbar. */
  filters?: readonly TableFilter[];
  /** Controlled visible column keys. Non-hideable columns always stay visible. */
  columnVisibility?: TableColumnVisibility<KeyName>;
  bulkActions?: TableBulkActions;
  pagination?: TablePagination;
  density?: TableDensityControl;
  loading?: boolean;
  skeletonRows?: number;
  error?: ReactNode | TableErrorInfo | null;
  /** Non-fatal banner shown above rows that did load successfully. */
  partialFailure?: ReactNode | TablePartialFailure | null;
  /** Additional controls rendered at the end of the toolbar. */
  toolbarExtra?: ReactNode;
  className?: string;
}

const ALL_FILTER_VALUE = "__kt_table_all__";

function cellStyle(
  align?: TableAlign,
  minWidth?: number | string,
): CSSProperties | undefined {
  if (!align && minWidth === undefined) return undefined;
  return {
    ...(align ? { textAlign: align } : undefined),
    ...(minWidth !== undefined ? { minWidth } : undefined),
  };
}

function isConfigObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !("$$typeof" in value)
  );
}

function isTableErrorInfo(value: unknown): value is TableErrorInfo {
  return isConfigObject(value);
}

function isPartialFailureInfo(value: unknown): value is TablePartialFailure {
  return isConfigObject(value);
}

/**
 * Shared table adapter with the design system DataTable contract. Uses the
 * shared Radix Select/Popover/Checkbox/Pagination stack so no native top-layer
 * or Popover API surfaces are introduced inside Spectra.
 */
export function DataTable<Row, KeyName extends string = string>({
  label,
  rows,
  columns,
  rowKey,
  sort,
  onSort,
  empty = "No results",
  selection,
  search,
  filters,
  columnVisibility,
  bulkActions,
  pagination,
  density = "comfortable",
  loading = false,
  skeletonRows,
  error,
  partialFailure,
  toolbarExtra,
  className,
}: DataTableProps<Row, KeyName>) {
  const searchId = React.useId();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const lastRowKeyRef = React.useRef<Key | null>(null);
  const shiftKeyRef = React.useRef(false);
  const [announcement, setAnnouncement] = React.useState("");

  const densityValue = typeof density === "string" ? density : density.value;
  const densityChange =
    typeof density === "string" ? undefined : density.onChange;
  const densityLabel =
    typeof density === "string" ? "Density" : (density.label ?? "Density");

  const visibleSet = columnVisibility
    ? new Set(columnVisibility.visible)
    : null;
  const permittedColumns = visibleSet
    ? columns.filter(
        (column) => column.hideable === false || visibleSet.has(column.key),
      )
    : columns;
  const visibleColumns = permittedColumns.length ? permittedColumns : columns;

  const paginationMode = pagination?.mode ?? "client";
  const pageSize = pagination
    ? Math.max(1, Math.floor(pagination.pageSize) || 1)
    : Math.max(1, rows.length);
  let totalRows = rows.length;
  let displayRows: readonly Row[] = rows;
  let currentPage = 1;
  let pageCount = 1;
  if (pagination) {
    totalRows =
      paginationMode === "server"
        ? Math.max(0, Math.floor(pagination.total ?? rows.length))
        : rows.length;
    pageCount = Math.max(1, Math.ceil(totalRows / pageSize));
    currentPage = Math.min(
      Math.max(1, Math.floor(pagination.page) || 1),
      pageCount,
    );
    if (paginationMode === "client") {
      const start = (currentPage - 1) * pageSize;
      displayRows = rows.slice(start, start + pageSize);
    }
  }

  let summary = "";
  if (pagination) {
    if (totalRows === 0) summary = loading ? "Loading…" : "No rows";
    else if (!displayRows.length) summary = `Showing 0 of ${totalRows}`;
    else {
      const start = Math.min(totalRows, (currentPage - 1) * pageSize + 1);
      const end = Math.min(totalRows, start + displayRows.length - 1);
      summary = `Showing ${start}–${end} of ${totalRows}`;
    }
  }

  const pageSizeOptions = pagination
    ? Array.from(
        new Set(
          [...(pagination.pageSizeOptions ?? [10, 20, 50]), pageSize].filter(
            (size) => Number.isFinite(size) && size > 0,
          ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const selectableRows = selection
    ? displayRows.filter(
        (row) => !selection.isRowSelectable || selection.isRowSelectable(row),
      )
    : [];
  const selectableKeys = selection ? selectableRows.map(rowKey) : [];
  const selectedOnPage = selection
    ? selectableKeys.filter((key) => selection.selectedKeys.has(key))
    : [];
  const allSelected =
    selectableKeys.length > 0 &&
    selectedOnPage.length === selectableKeys.length;
  const someSelected = selectedOnPage.length > 0 && !allSelected;

  const hasSelectionColumn = Boolean(selection);
  const colSpan = Math.max(
    1,
    visibleColumns.length + (hasSelectionColumn ? 1 : 0),
  );
  const hasError =
    error !== null && error !== undefined && error !== false && error !== "";
  const errorInfo = hasError && isTableErrorInfo(error) ? error : null;
  const hasPartialFailure =
    partialFailure !== null &&
    partialFailure !== undefined &&
    partialFailure !== false &&
    partialFailure !== "";
  const partialInfo = hasPartialFailure
    ? isPartialFailureInfo(partialFailure)
      ? partialFailure
      : { message: partialFailure }
    : null;

  const showToolbar = Boolean(
    search ||
    (filters && filters.length > 0) ||
    columnVisibility ||
    densityChange ||
    toolbarExtra,
  );

  function toggleAll() {
    if (!selection) return;
    const next = new Set(selection.selectedKeys);
    if (allSelected) {
      for (const key of selectableKeys) next.delete(key);
    } else {
      for (const key of selectableKeys) next.add(key);
    }
    selection.onChange(next);
  }

  function toggleRow(row: Row, shiftKey: boolean) {
    if (!selection) return;
    if (selection.isRowSelectable && !selection.isRowSelectable(row)) return;
    const key = rowKey(row);
    const currentlySelected = selection.selectedKeys.has(key);
    const next = new Set(selection.selectedKeys);

    if (shiftKey && lastRowKeyRef.current !== null) {
      const start = displayRows.findIndex(
        (item) => rowKey(item) === lastRowKeyRef.current,
      );
      const end = displayRows.findIndex((item) => rowKey(item) === key);
      if (start >= 0 && end >= 0) {
        const [from, to] = start <= end ? [start, end] : [end, start];
        for (let index = from; index <= to; index += 1) {
          const candidate = displayRows[index];
          if (
            selection.isRowSelectable &&
            !selection.isRowSelectable(candidate)
          ) {
            continue;
          }
          const candidateKey = rowKey(candidate);
          if (currentlySelected) next.delete(candidateKey);
          else next.add(candidateKey);
        }
        selection.onChange(next);
        lastRowKeyRef.current = key;
        return;
      }
    }

    if (currentlySelected) next.delete(key);
    else next.add(key);
    selection.onChange(next);
    lastRowKeyRef.current = key;
  }

  function clearSelection() {
    if (!selection) return;
    selection.onChange(new Set());
    lastRowKeyRef.current = null;
    setAnnouncement("Selection cleared.");
  }

  function runBulkAction(action: TableBulkAction) {
    if (!selection) return;
    const count = selection.selectedKeys.size;
    action.onClick(new Set(selection.selectedKeys));
    setAnnouncement(
      `${action.label} applied to ${count} selected ${count === 1 ? "row" : "rows"}.`,
    );
  }

  function toggleColumn(column: Column<Row, KeyName>) {
    if (!columnVisibility || column.hideable === false) return;
    const checked = visibleColumns.some((item) => item.key === column.key);
    if (checked && visibleColumns.length <= 1) return;
    const next = new Set(visibleColumns.map((item) => item.key));
    if (checked) next.delete(column.key);
    else next.add(column.key);
    columnVisibility.onChange(
      columns.filter((item) => next.has(item.key)).map((item) => item.key),
    );
  }

  function showAllColumns() {
    columnVisibility?.onChange(columns.map((column) => column.key));
  }

  function clearSearch() {
    search?.onChange("");
    searchRef.current?.focus();
  }

  function handleShellKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.key !== "/" ||
      !search
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }
    event.preventDefault();
    searchRef.current?.focus();
  }

  return (
    <div
      data-slot="data-table"
      className={cn("kt-table-shell", className)}
      data-density={densityValue}
      data-loading={loading ? "true" : undefined}
      onKeyDown={handleShellKeyDown}
    >
      {showToolbar && (
        <div className="kt-table-toolbar">
          {search && (
            <div className="kt-table-search">
              <Search aria-hidden="true" />
              <label className="kt-table-sr" htmlFor={searchId}>
                {search.label ?? "Search table"}
              </label>
              <input
                ref={searchRef}
                id={searchId}
                type="search"
                className="kt-input kt-table-search-input"
                value={search.value}
                placeholder={search.placeholder ?? "Search…"}
                autoComplete="off"
                onChange={(event) => search.onChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && search.value) {
                    event.preventDefault();
                    search.onChange("");
                  }
                }}
              />
              {search.value ? (
                <button
                  type="button"
                  className="kt-table-search-clear"
                  aria-label={search.clearLabel ?? "Clear search"}
                  title={search.clearLabel ?? "Clear search"}
                  onClick={clearSearch}
                >
                  <X aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}
          {filters && filters.length > 0 && (
            <div className="kt-table-filters">
              {filters.map((filter) => {
                const hasEmpty = filter.options.some(
                  (option) => option.value === "",
                );
                const options =
                  filter.allLabel && !hasEmpty
                    ? [{ value: "", label: filter.allLabel }, ...filter.options]
                    : filter.options;
                return (
                  <div key={filter.key} className="kt-table-filter">
                    <span className="kt-table-filter-label">
                      {filter.label}
                    </span>
                    <Select
                      value={
                        filter.value === "" ? ALL_FILTER_VALUE : filter.value
                      }
                      onValueChange={(next) =>
                        filter.onChange(
                          next === ALL_FILTER_VALUE ? "" : next,
                        )
                      }
                      disabled={filter.disabled}
                    >
                      <SelectTrigger
                        size="sm"
                        className="kt-table-select"
                        aria-label={filter.label}
                      >
                        <SelectValue placeholder={filter.label} />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((option, index) => (
                          <SelectItem
                            key={`${option.value}-${index}`}
                            value={
                              option.value === ""
                                ? ALL_FILTER_VALUE
                                : option.value
                            }
                            disabled={option.disabled}
                          >
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          )}
          <div className="kt-table-toolbar-end">
            {densityChange && (
              <div className="kt-table-filter kt-table-density">
                <span className="kt-table-filter-label">{densityLabel}</span>
                <Select
                  value={densityValue}
                  onValueChange={(next) =>
                    densityChange?.(next as TableDensity)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="kt-table-select"
                    aria-label={densityLabel}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="comfortable">Comfortable</SelectItem>
                    <SelectItem value="compact">Compact</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {columnVisibility && (
              <Popover
                placement="bottom-end"
                label="Visible columns"
                trigger={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="kt-table-columns-btn"
                  >
                    <SlidersHorizontal aria-hidden="true" />
                    Columns
                  </Button>
                }
              >
                {({ close }) => (
                  <div className="kt-table-columns">
                    <div className="kt-table-columns-head">
                      <strong>Visible columns</strong>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={visibleColumns.length === columns.length}
                        onClick={showAllColumns}
                      >
                        Show all
                      </Button>
                    </div>
                    <div className="kt-table-columns-list">
                      {columns.map((column) => {
                        const checked = visibleColumns.some(
                          (item) => item.key === column.key,
                        );
                        const fixed = column.hideable === false;
                        const disabled =
                          fixed || (checked && visibleColumns.length <= 1);
                        return (
                          <label
                            key={column.key}
                            className="kt-table-columns-item"
                            onClick={(event) => {
                              if (
                                disabled ||
                                (event.target as HTMLElement | null)?.closest(
                                  '[data-slot="checkbox"]',
                                )
                              ) {
                                return;
                              }
                              toggleColumn(column);
                            }}
                          >
                            <Checkbox
                              aria-label={column.label}
                              checked={checked}
                              disabled={disabled}
                              onCheckedChange={() => toggleColumn(column)}
                            />
                            <span>
                              {column.label}
                              {fixed ? (
                                <span className="kt-table-columns-note">
                                  Always visible
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="kt-table-columns-foot">
                      <span>
                        {visibleColumns.length} of {columns.length} shown
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        onClick={close}
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                )}
              </Popover>
            )}
            {toolbarExtra}
          </div>
        </div>
      )}

      {selection && selection.selectedKeys.size > 0 && (
        <div
          className="kt-table-bulk"
          role="region"
          aria-label={bulkActions?.label ?? "Bulk actions"}
        >
          <span className="kt-table-bulk-count" aria-live="polite">
            {selection.selectedKeys.size} selected
          </span>
          <div className="kt-table-bulk-actions">
            {bulkActions?.actions.map((action) => (
              <Button
                key={action.key}
                type="button"
                size="sm"
                variant={action.tone === "danger" ? "destructive" : "secondary"}
                disabled={action.disabled}
                onClick={() => runBulkAction(action)}
              >
                {action.icon}
                {action.label}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={clearSelection}
            >
              {selection.clearLabel ?? "Clear selection"}
            </Button>
          </div>
        </div>
      )}

      {hasPartialFailure && !hasError && partialInfo && (
        <div className="kt-table-partial" role="status">
          <AlertTriangle aria-hidden="true" />
          <div className="kt-table-partial-copy">
            <strong>
              {partialInfo.title ?? "Some data could not be loaded"}
            </strong>
            {partialInfo.message ? <span>{partialInfo.message}</span> : null}
            {partialInfo.detail ? (
              <span className="kt-table-partial-detail">
                {partialInfo.detail}
              </span>
            ) : null}
          </div>
          {partialInfo.onRetry ? (
            <Button
              type="button"
              size="sm"
              loading={loading}
              onClick={partialInfo.onRetry}
            >
              <RefreshCw aria-hidden="true" />
              {partialInfo.retryLabel ?? "Retry"}
            </Button>
          ) : null}
        </div>
      )}

      {selection || loading ? (
        <div className="kt-table-sr" role="status" aria-live="polite">
          {announcement || (loading ? "Loading table data" : "")}
        </div>
      ) : null}

      {loading && !hasError && displayRows.length > 0 && (
        <div className="kt-table-refresh">
          <Progress aria-label="Refreshing table data" />
        </div>
      )}

      {hasError ? (
        <div className="kt-table-state" role="alert">
          {errorInfo ? (
            <ErrorState
              title={errorInfo.title ?? "Data failed to load"}
              description={errorInfo.description}
              code={errorInfo.code}
              icon={errorInfo.icon}
              actions={
                errorInfo.actions ??
                (errorInfo.onRetry ? (
                  <Button
                    type="button"
                    loading={loading}
                    onClick={errorInfo.onRetry}
                  >
                    <RefreshCw aria-hidden="true" />
                    {errorInfo.retryLabel ?? "Retry"}
                  </Button>
                ) : undefined)
              }
            />
          ) : typeof error === "string" || typeof error === "number" ? (
            <ErrorState title="Data failed to load" description={error} />
          ) : (
            (error as ReactNode)
          )}
        </div>
      ) : (
        <>
          <div
            className="kt-scroll kt-table-scroll"
            tabIndex={0}
            role="region"
            aria-label={label}
            aria-busy={loading || undefined}
          >
            <table className="kt-table" aria-label={label}>
              <thead>
                <tr>
                  {selection && (
                    <th scope="col" className="kt-table-select">
                      <Checkbox
                        aria-label={
                          selection.selectAllLabel ?? "Select all rows"
                        }
                        checked={someSelected ? "indeterminate" : allSelected}
                        disabled={!selectableKeys.length}
                        onCheckedChange={toggleAll}
                      />
                    </th>
                  )}
                  {visibleColumns.map(
                    ({ key, label: columnLabel, sortable, align, minWidth }) => {
                      const current = sort?.key === key ? sort.direction : null;
                      const Icon =
                        current === "asc"
                          ? ArrowUp
                          : current === "desc"
                            ? ArrowDown
                            : ArrowUpDown;
                      return (
                        <th
                          key={key}
                          scope="col"
                          aria-sort={
                            current
                              ? current === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                          style={cellStyle(align, minWidth)}
                        >
                          {sortable && onSort ? (
                            <button
                              type="button"
                              onClick={() =>
                                onSort({
                                  key,
                                  direction: current === "asc" ? "desc" : "asc",
                                })
                              }
                            >
                              {columnLabel}
                              <Icon aria-hidden="true" />
                            </button>
                          ) : (
                            columnLabel
                          )}
                        </th>
                      );
                    },
                  )}
                </tr>
              </thead>
              <tbody>
                {loading && displayRows.length === 0
                  ? Array.from(
                      {
                        length: Math.max(1, Math.floor(skeletonRows ?? 5) || 5),
                      },
                      (_, rowIndex) => (
                        <tr
                          key={`kt-table-skeleton-${rowIndex}`}
                          className="kt-table-skeleton-row"
                          aria-hidden="true"
                        >
                          {selection && (
                            <td className="kt-table-select">
                              <Skeleton
                                variant="rect"
                                width="1.1em"
                                height="1.1em"
                              />
                            </td>
                          )}
                          {visibleColumns.map((column, columnIndex) => (
                            <td
                              key={column.key}
                              style={cellStyle(column.align, column.minWidth)}
                            >
                              <Skeleton
                                variant="line"
                                width={`${45 + ((rowIndex + columnIndex) % 4) * 13}%`}
                              />
                            </td>
                          ))}
                        </tr>
                      ),
                    )
                  : displayRows.map((row) => {
                      const key = rowKey(row);
                      const selectable =
                        !selection?.isRowSelectable ||
                        selection.isRowSelectable(row);
                      const selected = Boolean(
                        selection?.selectedKeys.has(key),
                      );
                      return (
                        <tr
                          key={key}
                          data-selected={
                            selection
                              ? selected
                                ? "true"
                                : "false"
                              : undefined
                          }
                          aria-selected={selection ? selected : undefined}
                        >
                          {selection && (
                            <td className="kt-table-select">
                              <Checkbox
                                aria-label={
                                  selection.rowLabel?.(row) ??
                                  "Select row " + String(key)
                                }
                                checked={selected}
                                disabled={!selectable}
                                onClick={(event) => {
                                  shiftKeyRef.current = event.shiftKey;
                                }}
                                onCheckedChange={() => {
                                  const shift = shiftKeyRef.current;
                                  shiftKeyRef.current = false;
                                  toggleRow(row, shift);
                                }}
                              />
                            </td>
                          )}
                          {visibleColumns.map((column) => (
                            <td
                              key={column.key}
                              style={cellStyle(column.align, column.minWidth)}
                            >
                              {column.cell(row)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                {!(loading && displayRows.length === 0) &&
                  !displayRows.length && (
                    <tr>
                      <td className="kt-empty" colSpan={colSpan}>
                        {empty}
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>

          {pagination && (
            <div className="kt-table-footer">
              <div className="kt-table-footer-meta">
                <span className="kt-table-summary" aria-live="polite">
                  {summary}
                </span>
                {pagination.onPageSizeChange && (
                  <div className="kt-table-pagesize">
                    <span>Rows per page</span>
                    <Select
                      value={String(pageSize)}
                      onValueChange={(next) =>
                        pagination.onPageSizeChange?.(Number(next))
                      }
                      disabled={loading}
                    >
                      <SelectTrigger
                        size="sm"
                        className="kt-table-select"
                        aria-label="Rows per page"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {pageSizeOptions.map((option) => (
                          <SelectItem key={option} value={String(option)}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                onPageChange={pagination.onPageChange}
                label={pagination.label ?? `${label} pagination`}
                showStatus={false}
                disabled={loading}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
