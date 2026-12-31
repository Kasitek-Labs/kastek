import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@kasitek-labs/ui/dialog";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { ToolIcon } from "@kasitek-labs/ui/tool-icon";

export type ToolPickerOptionKind = "builtin" | "integration" | "configured" | "legacy";

export interface ToolPickerOption {
  id: string;
  name: string;
  kind: ToolPickerOptionKind;
  /** Fallback initial for integrations without a published logo. */
  icon?: string;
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
  dialogLabel?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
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
      <ToolIcon id={option.id} name={option.name} icon={option.icon} size={22} />
      <span className="profile-wizard-tool-selected-name" title={option.name}>
        {option.name}
      </span>
      {unavailable ? <span className="chip">Unavailable</span> : null}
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
  return [option.id, option.name, option.kind].filter(Boolean).join(" ").toLowerCase();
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
  dialogLabel = "Add tools",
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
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
      </DialogTrigger>
      <DialogContent
        showCloseButton
        aria-describedby={undefined}
        className="profile-wizard-tool-picker-dialog"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          padding: 0,
          overflow: "hidden",
          width: "min(1040px, calc(100vw - 48px))",
          height: "min(720px, calc(100dvh - 48px))",
          maxWidth: "none",
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchRef.current?.focus();
        }}
      >
        <DialogHeader className="profile-wizard-tool-picker-header" style={{ padding: "18px 56px 4px 20px" }}>
          <DialogTitle>{dialogLabel}</DialogTitle>
        </DialogHeader>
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
          />
        </div>
        <div
          className="profile-wizard-tool-picker-list"
          role="listbox"
          aria-label={dialogLabel}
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
                <div className="profile-wizard-tool-picker-grid">
                  {section.options.map((option) => {
                    const selected = selectedSet.has(option.id);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className="profile-wizard-tool-picker-option"
                        title={option.name}
                        onClick={() => onToggle(option.id)}
                      >
                        <ToolIcon id={option.id} name={option.name} icon={option.icon} size={26} />
                        <span className="profile-wizard-tool-picker-option-name">{option.name}</span>
                        <span className="profile-wizard-tool-picker-option-action" aria-hidden="true">
                          <Icon name={selected ? "Check" : "Plus"} size={14} aria-hidden="true" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
