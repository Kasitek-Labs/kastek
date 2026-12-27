import type { KeyboardEvent } from "react";
import { useNavigate } from "react-router";

import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { cn } from "@kasitek-labs/ui/utils";

import { Check } from "@/shared/icons";
import { AppSwitcherGridIcon } from "@/shared/icons";
import { labProducts, type ProductConfig } from "@/shared/products";
import rippleMarkOnDark from "../../../public/ripple/svg/ripple-mark-on-dark.svg?url&no-inline";
import rippleMarkOnLight from "../../../public/ripple/svg/ripple-mark-on-light.svg?url&no-inline";
import vesselMarkOnDark from "../../../public/vessel/svg/vessel-mark-on-dark.svg?url&no-inline";
import vesselMarkOnLight from "../../../public/vessel/svg/vessel-mark-on-light.svg?url&no-inline";

const productMarks: Record<
  ProductConfig["id"],
  { brand: string; light: string; dark: string }
> = {
  growth: { brand: "ripple", light: rippleMarkOnLight, dark: rippleMarkOnDark },
  agency: { brand: "vessel", light: vesselMarkOnLight, dark: vesselMarkOnDark },
};

function ProductMark({ product }: { product: ProductConfig }) {
  const mark = productMarks[product.id];
  return (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center">
      <img
        src={mark.light}
        alt=""
        width={32}
        height={32}
        className={`lab-brand-mark ${mark.brand}-mark ${mark.brand}-mark-light`}
      />
      <img
        src={mark.dark}
        alt=""
        width={32}
        height={32}
        className={`lab-brand-mark ${mark.brand}-mark ${mark.brand}-mark-dark`}
      />
    </span>
  );
}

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

  if (!kit) return null;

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
                  <ProductMark product={product} />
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
