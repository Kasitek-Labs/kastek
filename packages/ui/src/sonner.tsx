"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { PiCheckCircle as CircleCheckIcon, PiInfo as InfoIcon, PiCircleNotch as Loader2Icon, PiXCircle as OctagonXIcon, PiWarning as TriangleAlertIcon } from "react-icons/pi"
import { Toaster as Sonner, toast, type ToasterProps } from "sonner"

import { useSharedDesignContext } from "./pilot-kit.js"
import { cn } from "./utils.js"

function useDocumentTheme() {
  const [theme, setTheme] = React.useState<"light" | "dark">("light")

  React.useEffect(() => {
    const root = document.documentElement
    const updateTheme = () =>
      setTheme(
        root.dataset.theme === "dark" || root.classList.contains("dark")
          ? "dark"
          : "light",
      )
    updateTheme()
    const observer = new MutationObserver(updateTheme)
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    })
    return () => observer.disconnect()
  }, [])

  return theme
}

// The canonical feedback stylesheet scopes toast colours to the active
// `.kt-design` provider root or its provider-owned portal root.
function Toaster({
  className,
  style,
  ref,
  ...props
}: ToasterProps & { ref?: React.Ref<HTMLElement> }) {
  const shared = useSharedDesignContext()
  const documentTheme = useDocumentTheme()
  const theme = shared?.resolvedTheme ?? documentTheme

  const palette = shared
    ? ({
        "--normal-bg": "var(--kt-surface)",
        "--normal-text": "var(--kt-ink)",
        "--normal-border": "var(--kt-line)",
        "--border-radius": "var(--kt-radius)",
      } as React.CSSProperties)
    : ({
        "--normal-bg": "var(--popover)",
        "--normal-text": "var(--popover-foreground)",
        "--normal-border": "var(--border)",
        "--border-radius": "var(--radius)",
      } as React.CSSProperties)

  const toaster = (
    <Sonner
      ref={ref}
      theme={theme}
      className={cn(
        "toaster group z-[var(--z-toast)]",
        className,
      )}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={{ ...palette, ...style }}
      {...props}
    />
  )

  if (shared?.portalContainer && typeof document !== "undefined") {
    return createPortal(toaster, shared.portalContainer)
  }

  return toaster
}

export { Toaster, toast }
