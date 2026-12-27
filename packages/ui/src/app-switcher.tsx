"use client"

import * as React from "react"

import { Badge } from "./badge.js"
import { Button } from "./button.js"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu.js"

export type KasitekAppId = "growth" | "agents" | "agency"

export type KasitekAppLink = {
  id: KasitekAppId
  name: string
  tagline: string
  /** Absolute sibling-app URL or root-relative path. Omitted when unknown. */
  href?: string
  current?: boolean
}

const APP_META: Record<KasitekAppId, { name: string; tagline: string }> = {
  growth: { name: "Ripple", tagline: "Business growth workspace" },
  agents: { name: "Agents", tagline: "AI support workspace" },
  agency: { name: "Vessel", tagline: "White-label agency workspace" },
}

const APP_ORDER: KasitekAppId[] = ["growth", "agents", "agency"]

/** Absolute https/http URLs or root-relative paths only. Rejects executable and protocol-relative targets. */
export function isSafeAppUrl(href: string): boolean {
  const value = href.trim()
  if (!value || value.includes("\\")) return false
  if (value.startsWith("/") && !value.startsWith("//")) return true
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value)
      return parsed.protocol === "http:" || parsed.protocol === "https:"
    } catch {
      return false
    }
  }
  return false
}

function normalizeUrl(href: string | undefined): string | undefined {
  if (!href) return undefined
  const value = href.trim().replace(/\/+$/, "") || "/"
  return isSafeAppUrl(value) ? value : undefined
}

export function buildKasitekAppLinks(input: {
  current: KasitekAppId
  growthUrl?: string
  agentsUrl?: string
  agencyUrl?: string
}): KasitekAppLink[] {
  const urls: Record<KasitekAppId, string | undefined> = {
    growth: normalizeUrl(input.growthUrl),
    agents: normalizeUrl(input.agentsUrl),
    agency: normalizeUrl(input.agencyUrl),
  }
  return APP_ORDER.map((id) => ({
    id,
    name: APP_META[id].name,
    tagline: APP_META[id].tagline,
    href: urls[id],
    current: id === input.current,
  })).filter((app) => app.current || app.href)
}

function AppSwitcherGridIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
    >
      {[2.5, 8, 13.5].map((cy) =>
        [2.5, 8, 13.5].map((cx) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" />
        )),
      )}
    </svg>
  )
}

export function KasitekAppList({ apps }: { apps: KasitekAppLink[] }) {
  return (
    <ul className="kt-nav-app-list">
      {apps.map((app) =>
        app.current ? (
          <li
            key={app.id}
            aria-current="page"
            className="kt-nav-app-item kt-nav-app-item-current"
          >
            <span
              aria-hidden="true"
              className="kt-nav-app-mark kt-nav-app-mark-current"
            >
              {app.name.slice(0, 1)}
            </span>
            <span className="kt-nav-app-copy">
              <span className="kt-nav-app-name">{app.name}</span>
              <span className="kt-nav-app-tagline">{app.tagline}</span>
            </span>
            <Badge variant="outline" className="kt-nav-app-badge">
              Current
            </Badge>
          </li>
        ) : (
          <li key={app.id} className="kt-nav-app-item">
            <a href={app.href} className="kt-nav-app-link">
              <span aria-hidden="true" className="kt-nav-app-mark">
                {app.name.slice(0, 1)}
              </span>
              <span className="kt-nav-app-copy">
                <span className="kt-nav-app-name">{app.name}</span>
                <span className="kt-nav-app-tagline">{app.tagline}</span>
              </span>
            </a>
          </li>
        ),
      )}
    </ul>
  )
}

export function AppSwitcher({
  current,
  apps,
  className,
}: {
  current: KasitekAppId
  apps: KasitekAppLink[]
  className?: string
}) {
  const ordered = React.useMemo(
    () =>
      [...apps].sort(
        (left, right) =>
          APP_ORDER.indexOf(left.id) - APP_ORDER.indexOf(right.id),
      ),
    [apps],
  )
  const currentName = APP_META[current].name
  const triggerLabel = `Switch apps, current app ${currentName}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={triggerLabel}
          title={triggerLabel}
          className={className}
        >
          <AppSwitcherGridIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-1.5">
        <DropdownMenuLabel>Switch apps</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="p-1">
          <KasitekAppList apps={ordered} />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
