import type { ComponentPropsWithoutRef } from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export function Skeleton({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  const kit = useDesignPilotKit();

  if (kit?.Skeleton) {
    // Design's block skeleton uses `rect` to preserve the legacy 6px radius
    // unless a caller utility such as `rounded-full` overrides it.
    return (
      <kit.Skeleton
        {...(props as ComponentPropsWithoutRef<"span">)}
        data-slot="skeleton"
        variant="rect"
        className={className}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn("bg-accent animate-pulse rounded-md", className)}
      {...props}
    />
  );
}
