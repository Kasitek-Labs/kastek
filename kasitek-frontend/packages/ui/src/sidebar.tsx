"use client"

import * as React from "react"

import { useDesignPilotKit } from "./pilot-kit.js"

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

/**
 * Design Sidebar adapter with optional collapsible groups.
 *
 * The shared design Sidebar owns the frame, whole-sidebar toggle, mobile close
 * control, search slot and footer. This adapter renders the section list inside
 * that Sidebar so groups can add keyboard-operable toggles and hidden lists
 * without changing the upstream package.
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
  const kit = useDesignPilotKit()
  const baseId = sanitizeId(React.useId())

  function renderSections(pilot: boolean) {
    return sections.map((section, index) => {
      const groupId = section.id ?? section.label ?? `section-${index}`
      const safeId = sanitizeId(groupId)
      const toggleId = `${baseId}-group-${index}-${safeId}-toggle`
      const listId = `${baseId}-group-${index}-${safeId}-list`
      // The shared Sidebar collapses by data attribute and ignores `collapsed`
      // while narrow. Keep pilot group controls in the tree and let scoped CSS
      // hide them only for an actually collapsed rail; otherwise a stale
      // desktop collapse removes toggles from the mobile drawer.
      const forceExpanded = collapsed && !pilot
      const groupCollapsed = !forceExpanded && Boolean(section.collapsed)
      const collapsible = Boolean(section.collapsible || section.onToggle) && !forceExpanded
      const sectionClass = pilot ? "kt-nav-section" : undefined
      const labelClass = pilot ? "kt-nav-label" : undefined
      const toggleClass = pilot ? "kt-nav-label kt-nav-group-toggle" : undefined
      const listClass = pilot ? "kt-nav-list" : undefined
      const itemClass = pilot ? "kt-nav-item" : undefined
      const iconClass = pilot ? "kt-nav-icon" : undefined
      const textClass = pilot ? "kt-nav-text" : undefined
      const badgeClass = pilot ? "kt-nav-badge" : undefined

      return (
        <div
          key={groupId}
          className={sectionClass}
          data-group-id={groupId}
          data-collapsed={groupCollapsed ? "true" : "false"}
        >
          {section.label ? (
            collapsible ? (
              <button
                type="button"
                id={toggleId}
                className={toggleClass}
                aria-expanded={!groupCollapsed}
                aria-controls={listId}
                onClick={() => section.onToggle?.()}
              >
                <span>{section.label}</span>
                <ChevronDownIcon className={pilot ? "kt-nav-group-chevron" : undefined} />
              </button>
            ) : (
              <div className={labelClass}>{section.label}</div>
            )
          ) : null}
          <ul id={listId} className={listClass} hidden={groupCollapsed}>
            {section.items.map((item) => {
              const current = activeId === item.id
              const content = (
                <>
                  {item.icon ? (
                    <span className={iconClass} aria-hidden="true">
                      {item.icon}
                    </span>
                  ) : null}
                  <span className={textClass}>{item.label}</span>
                  {item.badge != null ? (
                    <span className={badgeClass}>{item.badge}</span>
                  ) : null}
                </>
              )
              const title = collapsed ? item.label : undefined
              return (
                <li key={item.id}>
                  {item.href && !item.disabled ? (
                    <a
                      href={item.href}
                      className={itemClass}
                      aria-current={current ? "page" : undefined}
                      title={title}
                      onClick={() => onNavigate?.(item.id, item)}
                    >
                      {content}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className={itemClass}
                      aria-current={current ? "page" : undefined}
                      title={title}
                      disabled={item.disabled}
                      onClick={() => {
                        if (!item.disabled) onNavigate?.(item.id, item)
                      }}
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
    })
  }

  if (kit) {
    return (
      <kit.Sidebar
        {...rest}
        header={header}
        search={search}
        sections={[]}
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
        data-kt-pilot-nav=""
      >
        <nav
          className="kt-sidebar-nav"
          aria-label={navigationLabel ?? "Primary navigation"}
        >
          {renderSections(true)}
        </nav>
        {children}
      </kit.Sidebar>
    )
  }

  return (
    <aside
      {...rest}
      className={className}
      aria-label={label ?? "Sidebar"}
      data-collapsed={collapsed ? "true" : "false"}
      data-slot="sidebar"
    >
      {header || onCollapsedChange ? (
        <div data-slot="sidebar-head">
          {header ? <div data-slot="sidebar-brand">{header}</div> : null}
          {onCollapsedChange ? (
            <button
              type="button"
              data-slot="sidebar-toggle"
              aria-label={
                collapsed
                  ? (expandLabel ?? "Expand sidebar")
                  : (collapseLabel ?? "Collapse sidebar")
              }
              aria-expanded={!collapsed}
              onClick={() => onCollapsedChange(!collapsed)}
            >
              {collapsed ? "Expand" : "Collapse"}
            </button>
          ) : null}
        </div>
      ) : null}
      {search ? <div data-slot="sidebar-search">{search}</div> : null}
      <nav
        aria-label={navigationLabel ?? "Primary navigation"}
        data-slot="sidebar-nav"
      >
        {renderSections(false)}
      </nav>
      {children}
      {footer ? <div data-slot="sidebar-footer">{footer}</div> : null}
    </aside>
  )
}
