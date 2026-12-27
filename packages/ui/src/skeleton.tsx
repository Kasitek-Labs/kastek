import type { ComponentPropsWithoutRef } from "react";

import { cn } from "./utils.js";

export interface SkeletonProps extends ComponentPropsWithoutRef<"span"> {
  variant?: "line" | "circle" | "rect";
  width?: string | number;
  height?: string | number;
}

export function Skeleton({
  className,
  variant = "rect",
  width,
  height,
  style,
  ...props
}: SkeletonProps) {
  const { "aria-hidden": ariaHidden = true, ...rest } = props;

  return (
    <span
      {...rest}
      aria-hidden={ariaHidden}
      data-slot="skeleton"
      data-variant={variant}
      className={cn("kt-skeleton", className)}
      style={{ width, height, ...style }}
    />
  );
}
