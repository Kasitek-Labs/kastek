"use client"

import * as React from "react"
import {
  PiSidebar as SidebarCollapseIcon,
  PiSidebarSimple as SidebarExpandIcon,
  PiX as CloseIcon,
} from "react-icons/pi"

import { useDesignKit } from "./pilot-kit.js"
import { SharedShellContext } from "./shell.js"
import { cn } from "./utils.js"

export type SidebarItem = {
  id: string
  label: string
  icon?: React.ReactNode
  badge?: React.ReactNode
  href?: string
  disabled?: boolean
}

export type SidebarSection = {
  /** Stable identifier used for persistence and group control wiring. */
  id?: string
  label?: string
  items: readonly SidebarItem[]
  /** Enables the group toggle when true or when onToggle is supplied. */
  collapsible?: boolean
  collapsed?: boolean
  onToggle?: () => void
}

export type SidebarProps = Omit<React.ComponentPropsWithoutRef<"aside">, "children"> & {
  header?: React.ReactNode
  search?: React.ReactNode
  sections: readonly SidebarSection[]
  activeId?: string
  onNavigate?: (id: string, item: SidebarItem) => void
  footer?: React.ReactNode
  children?: React.ReactNode
  collapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  label?: string
  navigationLabel?: string
  collapseLabel?: string
  expandLabel?: string
  closeLabel?: string
}

function sanitizeId(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-") || "section"
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  )
}

function isCollapsible(section: SidebarSection) {
  return Boolean(section.collapsible || section.onToggle)
}

/**
 * Shared Sidebar adapter. Plain section lists render through the design
 * Sidebar; collapsible groups use a thin canonical frame with one nav landmark
 * and AppShell-provided mobile drawer close wiring.
 */
export function Sidebar({
  header,
  search,
  sections,
  activeId,
  onNavigate,
  footer,
  children,
  collapsed = false,
  onCollapsedChange,
  label,
  navigationLabel,
  collapseLabel,
  expandLabel,
  closeLabel,
  className,
  ...rest
}: SidebarProps) {
  const kit = useDesignKit()
  const shell = React.useContext(SharedShellContext)
  const baseId = sanitizeId(React.useId())

  if (!sections.some(isCollapsible)) {
    return (
      <kit.Sidebar
        {...rest}
        header={header}
        search={search}
        sections={sections}
        activeId={activeId}
        onNavigate={onNavigate}
        footer={footer}
        collapsed={collapsed}
        onCollapsedChange={onCollapsedChange}
        label={label}
        navigationLabel={navigationLabel}
        collapseLabel={collapseLabel}
        expandLabel={expandLabel}
        closeLabel={closeLabel}
        className={className}
        data-slot="sidebar"
      >
        {children}
      </kit.Sidebar>
    )
  }

  const narrow = shell?.narrow ?? false
  const effectiveCollapsed = collapsed && !narrow
  const resolvedLabel = label ?? "Sidebar"
  const resolvedNavigationLabel = navigationLabel ?? "Primary navigation"
  const resolvedCollapseLabel = collapseLabel ?? "Collapse sidebar"
  const resolvedExpandLabel = expandLabel ?? "Expand sidebar"
  const resolvedCloseLabel = closeLabel ?? "Close sidebar"

  function navigate(item: SidebarItem, origin?: HTMLElement | null) {
    if (item.disabled) return
    onNavigate?.(item.id, item)
    if (narrow) shell?.closeMobile(true, origin)
  }

  const showHead = Boolean(header || onCollapsedChange || narrow)

  return (
    <aside
      {...rest}
      className={cn("kt-sidebar", className)}
      aria-label={resolvedLabel}
      data-collapsed={effectiveCollapsed ? "true" : "false"}
      data-slot="sidebar"
    >
      {showHead ? (
        <div className="kt-sidebar-head" data-slot="sidebar-head">
          {header ? (
            <div className="kt-sidebar-brand" data-slot="sidebar-brand">
              {header}
            </div>
          ) : null}
          {narrow ? (
            <button
              type="button"
              className="kt-btn kt-ghost kt-icon kt-sidebar-close"
              data-slot="sidebar-close"
              aria-label={resolvedCloseLabel}
              title={resolvedCloseLabel}
              onClick={(event) =>
                shell?.closeMobile(true, event.currentTarget)
              }
            >
              <CloseIcon aria-hidden="true" />
            </button>
          ) : onCollapsedChange ? (
            <button
              type="button"
              className="kt-btn kt-ghost kt-icon kt-sidebar-toggle"
              data-slot="sidebar-toggle"
              aria-label={
                effectiveCollapsed ? resolvedExpandLabel : resolvedCollapseLabel
              }
              title={
                effectiveCollapsed ? resolvedExpandLabel : resolvedCollapseLabel
              }
              aria-expanded={!effectiveCollapsed}
              onClick={() => onCollapsedChange(!collapsed)}
            >
              {effectiveCollapsed ? (
                <SidebarExpandIcon aria-hidden="true" />
              ) : (
                <SidebarCollapseIcon aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      ) : null}
      {search ? (
        <div className="kt-sidebar-search" data-slot="sidebar-search">
          {search}
        </div>
      ) : null}
      <nav
        className="kt-sidebar-nav"
        aria-label={resolvedNavigationLabel}
        data-slot="sidebar-nav"
      >
        {sections.map((section, index) => {
          const groupId = section.id ?? section.label ?? `section-${index}`
          const safeId = sanitizeId(groupId)
          const toggleId = `${baseId}-group-${index}-${safeId}-toggle`
          const listId = `${baseId}-group-${index}-${safeId}-list`
          // A collapsed desktop rail cannot keep groups collapsed: the rail
          // hides group toggles, so hidden lists would be visible without a
          // way to expand them. Force those groups open so ARIA and rendering
          // agree.
          const forceExpanded = effectiveCollapsed
          const groupCollapsed = !forceExpanded && Boolean(section.collapsed)
          const collapsible = isCollapsible(section)

          return (
            <div
              key={groupId}
              className="kt-nav-section"
              data-group-id={groupId}
              data-collapsed={groupCollapsed ? "true" : "false"}
            >
              {section.label ? (
                collapsible ? (
                  <button
                    type="button"
                    id={toggleId}
                    className="kt-nav-label kt-nav-group-toggle"
                    aria-expanded={!groupCollapsed}
                    aria-controls={listId}
                    onClick={() => section.onToggle?.()}
                  >
                    <span>{section.label}</span>
                    <ChevronDownIcon className="kt-nav-group-chevron" />
                  </button>
                ) : (
                  <div className="kt-nav-label">{section.label}</div>
                )
              ) : null}
              <ul
                id={listId}
                className="kt-nav-list"
                hidden={groupCollapsed}
              >
                {section.items.map((item) => {
                  const current = activeId === item.id
                  const title = effectiveCollapsed ? item.label : undefined
                  const content = (
                    <>
                      {item.icon ? (
                        <span className="kt-nav-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="kt-nav-text">{item.label}</span>
                      {item.badge != null ? (
                        <span className="kt-nav-badge">{item.badge}</span>
                      ) : null}
                    </>
                  )
                  return (
                    <li key={item.id}>
                      {item.href && !item.disabled ? (
                        <a
                          href={item.href}
                          className="kt-nav-item"
                          aria-current={current ? "page" : undefined}
                          title={title}
                          onClick={(event) =>
                            navigate(item, event.currentTarget)
                          }
                        >
                          {content}
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="kt-nav-item"
                          aria-current={current ? "page" : undefined}
                          title={title}
                          disabled={item.disabled}
                          onClick={(event) =>
                            navigate(item, event.currentTarget)
                          }
                        >
                          {content}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </nav>
      {children}
      {footer ? (
        <div className="kt-sidebar-footer" data-slot="sidebar-footer">
          {footer}
        </div>
      ) : null}
    </aside>
  )
}
