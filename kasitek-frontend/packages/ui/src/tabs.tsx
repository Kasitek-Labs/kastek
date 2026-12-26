import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { useDesignPilotKit } from "./pilot-kit.js"
import { cn } from "./utils.js"

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const kit = useDesignPilotKit()
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-kt-pilot-nav={kit ? "" : undefined}
      className={cn(kit ? "kt-nav-tabs" : "flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  const kit = useDesignPilotKit()
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-kt-pilot-nav={kit ? "" : undefined}
      className={cn(
        kit
          ? "kt-nav-tabs-list"
          : "bg-muted text-muted-foreground inline-flex h-9 w-fit items-center justify-center rounded-lg p-[3px]",
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const kit = useDesignPilotKit()
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-kt-pilot-nav={kit ? "" : undefined}
      className={cn(
        kit
          ? "kt-nav-tab"
          : "data-[state=active]:bg-background dark:data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-foreground dark:text-muted-foreground inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] duration-[150ms] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:shadow-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  const kit = useDesignPilotKit()
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      data-kt-pilot-nav={kit ? "" : undefined}
      className={cn(kit ? "kt-nav-tab-panel" : "flex-1 outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
