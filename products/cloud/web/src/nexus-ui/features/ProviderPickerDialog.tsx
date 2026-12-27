import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { ProviderIcon } from "../ProviderIcon";
import type { ProviderCatalogue, ProviderCatalogueBrand } from "../providerConnections";
import {
  connectablePresetsForBrand,
  filterConnectableBrands,
  primaryConnectPreset,
} from "../providerPicker";

export interface ProviderPickerSelection {
  brand: ProviderCatalogueBrand;
  presetId: string;
}

/** Shared searchable provider chooser used by Providers and the agent model picker. */
export function ProviderPickerDialog({
  open,
  catalogue,
  canManage = true,
  title = "Connect provider",
  onClose,
  onSelectBrand,
  returnFocusRef,
}: {
  open: boolean;
  catalogue: ProviderCatalogue | null;
  canManage?: boolean;
  title?: string;
  onClose: () => void;
  onSelectBrand: (selection: ProviderPickerSelection) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(0);

  const brands = useMemo(() => filterConnectableBrands(catalogue, search), [catalogue, search]);
  const activeIndex = brands.length === 0 ? -1 : Math.min(Math.max(highlight, 0), brands.length - 1);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setHighlight(0);
      return;
    }
    previousFocusRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    inputRef.current?.focus();
    return () => {
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) previous.focus();
      else returnFocusRef?.current?.focus();
    };
  }, [open, returnFocusRef]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId, open]);

  if (!open || typeof document === "undefined") return null;

  const chooseBrand = (brand: ProviderCatalogueBrand) => {
    if (!canManage) return;
    const preset = primaryConnectPreset(brand, connectablePresetsForBrand(catalogue, brand));
    if (!preset) return;
    onSelectBrand({ brand, presetId: preset.id });
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="provider-picker">
          <div className="search-field">
            <Icon name="Search" size={14} aria-hidden="true" />
            <Input
              ref={inputRef}
              role="combobox"
              aria-label="Search provider catalogue"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
              name="provider-catalogue-search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore="true"
              data-lpignore="true"
              type="search"
              placeholder="Search providers"
              value={search}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setSearch(/^\s*https?:\/\//i.test(value) ? "" : value);
                setHighlight(0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (brands.length === 0) return;
                  const down = event.key === "ArrowDown";
                  setHighlight((current) => {
                    const currentIndex = Math.min(Math.max(current, 0), brands.length - 1);
                    return (currentIndex + (down ? 1 : -1) + brands.length) % brands.length;
                  });
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  const activeBrand = activeIndex >= 0 ? brands[activeIndex] : undefined;
                  if (activeBrand) chooseBrand(activeBrand);
                }
              }}
            />
          </div>
          <div id={listId} role="listbox" aria-label="Providers" className="provider-picker-grid">
            {brands.length === 0 ? (
              <div role="status" className="provider-picker-empty muted">No matching providers</div>
            ) : null}
            {brands.map((brand, index) => (
              <div
                key={brand.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                aria-disabled={!canManage}
                className="provider-pick-card"
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => chooseBrand(brand)}
              >
                <ProviderIcon brandId={brand.id} name={brand.name} size={24} />
                <span className="provider-pick-name">{brand.name}</span>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
