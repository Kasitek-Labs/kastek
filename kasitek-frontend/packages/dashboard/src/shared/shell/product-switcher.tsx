import type { KeyboardEvent } from "react";
import { useNavigate } from "react-router";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { cn } from "@kasitek-labs/ui/utils";

import { Check } from "@/shared/icons";
import { AppSwitcherGridIcon } from "@/shared/icons";
import { labProducts, type ProductConfig } from "@/shared/products";

/** Only root-relative paths are valid dashboard destinations. */
function safeInternalHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const value = href.trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}

function handleMenuKeys(
  event: KeyboardEvent<HTMLElement>,
  close: () => void,
) {
  const { key } = event;
  if (key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") {
    return;
  }
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)',
    ),
  ).filter((item) => item.getAttribute("aria-disabled") !== "true");
  if (!items.length) return;
  const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
  let next = 0;
  if (key === "ArrowDown") next = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
  else if (key === "ArrowUp") next = activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length;
  else if (key === "End") next = items.length - 1;
  event.preventDefault();
  items[next]?.focus();
}

export function ProductSwitcher({
  current,
  className,
  compact = false,
}: {
  current: ProductConfig;
  className?: string;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const kit = useDesignPilotKit();
  const triggerLabel = `Switch product, current ${current.name}`;

  function switchTo(product: ProductConfig) {
    if (product.id === current.id) return;
    const href = safeInternalHref(product.homeHref);
    if (href) navigate(href);
  }

  if (kit) {
    return (
      <kit.Popover
        trigger={
          <button
            type="button"
            aria-label={triggerLabel}
            title={triggerLabel}
            className={cn(
              "kt-btn kt-ghost kt-icon kt-product-icon-trigger inline-flex size-9 shrink-0 items-center justify-center",
              className,
            )}
          >
            <AppSwitcherGridIcon className="size-4" />
          </button>
        }
        role="menu"
        label="Switch product"
        placement={compact ? "bottom-end" : "bottom-start"}
        offset={6}
        className="kt-menu kt-pilot-menu kt-product-menu w-72 max-w-[calc(100vw-1rem)]"
      >
        {(helpers) => (
          <div role="presentation" className="contents" onKeyDown={(event) => handleMenuKeys(event, helpers.close)}>
            <div className="kt-menu-label" role="presentation">
              Switch product
            </div>
            <div className="kt-menu-separator" role="separator" />
            <div className="p-1" role="presentation">
              {labProducts.map((product) => {
                const isCurrent = product.id === current.id;
                return (
                  <button
                    key={product.id}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    aria-current={isCurrent ? "true" : undefined}
                    data-kt-menu-item=""
                    data-pilot-menu-item=""
                    className={cn(
                      "kt-menu-item flex items-center gap-3 px-2.5 py-2",
                      isCurrent && "bg-accent",
                    )}
                    onClick={() => {
                      helpers.close();
                      switchTo(product);
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-md text-xs font-semibold",
                        isCurrent
                          ? "bg-primary text-primary-foreground"
                          : "border bg-background text-foreground",
                      )}
                    >
                      {product.name.slice(0, 1)}
                    </span>
                    <span className="kt-menu-text min-w-0 flex-1">
                      <span className="kt-menu-title block truncate text-sm font-medium">
                        {product.name}
                      </span>
                      <span className="kt-menu-desc block truncate text-xs">
                        {product.tagline}
                      </span>
                    </span>
                    {isCurrent ? (
                      <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium text-muted-foreground">
                        <Check className="size-3.5" aria-hidden="true" />
                        Current
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </kit.Popover>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Switch product, current ${current.name}`}
          title={`Switch product, current ${current.name}`}
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
            className,
          )}
        >
          <AppSwitcherGridIcon className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? "end" : "start"} className="w-72 p-1.5">
        <DropdownMenuLabel>Switch product</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="p-1">
          {labProducts.map((product) => {
            const isCurrent = product.id === current.id;
            return (
              <DropdownMenuItem
                key={product.id}
                onSelect={() => switchTo(product)}
                className="flex items-center gap-3 px-2.5 py-2"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-md text-xs font-semibold",
                    isCurrent
                      ? "bg-primary text-primary-foreground"
                      : "border bg-background text-foreground",
                  )}
                >
                  {product.name.slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{product.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {product.tagline}
                  </span>
                </span>
                {isCurrent ? (
                  <span className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                    <Check className="size-3.5" />
                    Current
                  </span>
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
