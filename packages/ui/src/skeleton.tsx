import type { ComponentPropsWithoutRef, CSSProperties } from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

export interface SkeletonProps extends ComponentPropsWithoutRef<"div"> {
  variant?: "line" | "circle" | "rect";
  width?: string | number;
  height?: string | number;
}

export function Skeleton({
  className,
  variant,
  width,
  height,
  style,
  ...props
}: SkeletonProps) {
  const kit = useDesignPilotKit();

  if (kit?.Skeleton) {
    // Design's block skeleton uses `rect` to preserve the legacy 6px radius
    // unless a caller utility such as `rounded-full` overrides it.
    return (
      <kit.Skeleton
        {...(props as ComponentPropsWithoutRef<"span">)}
        data-slot="skeleton"
        variant={variant ?? "rect"}
        width={width}
        height={height}
        style={style as CSSProperties | undefined}
        className={className}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn("bg-accent animate-pulse rounded-md", className)}
      style={{ width, height, ...style }}
      {...props}
    />
  );
}
