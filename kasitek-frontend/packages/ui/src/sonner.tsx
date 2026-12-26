"use client"

import * as React from "react"
import { PiCheckCircle as CircleCheckIcon, PiInfo as InfoIcon, PiCircleNotch as Loader2Icon, PiXCircle as OctagonXIcon, PiWarning as TriangleAlertIcon } from "react-icons/pi"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { cn } from "./utils.js"

function useDocumentTheme() {
  const [theme, setTheme] = React.useState<"light" | "dark">("light")

  React.useEffect(() => {
    const root = document.documentElement
    const updateTheme = () => setTheme(root.dataset.theme === "dark" ? "dark" : "light")
    updateTheme()
    const observer = new MutationObserver(updateTheme)
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] })
    return () => observer.disconnect()
  }, [])

  return theme
}

// The lazy feedback stylesheet scopes toast colours to the active portal root.
function Toaster({
  className,
  style,
  ref,
  ...props
}: ToasterProps & { ref?: React.Ref<HTMLElement> }) {
  const theme = useDocumentTheme()

  const palette = {
    "--normal-bg": "var(--popover)",
    "--normal-text": "var(--popover-foreground)",
    "--normal-border": "var(--border)",
    "--border-radius": "var(--radius)",
  } as React.CSSProperties

  return (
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
}

export { Toaster }
