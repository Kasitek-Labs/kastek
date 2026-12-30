import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Icon, type IconName } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Popover } from "@kasitek-labs/ui/popover";

export type ToolPickerOptionKind = "builtin" | "integration" | "configured" | "legacy";

export interface ToolPickerOption {
  id: string;
  name: string;
  description?: string;
  kind: ToolPickerOptionKind;
  /** Catalogue integration icons are source initials, not image URLs. */
  icon?: string;
  badge?: string;
  meta?: string;
  keywords?: string;
}

export interface ToolPickerSection {
  id: string;
  label: string;
  options: ToolPickerOption[];
}

export interface ToolPickerProps {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: readonly ToolPickerSection[];
  selectedIds: readonly string[];
  onToggle: (id: string) => void;
  loading?: boolean;
  loadingMessage?: string;
  emptyMessage: string;
  noMatchMessage?: string;
  disabled?: boolean;
  addLabel?: string;
  popoverLabel?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
}

const BUILTIN_TOOL_ICONS: Record<string, IconName> = {
  web_search: "Search",
  web_fetch: "Globe",
  system_health: "Activity",
  current_time: "Clock3",
  calculate: "Braces",
  json_extract: "Braces",
};

function builtinIconName(id: string): IconName {
  const suffix = id.startsWith("builtin:") ? id.slice("builtin:".length) : id;
  return BUILTIN_TOOL_ICONS[suffix] ?? "Wrench";
}

export function ToolOptionIcon({ option, size = 20 }: { option: ToolPickerOption; size?: number }) {
  const icon = option.icon?.trim();
  if (icon) {
    return (
      <span
        className="profile-wizard-tool-icon profile-wizard-tool-icon-initial"
        aria-hidden="true"
        style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.5)) }}
      >
        {Array.from(icon)[0]?.toUpperCase() ?? "?"}
      </span>
    );
  }
  return (
    <span className="profile-wizard-tool-icon" aria-hidden="true" style={{ width: size, height: size }}>
      <Icon
        name={option.kind === "builtin" ? builtinIconName(option.id) : "Plug"}
        size={Math.round(size * 0.72)}
        strokeWidth={1.8}
        aria-hidden="true"
      />
    </span>
  );
}

export function ToolSelectedRow({
  option,
  unavailable = false,
  disabled = false,
  onRemove,
}: {
  option: ToolPickerOption;
  unavailable?: boolean;
  disabled?: boolean;
  onRemove: () => void;
}) {
  return (
    <div className="profile-wizard-tool-selected-row" data-testid={`selected-tool-${option.id}`}>
      <ToolOptionIcon option={option} size={20} />
      <div className="profile-wizard-tool-copy">
        <span className="profile-wizard-tool-name">
          <span>{option.name}</span>
          {option.badge ? <span className="chip">{option.badge}</span> : null}
          {unavailable ? <span className="chip">Unavailable</span> : null}
        </span>
        {option.meta ? <span className="profile-wizard-tool-meta">{option.meta}</span> : null}
      </div>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Remove ${option.name}`}
      >
        Remove
      </Button>
    </div>
  );
}

function searchableText(option: ToolPickerOption): string {
  return [option.id, option.name, option.description, option.kind, option.badge, option.meta, option.keywords]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function ToolPicker({
  id,
  open,
  onOpenChange,
  sections,
  selectedIds,
  onToggle,
  loading = false,
  loadingMessage = "Loading tools…",
  emptyMessage,
  noMatchMessage = "No matching tools.",
  disabled = false,
  addLabel = "Add tools",
  popoverLabel = "Add tools",
  searchLabel = "Search tools",
  searchPlaceholder,
}: ToolPickerProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const terms = useMemo(
    () => search.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [search],
  );
  const filteredSections = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          options: section.options.filter((option) => {
            if (terms.length === 0) return true;
            const haystack = searchableText(option);
            return terms.every((term) => haystack.includes(term));
          }),
        }))
        .filter((section) => section.options.length > 0),
    [sections, terms],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const hasOptions = sections.some((section) => section.options.length > 0);

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      placement="bottom-end"
      offset={4}
      role="dialog"
      label={popoverLabel}
      initialFocusRef={searchRef}
      className="profile-wizard-tool-picker-popover"
      style={{ width: "min(440px, calc(100vw - 32px))", maxHeight: "min(460px, calc(100dvh - 2rem))" }}
      trigger={
        <Button
          id={id}
          type="button"
          variant="outline"
          size="sm"
          className="profile-wizard-tool-picker-trigger"
          disabled={disabled}
        >
          <Icon name="Plus" size={14} aria-hidden="true" />
          {addLabel}
        </Button>
      }
    >
      <div className="profile-wizard-tool-picker-panel">
        <div className="profile-wizard-tool-picker-search">
          <Input
            ref={searchRef}
            type="search"
            role="searchbox"
            aria-label={searchLabel}
            autoComplete="off"
            spellCheck={false}
            placeholder={searchPlaceholder ?? searchLabel}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </div>
        <div
          className="profile-wizard-tool-picker-list"
          role="listbox"
          aria-label={popoverLabel}
          aria-multiselectable="true"
        >
          {loading ? (
            <div role="status" className="profile-wizard-tool-picker-status">
              {loadingMessage}
            </div>
          ) : !hasOptions ? (
            <div role="status" className="profile-wizard-tool-picker-status">
              {emptyMessage}
            </div>
          ) : filteredSections.length === 0 ? (
            <div role="status" className="profile-wizard-tool-picker-status">
              {noMatchMessage}
            </div>
          ) : (
            filteredSections.map((section) => (
              <div key={section.id} role="group" aria-label={section.label} className="profile-wizard-tool-picker-group">
                <div className="profile-wizard-tool-picker-group-label">{section.label}</div>
                {section.options.map((option) => {
                  const selected = selectedSet.has(option.id);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className="profile-wizard-tool-picker-option"
                      onClick={() => onToggle(option.id)}
                    >
                      <ToolOptionIcon option={option} size={20} />
                      <span className="profile-wizard-tool-picker-option-main">
                        <span className="profile-wizard-tool-picker-option-name">
                          <span>{option.name}</span>
                          {option.badge ? <span className="chip">{option.badge}</span> : null}
                        </span>
                        {option.description ? (
                          <span className="profile-wizard-tool-picker-option-desc">{option.description}</span>
                        ) : null}
                        {option.meta ? (
                          <span className="profile-wizard-tool-picker-option-meta">{option.meta}</span>
                        ) : null}
                      </span>
                      <span className="profile-wizard-tool-picker-option-action" aria-hidden="true">
                        <Icon name={selected ? "Check" : "Plus"} size={14} aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="profile-wizard-tool-picker-footer">
          <Button variant="ghost" size="sm" type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </div>
    </Popover>
  );
}
