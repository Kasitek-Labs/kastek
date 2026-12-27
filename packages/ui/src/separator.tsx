"use client";

import { useDesignKit } from "./pilot-kit.js";
import * as React from "react";
import * as SeparatorPrimitive from "@radix-ui/react-separator";

import { cn } from "./utils.js";

export interface SeparatorProps
  extends React.ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root> {
  label?: React.ReactNode;
  spacing?: "none" | "sm" | "md";
}

const Separator = React.forwardRef<
  React.ElementRef<typeof SeparatorPrimitive.Root>,
  SeparatorProps
>(
  (
    {
      className,
      orientation = "horizontal",
      decorative = true,
      asChild = false,
      label,
      spacing = "none",
      role,
      ...props
    },
    ref,
  ) => {
    const kit = useDesignKit();

    if (!asChild) {
      return (
        <kit.Divider
          ref={ref}
          data-slot="separator"
          spacing={spacing}
          orientation={orientation}
          decorative={decorative}
          label={label}
          role={role}
          className={className}
          {...props}
        />
      );
    }

    return (
      <SeparatorPrimitive.Root
        ref={ref}
        asChild
        decorative={decorative}
        orientation={orientation}
        {...props}
        role={role ?? (decorative ? "presentation" : "separator")}
        aria-orientation={decorative ? undefined : orientation}
        data-slot="separator"
        data-spacing={spacing}
        className={cn("kt-divider", className)}
      />
    );
  },
);
Separator.displayName = SeparatorPrimitive.Root.displayName;

export { Separator };
