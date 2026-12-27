"use client";

import * as React from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog.js";
import { cn } from "./utils.js";

export interface CommandPaletteItem {
  id: string;
  label: string;
  group?: string;
  description?: string;
  keywords?: string | readonly string[];
  icon?: React.ReactNode;
  shortcut?: string;
  meta?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  onOpen?: () => void;
  items: readonly CommandPaletteItem[];
  label?: string;
  inputLabel?: string;
  placeholder?: string;
  emptyMessage?: string;
  loading?: boolean;
  loadingLabel?: string;
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  filter?: (item: CommandPaletteItem, query: string) => boolean;
  hotkey?: boolean;
  returnFocus?: boolean;
  resetQueryOnOpen?: boolean;
  showFooter?: boolean;
  footerNote?: React.ReactNode;
  className?: string;
  contentClassName?: string;
}

export type CommandDialogProps = CommandPaletteProps;

function itemSearchText(item: CommandPaletteItem): string {
  const keywords = Array.isArray(item.keywords)
    ? item.keywords.join(" ")
    : item.keywords ?? "";
  return [
    item.label,
    item.group ?? "",
    item.description ?? "",
    item.shortcut ?? "",
    item.meta ?? "",
    keywords,
  ]
    .join(" ")
    .toLowerCase();
}

function defaultFilter(item: CommandPaletteItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = itemSearchText(item);
  return needle.split(/\s+/).every((part) => haystack.includes(part));
}

/**
 * Shared command palette built on the Radix Dialog stack instead of a native
 * `<dialog>`. Supports combobox/listbox keyboard semantics, grouped results,
 * loading/empty states and focus restoration through the shared dialog.
 */
export function CommandPalette({
  open,
  onClose,
  onOpenChange,
  onOpen,
  items,
  label = "Command palette",
  inputLabel = "Search commands",
  placeholder = "Type a command or search…",
  emptyMessage = "Try a different search.",
  loading = false,
  loadingLabel = "Loading…",
  query: queryProp,
  defaultQuery = "",
  onQueryChange,
  filter,
  hotkey = false,
  returnFocus = true,
  resetQueryOnOpen = true,
  showFooter = true,
  footerNote,
  className,
  contentClassName,
}: CommandPaletteProps) {
  const reactId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const baseId = `kt-command-${reactId}`;
  const listId = `${baseId}-list`;
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const [internalQuery, setInternalQuery] = React.useState(defaultQuery);
  const queryValue = queryProp !== undefined ? queryProp : internalQuery;
  const [activeIndex, setActiveIndex] = React.useState(0);
  const wasOpenRef = React.useRef(open);
  const onQueryRef = React.useRef(onQueryChange);
  onQueryRef.current = onQueryChange;
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenRef = React.useRef(onOpen);
  onOpenRef.current = onOpen;

  const setQuery = React.useCallback(
    (next: string) => {
      if (queryProp === undefined) setInternalQuery(next);
      onQueryRef.current?.(next);
    },
    [queryProp],
  );

  const handleOpenChange = React.useCallback((next: boolean) => {
    onOpenChangeRef.current?.(next);
    if (!next) onCloseRef.current?.();
    else onOpenRef.current?.();
  }, []);

  React.useEffect(() => {
    if (open === wasOpenRef.current) return;
    wasOpenRef.current = open;
    if (open) {
      if (resetQueryOnOpen && queryProp === undefined) {
        setInternalQuery(defaultQuery);
      }
      setActiveIndex(0);
      const frame =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(() => inputRef.current?.focus())
          : null;
      return () => {
        if (frame !== null) cancelAnimationFrame(frame);
      };
    }
  }, [defaultQuery, open, queryProp, resetQueryOnOpen]);

  React.useEffect(() => {
    if (!hotkey) return;
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        if (open) handleOpenChange(false);
        else handleOpenChange(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenChange, hotkey, open]);

  const results = React.useMemo(() => {
    const matcher = filter ?? defaultFilter;
    return items.filter((item) => matcher(item, queryValue));
  }, [filter, items, queryValue]);

  const grouped = React.useMemo(() => {
    const groups = new Map<
      string,
      Array<{ item: CommandPaletteItem; index: number }>
    >();
    results.forEach((item, index) => {
      const name = item.group ?? "Actions";
      const existing = groups.get(name);
      if (existing) existing.push({ item, index });
      else groups.set(name, [{ item, index }]);
    });
    return Array.from(groups, ([name, entries]) => ({ name, entries }));
  }, [results]);

  const enabledIndices = React.useMemo(
    () =>
      results
        .map((item, index) => (item.disabled ? -1 : index))
        .filter((index) => index >= 0),
    [results],
  );

  const safeActive =
    activeIndex >= 0 &&
    activeIndex < results.length &&
    !results[activeIndex].disabled
      ? activeIndex
      : enabledIndices[0] ?? -1;

  React.useEffect(() => {
    setActiveIndex(0);
  }, [queryValue]);

  React.useEffect(() => {
    if (!open || safeActive < 0) return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${safeActive}"]`,
    );
    node?.scrollIntoView?.({ block: "nearest" });
  }, [open, queryValue, safeActive]);

  const activeItem = safeActive >= 0 ? results[safeActive] : undefined;
  const activeOptionId =
    activeItem && open ? `${baseId}-option-${safeActive}` : undefined;

  const choose = React.useCallback(
    (item: CommandPaletteItem | undefined) => {
      if (!item || item.disabled) return;
      handleOpenChange(false);
      item.onSelect();
    },
    [handleOpenChange],
  );

  const onInputKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!enabledIndices.length) return;
        const position = enabledIndices.indexOf(safeActive);
        const next =
          event.key === "ArrowDown"
            ? position < 0
              ? 0
              : (position + 1) % enabledIndices.length
            : position < 0
              ? enabledIndices.length - 1
              : (position - 1 + enabledIndices.length) % enabledIndices.length;
        setActiveIndex(enabledIndices[next]);
      } else if (event.key === "Home") {
        event.preventDefault();
        if (enabledIndices.length) setActiveIndex(enabledIndices[0]);
      } else if (event.key === "End") {
        event.preventDefault();
        if (enabledIndices.length) {
          setActiveIndex(enabledIndices[enabledIndices.length - 1]);
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        choose(results[safeActive]);
      }
    },
    [choose, enabledIndices, results, safeActive],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "kt-command-dialog gap-0 overflow-hidden p-0 sm:max-w-xl sm:p-0",
          contentClassName,
        )}
        onCloseAutoFocus={(event) => {
          if (!returnFocus) event.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <DialogDescription className="sr-only">
          Search commands and press Enter to run the highlighted result.
        </DialogDescription>
        <div
          data-slot="command-palette"
          className={cn("kt-cmd kt-command flex flex-col", className)}
        >
          <div className="kt-cmd-top">
            <span className="kt-cmd-searchicon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </span>
            <input
              ref={inputRef}
              className="kt-cmd-input"
              type="text"
              role="combobox"
              aria-label={inputLabel}
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeOptionId}
              autoComplete="off"
              spellCheck={false}
              placeholder={placeholder}
              value={queryValue}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
            />
            <kbd className="kt-cmd-kbd" aria-hidden="true">
              Esc
            </kbd>
          </div>
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className="kt-cmd-results"
          >
            {loading ? (
              <div className="kt-cmd-empty" role="status">
                {loadingLabel}
              </div>
            ) : results.length === 0 ? (
              <div className="kt-cmd-empty" role="status">
                {emptyMessage}
              </div>
            ) : (
              grouped.map((group) => {
                const groupId = `${baseId}-group-${group.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
                return (
                  <div
                    key={group.name}
                    className="kt-cmd-group"
                    role="group"
                    aria-labelledby={groupId}
                  >
                    <div
                      id={groupId}
                      className="kt-cmd-group-label"
                      role="presentation"
                    >
                      {group.name}
                    </div>
                    {group.entries.map(({ item, index }) => {
                      const selected = index === safeActive;
                      return (
                        <button
                          key={item.id}
                          id={`${baseId}-option-${index}`}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          aria-disabled={item.disabled || undefined}
                          disabled={item.disabled}
                          data-option-index={index}
                          className="kt-cmd-option"
                          onMouseEnter={() => {
                            if (!item.disabled) setActiveIndex(index);
                          }}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => choose(item)}
                        >
                          {item.icon ? (
                            <span
                              className="kt-cmd-option-icon"
                              aria-hidden="true"
                            >
                              {item.icon}
                            </span>
                          ) : null}
                          <span className="kt-cmd-option-label">
                            {item.label}
                          </span>
                          {item.description ? (
                            <span className="kt-cmd-option-meta">
                              {item.description}
                            </span>
                          ) : null}
                          {item.meta ? (
                            <span className="kt-cmd-option-meta">{item.meta}</span>
                          ) : null}
                          {item.shortcut ? (
                            <span className="kt-cmd-option-shortcut">
                              {item.shortcut}
                            </span>
                          ) : null}
                          {selected ? (
                            <span
                              className="kt-cmd-option-enter"
                              aria-hidden="true"
                            >
                              <kbd>↵</kbd>
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
          {showFooter ? (
            <div className="kt-cmd-footer">
              <span className="kt-cmd-keys">
                <span className="kt-cmd-key">
                  <kbd>↑</kbd>
                  <kbd>↓</kbd>
                </span>
                <span>Navigate</span>
                <span className="kt-cmd-key">
                  <kbd>↵</kbd>
                </span>
                <span>Open</span>
              </span>
              {footerNote ? (
                <span className="kt-cmd-footer-note">{footerNote}</span>
              ) : null}
              <span className="kt-cmd-count">
                {results.length} {results.length === 1 ? "result" : "results"}
              </span>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const CommandDialog = CommandPalette;
