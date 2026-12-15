import * as React from "react";
import { SearchIcon } from "./icons.js";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../dialog.js";
import { cn } from "../utils.js";

export type ShellCommand = {
  id: string;
  label: string;
  description?: string;
  group: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
};

/** Backwards-compatible alias for Lab callers. */
export type LabCommand = ShellCommand;

export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: ShellCommand[];
}) {
  const [query, setQuery] = React.useState("");
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((command) =>
      [command.label, command.description ?? "", command.group, command.keywords ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [commands, query]);

  React.useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  function runCommand(command: ShellCommand | undefined) {
    if (!command) return;
    onOpenChange(false);
    command.run();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((current) => Math.min(current + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      runCommand(filtered[selectedIndex]);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to a screen or run an action.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search screens and actions…"
            aria-label="Search screens and actions"
            className="h-7 w-full border-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded-sm border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            esc
          </kbd>
        </div>
        <div className="lab-command-list p-2">
          {filtered.length ? (
            filtered.map((command, index) => {
              const Icon = command.icon;
              return (
                <button
                  key={command.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => runCommand(command)}
                  className={cn("lab-command-item", index === selectedIndex && "is-selected")}
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{command.label}</span>
                    {command.description ? (
                      <span className="block truncate text-[11px] font-normal text-muted-foreground">
                        {command.description}
                      </span>
                    ) : null}
                  </span>
                  <small>{command.group}</small>
                </button>
              );
            })
          ) : (
            <p className="lab-command-empty">No commands match “{query}”.</p>
          )}
        </div>
        <div className="flex items-center gap-4 border-t px-4 py-2 text-[10px] text-muted-foreground">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
