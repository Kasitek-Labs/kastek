"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { PiX as XIcon } from "react-icons/pi"

import { useDesignPilotKit, useSharedDesignPortalContainer } from "./pilot-kit.js"
import { cn } from "./utils.js"

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ container, ...props }: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  const sharedContainer = useSharedDesignPortalContainer()
  return (
    <SheetPrimitive.Portal
      data-slot="sheet-portal"
      container={container ?? sharedContainer}
      {...props}
    />
  )
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  const kit = useDesignPilotKit()
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      data-kt-pilot-overlay={kit ? "" : undefined}
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-[var(--z-overlay)] bg-black/50",
        kit && "kt-overlay-backdrop bg-[var(--overlay,rgba(0,0,0,0.4))] backdrop-blur-[2px]",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
}) {
  const kit = useDesignPilotKit()
  const returnFocus = React.useRef<HTMLElement | null>(null)
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-kt-pilot-overlay={kit ? "" : undefined}
        data-side={kit ? side : undefined}
        className={cn(
          kit
            ? "kt-overlay-content kt-overlay-sheet bg-[var(--kt-surface)] text-[color:var(--kt-ink)] data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-[var(--z-overlay)] flex max-h-[100dvh] flex-col gap-4 overflow-y-auto transition ease-[var(--kt-motion-ease)] outline-none data-[state=closed]:duration-[var(--kt-motion-base)] data-[state=open]:duration-[var(--kt-motion-slow)]"
            : "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-[var(--z-overlay)] flex max-h-[100dvh] flex-col gap-4 overflow-y-auto shadow-lg transition ease-in-out data-[state=closed]:duration-[var(--v-motion-shell)] data-[state=open]:duration-[var(--v-motion-shell)]",
          side === "right" && "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" && "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" && "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
          side === "bottom" && "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
          className
        )}
        onOpenAutoFocus={(event) => {
          const active = document.activeElement
          returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
          onOpenAutoFocus?.(event)
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          if (event.defaultPrevented) return
          const target = returnFocus.current
          returnFocus.current = null
          if (target?.isConnected) {
            event.preventDefault()
            target.focus({ preventScroll: true })
          }
        }}
        {...props}
      >
        {children}
        {kit ? (
          <SheetPrimitive.Close asChild>
            <kit.IconButton label="Close" className="kt-overlay-close absolute top-4 right-4">
              <XIcon className="size-4" />
              <span className="sr-only">Close</span>
            </kit.IconButton>
          </SheetPrimitive.Close>
        ) : (
          <SheetPrimitive.Close className="ring-offset-background focus:ring-ring data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none">
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", kit && "kt-overlay-header kt-overlay-sheet-header", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", kit && "kt-overlay-footer kt-overlay-sheet-footer", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  const kit = useDesignPilotKit()
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(kit ? "kt-overlay-title" : "text-foreground font-semibold", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  const kit = useDesignPilotKit()
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn(kit ? "kt-overlay-description" : "text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  SheetDescription,
}
