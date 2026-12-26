import * as React from "react"
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area"

import { useDesignPilotKit } from "./pilot-kit.js"
import { cn } from "./utils.js"

function ScrollArea({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.Root>) {
  const kit = useDesignPilotKit()
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      data-kt-pilot-nav={kit ? "" : undefined}
      className={cn("relative", kit && "kt-nav-scroll-area", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        data-slot="scroll-area-viewport"
        data-kt-pilot-nav={kit ? "" : undefined}
        className={
          kit
            ? "kt-nav-scroll-viewport size-full"
            : "focus-visible:ring-ring/50 size-full rounded-[inherit] transition-[color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:outline-1"
        }
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner
        data-kt-pilot-nav={kit ? "" : undefined}
        className={kit ? "kt-nav-scroll-corner" : undefined}
      />
    </ScrollAreaPrimitive.Root>
  )
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  const kit = useDesignPilotKit()
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      data-slot="scroll-area-scrollbar"
      data-kt-pilot-nav={kit ? "" : undefined}
      orientation={orientation}
      className={cn(
        kit
          ? "kt-nav-scrollbar"
          : cn(
              "flex touch-none p-px transition-colors select-none",
              orientation === "vertical" && "h-full w-2.5 border-l border-l-transparent",
              orientation === "horizontal" && "h-2.5 flex-col border-t border-t-transparent",
            ),
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        data-slot="scroll-area-thumb"
        data-kt-pilot-nav={kit ? "" : undefined}
        className={
          kit
            ? "kt-nav-scrollbar-thumb"
            : "bg-border relative flex-1 rounded-full"
        }
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  )
}

export { ScrollArea, ScrollBar }
