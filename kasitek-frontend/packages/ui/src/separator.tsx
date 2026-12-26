"use client";

import { useDesignPilotKit } from "./pilot-kit.js";
import * as React from "react";
import * as SeparatorPrimitive from "@radix-ui/react-separator";

import { cn } from "./utils.js";

const Separator = React.forwardRef<
  React.ElementRef<typeof SeparatorPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root>
>(({ className, orientation = "horizontal", decorative = true, asChild = false, ...props }, ref) => {
  const kit = useDesignPilotKit();
  if (kit && !asChild) {
    return (
      <kit.Divider
        ref={ref}
        data-slot="separator"
        spacing="none"
        orientation={orientation}
        decorative={decorative}
        className={className}
        {...props}
      />
    );
  }
  return (
    <SeparatorPrimitive.Root
      ref={ref}
      asChild={asChild || undefined}
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border",
        orientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]",
        className,
      )}
      {...props}
    />
  );
});
Separator.displayName = SeparatorPrimitive.Root.displayName;

export { Separator };
