import { Check } from "@/shared/icons";
import { useNavigate } from "react-router";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import { cn } from "@kasitek-labs/ui/utils";

import { AppSwitcherGridIcon } from "@/shared/icons";
import { labProducts, type ProductConfig } from "@/shared/products";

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
                onSelect={() => {
                  if (!isCurrent) navigate(product.homeHref);
                }}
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
