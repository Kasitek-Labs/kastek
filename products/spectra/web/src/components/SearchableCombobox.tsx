import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Popover } from "@kasitek-labs/ui/popover";

export interface SearchableComboboxOption {
  value: string;
  label: string;
  icon?: ReactNode;
  description?: string;
  keywords?: string;
  disabled?: boolean;
}

export interface SearchableComboboxProps {
  id: string;
  value: string;
  options: readonly SearchableComboboxOption[];
  onChange: (value: string) => void;
  placeholder: string;
  searchLabel: string;
  searchPlaceholder?: string;
  listboxLabel: string;
  popoverLabel: string;
  emptyMessage: string;
  noMatchMessage?: string;
  loading?: boolean;
  loadingMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

function searchableText(option: SearchableComboboxOption): string {
  return [option.value, option.label, option.description, option.keywords]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function SearchableCombobox({
  id,
  value,
  options,
  onChange,
  placeholder,
  searchLabel,
  searchPlaceholder,
  listboxLabel,
  popoverLabel,
  emptyMessage,
  noMatchMessage = "No matches.",
  loading = false,
  loadingMessage = "Loading…",
  disabled = false,
  invalid = false,
  describedBy,
}: SearchableComboboxProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listId = `${id}-listbox-${reactId}`;
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);

  const terms = useMemo(
    () => search.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [search],
  );
  const filtered = useMemo(
    () => options.filter((option) => {
      if (terms.length === 0) return true;
      const haystack = searchableText(option);
      return terms.every((term) => haystack.includes(term));
    }),
    [options, terms],
  );
  const enabled = useMemo(
    () => filtered.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0),
    [filtered],
  );
  const activeIndex = enabled.includes(active) ? active : (enabled[0] ?? -1);
  const selected = options.find((option) => option.value === value) ?? null;

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = document.getElementById(`${id}-option-${activeIndex}`);
    node?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, id, open]);

  const close = () => {
    setOpen(false);
    setSearch("");
    setActive(0);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      close();
      return;
    }
    if (disabled) return;
    setSearch("");
    const selectedIndex = options.findIndex((option) => option.value === value && !option.disabled);
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const choose = (option: SearchableComboboxOption) => {
    if (option.disabled) return;
    onChange(option.value);
    close();
  };

  const moveActive = (direction: 1 | -1) => {
    if (!enabled.length) return;
    const position = enabled.indexOf(activeIndex);
    const next = position < 0
      ? enabled[0]
      : enabled[(position + direction + enabled.length) % enabled.length];
    setActive(next);
  };

  const activeOptionId = open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined;

  return (
    <div className="profile-wizard-combobox" data-open={open || undefined} data-disabled={disabled || undefined}>
      <Popover
        open={open}
        onOpenChange={handleOpenChange}
        placement="bottom-start"
        offset={4}
        role="dialog"
        label={popoverLabel}
        matchWidth
        initialFocusRef={searchRef}
        className="profile-wizard-combobox-popover"
        style={{ width: "min(420px, calc(100vw - 32px))", maxHeight: "min(340px, calc(100dvh - 2rem))" }}
        trigger={
          <button
            id={id}
            type="button"
            role="combobox"
            className="profile-wizard-combobox-trigger"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-activedescendant={activeOptionId}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            disabled={disabled}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (open) moveActive(event.key === "ArrowDown" ? 1 : -1);
                else handleOpenChange(true);
              }
            }}
          >
            {selected?.icon}
            <span className="profile-wizard-combobox-value" data-placeholder={!selected ? true : undefined}>
              {selected?.label ?? placeholder}
            </span>
            <Icon name="ChevronDown" size={14} aria-hidden="true" />
          </button>
        }
      >
        <div className="profile-wizard-combobox-panel">
          <div className="profile-wizard-combobox-search">
            <Input
              ref={searchRef}
              type="search"
              role="searchbox"
              aria-label={searchLabel}
              aria-controls={listId}
              aria-activedescendant={activeOptionId}
              autoComplete="off"
              spellCheck={false}
              placeholder={searchPlaceholder ?? searchLabel}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  moveActive(event.key === "ArrowDown" ? 1 : -1);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const option = activeIndex >= 0 ? filtered[activeIndex] : undefined;
                  if (option) choose(option);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  close();
                }
              }}
            />
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label={listboxLabel}
            className="profile-wizard-combobox-list"
          >
            {loading ? (
              <div role="status" className="profile-wizard-combobox-status">
                {loadingMessage}
              </div>
            ) : filtered.length === 0 ? (
              <div role="status" className="profile-wizard-combobox-status">
                {search.trim() ? noMatchMessage : emptyMessage}
              </div>
            ) : (
              filtered.map((option, index) => {
                const selectedOption = option.value === value;
                return (
                  <button
                    key={option.value}
                    id={`${id}-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={selectedOption}
                    aria-disabled={option.disabled || undefined}
                    disabled={option.disabled}
                    data-active={index === activeIndex || undefined}
                    className="profile-wizard-combobox-option"
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => {
                      if (!option.disabled && activeIndex !== index) setActive(index);
                    }}
                    onClick={() => choose(option)}
                  >
                    <span className="profile-wizard-combobox-option-main">
                      <span className="profile-wizard-combobox-option-label">
                        {selectedOption ? <Icon name="Check" size={13} aria-hidden="true" /> : null}
                        {option.icon}
                        <span>{option.label}</span>
                      </span>
                      {option.description ? (
                        <span className="profile-wizard-combobox-option-description">{option.description}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Popover>
    </div>
  );
}
