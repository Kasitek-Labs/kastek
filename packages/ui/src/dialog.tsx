"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { PiX as XIcon } from "react-icons/pi"

import { useDesignPilotKit, useSharedDesignPortalContainer } from "./pilot-kit.js"
import { cn } from "./utils.js"

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ container, ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  const sharedContainer = useSharedDesignPortalContainer()
  return (
    <DialogPrimitive.Portal
      data-slot="dialog-portal"
      container={container ?? sharedContainer}
      {...props}
    />
  )
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  const kit = useDesignPilotKit()
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      data-kt-pilot-overlay={kit ? "" : undefined}
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-[var(--z-overlay)] bg-black/50",
        kit && "kt-overlay-backdrop bg-[var(--overlay,rgba(0,0,0,0.4))] backdrop-blur-[2px]",
        className,
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onEscapeKeyDown,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const kit = useDesignPilotKit()
  const returnFocus = React.useRef<HTMLElement | null>(null)
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-kt-pilot-overlay={kit ? "" : undefined}
        className={cn(
          kit
            ? "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-[var(--z-overlay)] grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-[10px] border p-4 outline-none duration-[var(--kt-motion-base)] sm:max-w-lg sm:p-6 kt-overlay-content kt-overlay-dialog bg-[var(--kt-surface)] text-[color:var(--kt-ink)]"
            : "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-[var(--z-overlay)] grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-lg border p-4 shadow-lg duration-[var(--v-motion-fast)] outline-none sm:max-w-lg sm:p-6",
          className,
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
        onEscapeKeyDown={(event) => {
          const disclosure = event.target instanceof Element ? event.target.closest<HTMLDetailsElement>("details[data-dialog-disclosure][open]") : null;
          if (disclosure) {
            event.preventDefault();
            disclosure.open = false;
            disclosure.querySelector("summary")?.focus();
            return;
          }
          onEscapeKeyDown?.(event);
        }}
        {...props}
      >
        {children}
        {showCloseButton && (
          kit ? (
            <DialogPrimitive.Close asChild data-slot="dialog-close">
              <kit.IconButton label="Close" className="kt-overlay-close absolute top-4 right-4">
                <XIcon className="size-4" />
                <span className="sr-only">Close</span>
              </kit.IconButton>
            </DialogPrimitive.Close>
          ) : (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-2 text-center sm:text-left", kit && "kt-overlay-header", className)} {...props} />
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return <div data-slot="dialog-footer" className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", kit && "kt-overlay-footer", className)} {...props} />
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  const kit = useDesignPilotKit()
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(kit ? "kt-overlay-title" : "text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  const kit = useDesignPilotKit()
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(kit ? "kt-overlay-description" : "text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger }
