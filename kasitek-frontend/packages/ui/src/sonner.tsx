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

// The dashboard mounts Toaster above SharedDesignProvider, so the design scope
// is carried by the body portal root (`body.kt-design.kasitek-design-pilot-portal-root`)
// that DashboardDesignProvider manages.
function useBodyDesignPilotScope() {
  const [pilot, setPilot] = React.useState(false)

  React.useEffect(() => {
    const body = document.body
    const update = () => {
      setPilot(body.classList.contains("kt-design"))
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(body, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])

  return pilot
}

function Toaster({
  className,
  style,
  ref,
  ...props
}: ToasterProps & { ref?: React.Ref<HTMLElement> }) {
  const theme = useDocumentTheme()
  const pilot = useBodyDesignPilotScope()

  const palette = (pilot
    ? {
        "--normal-bg": "var(--kt-surface)",
        "--normal-text": "var(--kt-ink)",
        "--normal-border": "var(--kt-line)",
        "--border-radius": "10px",
      }
    : {
        "--normal-bg": "var(--popover)",
        "--normal-text": "var(--popover-foreground)",
        "--normal-border": "var(--border)",
        "--border-radius": "var(--radius)",
      }) as React.CSSProperties

  return (
    <Sonner
      ref={ref}
      theme={theme}
      className={cn(
        "toaster group z-[var(--z-toast)]",
        pilot && "kt-feedback-toaster",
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
