"use client"

import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"

import { buttonVariants } from "./button.js"
import { useDesignPilotKit, useSharedDesignPortalContainer } from "./pilot-kit.js"
import { cn } from "./utils.js"

function AlertDialog({ ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />
}

function AlertDialogTrigger({ ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

function AlertDialogPortal({ container, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  const sharedContainer = useSharedDesignPortalContainer()
  return (
    <AlertDialogPrimitive.Portal
      data-slot="alert-dialog-portal"
      container={container ?? sharedContainer}
      {...props}
    />
  )
}

function AlertDialogOverlay({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  const kit = useDesignPilotKit()
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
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

function AlertDialogContent({
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content>) {
  const kit = useDesignPilotKit()
  const returnFocus = React.useRef<HTMLElement | null>(null)
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        data-kt-pilot-overlay={kit ? "" : undefined}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-[var(--z-overlay)] grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-lg border p-4 shadow-lg duration-[var(--v-motion-fast)] sm:max-w-lg sm:p-6",
          kit &&
            "kt-overlay-content kt-overlay-alert bg-[var(--kt-surface)] text-[color:var(--kt-ink)] rounded-[14px] shadow-[var(--kt-shadow-3)] outline-none duration-[var(--kt-motion-base)]",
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
        {...props}
      />
    </AlertDialogPortal>
  )
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return <div data-slot="alert-dialog-header" className={cn("flex flex-col gap-2 text-center sm:text-left", kit && "kt-overlay-header", className)} {...props} />
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit()
  return <div data-slot="alert-dialog-footer" className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", kit && "kt-overlay-footer", className)} {...props} />
}

function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  const kit = useDesignPilotKit()
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(kit ? "kt-overlay-title" : "text-lg font-semibold", className)}
      {...props}
    />
  )
}

function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  const kit = useDesignPilotKit()
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn(kit ? "kt-overlay-description" : "text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  asChild,
  type,
  tone = "default",
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Action> & {
  tone?: "default" | "danger"
}) {
  const kit = useDesignPilotKit()
  if (kit && !asChild) {
    return (
      <AlertDialogPrimitive.Action asChild>
        <kit.Button
          data-slot="alert-dialog-action"
          {...props}
          type={type ?? "button"}
          variant="primary"
          className={cn(tone === "danger" && "kt-danger", className)}
        />
      </AlertDialogPrimitive.Action>
    )
  }
  return (
    <AlertDialogPrimitive.Action
      asChild={asChild}
      {...(type !== undefined ? { type } : {})}
      className={cn(
        buttonVariants({ variant: tone === "danger" ? "destructive" : "default" }),
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogCancel({ className, asChild, type, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  const kit = useDesignPilotKit()
  if (kit && !asChild) {
    return (
      <AlertDialogPrimitive.Cancel asChild>
        <kit.Button
          data-slot="alert-dialog-cancel"
          {...props}
          type={type ?? "button"}
          variant="secondary"
          className={className}
        />
      </AlertDialogPrimitive.Cancel>
    )
  }
  return (
    <AlertDialogPrimitive.Cancel
      asChild={asChild}
      {...(type !== undefined ? { type } : {})}
      className={cn(buttonVariants({ variant: "outline" }), className)}
      {...props}
    />
  )
}

export { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay, AlertDialogPortal, AlertDialogTitle, AlertDialogTrigger }
