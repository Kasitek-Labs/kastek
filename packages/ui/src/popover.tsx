"use client";

import * as React from "react";
import { createPortal } from "react-dom";

import { useSharedDesignPortalContainer } from "./pilot-kit.js";
import { cn } from "./utils.js";
import type { PopoverPlacement } from "@kasitek/design";

export type { PopoverPlacement };

export interface PopoverProps {
  trigger: React.ReactElement;
  children:
    | React.ReactNode
    | ((helpers: { close: () => void }) => React.ReactNode);
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: PopoverPlacement;
  offset?: number;
  role?: string;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  matchWidth?: boolean;
  trapFocus?: boolean;
  returnFocus?: boolean;
  closeOnOutsideClick?: boolean;
  closeOnEscape?: boolean;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  id?: string;
  /** Render only the positioning/floating classes (no default popover surface). */
  unstyled?: boolean;
  /** Optional layout styles for the anchor wrapper around the trigger. */
  anchorStyle?: React.CSSProperties;
  /** Extra attributes merged onto the floating layer. */
  contentProps?: React.HTMLAttributes<HTMLDivElement>;
}

interface PopoverLayer {
  id: symbol;
  anchor: HTMLElement | null;
  layer: HTMLElement | null;
  close: () => void;
  closeOnOutsideClick: boolean;
  closeOnEscape: boolean;
}

const popoverLayers: PopoverLayer[] = [];

function focusableIn(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),[contenteditable="true"]',
    ),
  ).filter((element) => {
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none";
  });
}

function computePopoverPosition(
  anchor: DOMRect,
  layer: DOMRect | null,
  placement: PopoverPlacement,
  offset: number,
  matchWidth: boolean,
): { top: number; left: number; minWidth?: number } {
  const width = layer?.width ?? anchor.width;
  const height = layer?.height ?? 0;
  const [side, align] = placement.split("-") as [
    "top" | "right" | "bottom" | "left",
    "start" | "end" | undefined,
  ];
  let top = anchor.bottom + offset;
  let left = anchor.left;
  if (side === "top") top = anchor.top - offset - height;
  if (side === "bottom") top = anchor.bottom + offset;
  if (side === "left") {
    top = align === "start"
      ? anchor.top
      : align === "end"
        ? anchor.bottom - height
        : anchor.top + (anchor.height - height) / 2;
    left = anchor.left - offset - width;
  }
  if (side === "right") {
    top = align === "start"
      ? anchor.top
      : align === "end"
        ? anchor.bottom - height
        : anchor.top + (anchor.height - height) / 2;
    left = anchor.right + offset;
  }
  if (side === "top" || side === "bottom") {
    left = align === "start"
      ? anchor.left
      : align === "end"
        ? anchor.right - width
        : anchor.left + (anchor.width - width) / 2;
  }
  if (typeof window !== "undefined") {
    const margin = 8;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
  }
  return { top, left, ...(matchWidth ? { minWidth: anchor.width } : {}) };
}

/**
 * Shared Popover adapter. Uses a provider-owned portal container and fixed
 * positioning instead of the native Popover API/top layer so it stacks
 * predictably with Radix dialogs and menus.
 */
export function Popover({
  trigger,
  children,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  placement = "bottom-start",
  offset = 6,
  role = "dialog",
  label,
  className,
  style,
  matchWidth = false,
  trapFocus = false,
  returnFocus = true,
  closeOnOutsideClick = true,
  closeOnEscape = true,
  initialFocusRef,
  id,
  unstyled = false,
  anchorStyle,
  contentProps,
}: PopoverProps) {
  const portalContainer = useSharedDesignPortalContainer();
  const reactId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const layerId = id ?? `kt-popover-${reactId}`;
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const open = openProp ?? internalOpen;
  const openRef = React.useRef(open);
  openRef.current = open;
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const setOpen = React.useCallback((next: boolean) => {
    if (openProp === undefined) setInternalOpen(next);
    onOpenChangeRef.current?.(next);
  }, [openProp]);

  const anchorRef = React.useRef<HTMLSpanElement>(null);
  const layerRef = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<{ top: number; left: number; minWidth?: number } | null>(null);
  const layerIdRef = React.useRef<symbol>(Symbol("popover-layer")).current;

  React.useEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const anchorRect = anchor.getBoundingClientRect();
      const layerRect = layerRef.current?.getBoundingClientRect() ?? null;
      const next = computePopoverPosition(anchorRect, layerRect, placement, offset, matchWidth);
      // A transformed dialog establishes the containing block for fixed children.
      // Convert viewport coordinates into that block after portalling inside it.
      const containingBlock = layerRef.current?.offsetParent;
      if (containingBlock instanceof HTMLElement) {
        const rect = containingBlock.getBoundingClientRect();
        next.top += containingBlock.scrollTop - rect.top - containingBlock.clientTop;
        next.left += containingBlock.scrollLeft - rect.left - containingBlock.clientLeft;
      }
      setPosition(next);
    };
    updatePosition();
    const frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(updatePosition)
      : null;
    const observer = typeof ResizeObserver === "function"
      ? new ResizeObserver(updatePosition)
      : null;
    if (observer) {
      if (anchorRef.current) observer.observe(anchorRef.current);
      if (layerRef.current) observer.observe(layerRef.current);
    }
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [matchWidth, offset, open, placement]);

  React.useEffect(() => {
    if (!open) return;
    const entry: PopoverLayer = {
      id: layerIdRef,
      anchor: anchorRef.current,
      layer: layerRef.current,
      close: () => setOpen(false),
      closeOnOutsideClick,
      closeOnEscape,
    };
    popoverLayers.push(entry);
    const previousFocus =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const onPointerDown = (event: PointerEvent) => {
      const top = popoverLayers[popoverLayers.length - 1];
      if (!top || top.id !== layerIdRef || !top.closeOnOutsideClick) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (top.anchor?.contains(target) || top.layer?.contains(target)) return;
      top.close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const top = popoverLayers[popoverLayers.length - 1];
      if (!top || top.id !== layerIdRef) return;
      if (event.key === "Escape" && top.closeOnEscape) {
        event.preventDefault();
        event.stopPropagation();
        top.close();
        return;
      }
      if (event.key === "Tab" && trapFocus && top.layer) {
        const items = focusableIn(top.layer);
        if (!items.length) {
          event.preventDefault();
          top.layer.focus({ preventScroll: true });
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !top.layer.contains(active))) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!event.shiftKey && (active === last || !top.layer.contains(active))) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);

    const focusFrame =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            if (initialFocusRef?.current) {
              initialFocusRef.current.focus({ preventScroll: true });
            } else if (trapFocus && layerRef.current) {
              const first = focusableIn(layerRef.current)[0];
              (first ?? layerRef.current).focus({ preventScroll: true });
            }
          })
        : null;

    return () => {
      if (focusFrame !== null) cancelAnimationFrame(focusFrame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      const index = popoverLayers.indexOf(entry);
      if (index >= 0) popoverLayers.splice(index, 1);
      if (returnFocus) {
        const target = anchorRef.current?.querySelector<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
        );
        if (target?.isConnected) {
          target.focus({ preventScroll: true });
        } else if (previousFocus?.isConnected) {
          previousFocus.focus({ preventScroll: true });
        }
      }
    };
  }, [
    closeOnEscape,
    closeOnOutsideClick,
    initialFocusRef,
    layerIdRef,
    open,
    returnFocus,
    setOpen,
    trapFocus,
  ]);

  const triggerElement = React.isValidElement(trigger)
    ? React.cloneElement(
        trigger as React.ReactElement<Record<string, unknown>>,
        {
          onClick: (event: React.MouseEvent<HTMLElement>) => {
            const original = (trigger.props as { onClick?: (event: React.MouseEvent<HTMLElement>) => void }).onClick;
            original?.(event);
            if (!event.defaultPrevented) setOpen(!openRef.current);
          },
          "aria-haspopup":
            role === "menu"
              ? "menu"
              : role === "listbox"
                ? "listbox"
                : role === "tree"
                  ? "tree"
                  : role === "grid"
                    ? "grid"
                    : "dialog",
          "aria-expanded": open,
          ...(open ? { "aria-controls": layerId } : {}),
        },
      )
    : trigger;

  const content =
    typeof children === "function" ? children({ close: () => setOpen(false) }) : children;

  const container =
    // Keep nested controls inside the modal's focus scope and pointer boundary.
    anchorRef.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ??
    portalContainer ?? (typeof document !== "undefined" ? document.body : null);
  const {
    className: contentClassName,
    style: contentStyle,
    ...contentRest
  } = contentProps ?? {};

  const layer = open && container && typeof document !== "undefined"
    ? createPortal(
        <div
          {...contentRest}
          ref={layerRef}
          id={layerId}
          data-slot="popover-content"
          data-state="open"
          data-placement={placement}
          data-kt-floating=""
          role={role}
          aria-label={label}
          tabIndex={-1}
          className={cn(
            unstyled ? "kt-floating" : "kt-popover kt-floating",
            contentClassName,
            className,
          )}
          style={{
            ...contentStyle,
            ...style,
            position: "fixed",
            top: position?.top ?? 0,
            left: position?.left ?? 0,
            zIndex: style?.zIndex ?? contentStyle?.zIndex ?? "var(--z-popover, 62)",
            minWidth: position?.minWidth ?? style?.minWidth ?? contentStyle?.minWidth,
            visibility: position ? "visible" : "hidden",
          }}
        >
          {content}
        </div>,
        container,
      )
    : null;

  return (
    <span
      ref={anchorRef}
      data-slot="popover-anchor"
      style={{ display: "inline-flex", maxWidth: "100%", ...anchorStyle }}
    >
      {triggerElement}
      {layer}
    </span>
  );
}
